import { test } from "node:test";
import assert from "node:assert/strict";
import { BOOST_RULE, binOf, binRows, fitBoost, mulberry32, predictBoost, splitCounts } from "./model-boost.ts";

test("bins cover the standardised-rank range in 16 equal steps", () => {
  assert.equal(binOf(-Math.sqrt(3)), 0);
  assert.equal(binOf(Math.sqrt(3)), 15);
  assert.equal(binOf(0), 8);
  assert.equal(binOf(-0.0001), 7);
  assert.equal(binOf(99), 15);
  assert.equal(binOf(-99), 0);
  assert.equal(binOf(Number.NaN), 0);
});

test("the trees find a U-shape a straight line cannot, and split most on the column that carries it", () => {
  const rnd = mulberry32(7);
  const n = 6000;
  const k = 2;
  const z = new Float64Array(n * k);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = (rnd() - 0.5) * 2 * Math.sqrt(3);
    const b = (rnd() - 0.5) * 2 * Math.sqrt(3);
    z[i * k] = a;
    z[i * k + 1] = b;
    // A U-shape in column 0 (both ends high): no linear fit on column 0 sees it.
    y[i] = Math.abs(a) > 1 ? 1 : -0.5;
  }
  const X = binRows(z, n, k);
  const m = fitBoost(X, y, n, k, 1, { ...BOOST_RULE, rounds: 60, rate: 0.2, minLeaf: 50 });
  const p = predictBoost(m, X, n);
  let hi = 0;
  let nh = 0;
  let lo = 0;
  let nl = 0;
  for (let i = 0; i < n; i++) {
    if (Math.abs(z[i * k]) > 1.2) {
      hi += p[i];
      nh++;
    } else if (Math.abs(z[i * k]) < 0.8) {
      lo += p[i];
      nl++;
    }
  }
  assert.ok(hi / nh > 0.7, `ends ${hi / nh}`);
  assert.ok(lo / nl < -0.2, `middle ${lo / nl}`);
  const c = splitCounts(m);
  assert.ok(c[0] > c[1], `splits ${c}`);
});

test("a fit is the same for the same seed, and respects the minimum leaf", () => {
  const n = 1200;
  const k = 1;
  const z = new Float64Array(n);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    z[i] = ((i % 100) / 100 - 0.5) * 3;
    y[i] = i % 7;
  }
  const X = binRows(z, n, k);
  const a = fitBoost(X, y, n, k, 5, { ...BOOST_RULE, rounds: 5 });
  const b = fitBoost(X, y, n, k, 5, { ...BOOST_RULE, rounds: 5 });
  assert.deepEqual(a, b);
  // 600 rows a tree on average and 500 needed a side: no split is possible, so every tree is one leaf.
  for (const t of a.trees) assert.equal(t.length, 1);
});
