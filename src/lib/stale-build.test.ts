// node --experimental-strip-types --test src/lib/stale-build.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldReloadForStaleChunk, STALE_RELOAD_GAP_MS } from "./stale-build.ts";

test("a missing chunk after a deploy reloads once, never in a loop", () => {
  const now = Date.parse("2026-12-07T17:00:00Z");
  assert.equal(shouldReloadForStaleChunk(now, null), true, "first time: reload");
  assert.equal(shouldReloadForStaleChunk(now, "junk"), true);
  assert.equal(shouldReloadForStaleChunk(now, String(now - 5_000)), false, "just reloaded: show the error instead");
  assert.equal(shouldReloadForStaleChunk(now, String(now - STALE_RELOAD_GAP_MS - 1)), true, "a later deploy may reload again");
  assert.equal(shouldReloadForStaleChunk(now, String(now + 3_600_000)), true, "a clock moved back does not block it");
});

// --- 2026-12-12: the head script (a failed first script, a failed chunk, a rejected import) -------------------------
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { isChunkLoadMessage, isSiteAsset, STALE_BUILD_HEAD_SCRIPT, STALE_NOTICE_TEXT, STALE_RELOAD_KEY, STALE_RELOAD_PARAM, staleReloadUrl, withoutReloadParam } from "./stale-build.ts";

/** A browser small enough to run the head script in: listeners, storage, an address, and elements that keep text. */
function fakePage(opts: { storage?: boolean; stored?: string } = {}) {
  const listeners: Record<string, Array<(e: unknown) => void>> = {};
  const store = new Map<string, string>(opts.stored ? [[STALE_RELOAD_KEY, opts.stored]] : []);
  const added: Array<{ id?: string; text: string; role?: string }> = [];
  const replaced: string[] = [];
  const el = () => {
    const node: Record<string, unknown> & { children: unknown[] } = { style: {}, children: [], textContent: "" };
    node.setAttribute = (k: string, v: string) => { node[k] = v; };
    node.appendChild = (c: unknown) => { node.children.push(c); };
    return node;
  };
  const body = { appendChild: (n: { id?: string; role?: string; children: Array<{ textContent: string }> }) => { added.push({ id: n.id, role: n.role, text: n.children.map((c) => c.textContent).join(" | ") }); } };
  const window: Record<string, unknown> = { addEventListener: (t: string, cb: (e: unknown) => void) => { (listeners[t] ??= []).push(cb); } };
  const sandbox = {
    window,
    document: { body, documentElement: body, getElementById: (id: string) => added.find((a) => a.id === id) ?? null, createElement: el, addEventListener: () => {} },
    location: { href: "https://example.test/?tab=spikes", origin: "https://example.test", replace: (u: string) => { replaced.push(u); } },
    sessionStorage: opts.storage === false
      ? { getItem: () => { throw new Error("no storage"); }, setItem: () => { throw new Error("no storage"); } }
      : { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } },
    URL, Date, Number, String, isFinite,
  };
  vm.runInNewContext(STALE_BUILD_HEAD_SCRIPT, sandbox);
  const fire = (type: string, event: unknown) => { for (const cb of listeners[type] ?? []) cb(event); };
  return { fire, added, replaced, store, listeners, window };
}
const failedScript = (src: string) => ({ target: { tagName: "SCRIPT", src } });

test("the first site script failing to load shows the notice and reloads once, to a fresh address", () => {
  const page = fakePage();
  page.fire("error", failedScript("https://example.test/assets/index-abc.js"));
  assert.equal(page.added.length, 1);
  assert.equal(page.added[0].role, "alert");
  assert.match(page.added[0].text, new RegExp(STALE_NOTICE_TEXT));
  assert.match(page.added[0].text, /Reload/);
  assert.equal(page.replaced.length, 1);
  const to = new URL(page.replaced[0]);
  assert.equal(to.searchParams.get("tab"), "spikes", "the page asked for is kept");
  assert.ok(to.searchParams.get(STALE_RELOAD_PARAM), "with a cache-busting figure");
  assert.ok(page.store.get(STALE_RELOAD_KEY), "and the time is written down for the loop guard");
});

test("a second failure just after that reload shows the notice and does not reload again", () => {
  const page = fakePage({ stored: String(Date.now() - 2_000) });
  page.fire("error", failedScript("https://example.test/assets/index-abc.js"));
  page.fire("vite:preloadError", { preventDefault() {} });
  assert.equal(page.replaced.length, 0, "no loop");
  assert.equal(page.added.length, 1, "one bar, however many files failed");
});

test("with no storage there is no loop guard, so it only shows the notice", () => {
  const page = fakePage({ storage: false });
  page.fire("error", failedScript("https://example.test/assets/index-abc.js"));
  assert.equal(page.replaced.length, 0);
  assert.equal(page.added.length, 1);
});

test("a failed chunk import and Vite's own event are answered; unrelated errors are not", () => {
  const a = fakePage();
  let prevented = false;
  a.fire("vite:preloadError", { preventDefault() { prevented = true; } });
  assert.ok(prevented, "the page's error screen is not shown over the reload");
  assert.equal(a.replaced.length, 1);
  const b = fakePage();
  b.fire("unhandledrejection", { reason: new TypeError("Failed to fetch dynamically imported module: https://example.test/assets/x.js") });
  assert.equal(b.replaced.length, 1);
  const c = fakePage();
  c.fire("error", failedScript("https://fonts.example/other.js"));
  c.fire("error", { target: { tagName: "IMG", src: "https://example.test/assets/a.png" } });
  c.fire("error", { target: c.window });
  c.fire("unhandledrejection", { reason: new Error("the server answered 500") });
  assert.equal(c.replaced.length + c.added.length, 0, "another site's script, an image, a code error and a failed request change nothing");
});

test("a failed preload link under /assets/ counts; the script installs itself once", () => {
  const page = fakePage();
  page.fire("error", { target: { tagName: "LINK", rel: "modulepreload", href: "https://example.test/assets/routes-1.js" } });
  assert.equal(page.replaced.length, 1);
  assert.equal(page.window.__pdStaleGuard, true);
  assert.deepEqual(Object.keys(page.listeners).sort(), ["error", "unhandledrejection", "vite:preloadError"]);
});

test("the address helpers and the message test", () => {
  const to = staleReloadUrl("https://example.test/?tab=buy&v=all#x", 123);
  assert.equal(to, "https://example.test/?tab=buy&v=all&_r=123#x");
  assert.equal(withoutReloadParam(to), "https://example.test/?tab=buy&v=all#x");
  assert.equal(withoutReloadParam("https://example.test/?tab=buy"), null);
  assert.ok(isChunkLoadMessage("Failed to fetch dynamically imported module: /assets/a.js"));
  assert.ok(isChunkLoadMessage("Importing a module script failed."));
  assert.ok(!isChunkLoadMessage("Network request failed"));
  assert.ok(isSiteAsset("https://example.test/assets/a.js", "https://example.test"));
  assert.ok(!isSiteAsset("https://example.test/api/health", "https://example.test"));
});

test("the head script is the first thing in <head>, and only theme colours are named", () => {
  const root = readFileSync(new URL("../routes/__root.tsx", import.meta.url), "utf8");
  const head = root.slice(root.indexOf("<head>"), root.indexOf("</head>"));
  assert.ok(head.indexOf("STALE_BUILD_HEAD_SCRIPT") > 0 && head.indexOf("STALE_BUILD_HEAD_SCRIPT") < head.indexOf("<HeadContent"));
  assert.ok(!/#[0-9a-f]{3,8}\b|rgb\(/i.test(STALE_BUILD_HEAD_SCRIPT), "no colour of its own");
});
