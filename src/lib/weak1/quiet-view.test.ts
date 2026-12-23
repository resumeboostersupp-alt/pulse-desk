// weak1 (W1): the quiet view opens no outside connection. Expected answer written first: ?quiet=1 makes the server
// enforce a site-only policy and the page's stream client null; nothing else changes for anyone else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { QUIET_CSP, QUIET_COOKIE, applyQuietView, quietAsked, quietDecision, quietFrom, quietOffHref } from "../quiet-view.ts";
import { SOCKET_HOSTS } from "../security-headers.ts";

const SITE = "https://desk.example/?tab=today";

test("?quiet=1 asks for it, ?quiet=0 ends it, nothing said leaves it to the cookie", () => {
  assert.equal(quietAsked("?quiet=1"), "on");
  assert.equal(quietAsked("tab=bets&quiet=1"), "on");
  assert.equal(quietAsked("?quiet=0"), "off");
  assert.equal(quietAsked("?tab=today"), null);
  assert.deepEqual(quietDecision(SITE, null), { quiet: false, setCookie: null });
  assert.equal(quietDecision(SITE, `a=b; ${QUIET_COOKIE}=1`).quiet, true);
  const on = quietDecision(`${SITE}&quiet=1`, null);
  assert.equal(on.quiet, true);
  assert.match(on.setCookie ?? "", /^pd_quiet=1; Path=\/; SameSite=Lax; Secure$/, "a session cookie: no Max-Age, no Expires");
  assert.doesNotMatch(on.setCookie ?? "", /Max-Age|Expires/i);
  const off = quietDecision(`${SITE}&quiet=0`, `${QUIET_COOKIE}=1`);
  assert.equal(off.quiet, false);
  assert.match(off.setCookie ?? "", /Max-Age=0/);
  assert.equal(quietDecision(`${SITE}&quiet=0`, null).setCookie, null, "no cookie to clear, nothing set");
});

test("the quiet policy allows the site itself only: no socket host, no grok.com, no outside image or font", () => {
  const directives = Object.fromEntries(QUIET_CSP.split(";").map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  for (const d of ["connect-src", "script-src", "img-src", "font-src", "default-src", "worker-src", "style-src"]) {
    assert.ok(directives[d], `${d} is set`);
    for (const v of directives[d]) assert.ok(["'self'", "'unsafe-inline'", "data:", "blob:"].includes(v), `${d} allows only the site: ${v}`);
  }
  assert.deepEqual(directives["frame-src"], ["'none'"]);
  assert.doesNotMatch(QUIET_CSP, /https?:|wss?:|grok|\*/);
  for (const h of SOCKET_HOSTS) assert.ok(!QUIET_CSP.includes(h.replace("wss://", "")), h);
});

test("a quiet answer gets the enforced policy appended (a route's own policy still applies), private and uncached", () => {
  const h = new Headers({ "content-security-policy": "frame-ancestors 'self'", "cache-control": "public, max-age=0", "cdn-cache-control": "max-age=60" });
  assert.equal(applyQuietView(`${SITE}&quiet=1`, null, h), true);
  assert.match(h.get("content-security-policy") ?? "", /frame-ancestors 'self', default-src 'self'.*connect-src 'self';/);
  assert.equal(h.get("cache-control"), "private, no-store");
  assert.equal(h.get("cdn-cache-control"), null);
  assert.match(h.get("set-cookie") ?? "", /pd_quiet=1/);
  // Applied twice (the middleware's two paths), the policy is not doubled.
  applyQuietView(`${SITE}&quiet=1`, null, h);
  assert.equal((h.get("content-security-policy") ?? "").split("connect-src").length, 2);
  // An ordinary answer is untouched.
  const plain = new Headers({ "cache-control": "public, max-age=0" });
  assert.equal(applyQuietView(SITE, "other=1", plain), false);
  assert.equal(plain.get("content-security-policy"), null);
  assert.equal(plain.get("cache-control"), "public, max-age=0");
  assert.equal(plain.get("set-cookie"), null);
});

test("the page half: the address wins, then the session store, then the cookie", () => {
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
  assert.equal(quietFrom("?tab=today", store, ""), false);
  assert.equal(quietFrom("?quiet=1", store, ""), true);
  assert.equal(quietFrom("?tab=bets", store, ""), true, "kept for the session after the address drops it");
  assert.equal(quietFrom("?quiet=0", store, ""), false);
  assert.equal(quietFrom("?tab=bets", store, ""), false);
  assert.equal(quietFrom("", null, `${QUIET_COOKIE}=1`), true, "a new tab of the same session: the cookie");
  const refusing = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); }, removeItem: () => { throw new Error("no"); } };
  assert.equal(quietFrom("?quiet=1", refusing, ""), true);
  assert.equal(quietOffHref("/", "?tab=bets&quiet=1"), "/?tab=bets&quiet=0");
});

test("the wiring: the middleware applies it on both paths, the stream client and analytics step aside, the note is drawn", () => {
  const mw = readFileSync(new URL("../../../server/middleware/family-gate.ts", import.meta.url), "utf8");
  assert.equal(mw.match(/applyQuietView\(/g)?.length, 2);
  const sc = readFileSync(new URL("../stream-client.ts", import.meta.url), "utf8");
  const fn = sc.slice(sc.indexOf("export function sharedStreamClient"));
  assert.ok(fn.indexOf("if (isQuietView()) return null;") > 0 && fn.indexOf("if (isQuietView()) return null;") < fn.indexOf("new StreamClient("), "quiet returns before any socket can be made");
  const root = readFileSync(new URL("../../routes/__root.tsx", import.meta.url), "utf8");
  assert.match(root, /<QuietNote \/>/);
  assert.match(root, /<SiteAnalytics \/>/);
  assert.doesNotMatch(root, /<Analytics/, "analytics only through SiteAnalytics, which skips the quiet view");
  const note = readFileSync(new URL("../../components/quiet-note.tsx", import.meta.url), "utf8");
  assert.match(note, /setOn\(!isQuietView\(\)\)/);
});
