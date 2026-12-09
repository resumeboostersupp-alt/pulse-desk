// Chart indicator maths against fixtures worked out by hand (the working is in each comment), with gaps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { adLine, adx, anchoredVwap, atr, bollinger, bollingerWidthPercentile, cmf, mfi, roc, classicPivots, donchian, ema, fibonacci, ichimoku, macd, obv, percentileOfLast, regime, rsi, sma, stochRsi, trueRange, volumeProfile, wilder } from "./indicators.ts";

const near = (got: number | null | undefined, want: number, eps = 1e-9, what = "") => {
  assert.ok(got != null && Math.abs(got - want) < eps, `${what} expected ${want}, got ${got}`);
};

test("SMA: warm-up and a gap in the window give null", () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  // The gap at index 1 sits in the windows ending at 1 and 2.
  assert.deepEqual(sma([1, null, 3, 4, 5, 6], 2), [null, null, null, 3.5, 4.5, 5.5]);
});

test("EMA: seeded with the SMA of the first n valid values, gaps skipped", () => {
  // alpha = 2/(3+1) = 0.5. Seed (2+4+6)/3 = 4 at index 2; then 4 + .5(8-4) = 6; 6 + .5(10-6) = 8.
  assert.deepEqual(ema([2, 4, 6, 8, 10], 3), [null, null, 4, 6, 8]);
  // The gap at index 2 is skipped: the seed (2+4+6)/3 = 4 lands on index 3; then 4 + .5(8-4) = 6.
  assert.deepEqual(ema([2, 4, null, 6, 8], 3), [null, null, null, 4, 6]);
  // Wilder alpha = 1/2: seed (2+4)/2 = 3 at index 1; 3 + .5(6-3) = 4.5.
  assert.deepEqual(wilder([2, 4, 6], 2), [null, 3, 4.5]);
});

test("RSI (Wilder) on a hand-worked series", () => {
  // Changes: +1, -0.5, +1, +0.5, -1. First three: avg gain 2/3, avg loss 1/6, RS 4, RSI 80.
  // Next (+0.5): gain (2/3*2 + .5)/3 = 11/18, loss (1/6*2)/3 = 1/9; RS 5.5; RSI 100 - 100/6.5.
  // Next (-1): gain (11/18*2)/3 = 11/27, loss (1/9*2 + 1)/3 = 11/27; RS 1; RSI 50.
  const r = rsi([10, 11, 10.5, 11.5, 12, 11], 3);
  assert.deepEqual(r.slice(0, 3), [null, null, null]);
  near(r[3], 80);
  near(r[4], 100 - 100 / 6.5);
  near(r[5], 50);
  // A gap carries the last valid close: [10, null, 11, ...] reads the change 10 -> 11.
  const g = rsi([10, null, 11, 10.5, 11.5], 3);
  assert.equal(g[1], null);
  near(g[4], 80);
  // No losses at all reads 100; a flat series reads 50.
  near(rsi([1, 2, 3, 4], 3)[3], 100);
  near(rsi([5, 5, 5, 5], 3)[3], 50);
});

test("MACD: both EMAs seeded with their SMA, the signal seeded with the first MACD values", () => {
  // fast 2 (alpha 2/3), slow 3 (alpha 1/2), signal 2, closes doubling.
  // EMA2: 1.5, 19/6, 115/18, 691/54, 4147/162. EMA3: 7/3, 31/6, 127/12, 511/24.
  // MACD: 5/6, 11/9, 239/108, 2791/648. Signal: seed (5/6 + 11/9)/2 = 37/36 at index 3; then 589/324 at index 4.
  const m = macd([1, 2, 4, 8, 16, 32], 2, 3, 2);
  assert.equal(m.macd[1], null);
  near(m.macd[2], 5 / 6);
  near(m.macd[3], 11 / 9);
  near(m.macd[4], 239 / 108);
  near(m.macd[5], 2791 / 648);
  assert.equal(m.signal[2], null);
  near(m.signal[3], 37 / 36);
  near(m.signal[4], 589 / 324);
  near(m.hist[4], 32 / 81);
});

test("Bollinger uses the population standard deviation", () => {
  // [1,2,3]: mean 2, variance 2/3. [2,3,5]: mean 10/3, variance 14/9.
  const b = bollinger([1, 2, 3, 5], 3, 2);
  const sd1 = Math.sqrt(2 / 3);
  near(b.mid[2], 2);
  near(b.upper[2], 2 + 2 * sd1);
  near(b.lower[2], 2 - 2 * sd1);
  near(b.pctB[2], (3 - (2 - 2 * sd1)) / (4 * sd1));
  const sd2 = Math.sqrt(14 / 9);
  near(b.upper[3], 10 / 3 + 2 * sd2);
  near(b.pctB[3], (5 - (10 / 3 - 2 * sd2)) / (4 * sd2));
  assert.equal(b.mid[1], null);
});

test("True range and ATR (Wilder)", () => {
  const h = [10, 11, 12, 14, 13];
  const l = [8, 9, 10, 11, 9];
  const c = [9, 10.5, 11, 13, 10];
  // TR: 2; max(2, |11-9|, |9-9|) = 2; max(2, 1.5, .5) = 2; max(3, |14-11|, 0) = 3; max(4, 0, |9-13|) = 4.
  assert.deepEqual(trueRange(h, l, c), [2, 2, 2, 3, 4]);
  // ATR3: seed 2 at index 2; (2*2 + 3)/3 = 7/3; (7/3*2 + 4)/3 = 26/9.
  const a = atr(h, l, c, 3);
  assert.deepEqual(a.slice(0, 2), [null, null]);
  near(a[2], 2);
  near(a[3], 7 / 3);
  near(a[4], 26 / 9);
});

test("ADX with +DI and -DI on a hand-worked series", () => {
  const h = [10, 11, 12, 11, 10];
  const l = [8, 9, 10, 8, 7];
  const c = [9, 10, 11, 9, 8];
  // n = 2. Bar 1: +DM 1, TR 2. Bar 2: +DM 1, TR 2 -> sums TR 4, +DM 2, -DM 0: +DI 50, -DI 0, DX 100.
  // Bar 3: -DM 2, TR 3 -> TR 4-2+3 = 5, +DM 2-1 = 1, -DM 2: +DI 20, -DI 40, DX 100*20/60; ADX (100 + 33.33)/2.
  // Bar 4: -DM 1, TR 3 -> TR 5.5, +DM .5, -DM 2: +DI 100/11, -DI 400/11, DX 60; ADX (66.67 + 60)/2.
  const r = adx(h, l, c, 2);
  near(r.plusDI[2], 50);
  near(r.minusDI[2], 0);
  assert.equal(r.adx[2], null);
  near(r.plusDI[3], 20);
  near(r.minusDI[3], 40);
  near(r.adx[3], (100 + 100 / 3) / 2);
  near(r.plusDI[4], 100 / 11);
  near(r.minusDI[4], 400 / 11);
  near(r.adx[4], ((100 + 100 / 3) / 2 + 60) / 2);
});

test("OBV adds up-day volume and subtracts down-day volume; a gap is skipped", () => {
  assert.deepEqual(obv([10, 11, 11, 10, 12], [100, 200, 300, 400, 500]), [0, 200, 200, -200, 300]);
  assert.deepEqual(obv([10, null, 11, 10], [100, 200, 300, 400]), [0, null, 300, -100]);
});

test("Ichimoku: spans drawn 26 (here 2) bars ahead, the lagging line 2 bars behind", () => {
  const h = [10, 12, 11, 13, 14, 12];
  const l = [8, 9, 9, 10, 11, 10];
  const c = [9, 11, 10, 12, 13, 11];
  const k = ichimoku(h, l, c, 2, 3, 4, 2);
  // Tenkan(2): -, 10, 10.5, 11, 12, 12. Kijun(3): -, -, 10, 11, 11.5, 12. B(4): -, -, -, 10.5, 11.5, 11.5.
  assert.deepEqual(k.tenkan, [null, 10, 10.5, 11, 12, 12]);
  assert.deepEqual(k.kijun, [null, null, 10, 11, 11.5, 12]);
  assert.deepEqual(k.spanA, [null, null, null, null, 10.25, 11]);
  assert.deepEqual(k.spanB, [null, null, null, null, null, 10.5]);
  assert.deepEqual(k.chikou, [10, 12, 13, 11, null, null]);
});

test("Donchian, VWAP, pivots, Fibonacci, volume profile", () => {
  const d = donchian([1, 5, 3, 2], [1, 2, 0.5, 1], 2, true);
  assert.deepEqual(d.upper, [null, null, 5, 5]);
  assert.deepEqual(d.lower, [null, null, 1, 0.5]);
  // Typical prices 10 and 11, volumes 100 and 300: (1000 + 3300) / 400.
  assert.deepEqual(anchoredVwap([11, 12], [9, 10], [10, 11], [100, 300], 0), [10, 10.75]);
  assert.deepEqual(anchoredVwap([11, 12], [9, 10], [10, 11], [100, 300], 1), [null, 11]);
  assert.deepEqual(classicPivots(12, 8, 10), { p: 10, r1: 12, s1: 8, r2: 14, s2: 6, r3: 16, s3: 4 });
  assert.equal(classicPivots(null, 8, 10), null);
  near(fibonacci(110, 100).find((f) => f.level === 0.618)?.price, 103.82);
  assert.deepEqual(fibonacci(100, 100), []);
  const vp = volumeProfile([10, 20, 15, null], [1, 2, 3, 4], 2);
  assert.deepEqual(vp, [{ lo: 10, hi: 15, volume: 1 }, { lo: 15, hi: 20, volume: 5 }]);
});

test("Stochastic RSI stays in 0..100 and a flat RSI reads 50", () => {
  const closes = Array.from({ length: 60 }, (_, i) => 100 + 10 * Math.sin(i / 4));
  const s = stochRsi(closes);
  for (const v of [...s.raw, ...s.k, ...s.d]) if (v != null) assert.ok(v >= -1e-9 && v <= 100 + 1e-9, `out of range: ${v}`);
  assert.ok(s.d.some((v) => v != null));
  assert.equal(stochRsi(Array(40).fill(5)).raw.at(-1), 50);
});

test("Regime: trend, volatility percentile, drawdown", () => {
  assert.equal(percentileOfLast([1, 2, 3, 4], 10, 3), 1);
  assert.equal(percentileOfLast([1, 2, 3, 4], 10, 4), null);
  const closes = Array.from({ length: 260 }, (_, i) => 100 + i / 2);
  closes[259] = 300; // a high
  closes.push(270); // a 10% fall from it
  const highs = closes.map((c) => c * 1.01);
  const lows = closes.map((c) => c * 0.99);
  const r = regime(highs, lows, closes);
  near(r.drawdown, -0.1);
  assert.ok(r.vs200 != null && r.vs200 > 0);
  assert.ok(r.trend === "up" || r.trend === "sideways");
  assert.equal(regime([], [], []).trend, null);
});

// ------------------------------------------------------------------ swing round 2 additions (2026-12-08)

test("ROC is a fraction of the close n bars earlier; a gap at either end gives null", () => {
  // 110/100 - 1 = 0.1; 99/110 - 1 = -0.1.
  const r = roc([100, 110, 99], 1);
  assert.equal(r[0], null);
  near(r[1], 0.1);
  near(r[2], -0.1);
  assert.deepEqual(roc([100, null, 120], 1), [null, null, null]);
  near(roc([100, null, 120], 2)[2], 0.2);
});

test("A/D line and CMF from Chaikin's money-flow multiplier, by hand", () => {
  // Bar 0: H 10 L 8 C 9.5 V 100: ((9.5-8) - (10-9.5)) / 2 = 0.5 -> flow 50.
  // Bar 1: H 11 L 9 C 9 V 200: ((9-9) - (11-9)) / 2 = -1 -> flow -200.
  // Bar 2: H 12 L 10 C 12 V 100: +1 -> flow 100.
  // Bar 3: H 10 L 10 C 10 V 50: no range -> multiplier 0 -> flow 0.
  const h = [10, 11, 12, 10];
  const l = [8, 9, 10, 10];
  const c = [9.5, 9, 12, 10];
  const v = [100, 200, 100, 50];
  assert.deepEqual(adLine(h, l, c, v), [50, -150, -50, -50]);
  // CMF(3) at bar 2: (50 - 200 + 100) / (100 + 200 + 100) = -0.125; at bar 3: (-200 + 100 + 0) / 350.
  const m = cmf(h, l, c, v, 3);
  assert.deepEqual(m.slice(0, 2), [null, null]);
  near(m[2], -0.125);
  near(m[3], -100 / 350);
  // A gap inside the window gives null there; the A/D line skips it and carries on.
  assert.deepEqual(adLine([10, null, 12], [8, 9, 10], [9.5, 9, 12], [100, 200, 100]), [50, null, 150]);
  assert.equal(cmf([10, null, 12], [8, 9, 10], [9.5, 9, 12], [100, 200, 100], 2)[2], null);
});

test("MFI: plain sums of positive and negative typical-price flow over n bars", () => {
  // Typical prices: (10+8+9)/3 = 9; (11+9+10)/3 = 10 (up, flow 10 x 200 = 2000); (10+8+9)/3 = 9 (down, 9 x 100 = 900);
  // (12+10+11)/3 = 11 (up, 11 x 300 = 3300).
  const h = [10, 11, 10, 12];
  const l = [8, 9, 8, 10];
  const c = [9, 10, 9, 11];
  const v = [50, 200, 100, 300];
  const m = mfi(h, l, c, v, 3);
  assert.deepEqual(m.slice(0, 3), [null, null, null]);
  // Positive 2000 + 3300 = 5300, negative 900: 100 - 100 / (1 + 5300/900).
  near(m[3], 100 - 100 / (1 + 5300 / 900));
  // No falling bar in the window reads 100; n = 2 at bar 2 has one up (2000) and one down (900).
  near(mfi(h, l, c, v, 1)[1], 100);
  near(mfi(h, l, c, v, 2)[2], 100 - 100 / (1 + 2000 / 900));
});

test("Bollinger width percentile: the share of earlier widths below the current one", () => {
  // n = 2, k = 2: the width is 4 x sd / mean of two closes = 2 x |a - b| / mean.
  // Closes 10, 12, 12, 13, 13, 16 -> widths at 1..5: 4/11, 0, 2/12.5, 0, 6/14.5.
  const closes = [10, 12, 12, 13, 13, 16];
  const w = bollinger(closes, 2, 2).width;
  near(w[1], 4 / 11);
  near(w[3], 2 / 12.5);
  const p = bollingerWidthPercentile(closes, 2, 2, 10, 2);
  // Bar 3 (0.16): earlier widths 0.3636 and 0 -> one of two below -> 0.5.
  near(p[3], 0.5);
  // Bar 4 (0): none of the three earlier widths is below 0 -> 0.
  near(p[4], 0);
  // Bar 5 (0.4138): all four earlier widths are below -> 1.
  near(p[5], 1);
  // Fewer than `min` earlier widths gives null.
  assert.equal(p[2], null);
});
