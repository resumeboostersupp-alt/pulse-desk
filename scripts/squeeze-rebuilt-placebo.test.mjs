// The permutation placebo of register entry 2026-12-07-squeeze-rebuilt-placebo-v2: it can fire (unlike the old
// parts-shuffle placebo), keeps each date's group size, and is centred near zero for a group with no information.
import { test } from "node:test";
import assert from "node:assert/strict";
import { permute, permP } from "./backtest-squeeze-rebuilt-placebo.mjs";

const day = (k, n, rate) => ({ n, ys: Array.from({ length: 100 }, (_, i) => ((i * 7 + k) % 100 < rate * 100 ? 1 : 0)) });

test("random same-size groups average the date's own rate (mean E near 0)", () => {
  const days = Array.from({ length: 40 }, (_, k) => day(k, 10, 0.1));
  const { S, meanE } = permute(days, 300, 7, 1);
  assert.equal(S.length, 300);
  assert.ok(Math.abs(meanE[0]) < 0.01 && Math.abs(meanE[1]) < 0.01, `${meanE}`);
});

test("a group far above its date's rate gets a small p; one at the rate does not", () => {
  const days = Array.from({ length: 40 }, (_, k) => day(k, 10, 0.1));
  const { S } = permute(days, 400, 11, 1);
  assert.ok(permP(S, 6) < 0.01, "a t of 6 in both halves is rare under the placebo");
  assert.ok(permP(S, -1) > 0.5, "a t of -1 is common");
});
