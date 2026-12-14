// node --experimental-strip-types --test src/lib/client-errors.test.ts
// clientwatch (2026-12-14): browser error reporting. What a browser sends, what the server keeps, the summary health
// and Data status show, and the head script run in a sandbox with fakes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { AMBER_BROWSERS, BROWSER_PER_MIN, CLIENT_ERRORS_PATH, CLIENT_ID_KEY, HYDRATION_WAIT_MS, SLOW_CALL_MS, cleanPath, cleanReport, clientErrorHeadScript, scrubText, summarizeClientErrors, uaFamily, type StoredError } from "./client-errors.ts";

const CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SAFARI_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

test("only the user-agent family is kept, never the string", () => {
  assert.equal(uaFamily(CHROME_MAC), "Chrome desktop");
  assert.equal(uaFamily(SAFARI_IOS), "Safari mobile");
  assert.equal(uaFamily("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131 Safari/537.36 Edg/131.0"), "Edge desktop");
  assert.equal(uaFamily("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"), "Firefox desktop");
  assert.equal(uaFamily("Mozilla/5.0 (X11) AppleWebKit/537.36 HeadlessChrome/131.0 Safari/537.36"), "Headless Chrome desktop");
  assert.equal(uaFamily(null), "unknown");
});

test("queries, fragments and e-mail shapes leave the text; it is cut to 2 KB", () => {
  assert.equal(scrubText("GET https://desk.example/_serverFn/abc?payload=secret#x failed"), "GET https://desk.example/_serverFn/abc failed");
  assert.equal(scrubText("at /assets/index-1.js?v=2:10"), "at /assets/index-1.js:10");
  assert.equal(scrubText("mail person@example.com now"), "mail [e-mail] now");
  assert.equal(scrubText("x".repeat(5000)).length, 2048);
  assert.equal(cleanPath("/s/AAPL?k=equity#top"), "/s/AAPL");
  assert.equal(cleanPath("https://evil.example/"), "");
});

test("the server keeps a cleaned row: known kinds only, tab name only, booleans only, the browser clock within a day", () => {
  const now = Date.parse("2026-12-14T18:00:00Z");
  const row = cleanReport({ kind: "error", build: "8ae63ac4", path: "/?tab=today&x=1", tab: "today", message: "TypeError: x is undefined at https://desk.example/?tab=today&token=abc", stack: "at f (https://desk.example/assets/a.js?v=1:1:2)", sw: true, signedIn: "yes", client: "0b9c2f5e-1111-4222-8333-444455556666", at: now - 1000, cookie: "nope", name: "Person" }, { ua: CHROME_MAC, now });
  assert.ok(row);
  assert.equal(row.path, "/");
  assert.equal(row.tab, "today");
  assert.equal(row.message, "TypeError: x is undefined at https://desk.example/");
  assert.equal(row.stack, "at f (https://desk.example/assets/a.js:1:2)");
  assert.equal(row.ua, "Chrome desktop");
  assert.equal(row.sw, true);
  assert.equal(row.signedIn, false, "only a real true counts");
  assert.equal(row.clientAt, new Date(now - 1000).toISOString());
  assert.ok(!("cookie" in row) && !("name" in row), "nothing else is carried");
  assert.equal(cleanReport({ kind: "keylogger", message: "x" }, { ua: null, now }), null);
  assert.equal(cleanReport({ kind: "error", message: "   " }, { ua: null, now }), null);
  assert.equal(cleanReport({ kind: "error", message: "m", tab: "Today?x=1", at: now - 3 * 86_400_000, client: "short" }, { ua: null, now })?.tab, "");
  assert.equal(cleanReport({ kind: "error", message: "m", at: now - 3 * 86_400_000 }, { ua: null, now })?.clientAt, null);
  assert.equal(cleanReport({ kind: "error", message: "m", client: "short" }, { ua: null, now })?.client, "none");
});

const row = (at: number, browser: string, message = "TypeError: boom", build = "b1", kind = "error"): StoredError => ({ at: new Date(at).toISOString(), kind, build, message, browser, path: "/", tab: "today", ua: "Chrome desktop", sw: true });

test("health turns amber at five browsers with the same error inside an hour, never on reports from one browser", () => {
  const now = Date.parse("2026-12-14T18:00:00Z");
  const one = summarizeClientErrors(Array.from({ length: 50 }, (_, i) => row(now - i * 1000, "a")), now);
  assert.equal(one.level, "green", "fifty reports from one browser are one browser");
  assert.equal(one.hour.browsers, 1);
  const four = summarizeClientErrors(["a", "b", "c", "d"].map((b) => row(now - 60_000, b)), now);
  assert.equal(four.level, "green");
  const five = summarizeClientErrors(["a", "b", "c", "d", "e"].map((b, i) => row(now - 60_000, b, "TypeError: boom", `b${i % 2}`)), now);
  assert.equal(five.level, "amber", "the same error across two builds still counts as one");
  assert.equal(five.widespread[0].browsers, AMBER_BROWSERS);
  assert.equal(five.groups.length, 2, "grouped by message and build");
  const old = summarizeClientErrors(["a", "b", "c", "d", "e"].map((b) => row(now - 2 * 3_600_000, b)), now);
  assert.equal(old.level, "green", "spread over the day but not inside the last hour");
  assert.equal(old.day.browsers, 5);
});

test("groups are newest first and the day window drops older rows", () => {
  const now = Date.parse("2026-12-14T18:00:00Z");
  const s = summarizeClientErrors([row(now - 5 * 3_600_000, "a", "old one"), row(now - 60_000, "b", "new one"), row(now - 2 * 86_400_000, "c", "too old")], now);
  assert.deepEqual(s.groups.map((g) => g.message), ["new one", "old one"]);
  assert.equal(s.day.reports, 2);
  assert.match(summarizeClientErrors([], now).text, /No browser error reports/);
});

// ---------------------------------------------------------------- the head script in a sandbox

function browser(opts: { storage?: boolean; controller?: boolean; signedIn?: boolean; readyState?: string } = {}) {
  const listeners: Record<string, Array<(e: unknown) => void>> = {};
  const store = new Map<string, string>();
  const beacons: Array<{ url: string; body: Record<string, unknown> }> = [];
  const timers: Array<{ fn: () => void; ms: number; done?: boolean }> = [];
  const fetchCalls: string[] = [];
  let fetchAnswer: (url: string) => Promise<unknown> = async () => ({ status: 200 });
  const window: Record<string, unknown> = {
    addEventListener: (t: string, cb: (e: unknown) => void) => { (listeners[t] ??= []).push(cb); },
    fetch: (u: unknown) => { fetchCalls.push(String(u)); return fetchAnswer(String(u)); },
    __pdSignedIn: opts.signedIn,
  };
  class FakeBlob { parts: string[]; constructor(parts: string[]) { this.parts = parts; } }
  const sandbox: Record<string, unknown> = {
    window,
    document: { readyState: opts.readyState ?? "complete", visibilityState: "visible" },
    location: { href: "https://desk.example/?tab=today&secret=1", origin: "https://desk.example", pathname: "/", search: "?tab=today&secret=1" },
    navigator: { serviceWorker: { controller: opts.controller ? {} : null }, sendBeacon: (url: string, blob: FakeBlob) => { beacons.push({ url, body: JSON.parse(blob.parts.join("")) }); return true; } },
    localStorage: opts.storage === false
      ? { getItem: () => { throw new Error("no storage"); }, setItem: () => { throw new Error("no storage"); } }
      : { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } },
    crypto: { randomUUID: () => "0b9c2f5e-1111-4222-8333-444455556666" },
    Blob: FakeBlob,
    URLSearchParams, JSON, Date, Math, String, Promise,
    setTimeout: (fn: () => void, ms: number) => { timers.push({ fn, ms }); return timers.length - 1; },
    clearTimeout: (id: number) => { if (timers[id]) timers[id].done = true; },
  };
  vm.runInNewContext(clientErrorHeadScript("8ae63ac4"), sandbox);
  const fire = (type: string, event: unknown) => { for (const cb of listeners[type] ?? []) cb(event); };
  const runTimers = (ms: number) => { for (const t of timers) if (!t.done && t.ms === ms) { t.done = true; t.fn(); } };
  return { fire, beacons, window, store, timers, runTimers, fetchCalls, setFetch: (f: typeof fetchAnswer) => { fetchAnswer = f; } };
}

test("a page error is sent once with the build, the path, the tab and nothing else from the address", () => {
  const b = browser({ controller: true, signedIn: true });
  b.fire("error", { target: b.window, message: "TypeError: Cannot read properties of undefined", filename: "https://desk.example/assets/index-1.js?x=1", lineno: 12, error: { stack: "TypeError: …\n at f (index-1.js:12)" } });
  assert.equal(b.beacons.length, 1);
  const p = b.beacons[0];
  assert.equal(p.url, CLIENT_ERRORS_PATH);
  assert.equal(p.body.kind, "error");
  assert.equal(p.body.build, "8ae63ac4");
  assert.equal(p.body.path, "/");
  assert.equal(p.body.tab, "today");
  assert.equal(p.body.message, "TypeError: Cannot read properties of undefined at /assets/index-1.js:12");
  assert.equal(p.body.sw, true);
  assert.equal(p.body.signedIn, true);
  assert.equal(p.body.client, "0b9c2f5e-1111-4222-8333-444455556666");
  assert.equal(b.store.get(CLIENT_ID_KEY), "0b9c2f5e-1111-4222-8333-444455556666", "the random id is kept in this browser");
  assert.ok(!JSON.stringify(p.body).includes("secret"), "no query beyond the tab name");
  assert.deepEqual(Object.keys(p.body).sort(), ["at", "build", "client", "kind", "message", "path", "signedIn", "stack", "sw", "tab"]);
});

test("a failed site file, a failed chunk and an unhandled rejection are each sent with their kind", () => {
  const b = browser();
  b.fire("error", { target: { tagName: "SCRIPT", src: "https://desk.example/assets/index-1.js?v=1" } });
  b.fire("error", { target: { tagName: "IMG", src: "https://other.example/a.png" } });
  b.fire("unhandledrejection", { reason: new TypeError("Failed to fetch dynamically imported module: https://desk.example/assets/x.js") });
  b.fire("unhandledrejection", { reason: new Error("db did not answer") });
  assert.deepEqual(b.beacons.map((x) => [x.body.kind, x.body.message]), [
    ["asset", "failed to load script /assets/index-1.js"],
    ["chunk", "Failed to fetch dynamically imported module: https://desk.example/assets/x.js"],
    ["rejection", "db did not answer"],
  ]);
});

test("at most twenty a minute from one browser, and at most three of the same error per page", () => {
  const b = browser();
  for (let i = 0; i < 10; i++) b.fire("unhandledrejection", { reason: new Error("same") });
  assert.equal(b.beacons.length, 3);
  for (let i = 0; i < 40; i++) b.fire("unhandledrejection", { reason: new Error(`n${i}`) });
  assert.equal(b.beacons.length, BROWSER_PER_MIN);
  const none = browser({ storage: false });
  for (let i = 0; i < 40; i++) none.fire("unhandledrejection", { reason: new Error(`n${i}`) });
  assert.equal(none.beacons.length, BROWSER_PER_MIN, "the limit holds without storage too");
});

test("server functions: a 500, a network failure and a call slower than 20 s are reported; the call itself is untouched", async () => {
  const b = browser();
  b.window.__pdHydrated = true;
  const answer = { status: 500 };
  b.setFetch(async () => answer);
  const got = await (b.window.fetch as (u: string) => Promise<unknown>)("https://desk.example/_serverFn/abc123?payload=x");
  assert.equal(got, answer, "the caller gets the same answer");
  b.setFetch(async () => { throw new TypeError("Failed to fetch"); });
  await assert.rejects((b.window.fetch as (u: string) => Promise<unknown>)("/_serverFn/def456"), /Failed to fetch/);
  b.setFetch(() => new Promise(() => {}));
  void (b.window.fetch as (u: string) => Promise<unknown>)("/_serverFn/slow789");
  b.runTimers(SLOW_CALL_MS);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(b.beacons.map((x) => [x.body.kind, x.body.message]), [
    ["serverfn-failed", "/_serverFn/abc123 answered HTTP 500"],
    ["serverfn-failed", "/_serverFn/def456 failed: Failed to fetch"],
    ["serverfn-slow", "/_serverFn/slow789 had not answered after 20 s"],
  ]);
  b.setFetch(async () => ({ status: 200 }));
  await (b.window.fetch as (u: string) => Promise<unknown>)("/api/health");
  assert.equal(b.beacons.length, 3, "other addresses are not watched");
});

test("a page whose React never started is reported; one that started is not", () => {
  const stuck = browser();
  stuck.runTimers(HYDRATION_WAIT_MS);
  assert.equal(stuck.beacons.length, 1);
  assert.equal(stuck.beacons[0].body.kind, "hydration");
  const fine = browser();
  fine.window.__pdHydrated = true;
  fine.runTimers(HYDRATION_WAIT_MS);
  assert.equal(fine.beacons.length, 0);
  const loading = browser({ readyState: "loading" });
  assert.equal(loading.timers.length, 0, "waits for the load event");
  loading.fire("load", {});
  assert.equal(loading.timers.length, 1);
});

test("the reporter is first in <head>, before the stale-build guard, and React marks the page started", () => {
  const root = readFileSync(new URL("../routes/__root.tsx", import.meta.url), "utf8");
  const head = root.slice(root.indexOf("<head>"), root.indexOf("</head>"));
  const a = head.indexOf("clientErrorHeadScript(");
  const b = head.indexOf("STALE_BUILD_HEAD_SCRIPT");
  assert.ok(a > 0 && a < b, "the reporter comes first");
  const watch = readFileSync(new URL("../components/client-watch.tsx", import.meta.url), "utf8");
  assert.match(watch, /__pdHydrated\s*=\s*true/);
  const boundary = readFileSync(new URL("./error-component.tsx", import.meta.url), "utf8");
  assert.match(boundary, /reportClientError\("boundary"/);
});
