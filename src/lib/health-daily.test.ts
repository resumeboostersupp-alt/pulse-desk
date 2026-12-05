// The daily health check's judgement, from facts written out here. Pure.
//
//   node --experimental-strip-types --test src/lib/health-daily.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendLog, judgeDaily, p95, poisonIn, redSince, type DailyFacts, type DailyHealth } from "./health-daily.ts";
import { TICK_MS } from "./function-limits.ts";

const NOW = Date.parse("2026-12-05T13:40:00Z"); // a Saturday; the last session is Friday 2026-12-04
const minsAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

function healthy(): DailyFacts {
  return {
    now: NOW,
    collector: {
      lastFinishedAgeMin: 12,
      runs: Array.from({ length: 90 }, (_, i) => ({ at: minsAgo(12 + i * 15), ms: 40_000 + i * 100, ok: true, note: "via pinger · prices 12 · scan done today · crowd graded 3" })),
      started: 90,
      tickMs: TICK_MS,
    },
    stores: { screenDay: "2026-12-04", screenCount: 2410, universe: 2488, cryptoAgeMin: 14, stockLastDay: "2026-12-04", entriesForSession: 1830, playsAsOf: "2026-11", lastFullMonth: "2026-11", hoursIntoMonth: 109, spikesDay: "2026-12-04", challengeDay: "2026-12-04" },
    forward: [
      { kind: "crowd", newestAgeHours: 2, overdue: 4, voided7: 3, graded7: 400 },
      { kind: "entry", newestAgeHours: 16, overdue: 0, voided7: 0, graded7: 900 },
      { kind: "nfl-top", newestAgeHours: 30, overdue: 0, voided7: 0, graded7: 10 },
      { kind: "newkind", newestAgeHours: 900, overdue: 0, voided7: 0, graded7: 0 },
    ],
    sources: { watch: { at: minsAgo(20), ok: true, counts: { total: 108, ok: 80, pausedReader: 0, trouble: 2, needsKey: 13, notProbed: 13 }, alarms: [], watch: [], lifted: [] }, watchAgeHours: 0.3, pauses: [], keysSet: ["FRED_API_KEY", "EIA_API_KEY"], keysSetBefore: ["FRED_API_KEY"] },
    results: { files: [{ registerId: "a", file: "src/lib/a-results.ts", generatedAt: "2026-12-02T10:00:00Z", verdict: "did not pass" }], registerIds: ["a"], ledgerIds: ["a"], macroTakenAt: "2026-12-02T11:15:29.802Z" },
    tabs: [{ id: "record", name: "Record", ok: true, ms: 800, error: null, empty: false, poison: [] }],
  };
}

const ids = (h: DailyHealth, level: string) => h.items.filter((i) => i.level === level).map((i) => i.id);

test("a healthy day is all green, with no NaN, undefined or Invalid Date in any text", () => {
  const h = judgeDaily(healthy());
  assert.deepEqual(ids(h, "red"), []);
  assert.deepEqual(ids(h, "amber"), []);
  assert.equal(h.level, "green");
  assert.equal(h.ok, true);
  assert.doesNotMatch(JSON.stringify(h), /NaN|undefined|Invalid Date|Infinity/);
  assert.match(h.items.find((i) => i.id === "macro-snapshot")!.text, /taken 2026-12-02, 2 weekdays ago/);
});

test("collector: an old last run, killed runs, slow runs and failing step notes", () => {
  const f = healthy();
  f.collector.lastFinishedAgeMin = 75;
  f.collector.started = 95; // five started and never finished
  f.collector.runs[0] = { ...f.collector.runs[0], ms: TICK_MS + 1, note: "via pinger · scan stored 0 of 2488 · spikes: the volume lookups failed" };
  for (let i = 1; i < 10; i++) f.collector.runs[i] = { ...f.collector.runs[i], ms: TICK_MS + 1 };
  f.collector.runs[5] = { ...f.collector.runs[5], note: "via pinger · plays skipped: only 812 stocks loaded" };
  const h = judgeDaily(f);
  for (const id of ["collector-last", "collector-killed", "collector-time", "step-scan", "step-spikes"]) assert.ok(ids(h, "red").includes(id), id);
  assert.ok(ids(h, "amber").includes("step-plays"));
  assert.match(h.items.find((i) => i.id === "collector-killed")!.text, /^5 runs started in the last day and never finished/);
  assert.equal(h.ok, false);
});

test("runs from /api/collect (via schedule) write no started marker and are not counted as killed", () => {
  const f = healthy();
  f.collector.runs.push({ at: minsAgo(600), ms: 90_000, ok: true, note: "via schedule · prices 12" });
  assert.ok(!ids(judgeDaily(f), "amber").includes("collector-killed"));
  f.collector.started = 92;
  assert.ok(ids(judgeDaily(f), "amber").includes("collector-killed"));
});

test("stores against the exchange calendar", () => {
  const f = healthy();
  f.stores.screenDay = "2026-12-02";
  f.stores.entriesForSession = 0;
  f.stores.cryptoAgeMin = 200;
  f.stores.playsAsOf = "2026-10";
  f.stores.spikesDay = "2026-12-01";
  const h = judgeDaily(f);
  for (const id of ["scan", "entries", "prices-crypto", "plays"]) assert.ok(ids(h, "red").includes(id), id);
  assert.ok(ids(h, "amber").includes("spikes"));
  const g = healthy();
  g.stores.screenCount = 1500;
  assert.ok(ids(judgeDaily(g), "amber").includes("scan"));
  // The day after a weekday holiday: the session before the holiday is the right one.
  const xmas = healthy();
  xmas.now = Date.parse("2026-12-28T13:40:00Z");
  xmas.stores.screenDay = "2026-12-24";
  xmas.stores.spikesDay = "2026-12-24";
  xmas.stores.challengeDay = "2026-12-24";
  assert.ok(!ids(judgeDaily(xmas), "red").includes("scan") && !ids(judgeDaily(xmas), "amber").includes("scan"));
});

test("forward records: cadence, backlog, and a jump in voided rows (the C2 fault)", () => {
  const f = healthy();
  f.forward = [
    { kind: "crowd", newestAgeHours: 2, overdue: 4, voided7: 300, graded7: 400 },
    { kind: "btc15", newestAgeHours: 5, overdue: 0, voided7: 0, graded7: 100 },
    { kind: "entry", newestAgeHours: 10, overdue: 800, voided7: 0, graded7: 100 },
    { kind: "nfl-top", newestAgeHours: 900, overdue: 0, voided7: 0, graded7: 0 },
  ];
  const h = judgeDaily(f);
  assert.ok(ids(h, "red").includes("kind-crowd"), "75 in 100 voided");
  assert.ok(ids(h, "amber").includes("kind-btc15"));
  assert.ok(ids(h, "red").includes("kind-entry"), "backlog over 500");
  assert.ok(ids(h, "red").includes("kind-nfl-top"), "in season and nothing for weeks");
  f.now = Date.parse("2026-06-05T13:40:00Z");
  assert.ok(!ids(judgeDaily(f), "red").includes("kind-nfl-top"), "out of season, no cadence");
});

test("sources: an alarm, a manual pause past a day, and a key that was lost", () => {
  const f = healthy();
  f.sources.watch = { ...f.sources.watch!, ok: false, alarms: [{ id: "x", name: "X", text: "X has not answered for 30 hours." }] };
  f.sources.pauses = [
    { key: "options-refusals", source: "Option chain readers (Cboe, OCC)", rule: "manual", at: minsAgo(60 * 30), until: null, hours: 30, active: true, retry: false, connections: ["occ"] },
    { key: "picks-refusal", source: "Yahoo prices for the Picks page", rule: "day", at: minsAgo(60), until: null, hours: 1, active: true, retry: false, connections: ["yahoo-chart"] },
    { key: "sec-pause", source: "SEC", rule: "day", at: minsAgo(60 * 30), until: null, hours: 30, active: false, retry: false, connections: [] },
  ];
  f.sources.keysSet = ["EIA_API_KEY"];
  f.sources.keysSetBefore = ["FRED_API_KEY", "EIA_API_KEY"];
  const h = judgeDaily(f);
  for (const id of ["watch", "pause-options-refusals", "keys"]) assert.ok(ids(h, "red").includes(id), id);
  assert.ok(ids(h, "amber").includes("pause-picks-refusal"));
  assert.ok(!h.items.some((i) => i.id === "pause-sec-pause"), "an expired pause is not listed");
  assert.match(h.items.find((i) => i.id === "keys")!.text, /FRED_API_KEY/);
});

test("results: an unsettled verdict, a register/ledger mismatch and a stale macro snapshot", () => {
  const f = healthy();
  f.results.files.push({ registerId: "b", file: "src/lib/b-results.ts", generatedAt: "2026-09-01T00:00:00Z", verdict: "see results file" });
  f.results.registerIds = ["a", "c"];
  f.results.macroTakenAt = "2026-11-25T11:00:00Z";
  const h = judgeDaily(f);
  for (const id of ["verdicts", "register-ledger"]) assert.ok(ids(h, "red").includes(id), id);
  assert.ok(ids(h, "amber").includes("results-age"));
  assert.ok(ids(h, "amber").includes("macro-snapshot"));
  f.results.macroTakenAt = "2026-11-01T11:00:00Z";
  assert.ok(ids(judgeDaily(f), "red").includes("macro-snapshot"));
  f.results.macroTakenAt = null;
  assert.match(judgeDaily(f).items.find((i) => i.id === "macro-snapshot")!.text, /has no date/);
});

test("tabs: a failed loader and a poisoned answer are red; nothing stored is amber", () => {
  const f = healthy();
  f.tabs = [
    { id: "a", name: "A", ok: false, ms: 100, error: "relation does not exist", empty: false, poison: [] },
    { id: "b", name: "B", ok: true, ms: 100, error: null, empty: false, poison: poisonIn({ rows: [{ rate: NaN }], label: "Invalid Date" }) },
    { id: "c", name: "C", ok: true, ms: 100, error: null, empty: true, poison: [] },
    { id: "d", name: "D", ok: true, ms: 0, error: null, empty: true, poison: [], skipped: true },
  ];
  const h = judgeDaily(f);
  assert.deepEqual(ids(h, "red").filter((x) => x.startsWith("tab-")), ["tab-a", "tab-b"]);
  assert.deepEqual(ids(h, "amber").filter((x) => x.startsWith("tab-")), ["tab-c", "tab-d"]);
  assert.match(h.items.find((i) => i.id === "tab-b")!.text, /rows\[0\]\.rate = NaN; label reads "Invalid Date"/);
});

test("poisonIn, p95", () => {
  assert.deepEqual(poisonIn({ a: 1, b: "fine", c: [new Date("x")], d: Infinity, e: "it is undefined here" }), ["c[0] is an invalid date", "d = Infinity", 'e reads "it is undefined here"']);
  assert.equal(p95([]), null);
  assert.equal(p95([1, 2, 3, 4, 100]), 100);
  assert.equal(p95(Array.from({ length: 100 }, (_, i) => i + 1)), 95);
});

test("the log keeps one entry a day for 90 days, and says since when an item has been red", () => {
  const day = (d: string, red: string[]): DailyHealth => ({ at: `${d}T13:40:00.000Z`, level: red.length ? "red" : "green", ok: !red.length, counts: { red: red.length, amber: 0, green: 0 }, items: red.map((id) => ({ id, group: "collector", level: "red", text: id })) });
  let log = appendLog([], day("2026-12-01", []));
  log = appendLog(log, day("2026-12-02", ["x"]));
  log = appendLog(log, day("2026-12-03", ["x", "y"]));
  log = appendLog(log, day("2026-12-03", ["x", "y"]));
  const today = day("2026-12-04", ["x", "y"]);
  log = appendLog(log, today);
  assert.equal(log.length, 4, "a rerun replaces its day");
  assert.deepEqual(redSince(log, today), { x: "2026-12-02", y: "2026-12-03" });
  const old = Array.from({ length: 120 }, (_, i) => ({ at: new Date(Date.parse("2026-12-04T13:40:00Z") - (i + 1) * 86400_000).toISOString(), level: "green" as const, red: [], amber: [] }));
  assert.equal(appendLog(old, today).length, 90);
});
