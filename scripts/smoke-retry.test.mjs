// cicd4 (2026-12-20): the Live check's one retry for a page still loading, and the warm-up list (scripts/smoke-lib.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { needsRetry, withRetry, coldStartSummary, warmTargets, WARM_ROUTES, judgeLoad, summarize, markdown, forSite } from "./smoke-lib.mjs";

const clean = { target: "kalshi/opportunities", viewport: "wide", status: 200, navError: null, consoleErrors: [], pageErrors: [], failedRequests: [], refusedTried: [], loadingAfterLimit: [], text: "x".repeat(500), textLength: 500, firstContentMs: 1200, alerts: [], emptyStates: [], missingSections: [], ms: 6200, dataMs: 4100 };
const loading = { ...clean, loadingAfterLimit: ["Reading the stored list and the record…"], ms: 26_100, dataMs: 15_000 };
const allow = { active: [], expired: [], bad: [] };
const sum = (records) => summarize(records, { at: "2026-12-20T14:49:13.000Z", build: "abc", expected: null, buildMatched: null, allow, durationMs: 1, runUrl: null });

test("only a load still loading at the limit gets a retry, and only once", () => {
  assert.equal(needsRetry(loading), true);
  assert.equal(needsRetry(clean), false);
  assert.equal(needsRetry({ ...loading, navError: "timeout" }), false, "a page that did not load is judged as it is");
  assert.equal(needsRetry({ ...loading, consoleErrors: ["boom"], loadingAfterLimit: [] }), false, "an error is never retried");
  const merged = withRetry(loading, { ...loading, ms: 24_000 });
  assert.equal(needsRetry(merged), false, "a retried load is not retried again");
  assert.equal(needsRetry(withRetry(loading, clean)), false);
});

test("passes on its retry: not failing, listed as slow on first load (cold start) with both times", () => {
  const rec = withRetry(loading, clean);
  const j = judgeLoad(rec);
  assert.deepEqual(j.hard, []);
  const cold = j.soft.filter((f) => f.kind === "cold-start");
  assert.equal(cold.length, 1);
  assert.match(cold[0].text, /slow on first load \(cold start\)/);
  assert.match(cold[0].text, /26\.1 s/);
  assert.match(cold[0].text, /6\.2 s/);
  assert.match(cold[0].text, /Reading the stored list/);
  const s = sum([rec]);
  assert.equal(s.level, "amber", "a cold start is never hidden: the run is amber, not green");
  assert.equal(s.hard, 0);
  assert.deepEqual(s.coldStarts, [{ where: "kalshi/opportunities@wide", firstMs: 26_100, retryMs: 6200, retryDataMs: 4100, loading: "Reading the stored list and the record…" }]);
  assert.equal(s.softByKind["cold-start"], 1);
  assert.deepEqual(forSite(s).coldStarts, s.coldStarts, "the site's copy keeps the list");
  const md = markdown(s);
  assert.match(md, /## Slow on first load \(cold start\) \(1\)/);
  assert.match(md, /\| kalshi\/opportunities@wide \| 26\.1 s \| 6\.2 s \(data 4\.1 s\) \|/);
});

test("still loading on its retry: stays failing and says so", () => {
  const rec = withRetry(loading, { ...loading, ms: 24_000 });
  const j = judgeLoad(rec);
  assert.equal(j.hard.length, 1);
  assert.equal(j.hard[0].kind, "loading");
  assert.match(j.hard[0].text, /still loading after 15 s: Reading the stored list and the record… \(and again on its one retry, 24\.0 s\)/);
  assert.equal(j.soft.filter((f) => f.kind === "cold-start").length, 0);
  const s = sum([rec]);
  assert.equal(s.level, "red");
  assert.deepEqual(s.coldStarts, []);
  // A retry that did not load at all keeps the first load's failure too.
  const nav = judgeLoad(withRetry(loading, { ...clean, navError: "net::ERR_TIMED_OUT", loadingAfterLimit: [] }));
  assert.equal(nav.hard.filter((f) => f.kind === "loading").length, 1);
  assert.match(nav.hard[0].text, /ERR_TIMED_OUT/);
});

test("a retry that loads but breaks otherwise is judged by every rule", () => {
  const rec = withRetry(loading, { ...clean, consoleErrors: ["TypeError: x is undefined"] });
  const j = judgeLoad(rec);
  assert.deepEqual(j.hard.map((f) => f.kind), ["console"]);
  assert.equal(j.soft.filter((f) => f.kind === "cold-start").length, 1);
});

test("no retry given: the record is unchanged", () => {
  assert.equal(withRetry(loading, null), loading);
});

test("cold-start list is sorted and carries what the first try waited for", () => {
  const a = withRetry({ ...loading, target: "z/page" }, { ...clean, target: "z/page" });
  const b = withRetry({ ...loading, viewport: "phone", ms: 15_300 }, { ...clean, viewport: "phone" });
  assert.deepEqual(coldStartSummary([a, clean, b]).map((x) => x.where), ["kalshi/opportunities@phone", "z/page@wide"]);
});

test("warm-up: the fixed slow routes first, then the last run's slowest, no repeats, only real targets", () => {
  const targets = ["kalshi/opportunities", "futures/prices", "fx/prices", "today/now", "nfl/week", "screener/every", "props/week"].map((id) => ({ id, path: `/${id}` }));
  const previous = [
    { target: "futures/prices", dataMs: 41_000 },
    { target: "screener/every", dataMs: 18_000 },
    { target: "gone/page", dataMs: 90_000 },
    { target: "nfl/week", ms: 16_800 },
    { target: "today/now", dataMs: 3_000 },
    { target: "bad" },
  ];
  const w = warmTargets(targets, previous, { slowest: 2 });
  assert.deepEqual(w.map((t) => t.id), ["kalshi/opportunities", "futures/prices", "fx/prices", "props/week", "screener/every", "nfl/week"]);
  assert.deepEqual(warmTargets(targets, "not a list").map((t) => t.id), ["kalshi/opportunities", "futures/prices", "fx/prices", "props/week"]);
  assert.equal(warmTargets(targets, previous, { max: 2 }).length, 2);
  assert.ok(WARM_ROUTES.includes("kalshi/opportunities"), "the route of run 50638155996 is warmed");
});

test("the workflow warms before the check, and the runner retries", () => {
  const wf = readFileSync(new URL("../.github/workflows/live-check.yml", import.meta.url), "utf8");
  const warm = wf.indexOf("name: Warm the slow routes");
  const check = wf.indexOf("name: Load every page");
  assert.ok(warm > 0 && warm < check, "the warm-up step comes before the check");
  const step = wf.slice(warm, check);
  assert.match(step, /continue-on-error: true/, "a warm-up problem never fails the job");
  assert.match(step, /SMOKE_WARMUP: "1"/);
  assert.doesNotMatch(step, /CRON_SECRET/, "the warm-up posts nothing");
  const runner = readFileSync(new URL("./smoke.mjs", import.meta.url), "utf8");
  assert.match(runner, /needsRetry\(r\)/);
  assert.match(runner, /withRetry\(r, retry\)/);
});
