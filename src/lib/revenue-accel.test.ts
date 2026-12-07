// Revenue acceleration, the shared pure helper. No network.
//
//   node --experimental-strip-types --test src/lib/revenue-accel.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { ACCEL_STEPS, revenueAcceleration, yoySeries, type RevQuarter } from "./revenue-accel.ts";

const ends = ["2024-03-31", "2024-06-30", "2024-09-30", "2024-12-31", "2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const exact = (vals: number[]): RevQuarter[] => vals.map((v, i) => ({ end: ends[ends.length - vals.length + i], revenue: { lo: v, hi: v } }));

test("year-on-year per quarter matches the quarter a year earlier; exact figures give a point", () => {
  const pts = yoySeries(exact([100, 100, 100, 100, 108, 113, 121]));
  assert.equal(pts.length, 7);
  const last3 = pts.slice(-3).map((p) => Math.round((p.yoy ?? NaN) * 100));
  assert.deepEqual(last3, [8, 13, 21]);
  assert.equal(pts[0].yoy, null, "the first quarters have no year-ago quarter");
  assert.equal(Math.round(pts[4].yoy! * 100), 8);
  assert.equal(pts[4].yearAgoEnd, ends[ends.length - 7]);
  assert.equal(pts[4].yoyLo, pts[4].yoyHi);
});

test("speeding up: growth rose two quarters in a row, with the words the page shows", () => {
  const a = revenueAcceleration(yoySeries(exact([100, 100, 100, 100, 108, 113, 121])));
  assert.equal(ACCEL_STEPS, 2);
  assert.equal(a.state, "speeding up");
  assert.equal(a.run, 2);
  assert.equal(a.text, "speeding up: 8% → 13% → 21%");
  assert.equal(a.end, ends[ends.length - 1]);
});

test("slowing down, mixed, and too few quarters", () => {
  assert.equal(revenueAcceleration(yoySeries(exact([100, 100, 100, 100, 130, 120, 110]))).state, "slowing down");
  assert.equal(revenueAcceleration(yoySeries(exact([100, 100, 100, 100, 110, 130, 120]))).state, "mixed");
  const few = revenueAcceleration(yoySeries(exact([100, 100, 100, 100, 110, 130])));
  assert.equal(few.state, "too few quarters", "two growth figures make one step, not two");
  assert.equal(revenueAcceleration([]).state, "too few quarters");
});

test("rounded figures: a rise counts only when the ranges cannot overlap", () => {
  // Year-ago quarters cut to whole millions: $10m to $11m each.
  const cut = (lo: number): RevQuarter["revenue"] => ({ lo, hi: lo + 1e6 });
  const qs: RevQuarter[] = [
    { end: ends[4], revenue: cut(10e6) },
    { end: ends[5], revenue: cut(10e6) },
    { end: ends[6], revenue: cut(10e6) },
    { end: ends[7], revenue: cut(10e6) },
    { end: ends[8], revenue: { lo: 11e6, hi: 11e6 } }, // 0% to 10%
    { end: ends[9], revenue: { lo: 11.5e6, hi: 11.5e6 } }, // 4.5% to 15%: overlaps the step before
    { end: ends[10], revenue: { lo: 14e6, hi: 14e6 } }, // 27% to 40%
  ];
  const a = revenueAcceleration(yoySeries(qs));
  assert.equal(a.state, "unclear", "the first step is undecided, so not 'speeding up'");
  const wide = [...qs.slice(0, 5), { end: ends[9], revenue: { lo: 12.5e6, hi: 12.5e6 } }, { end: ends[10], revenue: { lo: 15e6, hi: 15e6 } }];
  // 0-10%, then 13.6-25%, then 36-50%: each newer low above the older high.
  assert.equal(revenueAcceleration(yoySeries(wide)).state, "speeding up");
});

test("a gap in the quarters ends the run; nil a year ago is 'from nothing', not a growth figure", () => {
  const gap: RevQuarter[] = exact([100, 100, 100, 100, 108, 113, 121]).filter((q) => q.end !== ends[ends.length - 2]);
  assert.equal(revenueAcceleration(yoySeries(gap)).state, "too few quarters");
  const nil = yoySeries([{ end: ends[6], revenue: { lo: 0, hi: 0 } }, { end: ends[10], revenue: { lo: 5e5, hi: 5e5 } }]);
  assert.equal(nil[1].fromNil, true);
  assert.equal(nil[1].yoy, null);
});

test("max keeps the newest quarters", () => {
  const pts = yoySeries(exact([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), 5);
  assert.equal(pts.length, 5);
  assert.equal(pts[4].end, ends[10]);
});
