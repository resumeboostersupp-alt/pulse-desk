import test from "node:test";
import assert from "node:assert/strict";
import { adjusted, chanceOfHalfPoint, fitPrior, shrink, smallestFound, stretchesOf, sureness, tTail, weightsOf, zOfT } from "./shrink.ts";

const near = (a: number, b: number, e = 1e-4) => assert.ok(Math.abs(a - b) < e, `${a} against ${b}`);

test("the Student tail matches the printed tables", () => {
  near(tTail(2.262157, 9), 0.025);
  near(tTail(1.833113, 9), 0.05);
  near(tTail(12.7062, 1), 0.025);
  near(tTail(-1.833113, 9), 0.95);
  near(tTail(0, 5), 0.5);
  near(zOfT(2.262157, 10), 1.959964, 1e-3);
  near(zOfT(-2.262157, 10), -1.959964, 1e-3);
  near(zOfT(2, 100000), 2, 1e-3);
});

test("one vote an idea, not a cell", () => {
  assert.deepEqual(weightsOf(["a", "a", "b"]), [0.5, 0.5, 1]);
  const one = fitPrior([2, -1], ["a", "b"], "fitted"), many = fitPrior([2, 2, 2, 2, -1], ["a", "a", "a", "a", "b"], "fitted");
  near(one.centre, 0.5); near(many.centre, 0.5); near(many.spread2, one.spread2);
  assert.equal(many.ideas, 2);
});

test("pulling back: no spread means every size is the centre; a wide spread leaves a size almost alone", () => {
  const flat = fitPrior([0.1, -0.1, 0.05], ["a", "b", "c"], "fitted");
  assert.equal(flat.spread2, 0);
  near(shrink(3, flat).z, flat.centre);
  const s = shrink(2, { centre: 0, spread2: 1, ideas: 2, cells: 2 });
  near(s.z, 1); near(s.sd, Math.SQRT1_2); near(s.above, 0.92135, 1e-4);
  near(shrink(2, { centre: 0, spread2: 99, ideas: 2, cells: 2 }).z, 1.98);
  assert.equal(fitPrior([3, 3], ["a", "b"], "zero").centre, 0);
  near(fitPrior([3, 3], ["a", "b"], "zero").spread2, 8);
});

test("stretches, power and the register-wide correction", () => {
  assert.equal(stretchesOf(220, 1000, 120), 8);
  assert.equal(stretchesOf(30, 1000, 20), 30);
  near(smallestFound(0.01), 0.028016, 1e-5);
  near(chanceOfHalfPoint(0.005 / 2.801585, 20), 0.8, 1e-3);
  assert.deepEqual(adjusted([0.01, 0.5], 100), [1, 1]);
  near(adjusted([0.0001, 0.5], 100)[0], 0.01);
});

test("the fixed words", () => {
  assert.equal(sureness(null, null), "not known");
  assert.equal(sureness(5, 7), "too few to tell");
  assert.equal(sureness(-6, 200), "clearly behind");
  assert.equal(sureness(-1.5, 200), "probably behind");
  assert.equal(sureness(0.3, 200), "cannot tell");
  assert.equal(sureness(3, 200), "clearly ahead");
});
