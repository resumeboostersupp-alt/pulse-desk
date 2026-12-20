// value1: the forward test's labels, cells, placebo and judging, worked by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { GRADE_RULE, gradeCohort, judge, placeboHash, tUpper, type CohortResult } from "./grade.ts";
import type { MonthRecord } from "./view.ts";

const close = (eps = 1e-9) => (a: number, b: number) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);
const near = close();

test("Student t upper tail: t = 0 is a half; t = 2.0 with 11 df is 0.0354 (tables); large df approaches the normal", () => {
  near(tUpper(0, 5), 0.5);
  assert.ok(Math.abs(tUpper(2.0, 11) - 0.03536) < 5e-5);
  assert.ok(Math.abs(tUpper(1.96, 100000) - 0.025) < 1e-4);
  near(tUpper(-2.0, 11), 1 - tUpper(2.0, 11));
});

test("placebo hash: FNV-1a of 'symbol|session' with the seed in the basis; stable and different by session", () => {
  assert.equal(placeboHash("AAA", "2027-01-04"), placeboHash("AAA", "2027-01-04"));
  assert.notEqual(placeboHash("AAA", "2027-01-04"), placeboHash("AAA", "2027-02-01"));
  assert.ok(placeboHash("AAA", "2027-01-04") >= 0 && placeboHash("AAA", "2027-01-04") < 2 ** 32);
});

test("one cohort: CELL A and B labels after costs, a $4 name charged 1%, missing closes unlabelled, C needs five a side", () => {
  const rec: MonthRecord = {
    registerId: "2026-12-14-value1-value-score-forward", day: "2027-01-04", month: "2027-01", horizonDay: "2027-04-06", n: 4,
    top: ["AAA", "BBB"], cheapestByValuation: ["AAA", "CCC"],
    names: [["AAA", "passes", 90, 80, 10, "XLE"], ["BBB", "passes", 85, 70, 4, "XLK"], ["CCC", "trap", 60, 95, 20, "XLE"], ["DDD", "unclear", 50, 40, 30, null]],
  };
  const px: Record<string, [number, number]> = { AAA: [10, 11], BBB: [4, 4.4], CCC: [20, 18] }; // DDD has no close
  const bx: Record<string, [number, number]> = { SPY: [100, 105], XLE: [50, 51], XLK: [80, 80] };
  const pick = (m: Record<string, [number, number]>) => (s: string, d: string) => (m[s] ? m[s][d === rec.day ? 0 : 1] : null);
  const r = gradeCohort(rec, pick(px), pick(bx));
  // AAA: 10% - 5% - 0.4% = 4.6%; BBB: 10% - 5% - 1.0% = 4.0%; mean 4.3%
  near(r.a.mean!, (0.046 + 0.04) / 2);
  assert.equal(r.a.n, 2);
  // B: AAA 10% - 2% - 0.4% = 7.6%; BBB 10% - 0% - 1.0% = 9.0%
  near(r.b.mean!, (0.076 + 0.09) / 2);
  assert.deepEqual(r.c, { diff: null, trap: 1, passes: 1 });
  assert.equal(r.placebo.n + r.placebo.unlabelled, 2, "as many placebo names as the top fifth");
});

const co = (a: number, b: number, c: number | null, p: number, i: number): CohortResult => ({
  month: `2027-${String(i + 1).padStart(2, "0")}`, day: "x", horizonDay: "y",
  a: { mean: a, n: 40, unlabelled: 0 }, b: { mean: b, n: 40, unlabelled: 0 }, c: { diff: c, trap: 10, passes: 10 }, placebo: { mean: p, n: 40, unlabelled: 0 },
});

test("judging: not due before the date or 18 cohorts; a steady edge passes A and B; a big placebo voids them; few names are too few", () => {
  const steady = Array.from({ length: 18 }, (_, i) => co(0.02 + (i % 3) * 0.002, 0.015 + (i % 2) * 0.002, -0.03 + (i % 2) * 0.004, (i % 2 ? 1 : -1) * 0.004, i));
  const early = judge(steady.slice(0, 10), "2027-12-01");
  assert.equal(early.due, false);
  assert.match(early.headline, /^Not tested yet: 10 of 18/);
  const j = judge(steady, "2028-07-01");
  assert.equal(j.due, true);
  assert.deepEqual(j.cells.map((c) => c.verdict), ["passed", "passed", "passed"]);
  assert.match(j.headline, /beat SPY and its sector funds/);
  // A placebo with a steady drift voids A and B (C stays).
  const drift = steady.map((c, i) => ({ ...c, placebo: { ...c.placebo, mean: 0.02 + (i % 3) * 0.001 } }));
  assert.deepEqual(judge(drift, "2028-07-01").cells.map((c) => c.verdict), ["void", "void", "passed"]);
  // Too few names: 18 cohorts of 10 names are 180 < 300.
  const thin = steady.map((c) => ({ ...c, a: { ...c.a, n: 10 } }));
  assert.equal(judge(thin, "2028-07-01").cells[0].verdict, "too few to tell");
  // A beats SPY, B is flat: "beat SPY, not its sector".
  const aOnly = steady.map((c, i) => ({ ...c, b: { ...c.b, mean: (i % 2 ? 1 : -1) * 0.01 } }));
  assert.match(judge(aOnly, "2028-07-01").headline, /beat SPY, not its sector/);
  assert.equal(GRADE_RULE.minCohorts, 12);
});

// ------------------------------------------------------------------ amendment 2026-12-20-value1-value-score-forward-december-marks
import { MARKS, decemberReads, describe, dropNames, markCount } from "./grade.ts";

const copyOf = (shares: { value: number; asOf: string; basis: "cover page" | "balance sheet" | "diluted average" } | null, dil: number | null, end = "2026-09-30", readAt = "2026-12-10T00:00:00.000Z") => ({
  fund: { shares, quarters: dil == null ? [] : [{ end, dilutedShares: dil } as never], years: [] },
  readAt,
});

test("December marks: a one-class count is wrong, a matching count is right, a stale count with no trusted average is wrong, gaps are unknown", () => {
  const D = "2026-12-15";
  const formed = "2026-12-15T21:00:00.000Z";
  // Fox-like: the cover page holds one class (1 share); the diluted average 450M: formation value $50 vs $22.5B.
  const fox = markCount(["FOXA", "passes", 90, 90, 50, "XLC"], D, copyOf({ value: 1, asOf: "2026-11-01", basis: "cover page" }, 450e6), [], formed);
  assert.equal(fox.mark, "wrong");
  assert.ok(fox.mark === "wrong" && fox.gap! < -0.99 && fox.basis === "copy as at formation");
  // Within 10%: right.
  const ok = markCount(["AAA", "passes", 90, 90, 10, "XLK"], D, copyOf({ value: 100e6, asOf: "2026-11-01", basis: "cover page" }, 104e6), [], formed);
  assert.equal(ok.mark, "right");
  // A 2-for-1 split after the count's date is applied to the formation value on both sides: still right.
  const split = markCount(["SPL", "passes", 90, 90, 10, "XLK"], D, copyOf({ value: 50e6, asOf: "2026-11-01", basis: "cover page" }, 50e6), [{ day: "2026-12-01", ratio: 2 }], formed);
  assert.equal(split.mark, "right");
  // Chewy-like: 100 shares from 2019 and no diluted average: the fixed list trusts no count, so wrong.
  const stale = markCount(["CHWY", "passes", 90, 90, 30, "XLY"], D, { fund: { shares: { value: 100, asOf: "2019-03-01", basis: "cover page" }, quarters: [{ end: "2026-10-31" } as never], years: [] }, readAt: formed }, [], formed);
  assert.equal(stale.mark, "wrong");
  assert.match(stale.why, /no count the fixed list trusts/);
  // No copy, no count, a count dated after formation: unknown.
  assert.equal(markCount(["N1", "passes", 1, 1, 10, null], D, null, [], formed).mark, "unknown");
  assert.equal(markCount(["N2", "passes", 1, 1, 10, null], D, copyOf(null, 5e6), [], formed).mark, "unknown");
  assert.equal(markCount(["N3", "passes", 1, 1, 10, null], D, copyOf({ value: 5e6, asOf: "2026-12-18", basis: "cover page" }, 5e6), [], formed).mark, "unknown");
  // A copy read after the record was written says so.
  const late = markCount(["AAA", "passes", 90, 90, 10, "XLK"], D, copyOf({ value: 100e6, asOf: "2026-11-01", basis: "cover page" }, 100e6, "2026-09-30", "2026-12-19T00:00:00.000Z"), [], formed);
  assert.ok(late.mark === "right" && late.basis === "copy re-read since formation");
  // Periods after the formation day are not read: a later diluted average cannot make the count wrong.
  const later = markCount(["LTR", "passes", 90, 90, 10, "XLK"], D, copyOf({ value: 100e6, asOf: "2026-11-01", basis: "cover page" }, 900e6, "2026-12-31"), [], formed);
  assert.equal(later.mark, "right");
});

test("December reads: dropping names leaves the recorded order; each cell described with and without December and with the wrong names dropped", () => {
  const rec: MonthRecord = {
    registerId: "x", day: "2026-12-15", month: MARKS.month, horizonDay: "2027-03-18", n: 3, top: ["AAA", "FOXA"], cheapestByValuation: ["FOXA", "CCC"],
    names: [["AAA", "passes", 90, 80, 10, "XLE"], ["FOXA", "passes", 85, 99, 50, "XLC"], ["CCC", "trap", 60, 95, 20, "XLE"]],
  };
  const d = dropNames(rec, new Set(["FOXA"]));
  assert.deepEqual(d.top, ["AAA"]);
  assert.deepEqual(d.cheapestByValuation, ["CCC"]);
  assert.equal(d.n, 2);
  const px: Record<string, [number, number]> = { AAA: [10, 11], FOXA: [50, 40], CCC: [20, 20] };
  const bx: Record<string, [number, number]> = { SPY: [100, 100], XLE: [50, 50], XLC: [10, 10] };
  const pick = (m: Record<string, [number, number]>) => (s: string, day: string) => (m[s] ? m[s][day === rec.day ? 0 : 1] : null);
  const dec = gradeCohort(rec, pick(px), pick(bx));
  // Before costs: AAA +10%, FOXA -20%: mean -5%; after: each 0.4% less.
  near(dec.a.gross!, -0.05);
  near(dec.a.mean!, -0.054);
  const dropped = { ...gradeCohort(d, pick(px), pick(bx)), dropped: 1 };
  near(dropped.a.mean!, 0.096);
  const others = [0.01, 0.02, 0.03].map((m, i) => co(m, m, null, 0, i + 1));
  const all = [{ ...dec, withoutWrongCount: dropped }, ...others];
  const r = decemberReads(all, { month: MARKS.month, taken: true, wrong: 1, right: 2, unknown: 0, reRead: 0, wrongNames: ["FOXA"] });
  assert.equal(r.withDecember.cohorts, 4);
  assert.equal(r.withoutDecember.cohorts, 3);
  near(r.withoutDecember.a.mean!, 0.02);
  near(r.withDecember.a.mean!, (-0.054 + 0.06) / 4);
  near(r.wrongDropped!.a.mean!, (0.096 + 0.06) / 4);
  assert.ok(!("verdict" in r.withDecember.a), "described, never judged");
  // Not graded yet: the dropped read is null, the rest still described.
  assert.equal(decemberReads(others, null).wrongDropped, null);
  assert.equal(describe([]).a.mean, null);
  // The judgement itself does not change with the extra field.
  assert.deepEqual(judge(all, "2027-04-01").cells.map((c) => c.mean), judge([dec, ...others], "2027-04-01").cells.map((c) => c.mean));
});
