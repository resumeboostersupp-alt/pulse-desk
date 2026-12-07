import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as X from "./explosive-v3.ts";

const register = (JSON.parse(readFileSync(fileURLToPath(new URL("../../research/register.json", import.meta.url)), "utf8")) as { entries: Array<Record<string, string>> }).entries;
const entry = (id: string) => register.find((e) => e.id === id) as Record<string, string>;

const line = (n: number, f: (i: number) => number) => Float64Array.from({ length: n }, (_, i) => f(i));

test("the four register entries exist and name the lines the code uses", () => {
  for (const id of [X.V3_ID, X.DOWNSIDE_ID, X.ASSETS_ID, X.PEAD_ID]) assert.ok(entry(id), id);
  const p = entry(X.V3_ID).procedure;
  assert.match(p, /r\(63\) - SPY r\(63\)/);
  assert.match(p, /1\.5x the mean of t-24\.\.t-5, of t-54\.\.t-5 and of t-104\.\.t-5/);
  assert.match(p, /at least 0\.10 AND \|r\(20\)\| below 5%/);
  assert.match(p, /MFI\(14\) \(typical price \(H\+L\+C\)\/3\) at least 60 AND \|r\(10\)\| below 3%/);
  assert.match(p, /1\.5 x ATR20/);
  assert.match(p, /20th percentile of its own values over t-249\.\.t/);
  assert.match(p, /close t-21 \/ close t-252 - 1 in the date's top tenth/);
  assert.match(p, /at least 2 of 4 sources at z of 3 or more/);
  assert.match(p, /VIX close at least 25 or SPY at least 10% below/);
  assert.equal(X.LINES3.cmfMin, 0.1);
  assert.equal(X.LINES3.mfiMin, 60);
  assert.equal(X.LINES3.kcMult, 1.5);
  assert.equal(X.LINES3.atrPctMax, 0.2);
  assert.equal(X.LINES3.momLong, 252);
  assert.equal(X.LINES3.zMin, 3);
  assert.equal(X.LINES3.vixStress, 25);
  const d = entry(X.DOWNSIDE_ID).procedure;
  assert.match(d, /D3 close t at least 85% of the highest close t-59\.\.t/);
  assert.match(d, /D4 NOT ALREADY RAN = close t below 1\.25x/);
  const a = entry(X.ASSETS_ID);
  assert.match(a.labels, /X = 25% coins, 7% commodities, 5% stock indexes/);
  assert.deepEqual(X.CLASS_MOVE.coin, { h1: 0.1, h10: 0.25, h90: 0.5 });
  assert.deepEqual(X.CLASS_MOVE.commodity, { h1: 0.03, h10: 0.07, h90: 0.15 });
});

test("ret, ema and the MACD histogram", () => {
  const c = line(60, (i) => 100 + i);
  assert.ok(Math.abs(X.ret(c, 10, 10) - (110 / 100 - 1)) < 1e-12);
  assert.ok(Number.isNaN(X.ret(c, 5, 10)));
  const e = X.ema([1, 1, 1, 1], 3);
  assert.deepEqual(Array.from(e), [1, 1, 1, 1]);
  const h = X.macdHist(c);
  // A steady rise: the MACD line climbs toward a constant, so the histogram is positive early on.
  assert.ok(h[30] > 0);
});

test("relative volume needs every window at 1.5x and dollar volume up 25%", () => {
  const n = 130;
  const c = line(n, () => 10);
  const v = line(n, (i) => (i >= n - 5 ? 300 : 100));
  const b = { c, h: null, l: null, o: null, v };
  assert.equal(X.rvolAt(b, n - 1), true);
  const v2 = line(n, (i) => (i >= n - 5 ? 140 : 100));
  assert.equal(X.rvolAt({ ...b, v: v2 }, n - 1), false);
  assert.equal(X.rvolAt({ ...b, v: null }, n - 1), null);
  assert.equal(X.rvolAt(b, 50), null);
});

test("OBV divergence: volume on up days at a high while the price lags its own high", () => {
  const n = 130;
  // Price falls hard early in the 50-bar window, then creeps up on big volume without regaining the high.
  const c = line(n, (i) => (i < n - 50 ? 100 : i < n - 45 ? 100 - (i - (n - 50)) * 4 : 80 + (i - (n - 45)) * 0.2));
  const v = line(n, (i) => (i >= n - 45 ? 1000 : 10));
  const b = { c, h: null, l: null, o: null, v };
  assert.equal(X.obvDivergenceAt(b, n - 1), true);
  const up = line(n, (i) => 50 + i);
  assert.equal(X.obvDivergenceAt({ ...b, c: up }, n - 1), false);
});

test("Chaikin money flow and money-flow index", () => {
  const n = 30;
  const c = line(n, () => 10);
  const h = line(n, () => 10);
  const l = line(n, () => 9);
  const v = line(n, () => 100);
  // Closing at the high every day: flow +1.
  assert.ok(Math.abs(X.cmfAt({ c, h, l, o: null, v }, n - 1) - 1) < 1e-12);
  const rising = line(n, (i) => 10 + i);
  assert.equal(X.mfiAt({ c: rising, h: line(n, (i) => 10.5 + i), l: line(n, (i) => 9.5 + i), o: null, v }, n - 1), 100);
});

test("Keltner squeeze: a calm series whose range has shrunk to its low", () => {
  const n = 300;
  // Wide daily ranges for most of the year, then a tight, flat stretch.
  const c = line(n, (i) => 100 + (i < n - 30 ? 3 * Math.sin(i) : 0.05 * Math.sin(i)));
  const h = line(n, (i) => c[i] + (i < n - 30 ? 3 : 0.5));
  const l = line(n, (i) => c[i] - (i < n - 30 ? 3 : 0.5));
  const p = X.prepare({ c, h, l, o: null, v: null });
  assert.equal(X.keltnerSqueezeAt(p, n - 1), true);
  assert.ok(X.atrPercentile(p, n - 1) <= 0.2);
  assert.equal(X.keltnerSqueezeAt(p, 100), null);
});

test("higher lows under a ceiling", () => {
  const n = 100;
  const c = line(n, (i) => 90 + (i % 10) * 0.1 + Math.floor((i - (n - 30)) / 10) * 2);
  const h = Float64Array.from(c, (x) => x + 0.5);
  const l = Float64Array.from(c, (x) => x - 0.5);
  // A ceiling at 100 in t-60..t-21, tested twice in the last 20 sessions.
  for (let k = n - 60; k <= n - 21; k++) h[k] = 100;
  h[n - 5] = 99;
  h[n - 2] = 99.5;
  const b = { c, h, l, o: null, v: null };
  const lt = X.lowsAndTests(b, n - 1);
  assert.ok(lt);
  assert.equal(lt!.higher, 2);
  assert.ok(lt!.tests >= 2);
  assert.equal(X.higherLowsAt(b, n - 1), true);
});

test("12-1 momentum skips the last month", () => {
  const c = line(300, (i) => (i <= 299 - 21 ? 100 + i : 1));
  const m = X.mom12_1(c, 299);
  assert.ok(Math.abs(m - (c[299 - 21] / c[299 - 252] - 1)) < 1e-12);
});

test("anomaly: two sources at 3 sd", () => {
  const n = 300;
  const c = line(n, (i) => 100 * (1 + 0.001 * Math.sin(i)));
  c[n - 1] = c[n - 2] * 1.2;
  const v = line(n, (i) => (i === n - 1 ? 1e7 : 1000 + 10 * Math.sin(i)));
  const a = X.anomalyAt({ c, h: null, l: null, o: null, v }, n - 1);
  assert.deepEqual(a, { count: 2, of: 2 });
  assert.equal(X.anomalyFlag(a), true);
  assert.equal(X.anomalyFlag(X.anomalyAt({ c, h: null, l: null, o: null, v: null }, n - 1)), false);
  assert.equal(X.anomalyAt({ c, h: null, l: null, o: null, v }, 100), null);
});

test("topShare keeps the top fifth and leaves missing values null", () => {
  const out = X.topShare([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, NaN], 0.2);
  assert.deepEqual(out, [false, false, false, false, false, false, false, false, true, true, null]);
  assert.deepEqual(X.topShare([1, 2, NaN], 0.2, 5), [null, null, null]);
});

test("regime rule", () => {
  const up = line(300, (i) => 100 + i);
  assert.equal(X.regimeAt(up, 299, 15, 0.6), "trending");
  assert.equal(X.regimeAt(up, 299, 30, 0.6), "stressed");
  assert.equal(X.regimeAt(up, 299, 15, 0.4), "recovering");
  const down = line(300, (i) => 400 - i * 0.05);
  assert.equal(X.regimeAt(down, 299, 15, 0.6), "ranging");
  const crash = line(300, (i) => (i < 290 ? 100 : 85));
  assert.equal(X.regimeAt(crash, 299, 15, 0.6), "stressed");
  assert.equal(X.regimeAt(up, 100, 15, 0.6), null);
});

test("asset classes and the moves they are judged on", () => {
  assert.equal(X.assetGroup("SOL-USD", "crypto"), "coin");
  assert.equal(X.assetGroup("ES=F", "futures"), "index");
  assert.equal(X.assetGroup("ZN=F", "futures"), "rates");
  assert.equal(X.assetGroup("6E=F", "futures"), "currency");
  assert.equal(X.assetGroup("CL=F", "futures"), "commodity");
  assert.equal(X.assetGroup("BTC=F", "futures"), null);
  const c = line(300, (i) => 100 * Math.exp(0.01 * Math.sin(i)));
  assert.equal(X.moveFor("coin", 10, c, 299), 0.25);
  const m = X.moveFor("currency", 10, c, 299);
  assert.ok(Math.abs(m - 2 * X.dailySd(c, 299) * Math.sqrt(10)) < 1e-12);
});

test("assetFlags ranks within the class and needs five markets", () => {
  const base: X.AssetReading = { r63: 0, r20: 0, r20Prev: 0, r10: 0.01, r10Prev: 0, macdUp: true, rvol: null, obvDiv: null, cmfFlat: null, squeeze: false, higherLows: false, mom12: 0, anomaly: { count: 0, of: 3 }, sd: 0.01 };
  const rows = [0.1, 0.2, 0.3, 0.4, 0.5].map((x, k) => ({ ...base, r63: x, mom12: x, r20: x, r20Prev: k === 4 ? -0.5 : x }));
  const f = X.assetFlags(rows);
  assert.equal(f[4].A1, true);
  assert.equal(f[0].A1, false);
  assert.equal(f[4].A9, true);
  assert.equal(f[4].A2, true);
  assert.equal(f[0].A3, true);
  assert.equal(f[0].A10, false);
  assert.equal(X.assetFlags(rows.slice(0, 3))[2].A1, null);
});

test("reachedBy: up and down, and null past the end", () => {
  const c = [100, 104, 110, 89];
  assert.equal(X.reachedBy(c, 0, 2, 0.1), true);
  assert.equal(X.reachedBy(c, 0, 3, -0.1), true);
  assert.equal(X.reachedBy(c, 0, 1, 0.05), false);
  assert.equal(X.reachedBy(c, 2, 5, 0.1), null);
  assert.equal(X.reachedBy(c, 0, 2, NaN), null);
});
