import { test } from "node:test";
import assert from "node:assert/strict";
import { clustered, compare, fitPlatt, fitPoolWeight, mulberry32, periodOf, platt, reliability, signFlip, verdictOf } from "./score.ts";

const world = (n: number, seed: number) => {
  const r = mulberry32(seed);
  return Array.from({ length: n }, () => {
    const truth = 0.1 + 0.8 * r();
    const y = (r() < truth ? 1 : 0) as 0 | 1;
    return { truth, y, noise: 0.05 + 0.9 * r() };
  });
};

test("the pool weight leans to the price when ours is noise, and to ours when the price is", () => {
  const w = world(3000, 1);
  assert.ok(fitPoolWeight(w.map((x) => ({ ours: x.noise, price: x.truth, y: x.y }))) <= 0.05);
  assert.ok(fitPoolWeight(w.map((x) => ({ ours: x.truth, price: x.noise, y: x.y }))) >= 0.9);
});

test("the ridge pulls the weight toward the price on few rows", () => {
  const w = world(40, 2).map((x) => ({ ours: x.truth, price: 0.5, y: x.y }));
  assert.ok(fitPoolWeight(w, 25) < fitPoolWeight(w, 0));
});

test("shrunk Platt stretches an over-confident chance back (slope under 1) and leaves a calibrated one near the identity", () => {
  const w = world(5000, 3);
  const over = w.map((x) => ({ p: 1 / (1 + Math.exp(-2 * Math.log(x.truth / (1 - x.truth)))), y: x.y }));
  const f = fitPlatt(over);
  assert.ok(f.c > 0.35 && f.c < 0.65, `slope ${f.c}`);
  const cal = fitPlatt(w.map((x) => ({ p: x.truth, y: x.y })));
  assert.ok(Math.abs(cal.c - 1) < 0.15 && Math.abs(cal.a) < 0.1);
  assert.ok(Math.abs(platt(0.5, { a: 0, c: 1 }) - 0.5) < 1e-12);
});

test("clustered errors: one cluster has no error; equal clusters give the textbook CR1 value", () => {
  assert.equal(clustered([1, 2, 3], ["a", "a", "a"]).se, null);
  const c = clustered([1, 1, 3, 3], ["a", "a", "b", "b"]);
  assert.equal(c.mean, 2);
  // cluster sums of deviations: -2 and +2; v = (4 + 4) / 16 * 2 = 1
  assert.ok(Math.abs((c.se ?? 0) - 1) < 1e-12);
});

test("the sign-flip placebo is small for a real gain and large for none", () => {
  const r = mulberry32(4);
  const days = Array.from({ length: 400 }, (_, i) => `d${i % 20}`);
  assert.ok((signFlip(days.map(() => 0.01 + 0.002 * (r() - 0.5)), days, 500) ?? 1) < 0.01);
  assert.ok((signFlip(days.map(() => r() - 0.5), days, 500) ?? 0) > 0.05);
});

test("compare and the bar: a challenger equal to the truth beats a noisy current model; too few rows is too few", () => {
  const w = world(2000, 5).map((x, i) => ({ y: x.y, current: x.noise, challenger: x.truth, baseline: 0.5, day: `2026-12-${String(15 + (i % 8)).padStart(2, "0")}` }));
  const c = compare(w);
  assert.ok((c.vsCurrent.mean ?? 0) > 0 && (c.vsCurrent.t ?? 0) > 2);
  assert.equal(c.halves.length, 2);
  assert.equal(verdictOf(c, 0.001).verdict, "passed");
  assert.equal(verdictOf(c, 0.2).verdict, "did not pass");
  assert.equal(verdictOf(compare(w.slice(0, 100)), 0.001).verdict, "too few to tell");
  assert.equal(reliability([0.05, 0.95], [0, 1]).filter((b) => b.n).length, 2);
});

test("periods by due time", () => {
  assert.equal(periodOf("2026-12-14T23:59:00Z"), "fit");
  assert.equal(periodOf("2026-12-15T00:00:00Z"), "held");
  assert.equal(periodOf("2026-12-23T00:00:00Z"), "after");
});
