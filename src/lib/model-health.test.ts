// dataaudit10 stage B (brief item 4): Data status's Model health. Pure; the rows are shaped like the live scorecard's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { modelHealth, healthSummary, inputsOf, QUIET_WRITER_DAYS } from "./model-health.ts";
import type { RecordLine, Calibration } from "./call-scorecard.ts";
import type { Board } from "./leaderboard.ts";

const NOW = Date.parse("2026-12-14T20:00:00Z");
const rec = (kind: string, over: Partial<RecordLine> = {}): RecordLine => ({ kind, written: 100, closed: 50, scored: 50, hits: 25, waiting: 50, overdue: 0, oldestOverdue: null, nextDue: null, lastWritten: "2026-12-14T12:00:00Z", lastGraded: "2026-12-14T12:00:00Z", state: "grading", stateWords: "grading", why: null, name: null, ...over });
const board = (id: string, over: Partial<Board> = {}): Board => ({ id, name: id, kind: "chance", version: "1", role: "champion", baseline: "the base rate", where: "x", history: "h", historyVerdict: "passed", forward: "f", forwardN: 200, skill: null, status: "holding", demotion: null, ...over });
const cal = (kind: string, over: Partial<Calibration> = {}): Calibration => ({ kind, name: kind, of: "x", whose: "the site's model", registerId: null, n: 500, said: 0.6, happened: 0.6, brier: 0.2, baseBrier: 0.24, bands: [], worstGap: 3, line: "", ...over });
const one = (rows: ReturnType<typeof modelHealth>, id: string) => rows.find((r) => r.id === id)!;

test("model health: a model whose live record fell below its baseline is red, and says its history test passed", () => {
  const rows = modelHealth({ records: [], calibrations: [], boards: [board("m", { status: "below its baseline" })], datasets: [], now: NOW });
  assert.equal(one(rows, "model:m").level, "red");
  assert.match(one(rows, "model:m").flags[0], /decay: .*although its history test passed/);
});

test("model health: a daily record whose writer went quiet is red, even with nothing overdue", () => {
  const quiet = new Date(NOW - (QUIET_WRITER_DAYS + 1) * 86_400_000).toISOString();
  const rows = modelHealth({ records: [rec("options-card-day", { lastWritten: quiet, scored: 0 })], calibrations: [], boards: [], datasets: [], now: NOW });
  assert.equal(one(rows, "record:options-card-day").level, "red");
  assert.match(one(rows, "record:options-card-day").flags.join(" "), /no reading written since/);
  // An event kind written now and then is not judged on its gaps; a daily kind with too few rows has no cadence yet.
  const ev = modelHealth({ records: [rec("cheap-deal", { lastWritten: quiet }), rec("unusual-cluster-day", { lastWritten: quiet, written: 1 })], calibrations: [], boards: [], datasets: [], now: NOW });
  assert.deepEqual(ev.map((r) => r.level), ["green", "green"]);
});

test("model health: calibration drift is read in points (worstGap is already in points), and no skill against the overall rate is red", () => {
  const rows = modelHealth({ records: [], calibrations: [cal("a", { worstGap: 4 }), cal("b", { worstGap: 12 }), cal("c", { brier: 0.25, baseBrier: 0.24 })], boards: [], datasets: [], now: NOW });
  assert.equal(one(rows, "chance:a").level, "green");
  assert.equal(one(rows, "chance:b").level, "amber");
  assert.match(one(rows, "chance:b").flags[0], /12 points off/);
  assert.equal(one(rows, "chance:c").level, "red");
});

test("model health: an input the data-status check does not call fresh is named on the record", () => {
  assert.ok(inputsOf("squeeze-v2-day").includes("short-interest"));
  const rows = modelHealth({ records: [rec("squeeze-v2-day")], calibrations: [], boards: [], datasets: [{ id: "short-interest", name: "Short interest", state: "stopped" }, { id: "screen-days", name: "Nightly scan", state: "waiting" }], now: NOW });
  assert.equal(one(rows, "record:squeeze-v2-day").level, "amber");
  assert.deepEqual(one(rows, "record:squeeze-v2-day").flags, ["input Short interest: stopped"]);
});

test("model health: logs and bookkeeping are not listed as predictions; not-shown models are left out; the summary counts", () => {
  const rows = modelHealth({ records: [rec("halt"), rec("props-book-tally"), rec("x-day")], calibrations: [], boards: [board("hidden", { role: "not shown" })], datasets: [], now: NOW });
  assert.deepEqual(rows.map((r) => r.id), ["record:x-day"]);
  assert.equal(healthSummary(rows), "1 models and records: 0 need a look now, 0 to watch, 1 fine");
});

test("model health: the squeeze row counts its own forward kind (O7); the weather correction waits for its own test and counts no other record (tests1)", () => {
  const rows = modelHealth({ records: [rec("weather-fwd", { scored: 40 }), rec("squeeze-v2-day", { scored: 40 })], calibrations: [], boards: [board("weather-corrected", { forwardN: 0, status: "too few to tell", judged: "2027-04-07" }), board("squeeze-v2", { forwardN: 0, status: "no live record" })], datasets: [], now: NOW });
  assert.doesNotMatch(one(rows, "model:weather-corrected").flags.join(" "), /no graded live row/);
  assert.equal(one(rows, "model:weather-corrected").forward, "judged once on 2027-04-07");
  assert.match(one(rows, "model:squeeze-v2").forward, /^40 graded/);
});

// ---------------------------------------------------------------- B5: the stale-quarter line while the readers are paused
import { judgeQuality, type QualityReport } from "./data-quality.ts";
test("B5: the stale-quarter line names the pause when the figures readers are paused, not 'they ask again daily'", () => {
  const r: QualityReport = { at: "2026-12-14T12:00:00Z", agreement: { rows: [], notes: [] }, splits: { rows: [], notes: [] }, staleFinancials: { stale: 55, checked: 56, symbols: ["BBW"] } };
  const paused = judgeQuality(r, NOW, [{ key: "cheap-growth-refusal", source: "Nasdaq company figures (Under $10 business notes)", at: "2026-12-08T14:00:00Z", active: true }]).find((f) => f.id === "quality-financials")!;
  assert.match(paused.text, /paused: Nasdaq company figures .*since 2026-12-08/);
  assert.doesNotMatch(paused.text, /ask again daily/);
  // An inactive record, or none, keeps the old words.
  assert.match(judgeQuality(r, NOW, [{ key: "cheap-growth-refusal", source: "x", at: "2026-12-08T14:00:00Z", active: false }]).find((f) => f.id === "quality-financials")!.text, /ask again daily/);
});

// ---------------------------------------------------------------- B2: the SEC history test reads only figures filed before the sample day
import { readingsOn, scoreSecHistory, type SecCompact } from "./sec-history.ts";
test("B2: a figure filed on the sample day is not known at that day's close in the history test", () => {
  // A quarter of no cash burn, ending 2024-06-30, filed 2024-08-07 (a 10-Q accepted after the close carries that date).
  const c: SecCompact = { revenue: [], cash: [], sti: [], ocf: [["2024-06-30", "2024-08-07", 5]], shares: [] };
  assert.deepEqual(readingsOn(c, "2024-08-07", "before"), []);
  assert.deepEqual(readingsOn(c, "2024-08-08", "before"), ["noBurn"]);
  // The scorer uses that rule: six companies whose only figure is filed on the one sample date flag nothing there.
  const companies = Array.from({ length: 6 }, (_, i) => ({ s: `S${i}`, facts: c, closes: { "2024-08-07": [10, 11, 11] as [number, number, number] } }));
  const nb = scoreSecHistory(companies, "2027-01-01T00:00:00Z").rules.find((r) => r.key === "noBurn")!;
  assert.equal(nb.horizons[0].flagged, 0);
});

// ---------------------------------------------------------------- B3: the squeeze call says its history entry was the signal day's close
import { squeezeCall } from "./squeeze-rebuilt.ts";
test("B3: a tested squeeze call says the history entered at the signal day's own close", () => {
  const h = { status: "scored" as const, verdict: "passed" as const, fit: { month: "2026-11", a: -3, w: [1, 1, 0, 1, 1], base: 0.02 } };
  const call = squeezeCall({ dtcRank: 0.9, sv: null, brk20: true, rvol2in5: true }, h);
  assert.equal(call.tested, true);
  assert.match(call.trust, /measured from the signal day's own close/);
  assert.match(squeezeCall({ dtcRank: 0.9, sv: null, brk20: true, rvol2in5: true }, h, { jumpVerdict: "FAIL" } as never).trust, /signal day's own close/);
});

// ---------------------------------------------------------------- B1: the Under $10 history test's band is on adjusted prices
import { ADJUSTED_BAND_CAVEAT } from "./cheap-screen.ts";
test("B1: the Under $10 page says the adjusted-price band counts stocks that traded under $1", () => {
  assert.match(ADJUSTED_BAND_CAVEAT, /traded under \$1/);
  assert.match(ADJUSTED_BAND_CAVEAT, /could not undo/);
});
