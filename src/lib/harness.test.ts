import { test } from "node:test";
import assert from "node:assert/strict";
import {
  benjaminiHochberg,
  blendWithMarket,
  blockBootstrapMean,
  deflatedSharpe,
  gbtFit,
  gbtPredict,
  holm,
  isotonicFit,
  mulberry32,
  neweyWestT,
  normCdf,
  normInv,
  olsFit,
  plattFit,
  regressionGain,
  reliability,
  ridgeFit,
  wilson,
} from "./harness.ts";

test("normal CDF and its inverse agree", () => {
  for (const p of [0.001, 0.025, 0.3, 0.5, 0.8, 0.975, 0.999]) assert.ok(Math.abs(normCdf(normInv(p)) - p) < 1e-6);
  assert.ok(Math.abs(normInv(0.975) - 1.959964) < 1e-5);
});

test("Newey-West with lag 0 is the ordinary t; positive autocorrelation widens the error", () => {
  const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const r0 = neweyWestT(xs, 0);
  const m = 5.5;
  const v = xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length;
  assert.ok(Math.abs((r0.se as number) - Math.sqrt(v / xs.length)) < 1e-12);
  const r3 = neweyWestT(xs, 3);
  assert.ok((r3.se as number) > (r0.se as number));
});

test("Benjamini-Hochberg matches the textbook example and treats unscored as 1", () => {
  const { adjusted, survives } = benjaminiHochberg([0.01, 0.04, 0.03, 0.005], 0.05);
  assert.deepEqual(adjusted.map((x) => Math.round(x * 1e6) / 1e6), [0.02, 0.04, 0.04, 0.02]);
  assert.deepEqual(survives, [true, true, true, true]);
  const b = benjaminiHochberg([0.01, null], 0.05);
  assert.deepEqual(b.adjusted, [0.02, 1]);
  assert.deepEqual(holm([0.01, 0.04, 0.03]).map((x) => Math.round(x * 1e6) / 1e6), [0.03, 0.06, 0.06]);
});

test("deflated Sharpe falls as the number of tries grows", () => {
  const rnd = mulberry32(7);
  const xs = Array.from({ length: 240 }, () => 0.002 + 0.04 * (rnd() - 0.5));
  const one = deflatedSharpe(xs, 1)!;
  const many = deflatedSharpe(xs, 100)!;
  assert.ok(one.dsr > many.dsr);
  assert.equal(one.sr0, 0);
  assert.ok(many.sr0 > 0);
});

test("stationary bootstrap interval covers the mean", () => {
  const rnd = mulberry32(3);
  const xs = Array.from({ length: 300 }, () => rnd() - 0.4);
  const b = blockBootstrapMean(xs, { block: 10, draws: 500, seed: 1 });
  assert.ok(b.lo < b.mean && b.mean < b.hi);
  assert.ok(b.lo > 0);
});

test("Wilson and reliability", () => {
  const w = wilson(5, 10);
  assert.ok(Math.abs((w.lo as number) - 0.2366) < 1e-3 && Math.abs((w.hi as number) - 0.7634) < 1e-3);
  const rel = reliability([0.05, 0.15, 0.95, 0.96], [0, 0, 1, 1], 10);
  assert.equal(rel[0].n, 1);
  assert.equal(rel[9].n, 2);
  assert.equal(rel[9].rate, 1);
  assert.equal(rel[5].meanP, null);
});

test("Platt recovers a known miscalibration; isotonic is monotone", () => {
  const rnd = mulberry32(11);
  const ps: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < 5000; i++) {
    const p = 0.05 + 0.9 * rnd();
    // The truth is sharper than p: logit(true) = 2 logit(p).
    const z = 2 * Math.log(p / (1 - p));
    ps.push(p);
    ys.push(rnd() < 1 / (1 + Math.exp(-z)) ? 1 : 0);
  }
  const pl = plattFit(ps, ys);
  assert.ok(Math.abs(pl.b - 2) < 0.2, `b ${pl.b}`);
  assert.ok(Math.abs(pl.a) < 0.15);
  const iso = isotonicFit(ps, ys);
  for (let i = 1; i < iso.values.length; i++) assert.ok(iso.values[i] >= iso.values[i - 1]);
  assert.ok(iso.apply(0.9) > iso.apply(0.1));
});

test("market blend: w = 0 is the market, w = 1 the model, between is between", () => {
  assert.ok(Math.abs(blendWithMarket(0.7, 0.4, 0) - 0.4) < 1e-9);
  assert.ok(Math.abs(blendWithMarket(0.7, 0.4, 1) - 0.7) < 1e-9);
  const b = blendWithMarket(0.7, 0.4, 0.5);
  assert.ok(b > 0.4 && b < 0.7);
});

test("OLS recovers coefficients; ridge shrinks them but not the intercept", () => {
  const rnd = mulberry32(5);
  const n = 2000, k = 3;
  const X = new Float64Array(n * k);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = rnd(), b = rnd();
    X[i * k] = 1;
    X[i * k + 1] = a;
    X[i * k + 2] = b;
    y[i] = 1 + 2 * a - 3 * b + 0.01 * (rnd() - 0.5);
  }
  const w = olsFit(X, y, n, k);
  assert.ok(Math.abs(w[0] - 1) < 0.01 && Math.abs(w[1] - 2) < 0.01 && Math.abs(w[2] + 3) < 0.01);
  const r = ridgeFit(X, y, n, k, 1000);
  assert.ok(Math.abs(r[1]) < 2 && Math.abs(r[2]) < 3);
});

test("boosted trees fit a non-linear shape and respect a monotone constraint", () => {
  const rnd = mulberry32(9);
  const n = 4000, k = 2;
  const X = new Float64Array(n * k);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = rnd() * 4 - 2, b = rnd() * 4 - 2;
    X[i * k] = a;
    X[i * k + 1] = b;
    // y rises with a (with noise that can make a free fit wiggle) and is a bump in b.
    y[i] = a + (Math.abs(b) < 0.5 ? 1 : 0) + 0.8 * (rnd() - 0.5);
  }
  const rule = { loss: "squared" as const, rounds: 80, rate: 0.1, depth: 3, minLeaf: 40, bins: 32, subsample: 0.5, monotone: [1, 0] };
  const m = gbtFit(X, y, n, k, 1, rule);
  const grid = new Float64Array(2 * 41);
  for (let j = 0; j <= 40; j++) {
    grid[2 * j] = -2 + j * 0.1;
    grid[2 * j + 1] = 1.5;
  }
  const p = gbtPredict(m, grid, 41, 2);
  for (let j = 1; j <= 40; j++) assert.ok(p[j] >= p[j - 1] - 1e-12, `not monotone at ${j}`);
  const bump = gbtPredict(m, Float64Array.from([0, 0, 0, 1.8]), 2, 2);
  assert.ok(bump[0] - bump[1] > 0.5, "the bump in b was not found");
  // Same seed, same model.
  const m2 = gbtFit(X, y, n, k, 1, rule);
  assert.deepEqual(Array.from(gbtPredict(m2, grid, 41, 2)), Array.from(p));
});

test("boosted trees: logistic loss and a starting prediction", () => {
  const rnd = mulberry32(13);
  const n = 3000, k = 1;
  const X = new Float64Array(n);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    X[i] = rnd() * 2 - 1;
    y[i] = rnd() < (X[i] > 0 ? 0.8 : 0.2) ? 1 : 0;
  }
  const m = gbtFit(X, y, n, k, 2, { loss: "logistic", rounds: 50, rate: 0.1, depth: 2, minLeaf: 50, bins: 16, subsample: 1 });
  const s = gbtPredict(m, Float64Array.from([-0.5, 0.5]), 2, 1);
  const p = Array.from(s, (z) => 1 / (1 + Math.exp(-z)));
  assert.ok(Math.abs(p[0] - 0.2) < 0.06 && Math.abs(p[1] - 0.8) < 0.06, String(p));
  // With init equal to the truth's mean the trees add little.
  const init = new Float64Array(n).fill(5);
  const yr = Float64Array.from(X, (x) => 5 + x);
  const mr = gbtFit(X, yr, n, 1, 3, { loss: "squared", rounds: 30, rate: 0.2, depth: 2, minLeaf: 50, bins: 16, subsample: 1 }, init);
  const pr = gbtPredict(mr, Float64Array.from([0.5]), 1, 1, Float64Array.from([5]));
  assert.ok(Math.abs(pr[0] - 5.5) < 0.1, String(pr[0]));
});

test("regression gain: per-date means, halves and relative reduction", () => {
  const rows = [
    { key: "2020-01", y: 1, base: 0, cand: 1 },
    { key: "2020-01", y: 1, base: 0, cand: 0 },
    { key: "2020-02", y: 2, base: 1, cand: 2 },
    { key: "2021-01", y: 0, base: 1, cand: 0 },
    { key: "2021-02", y: 0, base: 2, cand: 1 },
  ];
  const g = regressionGain(rows, 0, [["2020-01", "2020-12"], ["2021-01", "2021-12"]]);
  assert.equal(g.dates, 4);
  assert.equal(g.n, 5);
  assert.ok(Math.abs(g.relReduction - (8 - 2) / 8) < 1e-12);
  assert.equal(g.halves[0].dates, 2);
  assert.deepEqual(g.halves[1].nw.mean, (1 + 3) / 2);
});
