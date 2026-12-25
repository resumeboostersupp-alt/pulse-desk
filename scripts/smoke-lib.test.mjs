import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeClicks, linkProblems, isMissingCell, completenessOf, completenessFindings, completenessSummary, buildTargets, textProblems, hostOf, isCancelled, parseAllowlist, allows, judgeLoad, applyAllowlist, summarize, forSite, markdown, buildMatches, MARKETS, VIEWPORTS } from "./smoke-lib.mjs";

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
  // weak2: company names that start with the word (the live check's four red runs of 2026-12-22/23, exploder/drivers)
  assert.deepEqual(textProblems("▸ INR Infinity Natural Resources Inc. $11.22 +0.5%"), []);
  assert.deepEqual(textProblems("Infinity Pharmaceuticals, Infinity Q Capital"), []);
  // tabs36: the word in quotation marks (the changelog's own line about this rule, live check 51338110528) is spared.
  assert.deepEqual(textProblems('a company whose name starts with "Infinity" (it used to read Infinity Natural Resources'), []);
  assert.deepEqual(textProblems("the word “Infinity” and 'Infinity' and ‘Infinity’"), []);
  for (const leak of ["up Infinity% today", "$Infinity", "ratio Infinity x", "gain Infinity", "Infinity days left", "(Infinity)"]) assert.deepEqual(textProblems(leak).map((p) => p.id), ["Infinity"], leak);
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
  assert.deepEqual(j.soft.map((f) => f.kind).sort(), ["budget", "empty", "missing-section", "slow"], "a 12 s first content is also over the performance budget (nextlevel)");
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

test("completeness: dashes, blanks, n/a and not yet are missing; real values and zero are not", () => {
  for (const t of ["", " ", "—", "–", "-", "n/a", "N/A", "not yet", "none", "?", "—%"]) assert.ok(isMissingCell(t), JSON.stringify(t));
  for (const t of ["0", "0.0%", "$1.20", "−2.1%", "No", "AAPL", "1d"]) assert.ok(!isMissingCell(t), t);
});

test("completeness: per column counts; header-less layout columns skipped; slots counted", () => {
  const rec = {
    viewport: "wide",
    tables: [{ section: "Deals", headers: ["Ticker", "Size", ""], rows: [["A", "—", ""], ["B", "$2M", ""], ["C", "—", ""], ["D", "—", ""], ["E", "—", ""], ["F", "—", ""]] }],
    slots: [{ section: "Top", label: "Yield", value: "—" }, { section: "Top", label: "Yield", value: "3.1%" }],
  };
  const c = completenessOf(rec);
  assert.equal(c.cells, 14);
  assert.equal(c.empty, 6);
  assert.deepEqual(c.columns.map((x) => [x.column, x.rows, x.empty]), [["Ticker", 6, 0], ["Size", 6, 5], ["Yield", 2, 1]]);
  assert.deepEqual(completenessFindings(rec), []);
  const all = { viewport: "wide", tables: [{ section: "S", headers: ["Ticker", "Score"], rows: Array.from({ length: 12 }, (_, i) => [`T${i}`, "—"]) }] };
  const f = completenessFindings(all);
  assert.equal(f.length, 2);
  assert.match(f[0], /^50% of 24 cells show no value/);
  assert.match(f[1], /column "Score" in "S" shows no value in any of 12 rows/);
  assert.deepEqual(completenessFindings({ ...all, viewport: "phone" }), [], "phone loads are not judged twice");
  const j = judgeLoad({ target: "x", viewport: "wide", status: 200, textLength: 500, firstContentMs: 100, ...all });
  assert.equal(j.soft.filter((s) => s.kind === "incomplete").length, 2);
  assert.equal(j.hard.length, 0, "never fails the run");
});

test("completeness summary: wide loads only, worst pages with last run's share", () => {
  const rows = (n, e) => Array.from({ length: n }, (_, i) => [`T${i}`, i < e ? "—" : "1"]);
  const recs = [
    { target: "a", viewport: "wide", tables: [{ headers: ["T", "V"], rows: rows(20, 10) }] },
    { target: "a", viewport: "phone", tables: [{ headers: ["T", "V"], rows: rows(20, 20) }] },
    { target: "b", viewport: "wide", tables: [{ headers: ["T", "V"], rows: rows(20, 0) }] },
  ];
  const s = completenessSummary(recs, { share: 0.5, pages: { a: { share: 0.4 } } });
  assert.equal(s.cells, 80);
  assert.equal(s.empty, 10);
  assert.equal(s.share, 0.125);
  assert.equal(s.before, 0.5);
  assert.deepEqual(s.worst[0], { target: "a", cells: 40, empty: 10, share: 0.25, before: 0.4 });
  const sum = summarize(recs.map((r) => ({ ...r, status: 200, textLength: 500, firstContentMs: 1 })), { at: "2026-12-14T00:00:00Z", allow: parseAllowlist([], "2026-12-14"), previous: null });
  assert.equal(sum.completeness.share, 0.125);
  assert.equal(forSite(sum).completeness.pages, undefined, "the per-page map stays out of what is posted");
  assert.match(markdown(sum), /## Completeness[\s\S]*\| a \| 40 \| 10 \| 25\.0% \|/);
});

test("click-through: a control that did nothing and an error while pressing are hard findings", () => {
  const clicks = { steps: [{ control: "sub-tab", label: "Picks", ok: true }, { control: "sort", label: "Score", ok: false, why: 'its order mark stayed "none"' }], errors: [{ during: 'the sub-tab "Picks"', text: "TypeError: x is null" }] };
  assert.deepEqual(judgeClicks(clicks), ['sort "Score": its order mark stayed "none"', 'an error while pressing the sub-tab "Picks": TypeError: x is null']);
  assert.deepEqual(judgeClicks(undefined), []);
  const j = judgeLoad({ target: "x", viewport: "wide", status: 200, textLength: 500, firstContentMs: 1, clicks, deadLinks: [{ href: "/?tab=nope", text: "Nope", why: 'no page called "nope"' }] });
  assert.deepEqual(j.hard.map((h) => h.kind), ["control", "control", "dead-link"]);
});

test("dead links: unknown page, missing sub-tab, missing anchor on the same page; outside and /s/ links skipped", () => {
  const site = "https://example.test";
  const viewsOf = (t) => (t === "nfl" ? { fallback: "week", views: [{ key: "week", anchors: ["picks-*", "board"] }, { key: "games" }] } : null);
  const resolveTab = (raw) => (raw == null ? { kind: "none" } : ["nfl", "glossary", "today"].includes(raw) ? { kind: "page", tab: raw } : raw === "football" ? { kind: "page", tab: "nfl", aliased: true } : { kind: "unknown", asked: raw });
  const links = [
    { href: `${site}/?tab=nfl&v=games`, text: "Games" },
    { href: `${site}/?tab=nfl&v=all`, text: "All" },
    { href: `${site}/?tab=football`, text: "Alias" },
    { href: `${site}/?tab=nope`, text: "Nope" },
    { href: `${site}/?tab=nfl&v=props`, text: "Props" },
    { href: `${site}/?tab=glossary&v=x`, text: "Gloss" },
    { href: `${site}/?tab=nfl#here`, text: "Here" },
    { href: `${site}/?tab=nfl#gone`, text: "Gone" },
    { href: `${site}/?tab=nfl#picks-week-15`, text: "Declared by prefix" },
    { href: `${site}/?tab=nfl#board`, text: "Declared" },
    { href: `${site}/?tab=glossary#elsewhere`, text: "Other page anchor" },
    { href: `${site}/s/AAPL`, text: "AAPL" },
    { href: "https://www.sec.gov/x", text: "SEC" },
    { href: `${site}/?tab=nope`, text: "Nope again" },
  ];
  const dead = linkProblems(links, { site, here: `${site}/?tab=nfl`, ids: ["here"], resolveTab, viewsOf });
  assert.deepEqual(dead.map((d) => d.text), ["Nope", "Props", "Gloss", "Gone"]);
  assert.match(dead[1].why, /no sub-tab "props"/);
});

test("completeness: flags/warnings columns and unlabelled (unseen) slots are not counted", () => {
  const c = completenessOf({ tables: [{ headers: ["Ticker", "Flags"], rows: [["A", ""], ["B", ""]] }], slots: [{ label: "", value: "" }, { label: "Yield", value: "2%" }] });
  assert.deepEqual(c.columns.map((x) => x.column), ["Ticker", "Yield"]);
  assert.equal(c.empty, 0);
});

test("layoutFindings: sideways scroll, text past the edge and text over text; nothing for a clean page", async () => {
  const { layoutFindings } = await import("./smoke-lib.mjs");
  assert.deepEqual(layoutFindings(null), []);
  assert.deepEqual(layoutFindings({ width: 375, scrollWidth: 377, overflow: [], overlaps: [] }), []);
  const f = layoutFindings({ width: 375, scrollWidth: 420, overflow: [{ text: "Long label", right: 420 }], overlaps: [{ a: "Price", b: "Day", share: 0.6 }] });
  assert.equal(f.length, 2);
  assert.match(f[0], /scrolls sideways by 45 px at 375 px wide: "Long label"/);
  assert.match(f[1], /"Price" and "Day" are drawn over each other \(60% of the smaller\)/);
  assert.match(layoutFindings({ width: 375, scrollWidth: 375, overflow: [{ text: "x", right: 380 }], overlaps: [] })[0], /past the right edge/);
});

// clientwatch (12-14): the service-worker variant and the "never started" finding.
test("the service-worker variant loads the four key pages, signed in under its own ids", async () => {
  const { swTargets } = await import("./smoke-lib.mjs");
  assert.deepEqual(swTargets().map((t) => t.path), ["/", "/?tab=futures", "/?tab=bets", "/?tab=markets&s=AAPL&k=equity"]);
  assert.ok(swTargets(true).every((t) => t.id.startsWith("sw-in:")));
});

test("a page that drew but never started, or showed the stale bar, fails; an older build without the mark does not", async () => {
  const { judgeLoad } = await import("./smoke-lib.mjs");
  const base = { target: "sw:today", viewport: "wide", status: 200, textLength: 5000, text: "fine", firstContentMs: 900 };
  const kinds = (rec) => judgeLoad(rec).hard.map((f) => f.kind);
  assert.deepEqual(kinds({ ...base, started: false }), ["not-started"]);
  assert.deepEqual(kinds({ ...base, started: true, staleBar: true, swControlled: true }), ["stale-bar"]);
  assert.match(judgeLoad({ ...base, staleBar: true, swControlled: true }).hard[0].text, /under the service worker/);
  assert.deepEqual(kinds({ ...base, started: undefined }), []);
  assert.deepEqual(kinds({ ...base, started: true }), []);
});

import { shotFile } from "./smoke-lib.mjs";

test("ux2: the live check photographs Today, a stock page and Bets on their default views, nothing else", () => {
  assert.equal(shotFile({ id: "today/now", tab: "today", view: "now" }, "phone", "now"), "today-now@phone.png");
  assert.equal(shotFile({ id: "today/all", tab: "today", view: "all" }, "wide", "now"), null);
  assert.equal(shotFile({ id: "markets:stock", tab: "markets", view: null }, "wide", undefined), "markets-stock@wide.png");
  assert.equal(shotFile({ id: "markets:coin", tab: "markets", view: null }, "wide", undefined), null);
  assert.equal(shotFile({ id: "bets/opportunities", tab: "bets", view: "opportunities" }, "wide", "opportunities"), "bets-opportunities@wide.png");
  assert.equal(shotFile({ id: "nfl", tab: "nfl", view: null }, "wide", undefined), null);
});

import { tapSummary } from "./smoke-lib.mjs";

test("ux2: tap targets are summed over phone loads only, worst first, and printed in the report", () => {
  const recs = [
    { target: "today/now", viewport: "phone", layout: { taps: { total: 40, small: 10, examples: [{ text: "Star", w: 24, h: 24 }] } } },
    { target: "bets/opportunities", viewport: "phone", layout: { taps: { total: 60, small: 30, examples: [] } } },
    { target: "today/now", viewport: "wide", layout: { taps: { total: 99, small: 99, examples: [] } } },
    { target: "nfl", viewport: "phone", layout: { taps: { total: 5, small: 0, examples: [] } } },
    { target: "old", viewport: "phone", layout: { width: 375 } },
  ];
  const t = tapSummary(recs);
  assert.deepEqual([t.total, t.small, t.share], [105, 40, 0.381]);
  assert.deepEqual(t.worst.map((w) => w.where), ["bets/opportunities@phone", "today/now@phone"]);
  assert.deepEqual(tapSummary([]), { total: 0, small: 0, share: 0, worst: [], unnamed: 0, unnamedWorst: [] });
  const u = tapSummary([{ target: "a", viewport: "phone", layout: { taps: { total: 3, small: 0, unnamed: 2, unnamedExamples: ["<button></button>"] } } }, { target: "b", viewport: "phone", layout: { taps: { total: 3, small: 0, unnamed: 0 } } }]);
  assert.equal(u.unnamed, 2);
  assert.deepEqual(u.unnamedWorst, [{ where: "a@phone", unnamed: 2, examples: ["<button></button>"] }]);
});

import { shiftSummary } from "./smoke-lib.mjs";

test("ux2: layout shift is summarised over the loads that measured it, worst first", () => {
  const s = shiftSummary([
    { target: "a", viewport: "wide", shift: 0 },
    { target: "b", viewport: "phone", shift: 0.25 },
    { target: "c", viewport: "wide", shift: 0.05 },
    { target: "d", viewport: "wide", shift: null },
  ]);
  assert.deepEqual([s.loads, s.median, s.p95, s.over], [3, 0.05, 0.25, 1]);
  assert.deepEqual(s.worst.map((w) => w.where), ["b@phone", "c@wide"]);
  assert.deepEqual(shiftSummary([]), { loads: 0, median: null, p95: null, over: 0, worst: [] });
});

test("ux2 C: a shift's row keeps what moved and what is drawn just above it, three of each", () => {
  const above = [1, 2, 3, 4].map((v) => ({ what: `dy ${v}`, v }));
  const s = shiftSummary([{ target: "m", viewport: "phone", shift: 0.5, shiftBy: [{ what: "div", v: 0.5 }], shiftAbove: above }]);
  assert.deepEqual(s.worst[0].by, [{ what: "div", v: 0.5 }]);
  assert.deepEqual(s.worst[0].above, above.slice(0, 3));
  assert.equal("above" in shiftSummary([{ target: "n", viewport: "wide", shift: 0.2 }]).worst[0], false);
});

test("judge: a break of the report-only security policy is listed to look at, never failed (enterprise1)", () => {
  const j = judgeLoad({ ...clean, cspReports: ["[Report Only] Refused to connect to 'wss://x.example' because it violates connect-src"] });
  assert.deepEqual(j.hard, []);
  assert.deepEqual(j.soft.map((f) => f.kind), ["csp-report"]);
});

test("tabs10: a slow settle names the data requests it waited for, last first; Today's last request is counted", async () => {
  const { waitedFor, waitSummary } = await import("./smoke-lib.mjs");
  const rec = { target: "today/now", viewport: "phone", dataMs: 4700, siteReqs: [{ path: "fn:aaa", start: 100, end: 900 }, { path: "fn:bbb", start: 120, end: 4600 }, { path: "/api/x", start: 200, end: 2100 }, { path: "fn:late", start: 6000, end: 7000 }] };
  assert.deepEqual(waitedFor(rec).map((q) => q.path), ["fn:bbb", "/api/x", "fn:aaa"], "a request that ended after the settle is not what it waited for");
  assert.deepEqual(waitedFor({ dataMs: 100 }), []);
  const s = waitSummary([rec, { ...rec, viewport: "wide" }, { target: "kalshi/markets", viewport: "phone", dataMs: 7600, siteReqs: [{ path: "fn:k", start: 0, end: 7500 }] }, { target: "crypto/prices", viewport: "wide", dataMs: 2000, siteReqs: [{ path: "fn:c", start: 0, end: 1900 }] }]);
  assert.deepEqual(s.today.map((r) => r.where), ["today/now@phone", "today/now@wide"]);
  assert.deepEqual(s.slow.map((r) => r.where), ["kalshi/markets@phone"], "loads inside the data budget are left out");
  assert.deepEqual(s.lastOnToday, { "fn:bbb": 2 });
  const md = markdown({ ...summarize([{ ...clean, ...rec }], { at: "2026-12-20T00:00:00.000Z", build: "abc", expected: null, buildMatched: null, allow: { active: [], expired: [], bad: [] }, durationMs: 1, runUrl: null }), waits: s });
  assert.match(md, /## What the data settle waited for/);
  assert.match(md, /\| today\/now@phone \| 4\.7 s \| fn:bbb 0\.1 s→4\.6 s; \/api\/x 0\.2 s→2\.1 s; fn:aaa 0\.1 s→0\.9 s \|/);
});

test("tabs12: the report names each server function by its production id, and says what the page itself waited for", async () => {
  const { serverFnNames, waitSummary } = await import("./smoke-lib.mjs");
  const { createHash } = await import("node:crypto");
  const hash = (x) => createHash("sha256").update(x).digest("hex");
  const names = serverFnNames([{ path: "src/lib/reach.functions.ts", text: "export const syncWatch = createServerFn({ method: 'POST' })\nconst syncWatch2 = createServerFn()" }], hash);
  // The id the live check of f9861f49 saw for reach.functions.ts syncWatch.
  assert.equal(names.ee44e170d74c, "reach syncWatch");
  assert.equal(Object.keys(names).length, 2);
  const rec = { target: "today/now", viewport: "wide", dataMs: 4300, siteReqs: [{ path: "fn:ee44e170d74c", start: 3600, end: 3700 }], settleBy: { loading: { text: "Loading…", t: 3200 }, grew: { by: 120, t: 3800 } } };
  const s = waitSummary([rec], names);
  // weak8: syncWatch is a 3 s timer that draws nothing; it is shown apart and is never Today's last request.
  assert.deepEqual(s.today[0].waited, []);
  assert.equal(s.today[0].background[0].name, "reach syncWatch");
  assert.deepEqual(s.lastOnToday, {});
  const md = markdown({ ...summarize([{ ...clean, ...rec }], { at: "2026-12-20T00:00:00.000Z", build: "abc", expected: null, buildMatched: null, allow: { active: [], expired: [], bad: [] }, durationMs: 1, runUrl: null, fnNames: names }) });
  assert.match(md, /background, draws nothing: fn:ee44e170d74c \(reach syncWatch\) 3\.6 s→3\.7 s \| "Loading…" until 3\.2 s; grew 120 at 3\.8 s \|/);
  // tabs14: the words that went and came at the last growth.
  const rec2 = { ...rec, settleBy: { loading: null, grew: { by: -27, t: 10400, diff: { removed: ["Live: 3 coins traded in the last minute"], added: ["Live: connected"] } } } };
  const md2 = markdown({ ...summarize([{ ...clean, ...rec2 }], { at: "2026-12-20T00:00:00.000Z", build: "abc", expected: null, buildMatched: null, allow: { active: [], expired: [], bad: [] }, durationMs: 1, runUrl: null, fnNames: names }) });
  assert.match(md2, /grew -27 at 10\.4 s \(− "Live: 3 coins traded in the last minute", \+ "Live: connected"\) \|/);
});

test("weak8: a background timer call (reach syncWatch) is not what a slow settle waited for; the real last requests are named", async () => {
  const { serverFnNames, waitSummary, BACKGROUND_FNS } = await import("./smoke-lib.mjs");
  const { createHash } = await import("node:crypto");
  const hash = (x) => createHash("sha256").update(x).digest("hex");
  const names = serverFnNames([{ path: "src/lib/reach.functions.ts", text: "export const syncWatch = createServerFn({ method: 'POST' })" }], hash);
  assert.ok(BACKGROUND_FNS.has("reach syncWatch"));
  // The shape of live check 51689189383's options/sentiment@wide: the gauges 1.0 s to 9.3 s, syncWatch 3.7 s, props 1.5 s.
  const rec = { target: "options/sentiment", viewport: "wide", dataMs: 9900, siteReqs: [{ path: "fn:gauges", start: 1000, end: 9300 }, { path: "fn:ee44e170d74c", start: 3700, end: 3740 }, { path: "fn:props", start: 1400, end: 1500 }, { path: "fn:scan", start: 1200, end: 1300 }] };
  const s = waitSummary([rec, { ...rec, target: "today/now" }], names);
  assert.deepEqual(s.slow[0].waited.map((q) => q.path), ["fn:gauges", "fn:props", "fn:scan"], "three real requests, the timer call left out");
  assert.deepEqual(s.slow[0].background.map((q) => q.path), ["fn:ee44e170d74c"]);
  const t = { ...rec, target: "today/now", siteReqs: [{ path: "fn:real", start: 100, end: 2000 }, { path: "fn:ee44e170d74c", start: 3600, end: 3700 }], dataMs: 4200 };
  assert.deepEqual(waitSummary([t], names).lastOnToday, { "fn:real": 1 }, "Today's last request is the real one");
});

test("tabs12: a shift's row says what changed size, three at most", () => {
  const resized = [1, 2, 3, 4].map((i) => ({ what: `div.x${i}`, from: 400, to: 286, t: 1700 + i }));
  const s = shiftSummary([{ target: "markets:currency", viewport: "phone", shift: 0.75, resized }]);
  assert.deepEqual(s.worst[0].resized, resized.slice(0, 3));
  const md = markdown({ ...summarize([{ ...clean, target: "markets:currency", viewport: "phone", shift: 0.75, resized }], { at: "2026-12-20T00:00:00.000Z", build: "abc", expected: null, buildMatched: null, allow: { active: [], expired: [], bad: [] }, durationMs: 1, runUrl: null }) });
  assert.match(md, /\| What changed size \|/);
  assert.match(md, /h 400→286 div\.x1 @1701ms/);
});

import { movedFinding } from "./smoke-lib.mjs";
test("tabs14: a moved sub-tab's old address is loaded and must land on the new page", () => {
  const t = buildTargets([], () => null, [], [{ from: "record", key: "edge", anchors: ["pm-edge"], to: "report", toKey: "edge" }]);
  assert.deepEqual(t, [{ id: "moved:record/edge", tab: "report", view: "edge", path: "/?tab=record&v=edge", expect: { tab: "report", v: "edge" } }]);
  const base = { target: "moved:record/edge", viewport: "wide", path: "/?tab=record&v=edge", expect: { tab: "report", v: "edge" } };
  assert.equal(movedFinding({ ...base, landed: { tab: "report", v: "edge" } }), null);
  assert.match(movedFinding({ ...base, landed: { tab: "record", v: "edge" } }), /should open \?tab=report&v=edge but the page stayed at \?tab=record&v=edge/);
  assert.equal(movedFinding({ target: "today/now" }), null, "an ordinary load is not judged");
  assert.ok(judgeLoad({ ...base, status: 200, textLength: 500, landed: { tab: "record", v: "edge" } }).soft.some((f) => f.kind === "moved"));
});

test("tabs14: a shrink past the three largest changes still reaches the shift's row", () => {
  const resized = [
    ...[1, 2, 3, 4, 5].map((i) => ({ what: `div.g${i}`, from: 400, to: 1600, t: 3374 })),
    { what: "div.holder", from: 400, to: 286, t: 3374, shrank: true },
  ];
  const s = shiftSummary([{ target: "markets:coin", viewport: "phone", shift: 0.9, resized }]);
  assert.deepEqual(s.worst[0].resized.map((x) => x.what), ["div.g1", "div.g2", "div.g3", "div.holder"]);
});

import { datedHeading, wantedSections, missingAfterHeld } from "./smoke-lib.mjs";
import { readFileSync } from "node:fs";

test("tabs33: a heading that was one week's data in the site map is not wanted; the rest are", () => {
  for (const t of ["MIN at NE", "NO at CARdivision game", "HOU at WSH", "Chicago Midway, daily high", "New York Central Park, daily low"]) assert.equal(datedHeading(t), true, t);
  for (const t of ["Track record", "Where things stand", "Cold-air patterns and snow cover", "The blend against the normal", "Kalshi and Polymarket: biggest day moves", "Is the market wrong?"]) assert.equal(datedHeading(t), false, t);
  const list = [{ text: "How to read this page", level: 0 }, { text: "Track record", level: 2 }, { text: "MIN at NE", level: 2 }, { text: "A sub-heading", level: 3 }];
  assert.deepEqual(wantedSections(list), ["Track record"]);
  assert.deepEqual(wantedSections(undefined), []);
});

test("tabs33: a section found once the held parts are open is not missing; one still absent is", () => {
  assert.deepEqual(missingAfterHeld(["Squeeze watch", "Coin drivers", "Track record"], ["Squeeze watch", "  Coin   drivers "]), ["Track record"]);
  assert.deepEqual(missingAfterHeld(["A"], null), ["A"]);
});

test("tabs33: what an opened held part logs is a soft finding of its own; the measured load is judged as before", () => {
  const base = { target: "x/all", viewport: "wide", status: 200, consoleErrors: [], pageErrors: [], failedRequests: [], refusedTried: [], loadingAfterLimit: [], text: "x".repeat(500), textLength: 500, firstContentMs: 900, alerts: [], emptyStates: [] };
  const j = judgeLoad({ ...base, missingSections: ["Track record"], heldNoise: ["HTTP 500 https://example.test/_serverFn/x"] });
  assert.equal(j.hard.length, 0);
  assert.deepEqual(j.soft.map((f) => f.kind).sort(), ["held-part", "missing-section"]);
  // The live check opens the held parts last, after every measure, and keeps their errors apart.
  const smoke = readFileSync(new URL("./smoke.mjs", import.meta.url), "utf8");
  const at = smoke.indexOf("rec.heldOpened = held");
  assert.ok(at > smoke.indexOf("await clickThrough(page, rec, target)"), "after the click-through");
  assert.ok(at > smoke.indexOf("rec.layout = await page.evaluate(LAYOUT)"), "after the layout and shift measures");
  assert.match(smoke, /const want = wantedSections\(SITE_MAP\[target\.tab\]\);/);
  assert.match(smoke, /const lists = \["consoleErrors", "pageErrors", "failedRequests"\];/);
});
