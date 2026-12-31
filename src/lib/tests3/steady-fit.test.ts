import { test } from "node:test";
import assert from "node:assert/strict";
import { fitError, steadyFit, type FitGroup } from "./steady-fit.ts";
import { fitLogisticMulti, groupRows } from "../squeeze-v2.ts";
import { mulberry32, sigmoid } from "../squeeze.ts";

function world(seed: number, n: number, a: number, w: readonly number[], share: readonly number[]): FitGroup[] {
  const rnd = mulberry32(seed), xs: number[][] = [], ys: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = share.map((s): number => (rnd() < s ? 1 : 0));
    xs.push(x);
    ys.push(rnd() < sigmoid(a + x.reduce((s, v, j) => s + v * w[j], 0)) ? 1 : 0);
  }
  return groupRows(xs, ys);
}

test("on well-behaved rows it gives the weights the older fit gives", () => {
  const g = world(5, 20000, -2, [1, -0.5], [0.3, 0.5]), was = fitLogisticMulti(g), is = steadyFit(g);
  assert.ok(is.settled);
  for (const [p, q] of [[was.a, is.a], [was.w[0], is.w[0]], [was.w[1], is.w[1]]]) assert.ok(Math.abs(p - q) < 1e-7, `${p} vs ${q}`);
});

/** A rare outcome that nearly always follows a rare input: the full step overshoots and the older fit runs away. */
const HARD: FitGroup[] = [{ x: [0], n: 100000, y: 20 }, { x: [1], n: 60, y: 55 }];

test("where the older fit runs away, this one settles on the smallest error", () => {
  const was = fitLogisticMulti(HARD), is = steadyFit(HARD);
  assert.ok(is.settled);
  assert.ok(is.halvings > 0, "the case must need a shorter step, or it proves nothing");
  const older = fitError(HARD, [was.a, ...was.w]);
  assert.ok(!(older <= is.error + 1), `the older fit is meant to miss here: ${older} vs ${is.error}`);
  for (const d of [-0.01, 0.01]) {
    assert.ok(fitError(HARD, [is.a + d, ...is.w]) > is.error);
    assert.ok(fitError(HARD, [is.a, is.w[0] + d]) > is.error);
  }
  assert.ok(was.w[0] < 0 && is.w[0] > 5, "the input raises the chance; the older fit turns it over");
});

test("a fit that does not settle gives no weights and says why", () => {
  const stopped = steadyFit(HARD, { steps: 2 });
  assert.equal(stopped.settled, false);
  assert.ok(!("a" in stopped) && !("w" in stopped));
  assert.match((stopped as { why: string }).why, /still moving after 2/);
  assert.equal(steadyFit([]).settled, false);
  assert.equal(steadyFit([{ x: [1], n: 5, y: 0 }]).settled, false);
  assert.equal(steadyFit([{ x: [1], n: 5, y: 5 }]).settled, false);
  assert.equal(steadyFit([{ x: [Number.NaN], n: 5, y: 2 }]).settled, false);
  assert.equal(steadyFit([{ x: [1, 1], n: 5, y: 2 }, { x: [0, 0], n: 5, y: 1 }], { l2: 0 }).settled, false, "two inputs that say the same");
});

test("perfectly split rows stay finite because large weights are charged for", () => {
  const f = steadyFit([{ x: [0], n: 500, y: 0 }, { x: [1], n: 500, y: 500 }]);
  assert.ok(f.settled && Math.abs(f.w[0]) < 50);
});
