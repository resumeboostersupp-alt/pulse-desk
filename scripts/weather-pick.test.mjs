// Checks of the pure arithmetic in scripts/weather-pick-lib.mjs. Run: node --test scripts/weather-pick.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { pickIndex, admitted, clusteredMean, interval90, verdictOf, dOf, isBoundary, rng, shuffled, Z90, ADMIT_MIN_SUM, BEAT_T, TIE_FLOOR } from "./weather-pick-lib.mjs";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test("registered constants", () => {
  assert.equal(ADMIT_MIN_SUM, 0.8);
  assert.equal(BEAT_T, 2);
  assert.equal(TIE_FLOOR, -0.03);
  close(Z90, 1.6448536, 1e-6);
});

test("pick selection takes the highest value", () => {
  assert.deepEqual(pickIndex([0.1, 0.5, 0.3]), { index: 1, tie: false });
  assert.deepEqual(pickIndex([0.9]), { index: 0, tie: false });
  assert.deepEqual(pickIndex([]), { index: -1, tie: false });
});

test("an exact tie at the top is flagged; a tie lower down is not", () => {
  assert.equal(pickIndex([0.4, 0.4, 0.2]).tie, true);
  assert.equal(pickIndex([0.2, 0.2, 0.5]).tie, false);
  assert.equal(pickIndex([0.4, 0.4000001]).tie, false);
});

test("admission needs prices summing to at least 0.80", () => {
  assert.equal(admitted([0.5, 0.3]), true);
  assert.equal(admitted([0.5, 0.29]), false);
  assert.equal(admitted([0.1, 0.2, 0.5]), true); // 0.8 with float noise
});

test("d is ours minus crowd", () => {
  assert.equal(dOf(true, false), 1);
  assert.equal(dOf(false, true), -1);
  assert.equal(dOf(true, true), 0);
  assert.equal(dOf(false, false), 0);
});

test("clustered standard error by date", () => {
  // two dates, each with two items; cluster sums of deviations: date1 (1-0.5)+(1-0.5)=1, date2 -1
  const items = [{ d: 1, x: 1 }, { d: 1, x: 1 }, { d: 2, x: 0 }, { d: 2, x: 0 }];
  const s = clusteredMean(items);
  assert.equal(s.n, 4);
  assert.equal(s.clusters, 2);
  close(s.mean, 0.5);
  close(s.se, Math.sqrt((2 / 1) * 2) / 4);
  close(s.t, 0.5 / s.se);
  // One item per date reduces to the ordinary sample SE of the mean.
  const xs = [1, 0, -1, 0, 1, 1];
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, v) => a + (v - m) ** 2, 0) / (xs.length - 1));
  close(clusteredMean(xs.map((x, i) => ({ d: i, x }))).se, sd / Math.sqrt(xs.length));
  assert.equal(clusteredMean([]).mean, null);
});

test("clustering widens the SE when same-date items move together", () => {
  const together = [], apart = [];
  for (let i = 0; i < 20; i++) { const x = i % 2; together.push({ d: i, x }, { d: i, x }); apart.push({ d: 2 * i, x }, { d: 2 * i + 1, x }); }
  assert.ok(clusteredMean(together).se > clusteredMean(apart).se);
});

test("90% interval", () => {
  const [lo, hi] = interval90(0.01, 0.02);
  close(lo, 0.01 - Z90 * 0.02);
  close(hi, 0.01 + Z90 * 0.02);
  assert.equal(interval90(null, 0.1), null);
});

test("the registered verdict rule", () => {
  const h = (mean, se) => ({ mean, se, t: se ? mean / se : null });
  assert.equal(verdictOf([h(0.06, 0.025), h(0.07, 0.03)]), "BEAT");
  assert.equal(verdictOf([h(0.06, 0.025), h(0.04, 0.03)]), "TIE"); // second half t 1.33
  assert.equal(verdictOf([h(0.0, 0.015), h(0.01, 0.02)]), "TIE"); // lower ends -0.0247, -0.0229
  assert.equal(verdictOf([h(0.0, 0.025), h(0.01, 0.02)]), "LOSES"); // first lower end -0.041
  assert.equal(verdictOf([h(-0.05, 0.02), h(0.1, 0.02)]), "LOSES");
  assert.equal(verdictOf([h(0.06, 0.025)]), "VOID");
});

test("boundary days: centre within 0.5 F of a range edge", () => {
  const ranges = [{ lo: 80, hi: 81 }, { lo: -Infinity, hi: 79 }, { lo: 82, hi: Infinity }];
  assert.equal(isBoundary(79.6, ranges), true); // edge 79.5
  assert.equal(isBoundary(80.5, ranges), false); // middle of 80-81, edges 79.5 and 81.5
  assert.equal(isBoundary(81.9, ranges), true); // edge 81.5
  assert.equal(isBoundary(70, ranges), false);
});

test("seeded shuffle is reproducible and a permutation", () => {
  const a = shuffled([1, 2, 3, 4, 5, 6], rng(7));
  const b = shuffled([1, 2, 3, 4, 5, 6], rng(7));
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort(), [1, 2, 3, 4, 5, 6]);
  const r = rng(1);
  for (let i = 0; i < 1000; i++) { const v = r(); assert.ok(v >= 0 && v < 1); }
});
