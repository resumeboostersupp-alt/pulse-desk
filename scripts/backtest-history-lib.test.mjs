// Synthetic checks of the market-history study's pieces (scripts/backtest-history-lib.mjs), run before any real
// outcome was read: the statistics recover a planted effect, find nothing in memoryless data, and the calendar
// rules land on the right days.
import test from "node:test";
import assert from "node:assert/strict";
import {
  benjaminiHochberg,
  countEpisodes,
  drawdownEvents,
  easter,
  flagGap,
  flagGapShifted,
  mondayOf,
  mulberry32,
  nwMean,
  nwSlope,
  placeboP,
  preHolidayFlags,
  thirdFriday,
  trailingPercentile,
  uniformInt,
} from "./backtest-history-lib.mjs";

const gauss = (rand) => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

test("nwSlope on a 0/1 flag is the flagged mean minus the other mean", () => {
  const y = [1, 2, 3, 10, 11, 12];
  const f = [0, 0, 0, 1, 1, 1];
  const s = nwSlope(y, f, 2);
  assert.ok(Math.abs(s.b - 9) < 1e-12);
  assert.ok(Math.abs(flagGap(y, f.map(Boolean)) - 9) < 1e-12);
});

test("a planted effect is found, and memoryless data passes about 5 in 100 at |t| >= 1.96", () => {
  const rand = mulberry32(1);
  const n = 4000;
  const flag = Array.from({ length: n }, () => rand() < 0.05);
  const y = flag.map((f) => gauss(rand) + (f ? 0.4 : 0));
  assert.ok(nwSlope(y, flag.map(Number), 1).t > 4);
  let hits = 0;
  for (let k = 0; k < 400; k++) {
    const yy = Array.from({ length: 1000 }, () => gauss(rand));
    const ff = Array.from({ length: 1000 }, () => rand() < 0.05);
    if (Math.abs(nwSlope(yy, ff.map(Number), 1).t) >= 1.96) hits++;
  }
  assert.ok(hits / 400 > 0.02 && hits / 400 < 0.1, `false-pass share ${hits / 400}`);
});

test("Newey-West widens the error for overlapping sums", () => {
  const rand = mulberry32(2);
  const e = Array.from({ length: 3020 }, () => gauss(rand));
  const y = [];
  for (let i = 0; i + 20 < e.length; i++) y.push(e.slice(i, i + 20).reduce((a, b) => a + b, 0));
  const plain = nwMean(y, 0);
  const nw = nwMean(y, 20);
  assert.ok(nw.se > 2.5 * plain.se);
});

test("circular-shift placebo: a real effect gets a small p, noise does not", () => {
  const rand = mulberry32(3);
  const n = 3000;
  const flag = Array.from({ length: n }, () => rand() < 0.03);
  const y = flag.map((f) => gauss(rand) + (f ? 0.8 : 0));
  const d = flagGap(y, flag);
  const draws = Array.from({ length: 500 }, () => flagGapShifted(y, flag, uniformInt(rand, 15, n - 15)));
  assert.ok(placeboP(d, draws) < 0.01);
  const y0 = Array.from({ length: n }, () => gauss(rand));
  const d0 = flagGap(y0, flag);
  const draws0 = Array.from({ length: 500 }, () => flagGapShifted(y0, flag, uniformInt(rand, 15, n - 15)));
  assert.ok(placeboP(d0, draws0) > 0.01);
});

test("Benjamini-Hochberg keeps the step-up set", () => {
  assert.deepEqual(benjaminiHochberg([0.001, 0.02, 0.03, 0.5], 0.05), [true, true, true, false]);
  assert.deepEqual(benjaminiHochberg([0.001, 0.03, 0.04, 0.5], 0.05), [true, false, false, false]);
  assert.deepEqual(benjaminiHochberg([0.001, 0.01, 0.012, 0.5], 0.05), [true, true, true, false]);
  assert.deepEqual(benjaminiHochberg([0.2, 0.3], 0.05), [false, false]);
});

test("episodes split on gaps longer than h", () => {
  assert.equal(countEpisodes([1, 2, 3, 30, 31, 100], 20), 3);
  assert.equal(countEpisodes([], 5), 0);
});

test("trailing percentile uses only earlier values", () => {
  const v = [1, 2, 3, 4, 5, 0];
  const p = trailingPercentile(v, 10, 3);
  assert.deepEqual(p.slice(0, 3), [null, null, null]);
  assert.equal(p[3], 1); // 4 above 1,2,3
  assert.equal(p[5], 0); // 0 below everything earlier
  const w = trailingPercentile([5, 1, 1, 1, 9], 2, 2);
  assert.equal(w[4], 1); // window of 2 holds only 1, 1
});

test("drawdown events fire once per fall per level, and new highs are flagged", () => {
  const I = [100, 110, 98, 95, 85, 90, 120, 100, 80];
  const { hit, newHigh } = drawdownEvents(I, [0.1, 0.2]);
  assert.deepEqual([...hit[0.1]], [2, 7]); // 98/110 = -10.9%; 100/120 = -16.7%
  assert.deepEqual([...hit[0.2]], [4, 8]); // 85/110 = -22.7%; 80/120 = -33%
  assert.deepEqual(newHigh, [false, true, false, false, false, false, true, false, false]);
});

test("calendar rules: Easter, third Friday, Monday of the week", () => {
  assert.equal(easter(2024).toISOString().slice(0, 10), "2024-03-31");
  assert.equal(easter(1943).toISOString().slice(0, 10), "1943-04-25");
  assert.equal(thirdFriday(2026, 12), "2026-12-18");
  assert.equal(mondayOf("2026-12-06"), "2026-11-30");
  assert.equal(mondayOf("2026-12-07"), "2026-12-07");
});

test("pre-holiday flags rule-list holidays and leaves unscheduled closures out", () => {
  // 2001: July 4 (Wed) holiday; Sept 11-14 closure is not a holiday.
  assert.deepEqual(preHolidayFlags(["2001-07-02", "2001-07-03", "2001-07-05"]).flags, [false, true, false]);
  const sept = preHolidayFlags(["2001-09-07", "2001-09-10", "2001-09-17"]);
  assert.deepEqual(sept.flags, [false, false, false]);
  assert.deepEqual(sept.uncounted, ["2001-09-11", "2001-09-12", "2001-09-13", "2001-09-14"]);
  assert.deepEqual(preHolidayFlags(["2001-11-21", "2001-11-23"]).flags, [true, false]);
  // Good Friday 2024 (Mar 29): Thursday Mar 28 is pre-holiday.
  assert.deepEqual(preHolidayFlags(["2024-03-28", "2024-04-01"]).flags, [true, false]);
  // A weekend alone is not a closure.
  assert.deepEqual(preHolidayFlags(["2024-03-22", "2024-03-25"]).flags, [false, false]);
});
