import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTargets, textProblems, hostOf, isCancelled, parseAllowlist, allows, judgeLoad, applyAllowlist, summarize, forSite, markdown, buildMatches, MARKETS, VIEWPORTS } from "./smoke-lib.mjs";

const VIEWS = {
  nfl: { fallback: "week", views: [{ key: "week" }, { key: "games" }] },
  today: { fallback: "now", views: [{ key: "now" }, { key: "later" }] },
};
const viewsOf = (t) => VIEWS[t] ?? null;

test("targets: every page, every sub-tab, Everything, and one market per kind", () => {
  const t = buildTargets(["today", "nfl", "glossary"], viewsOf);
  const paths = t.map((x) => x.path);
  assert.deepEqual(paths.slice(0, 7), ["/", "/?v=later", "/?v=all", "/?tab=nfl", "/?tab=nfl&v=games", "/?tab=nfl&v=all", "/?tab=glossary"]);
  assert.equal(t.length, 7 + MARKETS.length);
  assert.ok(t.some((x) => x.path === "/?tab=markets&s=CL%3DF&k=futures"));
  assert.ok(t.some((x) => x.path === "/?tab=markets&s=%5EGSPC&k=equity"));
  assert.equal(new Set(t.map((x) => x.id)).size, t.length, "target ids are unique");
  assert.deepEqual(VIEWPORTS.map((v) => v.width), [1440, 375]);
});

test("text problems: NaN, undefined, Invalid Date, Infinity, [object Object]; not ordinary words", () => {
  assert.deepEqual(textProblems("Price NaN today").map((p) => p.id), ["NaN"]);
  assert.deepEqual(textProblems("up undefined%").map((p) => p.id), ["undefined"]);
  assert.deepEqual(textProblems("Opened Invalid Date").map((p) => p.id), ["Invalid Date"]);
  assert.deepEqual(textProblems("ratio -Infinity x").map((p) => p.id), ["Infinity"]);
  assert.deepEqual(textProblems("value [object Object]").map((p) => p.id), ["[object Object]"]);
  assert.deepEqual(textProblems("Nanny stocks, undefinedness, InfinityWard, nan-tagged, null hypothesis"), []);
  assert.ok(textProblems("x".repeat(100) + " NaN " + "y".repeat(100))[0].sample.length < 100);
});

test("hosts and cancelled requests", () => {
  assert.equal(hostOf("https://API.Example.com/x"), "api.example.com");
  assert.equal(hostOf("not a url"), "");
  assert.ok(isCancelled("net::ERR_ABORTED"));
  assert.ok(!isCancelled("net::ERR_CONNECTION_REFUSED"));
});

test("allowlist: reason and expiry required; expired entries excuse nothing", () => {
  const raw = {
    items: [
      { kind: "request", where: "nfl/", contains: "nflverse", reason: "nflverse release asset 404s on Sundays", expires: "2026-12-31" },
      { kind: "console", reason: "old", expires: "2026-01-01" },
      { kind: "console", reason: "an old console warning", expires: "2026-01-01" },
      { kind: "text", reason: "", expires: "2026-12-31" },
      { kind: "text", reason: "a reason long enough", expires: "soon" },
    ],
  };
  const a = parseAllowlist(raw, "2026-12-13");
  assert.equal(a.active.length, 1);
  assert.equal(a.expired.length, 1);
  assert.equal(a.bad.length, 3);
  const f = { where: "nfl/week@wide", kind: "request", text: "HTTP 404 https://github.com/nflverse/x" };
  assert.ok(allows(a.active[0], f));
  assert.ok(!allows(a.active[0], { ...f, where: "kalshi/x@wide" }));
  assert.ok(!allows(a.active[0], { ...f, kind: "console" }));
  assert.ok(!allows(a.active[0], { ...f, text: "HTTP 404 elsewhere" }));
  assert.deepEqual(parseAllowlist([], "2026-12-13"), { active: [], expired: [], bad: [] });
});

const clean = { target: "nfl/week", viewport: "wide", status: 200, consoleErrors: [], pageErrors: [], failedRequests: [], refusedTried: [], loadingAfterLimit: [], text: "x".repeat(500), textLength: 500, firstContentMs: 1200, alerts: [], emptyStates: [], missingSections: [] };

test("judge: a clean load has no findings", () => {
  assert.deepEqual(judgeLoad(clean), { hard: [], soft: [] });
});

test("judge: each hard kind and each soft kind", () => {
  const j = judgeLoad({ ...clean, status: 500, errorBoundary: "boom", pageErrors: ["TypeError: x"], consoleErrors: ["bad"], failedRequests: [{ url: "https://a/b", status: 404 }, { url: "https://c/d", error: "net::ERR_FAILED" }], refusedTried: ["https://reddit.com/x"], alerts: ["This could not be read"], loadingAfterLimit: ["Loading…"], text: "NaN", textLength: 3, emptyStates: ["No games today"], missingSections: ["Standings"], firstContentMs: 12_000 });
  assert.deepEqual(j.hard.map((f) => f.kind).sort(), ["alert", "blank", "console", "error-boundary", "loading", "page-error", "refused-host", "request", "request", "status", "text"].sort());
  assert.deepEqual(j.soft.map((f) => f.kind).sort(), ["empty", "missing-section", "slow"]);
  assert.ok(j.hard.every((f) => f.where === "nfl/week@wide"));
  const nav = judgeLoad({ ...clean, navError: "Timeout 45000ms exceeded", status: null, textLength: null, firstContentMs: null });
  assert.deepEqual(nav.hard.map((f) => f.kind), ["load"]);
  assert.deepEqual(nav.soft, []);
});

test("summary: red on a failing hard finding, amber on soft or expired entries, green otherwise; allowlist excuses", () => {
  const none = { active: [], expired: [], bad: [] };
  const opts = (allow) => ({ at: "2026-12-13T12:00:00.000Z", build: "abcdef1234", expected: "abcdef1", buildMatched: true, allow, durationMs: 1000, runUrl: null });
  assert.equal(summarize([clean, { ...clean, viewport: "phone" }], opts(none)).level, "green");
  assert.equal(summarize([{ ...clean, emptyStates: ["x"] }], opts(none)).level, "amber");
  assert.equal(summarize([clean], opts({ active: [], expired: [{}], bad: [] })).level, "amber");
  const bad = { ...clean, consoleErrors: ["flaky widget"] };
  const red = summarize([bad], opts(none));
  assert.equal(red.level, "red");
  assert.equal(red.hard, 1);
  assert.deepEqual(red.hardByKind, { console: 1 });
  assert.equal(red.failures[0].where, "nfl/week@wide");
  const excused = summarize([bad], opts({ active: [{ kind: "console", contains: "flaky", reason: "known flaky widget", expires: "2026-12-31" }], expired: [], bad: [] }));
  assert.equal(excused.level, "green");
  assert.equal(excused.allowed, 1);
  assert.equal(excused.pages, 1);
  const site = forSite(red);
  assert.ok(!("_all" in site));
  assert.ok(JSON.stringify(site).length < 64_000);
  const md = markdown(red);
  assert.match(md, /^# Live check: RED/);
  assert.match(md, /\| nfl\/week@wide \| console \| flaky widget \|/);
  assert.match(markdown(excused), /Excused by the allowlist \(1\)[\s\S]*known flaky widget \(until 2026-12-31\)/);
});

test("summary: at most 25 failures are kept for the site", () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ ...clean, target: `p${i}`, consoleErrors: ["e"] }));
  const s = summarize(many, { at: "2026-12-13T12:00:00.000Z", allow: { active: [], expired: [], bad: [] } });
  assert.equal(s.hard, 40);
  assert.equal(s.failures.length, 25);
  assert.equal(s._all.failing.length, 40);
});

test("build match: full or short commit ids, nothing expected is a match", () => {
  assert.ok(buildMatches("f307ff8abcdef", "f307ff8"));
  assert.ok(buildMatches("f307ff8", "f307ff8abcdef"));
  assert.ok(!buildMatches("dev", "f307ff8"));
  assert.ok(!buildMatches(null, "f307ff8"));
  assert.ok(buildMatches(null, null));
});

test("an outside 429 is noted (soft) and outside requests and held streams are tallied", () => {
  const j = judgeLoad({ ...clean, outside429: ["https://api.example.com/x"] });
  assert.deepEqual(j.hard, []);
  assert.deepEqual(j.soft.map((f) => f.kind), ["outside-429"]);
  const s = summarize([{ ...clean, outsideHosts: { "a.example": 2 }, socketsHeld: ["ws.kraken.com"] }, { ...clean, viewport: "phone", outsideHosts: { "a.example": 1, "b.example": 1 }, socketsHeld: ["ws.kraken.com"] }], { at: "2026-12-13T12:00:00.000Z", allow: { active: [], expired: [], bad: [] } });
  assert.deepEqual(s.outsideRequests, { "a.example": 3, "b.example": 1 });
  assert.deepEqual(s.socketsHeld, { "ws.kraken.com": 2 });
  assert.match(markdown(s), /Outside streams held in the browser, never opened \(loads that asked\): ws\.kraken\.com 2\./);
});
