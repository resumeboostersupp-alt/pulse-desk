// The helpers of register entry 2026-12-07-catalyst-size-partb-net (scripts/backtest-catalyst-size-net.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { netStat, signFlipP } from "./backtest-catalyst-size-net.mjs";

test("net statistic: mean, halves in order, a Newey-West t", () => {
  const s = netStat([0.01, 0.02, 0.03, 0.04]);
  assert.equal(s.n, 4);
  assert.ok(Math.abs(s.mean - 0.025) < 1e-12);
  assert.deepEqual(s.halves.map((x) => Math.round(x * 1e6) / 1e6), [0.015, 0.035]);
  assert.ok(s.t > 0);
  assert.equal(netStat([]).mean, null);
});

test("sign-flip randomization: a clearly positive series gets a small p, a centred one does not", () => {
  const pos = Array.from({ length: 60 }, (_, i) => 0.02 + 0.005 * Math.sin(i));
  assert.ok(signFlipP(pos, 2000, 1) < 0.01);
  const centred = Array.from({ length: 60 }, (_, i) => (i % 2 ? 0.01 : -0.01));
  assert.ok(signFlipP(centred, 2000, 1) > 0.2);
  assert.equal(signFlipP([], 10, 1), null);
});
