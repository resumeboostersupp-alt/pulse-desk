import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bhAdjust,
  callDelta,
  cryptoFlushStarts,
  explode1d,
  explodeRunStarts,
  explodeRuns,
  fisherGreater,
  holmAdjust,
  normCdf,
  oneWayCost,
  pTwoSided,
  rates,
  tierOf,
  tOfMean,
  verdictOf,
  worstDrawdown,
} from "./explosive-rules.ts";

/** A wiggly series with a known spread: +1% / -1% alternating. */
const wiggle = (n: number, start = 100) => {
  const c = [start];
  for (let i = 1; i < n; i++) c.push(c[i - 1] * (i % 2 ? 1.01 : 0.99));
  return c;
};

test("EXPLODE_1D needs 60 prior returns and fires only beyond mean + 3 SD", () => {
  const c = wiggle(70);
  const f = explode1d(c);
  assert.equal(f[60], null, "60 prior returns are r[1..60], so session 60 has only 59");
  assert.equal(f[61], false);
  const jump = [...c, c[69] * 1.05];
  assert.equal(explode1d(jump)[70], true, "a 5% day against a 1% swing");
  const small = [...c, c[69] * 1.02];
  assert.equal(explode1d(small)[70], false, "2% is under mean + 3 SD of a ±1% series");
});

test("EXPLODE_RUN: +50% within 5 sessions, later sessions merged", () => {
  const c = [10, 10, 10, 12, 14, 16, 17, 18, 18, 18, 18, 18, 18, 18, 30];
  const s = explodeRunStarts(c);
  assert.equal(s.indexOf(true), 5, "16 / 10 on session 5");
  assert.equal(s.filter(Boolean).length, 2, "session 14 is a new event (more than 5 after the last hit on session 8)");
});

test("explodeRuns keeps runs of 1 to 3 sessions", () => {
  const f = [false, true, true, false, true, true, true, true, false, null, true];
  assert.deepEqual(explodeRuns(f), [{ start: 1, end: 2 }, { start: 10, end: 10 }]);
});

test("CRYPTO_FLUSH: a deep one-day fall after a year of calm, merged within 7 days", () => {
  const oi: number[] = [];
  let x = 1000;
  for (let i = 0; i < 400; i++) {
    x *= i % 2 ? 1.01 : 0.99;
    oi.push(x);
  }
  oi[380] = oi[379] * 0.8;
  oi[383] = oi[382] * 0.8;
  const f = cryptoFlushStarts(oi);
  assert.equal(f[300], null, "fewer than 365 earlier changes");
  assert.equal(f[380], true);
  assert.equal(f[383], false, "within 7 days of the last: merged");
  assert.equal(f.filter((v) => v === true).length, 1);
});

test("tiers and costs", () => {
  assert.equal(tierOf(5e5), null);
  assert.equal(tierOf(2e6), 3);
  assert.equal(tierOf(2e7), 2);
  assert.equal(tierOf(6e7), 1);
  // tier 3 half spread 0.3% + 0.5 * 2% * sqrt(10k / 1M) = 0.3% + 0.1%
  assert.ok(Math.abs(oneWayCost(3, 0.02, 1e6) - 0.004) < 1e-12);
});

test("statistics", () => {
  assert.ok(Math.abs(normCdf(1.96) - 0.975) < 1e-4);
  assert.ok(Math.abs((pTwoSided(1.96) as number) - 0.05) < 1e-3);
  const t = tOfMean([1, 2, 3, 4]);
  assert.equal(t.mean, 2.5);
  assert.ok(Math.abs((t.t as number) - 2.5 / (Math.sqrt(5 / 3) / 2)) < 1e-9);
  // Fisher: 5/5 vs 0/5 -> 1/252.
  assert.ok(Math.abs((fisherGreater(5, 5, 0, 5) as number) - 1 / 252) < 1e-9);
  assert.ok(Math.abs((fisherGreater(0, 5, 5, 5) as number) - 1) < 1e-9);
  assert.deepEqual(bhAdjust([0.01, 0.04, null, 0.03]).map((p) => (p == null ? null : Math.round(p * 1e4) / 1e4)), [0.03, 0.04, null, 0.04]);
  assert.deepEqual(holmAdjust([0.01, 0.04, 0.03]).map((p) => Math.round((p as number) * 1e4) / 1e4), [0.03, 0.06, 0.06]);
  assert.equal(worstDrawdown([0.1, -0.05, -0.1, 0.2, -0.01]), -0.15000000000000002);
  assert.deepEqual(rates({ flagged: 10, flaggedHits: 2, all: 100, allHits: 5 }), { precision: 0.2, base: 0.05, lift: 4, recall: 0.4 });
});

test("verdict words", () => {
  const base = { n: 100, effect: -0.01, direction: -1 as const, adjustedP: 0.01, early: -0.02, late: -0.005 };
  assert.equal(verdictOf(base), "holds");
  assert.equal(verdictOf({ ...base, late: 0.001 }), "fails");
  assert.equal(verdictOf({ ...base, adjustedP: 0.2 }), "fails");
  assert.equal(verdictOf({ ...base, effect: 0.01 }), "fails");
  assert.equal(verdictOf({ ...base, n: 29 }), "inconclusive");
});

test("call delta", () => {
  assert.ok(Math.abs((callDelta(100, 100, 1, 0.2, 0) as number) - normCdf(0.1)) < 1e-12);
  assert.equal(callDelta(100, 100, 0, 0.2), null);
});
