// Checks of the pure arithmetic in scripts/backtest-bet-range.mjs (register entry 2026-12-02-bet-price-range).
// Run: node --test scripts/bet-range.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  logit, invlogitCents, priceBand, timeBand, pinball, meanPinball, quantile7, normInv, y0Quantiles, modelQuantiles, y1Quantiles,
  ewmaPath, twoWayMean, targetAt, coverBits, LEVELS,
} from "./backtest-bet-range.mjs";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test("logit and its inverse round-trip in cents", () => {
  close(logit(50), 0);
  for (const c of [3, 20, 50, 81.5, 97]) close(invlogitCents(logit(c)), c, 1e-9);
});

test("bands: ten 10-cent price bands and four time-left bands", () => {
  assert.equal(priceBand(3), 0); assert.equal(priceBand(10), 1); assert.equal(priceBand(97), 9); assert.equal(priceBand(100), 9);
  assert.equal(timeBand(25.5), 0); assert.equal(timeBand(48), 1); assert.equal(timeBand(167.9), 1); assert.equal(timeBand(168), 2); assert.equal(timeBand(720), 3);
});

test("pinball loss", () => {
  close(pinball(10, 8, 0.9), 0.9 * 2);
  close(pinball(5, 8, 0.9), 0.1 * 3);
  close(pinball(8, 8, 0.25), 0);
  // mean over the six registered levels for a point forecast equals mean(|y-q| x weight)
  const qs = LEVELS.map(() => 50);
  close(meanPinball(60, qs), (10 * LEVELS.reduce((a, l) => a + l, 0)) / 6);
});

test("type 7 quantile", () => {
  const s = [1, 2, 3, 4, 5];
  close(quantile7(s, 0), 1); close(quantile7(s, 1), 5); close(quantile7(s, 0.5), 3); close(quantile7(s, 0.1), 1.4);
});

test("inverse normal", () => {
  close(normInv(0.975), 1.959963984540054, 1e-6); close(normInv(0.1), -1.2815515655446004, 1e-6); close(normInv(0.5), 0, 1e-9);
});

test("Y0: price-space normal, SD sqrt(p(1-p) h / time left), clipped", () => {
  const q = y0Quantiles(50, 24, 96); // sd = sqrt(0.25 * 0.25) = 0.25 -> 25 cents
  close(q[4], 50 + 25 * 1.2815515655446004, 1e-4);
  const qc = y0Quantiles(95, 24, 25); // wide, upper quantiles clipped at 100
  assert.equal(qc[5], 100);
  assert.ok(qc[0] >= 0);
});

test("model quantiles are monotone, inside (0, 100) and centred in logit space", () => {
  const zq = [-2, -1.2, -0.6, 0.6, 1.2, 2];
  const q = modelQuantiles(90, 0.5, zq);
  for (let k = 1; k < q.length; k++) assert.ok(q[k] > q[k - 1]);
  assert.ok(q[0] > 0 && q[5] < 100);
  close(logit(q[3]) - logit(90), 0.3, 1e-9);
});

test("Y1 adds the cell's change quantiles and clips", () => {
  assert.deepEqual(y1Quantiles(95, [-10, -2, 0, 1, 3, 8]), [85, 93, 95, 96, 98, 100]);
});

test("EWMA: seeded with the mean of the first 24 per-hour values, then lambda 0.94", () => {
  // 26 hourly points alternating 50 / 60 cents, one hour apart
  const ends = Array.from({ length: 26 }, (_, k) => k), cents = ends.map((k) => (k % 2 ? 60 : 50));
  const x = (logit(60) - logit(50)) ** 2;
  const e = ewmaPath(ends, cents);
  assert.ok(Number.isNaN(e[23]));
  close(e[24], x);
  close(e[25], 0.94 * x + 0.06 * x);
  // a 4-hour gap divides the squared move by 4
  const e2 = ewmaPath([...ends.slice(0, 25), 28], [...cents.slice(0, 25), 60]);
  close(e2[25], 0.94 * x + 0.06 * ((logit(60) - logit(50)) ** 2) / 4);
});

test("two-way clustered mean: equal weights, distinct clusters reduce to the plain mean and a sensible SE", () => {
  const x = [1, 2, 3, 4], w = [1, 1, 1, 1];
  const r = twoWayMean(x, w, ["a", "b", "c", "d"], [1, 2, 3, 4]);
  close(r.mean, 2.5);
  // all clusters distinct: V = VA + VB - VI = VA, i.e. the HC variance with n/(n-1): sum((x-mean)^2)/n^2 * n/(n-1)
  close(r.se, Math.sqrt(((1.5 ** 2 + 0.5 ** 2) * 2) / 16 * (4 / 3)), 1e-12);
  // weights change the mean
  close(twoWayMean([0, 10], [3, 1], ["a", "b"], [1, 2]).mean, 2.5);
});

test("target: last two-sided price, or last fill when settled in the window", () => {
  const HOUR = 3600000;
  const mk = (rows) => ({ n: rows.length, hour: rows.map((r) => r[0]), yN: rows.map((r) => r[1]), nN: rows.map((r) => r[2]), yP: rows.map((r) => r[3]), nP: rows.map((r) => r[4]), last: rows.map((r) => r[5]), mn: rows.map((r) => r[6]), mx: rows.map((r) => r[7]) });
  // hours 100..130; snapshot t = hour 105, target T = hour 129
  const H = mk([[104, 3, 3, 40, 42, 41, 40, 42], [110, 2, 1, 50, 52, 51, 50, 52], [120, 1, 0, 60, 0, 60, 60, 60], [129, 1, 1, 70, 70, 70, 70, 70]]);
  // last two-sided hour closing at or before 129 is hour 110 (hour 129 closes at 130); hour 120 is one-sided
  assert.deepEqual(targetAt(H, 105 * HOUR, 129 * HOUR, 200 * HOUR), { y: 51, settled: false });
  // stopped trading before T -> last fill price, settled
  assert.deepEqual(targetAt(H, 105 * HOUR, 129 * HOUR, 121 * HOUR), { y: 60, settled: true });
  // a fill at 98 inside the window -> settled
  const H2 = mk([[104, 3, 3, 40, 42, 41, 40, 42], [110, 1, 1, 90, 96, 97, 90, 98]]);
  assert.deepEqual(targetAt(H2, 105 * HOUR, 129 * HOUR, 300 * HOUR), { y: 97, settled: true });
  // an extreme fill BEFORE the snapshot does not settle the unit
  const H3 = mk([[100, 1, 1, 2, 2, 2, 2, 2], [104, 3, 3, 40, 42, 41, 40, 42]]);
  assert.deepEqual(targetAt(H3, 105 * HOUR, 129 * HOUR, 300 * HOUR), { y: 41, settled: false });
});

test("coverage bits use inclusive 50/80/95 ranges", () => {
  const q = [10, 20, 30, 70, 80, 90];
  assert.equal(coverBits(50, q, 0), 0b111);
  assert.equal(coverBits(20, q, 0), 0b110);
  assert.equal(coverBits(85, q, 3), 0b100 << 3);
  assert.equal(coverBits(95, q, 6), 0);
});
