// The walk-forward maths of register entry 2026-12-06-indicator-direction-baselines, against hand-worked answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { brier, fitLogistic, logLoss, neweyWestT, passes, permutation, predict, rng, solve } from "./indicator-direction-lib.mjs";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `expected ${b}, got ${a}`);

test("solve: a 2 x 2 system", () => {
  // 2x + y = 5, x + 3y = 10 -> x = 1, y = 3.
  const x = solve(new Float64Array([2, 1, 1, 3]), new Float64Array([5, 10]), 2);
  near(x[0], 1);
  near(x[1], 3);
  assert.equal(solve(new Float64Array([1, 2, 2, 4]), new Float64Array([1, 2]), 2), null);
});

test("logistic with no penalty reproduces group frequencies; intercept only gives the base rate", () => {
  // x = 0: 1 up in 4 -> 0.25. x = 1: 3 up in 4 -> 0.75.
  const X = new Float64Array([0, 0, 0, 0, 1, 1, 1, 1]);
  const y = [1, 0, 0, 0, 1, 1, 1, 0];
  const m = fitLogistic({ X, width: 1, cols: [0], y, end: 8, lambda: 0 });
  near(predict(m, X, 1, 0), 0.25);
  near(predict(m, X, 1, 4), 0.75);
  const base = fitLogistic({ X, width: 1, cols: [], y, end: 8, lambda: 0 });
  near(predict(base, X, 1, 0), 0.5);
  // A weight of 0 leaves a row out: dropping row 0 (an up at x = 0) gives 0/3 there, pushed toward 0.
  const w = fitLogistic({ X, width: 1, cols: [0], y, end: 8, lambda: 0, weight: [0, 1, 1, 1, 1, 1, 1, 1] });
  assert.ok(predict(w, X, 1, 1) < 0.01);
  // The penalty pulls the slope toward 0, so the two groups' chances move toward each other.
  const pen = fitLogistic({ X, width: 1, cols: [0], y, end: 8, lambda: 5 });
  assert.ok(predict(pen, X, 1, 4) < 0.75 && predict(pen, X, 1, 0) > 0.25);
  // Only rows before `end` are fitted.
  const head = fitLogistic({ X, width: 1, cols: [], y, end: 4, lambda: 0 });
  near(predict(head, X, 1, 0), 0.25);
});

test("log loss, Brier", () => {
  near(logLoss(0.5, 1), Math.log(2));
  near(logLoss(0.8, 0), -Math.log(0.2));
  near(logLoss(0, 1), -Math.log(1e-6));
  near(brier(0.7, 1), 0.09);
});

test("Newey-West t", () => {
  // [1,2,3,4]: mean 2.5, variance 1.25 (divide by n). Lag 0: 2.5 / sqrt(1.25/4).
  near(neweyWestT([1, 2, 3, 4], 0), 2.5 / Math.sqrt(1.25 / 4));
  // Lag 1: autocovariance (0.75 - 0.25 + 0.75)/4 = 0.3125, weight 1 -> variance 1.5625; t = 2.5 / 0.625 = 4.
  near(neweyWestT([1, 2, 3, 4], 1), 4);
  assert.equal(neweyWestT([1, 2], 4), null);
  assert.equal(neweyWestT([3, 3, 3, 3, 3, 3, 3, 3], 4), null);
});

test("seeded shuffle is repeatable and a permutation", () => {
  const a = permutation(50, rng(20261206));
  const b = permutation(50, rng(20261206));
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort((x, y) => x - y), Array.from({ length: 50 }, (_, i) => i));
});

test("the pass rule", () => {
  const halves = [{ skill: 0.001 }, { skill: 0.002 }];
  assert.equal(passes({ skill: 0.003, nwT: 2.1 }, halves), true);
  assert.equal(passes({ skill: 0.003, nwT: 1.9 }, halves), false);
  assert.equal(passes({ skill: -0.001, nwT: 2.5 }, halves), false);
  assert.equal(passes({ skill: 0.003, nwT: 2.5 }, [{ skill: 0.001 }, { skill: -0.001 }]), false);
  assert.equal(passes({ skill: 0.003, nwT: null }, halves), false);
});
