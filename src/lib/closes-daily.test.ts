// The long store of daily closes, its rules alone (closes-daily.ts): a chart into rows, what a stock still needs
// written, a change of share basis found from the chart, and the union a reader sees. No network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { basisChange, chartRows, closesLine, rowsToWrite, storeNote, unionNote, unionSeries, addToReport, emptyReport } from "./closes-daily.ts";
import { noteState } from "./collector-budget.ts";

const day = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 86400_000).toISOString().slice(0, 10);

test("chart -> rows: one a day, oldest first, nothing after the session, no empty or negative bars", () => {
  const rows = chartRows({ days: [day(0), day(1), day(1), day(2), day(3), "bad", day(4)], closes: [10, 11, 11.5, 0, 12, 5, 13] }, day(3));
  assert.deepEqual(rows, [{ day: day(0), close: 10 }, { day: day(1), close: 11.5 }, { day: day(3), close: 12 }]);
  assert.deepEqual(chartRows({ days: [], closes: [] }, day(3)), []);
});

test("what to write: the newest 300 sessions first, the older rows newest first, only what is missing", () => {
  const rows = Array.from({ length: 500 }, (_, i) => ({ day: day(i), close: 10 + i }));
  const fresh = rowsToWrite(rows, { lo: null, hi: null });
  assert.equal(fresh.first.length, 300);
  assert.equal(fresh.first[0].day, day(200));
  assert.equal(fresh.older.length, 200);
  assert.equal(fresh.older[0].day, day(199), "older rows go newest first, so a cut-short write leaves one unbroken run");
  // The first pass landed: only the older rows are left.
  const second = rowsToWrite(rows, { lo: day(200), hi: day(499), n: 300 });
  assert.equal(second.first.length, 0);
  assert.equal(second.older.length, 200);
  // An ordinary night: everything stored up to yesterday, one new row.
  const night = rowsToWrite(rows, { lo: day(0), hi: day(498), n: 499 });
  assert.deepEqual(night.first, [{ day: day(499), close: 509 }]);
  assert.equal(night.older.length, 0);
  // A hole (fewer rows stored than the chart has in the span): the whole chart is offered again.
  const hole = rowsToWrite(rows, { lo: day(0), hi: day(499), n: 450 });
  assert.equal(hole.first.length + hole.older.length, 500);
});

test("the split case: a later chart at a common multiple of the stored rows changes the basis; noise and oddities do not", () => {
  const stored = [5, 6, 7, 8].map((i) => ({ day: day(i), close: 90, factor: 1 }));
  const chart = (m: (i: number) => number) => new Map([5, 6, 7, 8, 9].map((i) => [day(i), 90 * m(i)]));
  assert.deepEqual(basisChange(stored, chart(() => 1)), { kind: "same" });
  assert.deepEqual(basisChange(stored, chart(() => 1.0001)), { kind: "same" });
  // A 3-for-1 after the last stored day: every stored day reads a third.
  const split = basisChange(stored, chart(() => 1 / 3));
  assert.equal(split.kind, "changed");
  assert.ok(split.kind === "changed" && Math.abs(split.multiple - 1 / 3) < 1e-12 && split.through === day(8));
  // The scan missed two nights around it: the older stored days at a third, the newer ones already on the new basis.
  const part = basisChange(stored, chart((i) => (i <= 6 ? 1 / 3 : 1)));
  assert.ok(part.kind === "changed" && part.through === day(6));
  // A second split on rows already carrying a factor: the multiple is against close * factor.
  const twice = basisChange(stored.map((r) => ({ ...r, factor: 1 / 3 })), chart(() => 1 / 6));
  assert.ok(twice.kind === "changed" && Math.abs(twice.multiple - 0.5) < 1e-12);
  // One corrected close, or a 1% drift, is not a basis: left as stored and counted.
  assert.equal(basisChange(stored, chart((i) => (i === 7 ? 0.5 : 1))).kind, "unclear");
  assert.equal(basisChange(stored, chart(() => 1.01)).kind, "unclear");
  assert.equal(basisChange(stored, chart((i) => (i === 5 ? 1 / 3 : 1))).kind, "unclear");
  assert.deepEqual(basisChange(stored, new Map()), { kind: "same" });
});

test("the union: the long store fills the days the scan lacks, the scan's close is used where both agree", () => {
  const long = { d: [0, 1, 2, 3, 4, 5].map(day), c: [10, 11, 12, 13, 14, 15] };
  const scan = { d: [3, 4, 5, 6].map(day), c: [13, 14.00001, 15, 16] };
  const u = unionSeries(scan, long);
  assert.deepEqual(u.series.d, [0, 1, 2, 3, 4, 5, 6].map(day));
  assert.deepEqual(u.series.c, [10, 11, 12, 13, 14.00001, 15, 16]);
  assert.deepEqual(u.count, { overlap: 3, agree: 3, rebased: 0, disagree: 0, multiple: null });
  // No long store (before the migration, or a stock it lacks): the scan's closes, untouched.
  assert.deepEqual(unionSeries(scan, null).series, scan);
  assert.deepEqual(unionSeries(null, long).series, long);
});

test("the union, split case: scan rows stored before a split are put on today's shares; a lone disagreement takes the long store's close (ratings4)", () => {
  // A 3-for-1 took effect on day 4. The scan stored 90 a share before it; the long store (a later read) has 30.
  const long = { d: [0, 1, 2, 3, 4, 5].map(day), c: [29, 30, 30, 30, 31, 32] };
  const scan = { d: [1, 2, 3, 4, 5].map(day), c: [90, 90, 90, 31, 32] };
  const u = unionSeries(scan, long);
  assert.deepEqual(u.series.c, [29, 30, 30, 30, 31, 32], "no false jump of two thirds in the series");
  assert.equal(u.count.rebased, 3);
  assert.equal(u.count.agree, 2);
  assert.ok(Math.abs(u.count.multiple! - 1 / 3) < 1e-12);
  // One shared day differs alone (an early read): since ratings4 the long store's close is used and the day is counted.
  const odd = unionSeries({ d: [1, 2, 3].map(day), c: [30, 33, 30] }, { d: [0, 1, 2, 3].map(day), c: [29, 30, 30, 30] });
  assert.deepEqual(odd.series.c, [29, 30, 30, 30]);
  assert.deepEqual(odd.count, { overlap: 3, agree: 2, rebased: 0, disagree: 1, multiple: null });
  const report = emptyReport();
  addToReport(report, "SPLT", u.count, true);
  addToReport(report, "ODD", odd.count, true);
  assert.equal(report.rebasedStocks, 1);
  assert.equal(report.disagreeDays, 1);
  assert.match(unionNote(report), /1 put on today's share basis, 1 with a stored close that differs/);
  assert.equal(unionNote(emptyReport()), "");
});

test("the notes: the health line, and a fill that carries over reads as waiting, not as a fault", () => {
  assert.equal(closesLine({ ready: 2301, stocks: 2470, day: "2026-12-09" }), "daily closes: 2301 stocks with 252+ sessions stored (2470 stocks kept, through 2026-12-09)");
  assert.match(closesLine(null), /none stored yet/);
  const note = `scan stored 2410 of 2488; ${storeNote({ added: 740000, ready: 2301, waiting: 900, basisChanged: 1, basisUnclear: 2 })}`;
  assert.match(note, /daily closes: 740000 rows written, 2301 stocks with 252\+ sessions, older history for 900 stocks waits for the next scan, 1 put on a new share basis, 2 with closes that differ/);
  assert.equal(noteState(note), "ok");
});

// ratings4 (register 2026-12-22-ratings4-union-long-store-wins): real stored rows, read 2026-12-22 15:00Z
// (/api/collect?only=audit1&family=symbols&s=SITM,AIIR). SITM's 2026-11-24, 11-25 and 11-30 rows are pipeline11's
// (register 2026-12-21-pipeline11-share-basis defect A); the rest are the two stores' rows as read.
test("ratings4 S1: a disagreement that is not a clean split uses the long store's close, so SITM's split is not a crash", () => {
  const days = ["2026-11-24", "2026-11-25", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09"];
  const long = { d: days, c: [126.097, 128.71, 146.983, 154.5, 150.933, 157.5, 141.437, 130.09, 133.64, 141.69] };
  const scan = { d: days, c: [126.097, 128.71, 440.95, 463.5, 452.799, 472.5, 424.311, 130.09, 133.64, 141.69] };
  const u = unionSeries(scan, long);
  assert.deepEqual(u.series.c, long.c, "every disagreeing day takes the long store's close on today's shares");
  const worst = Math.min(...u.series.c.slice(1).map((c, i) => c / u.series.c[i] - 1));
  assert.ok(worst > -0.2, `no split-sized fall in the series (worst ${worst})`);
  assert.equal(u.count.disagree, 5, "each such day is still counted");
  assert.equal(u.count.multiple, null, "not a clean change of basis");
  const report = emptyReport();
  addToReport(report, "SITM", u.count, true);
  assert.match(report.examples[0], /SITM: 5 of 10 shared days differ; the long store's close was used/);
  // AIIR 2026-12-01: one day apart (scan 6.315, long 6.46), no third stored source.
  const a = unionSeries({ d: ["2026-12-01", "2026-12-02", "2026-12-03"], c: [6.315, 6.455, 6.48] }, { d: ["2026-12-01", "2026-12-02", "2026-12-03"], c: [6.46, 6.455, 6.48] });
  assert.deepEqual(a.series.c, [6.46, 6.455, 6.48]);
});

test("ratings4 S1: a day only the scan holds, older than a day the long store won by a split-sized multiple, is put on that day's basis", () => {
  const scan = { d: ["2026-11-20", "2026-11-25", "2026-11-26", "2026-11-27"], c: [450, 451, 130, 131] };
  const long = { d: ["2026-11-25", "2026-11-26", "2026-11-27"], c: [150.33, 130, 131] };
  const u = unionSeries(scan, long);
  // 11-20's next shared day is 11-25, where the long store won at a multiple of about 1/3: 450 x 150.33 / 451.
  assert.ok(Math.abs(u.series.c[0] - 450 * (150.33 / 451)) < 1e-9);
  assert.deepEqual(u.series.c.slice(1), [150.33, 130, 131]);
  // A small disagreement (under 2%) moves no scan-only day.
  const v = unionSeries({ d: ["2026-11-20", "2026-11-24"], c: [100, 101] }, { d: ["2026-11-24"], c: [102] });
  assert.deepEqual(v.series.c, [100, 102]);
});
