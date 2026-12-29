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
    feeds: healthyFeeds(),
  };
}

/** The board as read at 13:30Z Saturday: stocks from Friday's close, coins live, currencies and futures from Friday's last prints. */
function healthyFeeds(): NonNullable<DailyFacts["feeds"]> {
  const at = NOW - 10 * 60_000;
  const fridayClose = Date.parse("2026-12-04T21:00:00Z");
  const fxClose = Date.parse("2026-12-04T21:59:00Z");
  return {
    board: {
      at,
      rows: [
        ...["SPY", "QQQ", "AAPL", "MSFT"].map((s) => ({ id: s, symbol: s, kind: "equity" as const, asOf: fridayClose })),
        ...["BTC", "ETH", "SOL", "XRP"].map((s) => ({ id: `${s}-USD`, symbol: s, kind: "crypto" as const, asOf: at - 30_000 })),
        ...["EUR", "JPY", "GBP", "AUD"].map((s) => ({ id: s, symbol: s, kind: "fx" as const, asOf: fxClose })),
        ...["GC=F", "CL=F", "^FTSE", "^TNX"].map((s) => ({ id: s, symbol: s, kind: "futures" as const, asOf: fxClose - 5 * 60_000 })),
      ],
    },
    optionsAt: Date.parse("2026-12-04T20:30:00Z"),
    stores: [{ key: "feed:deribit-vol", at: NOW - 3600_000, paused: false }],
  };
}

test("price feeds: late quotes while the market trades are red, a few are amber, an old board read is amber", () => {
  const f = healthy();
  // Read on Friday at 15:00 New York time (session open): stocks should be minutes old.
  const at = Date.parse("2026-12-04T20:00:00Z");
  f.feeds!.board = {
    at,
    rows: [
      ...["SPY", "QQQ", "AAPL"].map((s) => ({ id: s, symbol: s, kind: "equity" as const, asOf: at - 3 * 3600_000 })),
      { id: "MSFT", symbol: "MSFT", kind: "equity" as const, asOf: at - 60_000 },
      ...["EUR", "JPY", "GBP", "AUD"].map((s) => ({ id: s, symbol: s, kind: "fx" as const, asOf: at - 60_000 })),
      { id: "X", symbol: "X", kind: "crypto" as const, asOf: null },
    ],
  };
  const h = judgeDaily(f);
  assert.equal(h.items.find((i) => i.id === "feed-board-equity")!.level, "red");
  assert.match(h.items.find((i) => i.id === "feed-board-equity")!.text, /1 on time, 3 late \(SPY, QQQ, AAPL\), 0 with no trade time/);
  assert.equal(h.items.find((i) => i.id === "feed-board-fx")!.level, "green");
  // A single coin with no trade time: amber (more than a quarter unknown).
  assert.equal(h.items.find((i) => i.id === "feed-board-crypto")!.level, "amber");
  assert.equal(h.items.find((i) => i.id === "feed-board")!.level, "green");
  assert.equal(h.ok, false);
  assert.doesNotMatch(JSON.stringify(h), /NaN|undefined|Invalid Date|Infinity/);
});

test("price feeds: options chains by weekdays, kept-copy feeds by days, and no facts at all", () => {
  const f = healthy();
  f.feeds!.optionsAt = Date.parse("2026-12-01T20:00:00Z"); // Tuesday; Saturday is 3 weekdays on
  f.feeds!.stores.push({ key: "feed:okx-positioning", at: NOW - 9 * 86400_000, paused: false }, { key: "feed:bybit-positioning", at: null, paused: true });
  let h = judgeDaily(f);
  assert.equal(h.items.find((i) => i.id === "feed-options")!.level, "amber");
  assert.equal(h.items.find((i) => i.id === "feed-stores")!.level, "amber");
  assert.match(h.items.find((i) => i.id === "feed-stores")!.text, /3 kept-copy feeds: 2 with no figures read for 7 days \(okx-positioning, bybit-positioning\); 1 paused after a refusal \(bybit-positioning\)\./);
  f.feeds!.optionsAt = Date.parse("2026-11-27T20:00:00Z");
  h = judgeDaily(f);
  assert.equal(h.items.find((i) => i.id === "feed-options")!.level, "red");
  f.feeds = undefined;
  h = judgeDaily(f);
  assert.equal(h.items.find((i) => i.id === "feed-board")!.level, "amber");
  f.feeds = { board: { at: NOW - 5 * 86400_000, rows: [] }, optionsAt: null, stores: [] };
  h = judgeDaily(f);
  assert.equal(h.items.find((i) => i.id === "feed-board")!.level, "amber");
  assert.equal(h.items.find((i) => i.id === "feed-options")!.level, "amber");
});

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

test("collector: step names with a digit (squeeze v2, sweep 3) are named whole, not cut at the first digit (bug sweep 2026-12-07)", () => {
  const f = healthy();
  f.collector.runs[0] = { ...f.collector.runs[0], note: "via pinger · grade squeeze v2 skipped: out of time (5.1 s left) · sentiment v2 skipped: out of time (0.0 s left) · sweep 3 skipped: out of time (0.0 s left)" };
  f.collector.runs[1] = { ...f.collector.runs[1], note: "via pinger · grade squeeze v2 skipped: out of time (4.8 s left)" };
  const h = judgeDaily(f);
  const amber = ids(h, "amber");
  for (const id of ["step-grade-squeeze-v2", "step-sentiment-v2", "step-sweep-3"]) assert.ok(amber.includes(id), `${id} in ${amber.join(", ")}`);
  assert.equal(amber.filter((id) => id.startsWith("step-grade-squeeze")).length, 1, "one line for the step, whatever the seconds left");
  assert.match(h.items.find((i) => i.id === "step-grade-squeeze-v2")!.text, /^grade squeeze v2: stopped short in 2 runs/);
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

test("forward records: a record-only kind (props-book-tally, never graded by design) is not a backlog (debug 2026-12-07)", () => {
  const f = healthy();
  f.forward = [{ kind: "props-book-tally", newestAgeHours: 1, overdue: 294, voided7: 0, graded7: 0 }];
  const h = judgeDaily(f);
  assert.ok(!ids(h, "amber").includes("kind-props-book-tally") && !ids(h, "red").includes("kind-props-book-tally"));
  assert.doesNotMatch(h.items.find((i) => i.id === "kind-props-book-tally")!.text, /past due/);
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

test("price feeds: thinly quoted currency pairs are reported apart, not counted as a late feed", () => {
  const f = healthy();
  const at = Date.parse("2026-12-07T13:00:00Z"); // Monday, currencies trading
  f.feeds!.board = {
    at,
    rows: [
      ...["EUR", "JPY", "GBP", "AUD", "EURGBP", "MXN"].map((s) => ({ id: s, symbol: s, kind: "fx" as const, asOf: at - 60_000 })),
      ...["AFN", "ALL", "AMD", "USDKZT", "EUR/NGN"].map((s) => ({ id: s, symbol: s, kind: "fx" as const, asOf: at - 9 * 3600_000 })),
    ],
  };
  const fx = judgeDaily(f).items.find((i) => i.id === "feed-board-fx")!;
  assert.equal(fx.level, "green");
  assert.match(fx.text, /6 on time, 0 late, 0 with no trade time\. Not counted: 5 thinly quoted pairs/);
  // A liquid pair that is late still counts.
  f.feeds!.board.rows[0] = { ...f.feeds!.board.rows[0], asOf: at - 9 * 3600_000 };
  f.feeds!.board.rows[1] = { ...f.feeds!.board.rows[1], asOf: at - 9 * 3600_000 };
  assert.equal(judgeDaily(f).items.find((i) => i.id === "feed-board-fx")!.level, "red");
});

test("the long store of daily closes: no line without the fact, amber until most of the list has a year, then green", () => {
  const f = healthy();
  assert.equal(judgeDaily(f).items.find((i) => i.id === "daily-closes"), undefined);
  f.stores.closes = null;
  const none = judgeDaily(f).items.find((i) => i.id === "daily-closes")!;
  assert.equal(none.level, "amber");
  assert.match(none.text, /daily closes: none stored yet/);
  f.stores.closes = { ready: 900, stocks: 2400, day: "2026-12-04" };
  assert.equal(judgeDaily(f).items.find((i) => i.id === "daily-closes")!.level, "amber");
  f.stores.closes = { ready: 2301, stocks: 2470, day: "2026-12-04" };
  const full = judgeDaily(f).items.find((i) => i.id === "daily-closes")!;
  assert.equal(full.level, "green");
  assert.equal(full.text, "daily closes: 2301 stocks with 252+ sessions stored (2470 stocks kept, through 2026-12-04)");
});

test("collector: a step held by a gated host's standing refusal is amber with the reason, a new failure stays red (bug sweep 3)", () => {
  const f = healthy();
  f.collector.runs[0] = { ...f.collector.runs[0], note: "via pinger · growth any stopped: api.nasdaq.com refused the Under $10 reader (403) on 2026-12-08 (0.0 s) · scan stored 0 of 2488" };
  f.collector.runs[1] = { ...f.collector.runs[1], note: "via pinger · growth any stopped: api.nasdaq.com refused the Under $10 reader (403) on 2026-12-08 (0.0 s)" };
  const h = judgeDaily(f);
  assert.ok(ids(h, "amber").includes("step-growth-any"));
  assert.ok(ids(h, "red").includes("step-scan"));
  assert.match(h.items.find((i) => i.id === "step-growth-any")!.text, /^growth any: held by a standing refusal in 2 runs in the last day\./);
});

test("collector: one failure earlier and short stops since, the latest included, is amber; a failure in the latest run is red (actionsgreen)", () => {
  const f = healthy();
  f.collector.runs[0] = { ...f.collector.runs[0], note: "via pinger · strategic materials: prices up to date; awards: USAspending.gov could not be read just now; the figures below are the last ones read. (2.8 s)" };
  f.collector.runs[1] = { ...f.collector.runs[1], note: "via pinger · strategic materials: prices up to date; awards: USAspending.gov could not be read just now; the figures below are the last ones read. (2.8 s)" };
  f.collector.runs[7] = { ...f.collector.runs[7], note: "via pinger · strategic materials: prices could not be read: fetch failed; awards checked (3.1 s)" };
  const h = judgeDaily(f);
  const item = h.items.find((i) => i.id === "step-strategic-materials");
  assert.equal(item?.level, "amber", item?.text);
  assert.match(item!.text, /failed in 1 run, stopped short in 2 runs in the last day, the latest run included/);
  // The same failure in the newest run is red.
  f.collector.runs[0] = { ...f.collector.runs[0], note: "via pinger · strategic materials: prices could not be read: fetch failed; awards checked (3.1 s)" };
  assert.equal(judgeDaily(f).items.find((i) => i.id === "step-strategic-materials")?.level, "red");
});

test("sources: a manual hold on a host on the refused-host gate is amber, as the source watch lists it (actionsgreen)", () => {
  const f = healthy();
  f.sources.pauses = [
    { key: "analyst-insider-refusal", source: "Nasdaq analyst forecasts, insider trades and analysts' targets", rule: "manual", at: minsAgo(60 * 27), until: null, hours: 27, active: true, retry: false, connections: [], hosts: ["api.nasdaq.com"], gated: true },
    { key: "options-refusals", source: "Option chain readers (Cboe, OCC)", rule: "manual", at: minsAgo(60 * 30), until: null, hours: 30, active: true, retry: false, connections: ["occ"] },
  ];
  const h = judgeDaily(f);
  // dataaudit8 H1 (owner 12-14) made it a green "retired by rule"; audit18 (owner 2026-12-24 "keep holding"): Nasdaq's
  // holds read held, amber, as the Record and Catalysts tabs say.
  assert.ok(ids(h, "amber").includes("pause-analyst-insider-refusal"));
  assert.match(h.items.find((i) => i.id === "pause-analyst-insider-refusal")!.text, /held: api\.nasdaq\.com refused since 12-08 \(owner 2026-12-24: keep holding\)/);
  assert.ok(ids(h, "red").includes("pause-options-refusals"), "a hold on a host not on the gate still turns red after a day");
});

test("algo21: a test due in two weeks with nothing to read it is one amber line, and no line when the list was not asked for", () => {
  const f = healthy();
  assert.equal(judgeDaily(f).items.find((i) => i.id === "looks-unjudged"), undefined);
  f.looksUnjudged = [{ id: "x-test", date: "2026-12-12", by: "count", daysLeft: 7, why: "no judge is built" }];
  const line = judgeDaily(f).items.find((i) => i.id === "looks-unjudged")!;
  assert.equal(line.level, "amber");
  assert.match(line.text, /^1 test is due .*x-test \(about 2026-12-12: no judge is built\)/);
  f.looksUnjudged = [];
  assert.equal(judgeDaily(f).items.find((i) => i.id === "looks-unjudged")!.level, "green");
});
