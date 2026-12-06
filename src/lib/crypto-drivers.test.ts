import { test } from "node:test";
import assert from "node:assert/strict";
import {
  armA, atOrBefore, coinFeatureRows, combo4, dayFromIso, fitLogistic, fitQuantile, forecastRow, fund7, isoDay, net30, onDay, parseChainTvl, parseFeesChart, parseFng,
  parseStables, parseYahooDaily, pctRank, percentileColumn, predictLogistic, predictLinear, quantile, rawInputs, fitScaler, scale, solve, WEIGHTS, FEATURES, INPUTS,
  LLAMA_CHAIN, LLAMA_PROTOCOL, type DayCandle, type FrozenHorizon, type Market, type Series,
} from "./crypto-drivers.ts";
import { mulberry32 } from "./coin-flow-forward.ts";
import { BOARD_COIN_IDS } from "./market-lists.ts";

const D0 = dayFromIso("2024-01-01");

test("parsers read the shapes learned on 2026-12-06 and drop junk", () => {
  assert.deepEqual(parseFng({ data: [{ value: "8", timestamp: "1796515200" }, { value: "x", timestamp: "1" }, { value: "9", timestamp: "1796428800" }] }), [[dayFromIso("2026-12-05"), 9], [dayFromIso("2026-12-06"), 8]]);
  assert.deepEqual(parseChainTvl([{ date: 1506470400, tvl: 0 }, { date: 1506556800, tvl: 5 }]), [[17437, 5]]);
  assert.deepEqual(parseFeesChart({ totalDataChart: [[1522022400, 141], [1522108800, 0], ["bad", 3]] }), [[17616, 141], [17617, 0]]);
  assert.deepEqual(parseStables([{ date: "1511913600", totalCirculatingUSD: { peggedUSD: 110105 } }, { date: "1512000000", totalCirculatingUSD: {} }]), [[17499, 110105]]);
  assert.deepEqual(parseYahooDaily({ chart: { result: [{ timestamp: [1700000000, 1700086400], indicators: { quote: [{ close: [104.1, null] }] } }] } }), [[19675, 104.1]]);
  assert.deepEqual(parseFng(null), []);
  assert.deepEqual(parseFeesChart({}), []);
});

test("atOrBefore and onDay", () => {
  const s: Series = [[10, 1], [12, 2], [15, 3]];
  assert.equal(atOrBefore(s, 9), null);
  assert.equal(atOrBefore(s, 13), 2);
  assert.equal(atOrBefore(s, 99), 3);
  assert.equal(onDay(s, 12), 2);
  assert.equal(onDay(s, 13), null);
});

test("net30 uses values dated the day before, TVL and fees averaged", () => {
  const tvl: Series = [[100 - 31, 100], [100 - 1, 110], [100, 999]];
  const fees: Series = [];
  for (let d = 40; d < 100; d++) fees.push([d, d >= 70 ? 2 : 1]);
  const v = net30(100, tvl, fees)!;
  assert.ok(Math.abs(v - (Math.log(1.1) + Math.log(2)) / 2) < 1e-12);
  assert.equal(net30(100, undefined, undefined), null);
  assert.ok(Math.abs(net30(100, tvl, undefined)! - Math.log(1.1)) < 1e-12);
});

test("fund7 needs 120 of the 168 hours", () => {
  const end = (D0 + 1) * 86400_000;
  const rows: Array<[number, number]> = [];
  for (let h = 0; h < 168; h++) rows.push([end - h * 3600_000, 0.0001]);
  assert.ok(Math.abs(fund7(D0, rows)! - 0.0001) < 1e-15);
  assert.equal(fund7(D0, rows.slice(0, 100)), null);
  assert.equal(fund7(D0, undefined), null);
});

function synth(days: number, seed = 1): { candles: DayCandle[]; market: Market } {
  const r = mulberry32(seed);
  const candles: DayCandle[] = [];
  let p = 100;
  const fng: Series = [], dxy: Series = [], tnx: Series = [], stables: Series = [];
  for (let i = 0; i < days; i++) {
    const day = D0 + i;
    p *= Math.exp((r() - 0.5) * 0.06);
    candles.push({ day, close: p, volume: 1000 + r() * 500 });
    fng.push([day, Math.round(r() * 100)]);
    dxy.push([day, 100 + r()]);
    tnx.push([day, 4 + r()]);
    stables.push([day, 1e11 * (1 + i / 1000)]);
  }
  return { candles, market: { fng, dxy, tnx, stables } };
}

test("feature rows: start after 90 days, past-only windows, every feature defined where its input is", () => {
  const { candles, market } = synth(300);
  const rows = coinFeatureRows({ candles }, market);
  assert.equal(rows[0].day, D0 + 90);
  assert.equal(rows.length, 210);
  const last = rows[rows.length - 1];
  const c = candles[candles.length - 1], c7 = candles[candles.length - 8], c30 = candles[candles.length - 31];
  assert.ok(Math.abs(last.f.MOM7! - Math.log(c.close / c7.close)) < 1e-12);
  assert.ok(Math.abs(last.f.MOM30! - Math.log(c.close / c30.close)) < 1e-12);
  assert.ok(last.f.UPVOL7! >= -1 && last.f.UPVOL7! <= 1);
  assert.equal(last.f.NET30, null);
  assert.equal(last.f.FUND7, null);
  assert.equal(last.f.FNG, market.fng[market.fng.length - 1][1]);
  assert.ok(last.vol90 > 0);
  // the future does not leak: rows up to a day are identical when later candles are removed
  const cut = coinFeatureRows({ candles: candles.slice(0, 250) }, market);
  assert.deepEqual(cut[cut.length - 1], rows.find((x) => x.day === cut[cut.length - 1].day));
});

test("feature rows skip days before the first feature day and days without a Fear and Greed value", () => {
  const { candles, market } = synth(200);
  const noFng = { ...market, fng: market.fng.filter(([d]) => d !== D0 + 150) };
  const rows = coinFeatureRows({ candles }, noFng);
  assert.ok(!rows.some((r) => r.day === D0 + 150));
});

test("percentiles: ties count half, 0.5 below 180 values, window of the 365 days before", () => {
  assert.equal(pctRank(5, [1, 2, 3]), 0.5);
  const w = Array.from({ length: 200 }, (_, i) => i);
  assert.equal(pctRank(100, w), (100 + 0.5) / 200);
  assert.equal(pctRank(null, w), 0.5);
  const rows = Array.from({ length: 400 }, (_, i) => ({ day: i, close: 1, vol90: 1, f: Object.fromEntries(FEATURES.map((k) => [k, i])) as never }));
  const col = percentileColumn(rows, "MOM7");
  assert.equal(col[100], 0.5);
  assert.equal(col[399], 1);
});

test("arm A: the owner's weights, neutral 0.5 when nothing is known, bullish readings raise it", () => {
  assert.equal(Object.values(WEIGHTS).reduce((s, x) => s + x, 0), 100);
  assert.equal(armA({}).score, 0.5);
  const bull = armA({ UPVOL7: 1, STABLE30: 1, NET30: 1, ILLIQ: 0, FUND7: 0, DXY30: 0, TNX30: 0, FNG: 0 });
  assert.ok(Math.abs(bull.score - (20 + 15 + 15 + 15 + 10 + 5 + 0.5 * 20) / 100) < 1e-12);
  assert.equal(bull.drivers.news, 0.5);
  const bear = armA({ UPVOL7: 0, STABLE30: 0, NET30: 0, ILLIQ: 1, FUND7: 1, DXY30: 1, TNX30: 1, FNG: 1 });
  assert.ok(Math.abs(bear.score - 0.1) < 1e-12);
});

test("combo parts", () => {
  const f = Object.fromEntries(FEATURES.map((k) => [k, null])) as Record<(typeof FEATURES)[number], number | null>;
  assert.deepEqual(combo4(f, null), { network: null, spotVolume: null, funding: null, macro: null });
  assert.deepEqual(combo4({ ...f, NET30: 0.1, VOLTREND: -0.1, FUND7: 0.0001, DXY30: -0.01 }, 0.95), { network: true, spotVolume: false, funding: false, macro: true });
});

test("solve, logistic and quantile fits recover known answers", () => {
  assert.deepEqual(solve([[2, 0], [0, 4]], [2, 8]), [1, 2]);
  const r = mulberry32(7);
  const X: number[][] = [], y: number[] = [], z: number[] = [];
  for (let i = 0; i < 4000; i++) {
    const x = r() * 4 - 2;
    X.push([x]);
    y.push(r() < 1 / (1 + Math.exp(-(0.3 + 1.2 * x))) ? 1 : 0);
    z.push(1 + 2 * x + (r() - 0.5));
  }
  const b = fitLogistic(X, y, 0);
  assert.ok(Math.abs(b[0] - 0.3) < 0.15 && Math.abs(b[1] - 1.2) < 0.15, `logistic ${b}`);
  const ridge = fitLogistic(X, y, 1e6);
  assert.ok(Math.abs(ridge[1]) < 0.01, "a huge ridge shrinks the slope, not the intercept");
  const q = fitQuantile(X, z, 0.5);
  assert.ok(Math.abs(q[0] - 1) < 0.05 && Math.abs(q[1] - 2) < 0.05, `median ${q}`);
  const q9 = fitQuantile(X, z, 0.9);
  assert.ok(Math.abs(q9[0] - 1.4) < 0.06, `q90 ${q9}`);
  assert.ok(Math.abs(predictLogistic([0, 1], [0]) - 0.5) < 1e-12);
  assert.equal(predictLinear([1, 2], [3]), 7);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
});

test("scaler and inputs: missing features become 0 after scaling and raise their flags", () => {
  const f = Object.fromEntries(FEATURES.map((k) => [k, 1])) as Record<(typeof FEATURES)[number], number | null>;
  const raw = rawInputs({ ...f, NET30: null, FUND7: null });
  assert.equal(raw.length, INPUTS.length);
  assert.equal(raw[INPUTS.indexOf("NET30_MISSING")], 1);
  const sc = fitScaler([[1, NaN], [3, 2], [5, 4]]);
  assert.deepEqual(sc.mean, [3, 3]);
  assert.deepEqual(scale([NaN, 3], sc), [0, 0]);
});

test("forecastRow applies frozen coefficients", () => {
  const f = Object.fromEntries(FEATURES.map((k) => [k, 0])) as Record<(typeof FEATURES)[number], number | null>;
  const k = INPUTS.length;
  const frozen: FrozenHorizon[] = [{ h: 7, base: 0.52, momentum: { scaler: { mean: [0], sd: [1] }, b: [0, 1] }, armA: [0, 2], armB: { scaler: { mean: new Array(k).fill(0), sd: new Array(k).fill(1) }, b: new Array(k + 1).fill(0) }, quant: { scaler: { mean: new Array(k).fill(0), sd: new Array(k).fill(1) }, b: { "0.1": [-1, ...new Array(k).fill(0)], "0.5": [0, ...new Array(k).fill(0)], "0.9": [1, ...new Array(k).fill(0)] } }, quantBaseline: { "0.1": -1, "0.5": 0, "0.9": 1 } }];
  const [fc] = forecastRow({ f, vol90: 0.02 }, 0.75, frozen);
  assert.equal(fc.base, 0.52);
  assert.equal(fc.momentum, 0.5);
  assert.ok(Math.abs(fc.pA - 1 / (1 + Math.exp(-0.5))) < 1e-12);
  assert.equal(fc.pB, 0.5);
  assert.ok(Math.abs(fc.q90! - 0.02 * Math.sqrt(7)) < 1e-12);
});

test("maps name only coins on the board, and dates format", () => {
  const board = new Set(BOARD_COIN_IDS.map((x) => x.replace(/-USD$/, "")));
  for (const c of [...Object.keys(LLAMA_CHAIN), ...Object.keys(LLAMA_PROTOCOL)]) assert.ok(board.has(c), c);
  assert.equal(isoDay(dayFromIso("2026-12-07")), "2026-12-07");
});
