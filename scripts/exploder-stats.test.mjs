// Checks on how register entry 2026-12-02-exploder-anatomy measures its standard errors.
//   node --test scripts/exploder-stats.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "./exploder-lib.mjs";

function panel(copies) {
  // 12 months, 2 dates a month, 50 stocks a date; group 0 = the first 10 stocks.
  const groups = [];
  const monthOf = [];
  const hit = [];
  const rng = L.mulberry32(7);
  for (let m = 0; m < 12; m++) {
    for (let d = 0; d < 2; d++) {
      for (let s = 0; s < 50; s++) {
        const g = s < 10 ? 0 : -1;
        const e = rng() < (g === 0 ? 0.2 + 0.1 * (m % 3) : 0.1) ? 1 : 0;
        for (let k = 0; k < copies; k++) {
          groups.push(g);
          monthOf.push(m);
          hit.push(e);
        }
      }
    }
  }
  const include = new Uint8Array(groups.length).fill(1);
  return L.tally(Int8Array.from(groups), Int32Array.from(monthOf), Uint8Array.from(hit), include, 1, 12);
}

test("the standard error resamples whole months: copying every stock-day does not shrink it", () => {
  const one = L.compareGroup(panel(1), 0, L.mulberry32(11), 400);
  const four = L.compareGroup(panel(4), 0, L.mulberry32(11), 400);
  assert.ok(one.se > 0);
  assert.equal(four.n, 4 * one.n);
  // Stock-day resampling would halve it (1 / sqrt(4)); month resampling leaves it the same.
  assert.ok(Math.abs(four.se - one.se) < 1e-12, `${one.se} vs ${four.se}`);
  assert.ok(Math.abs(four.z - one.z) < 1e-9);
});

test("carry needs both 1.5 times and 3 standard errors; confirm needs 1.3 times and 3", () => {
  const c = (lift, z) => ({ lift, z });
  assert.equal(L.carries(c(1.5, 3)), true);
  assert.equal(L.carries(c(1.49, 10)), false);
  assert.equal(L.carries(c(3, 2.99)), false);
  assert.equal(L.confirms(c(1.3, 3)), true);
  assert.equal(L.confirms(c(1.29, 10)), false);
  assert.equal(L.confirms(c(2, 2.99)), false);
  assert.equal(L.confirms({ lift: 2, z: null }), false);
});

test("the top tenth is chosen from scores alone", () => {
  const scores = Float64Array.from({ length: 100 }, (_, k) => k);
  const include = new Uint8Array(100).fill(1);
  const a = L.topShareMask(scores, include, 0.1, L.mulberry32(3));
  const b = L.topShareMask(scores, include, 0.1, L.mulberry32(3));
  assert.deepEqual([...a], [...b]);
  assert.equal(a.reduce((s, x) => s + x, 0), 10);
  for (let k = 90; k < 100; k++) assert.equal(a[k], 1);
});

test("shift range is 6 to 30 months in 10-session steps", () => {
  assert.deepEqual(L.shiftRange(), [13, 63]);
});
