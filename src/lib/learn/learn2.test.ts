// learn2: the trade-less test's pure parts (register 2026-12-19-learn2-wl-trade-less-history).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Q from "./learn2.ts";
import { withNewerRows } from "../catalysts5/export.server.ts";

test("costRT: the largest of the price and dollar-volume tiers", () => {
  assert.equal(Q.costRT(50, 5e7), 0.005);
  assert.equal(Q.costRT(50, 1e7), 0.0075);
  assert.equal(Q.costRT(50, 2e6), 0.01);
  assert.equal(Q.costRT(3, 5e7), 0.01);
  assert.equal(Q.costRT(50, Number.NaN), 0.01);
});

test("S1: a second source agrees only when the median gap is small and big gaps are rare", () => {
  const d = Array.from({ length: 200 }, (_, i) => `2024-01-${String(i).padStart(3, "0")}`);
  const a = { d, c: d.map(() => 100) };
  assert.equal(Q.crossSourceAgree(a, { d, c: d.map(() => 101) }).agree, true);
  assert.equal(Q.crossSourceAgree(a, { d, c: d.map(() => 104) }).agree, false); // median 4%
  const someBig = d.map((_, i) => (i < 4 ? 150 : 100)); // 2% of days off by 50%
  assert.equal(Q.crossSourceAgree(a, { d, c: someBig }).agree, false);
  assert.equal(Q.crossSourceAgree(a, { d: ["x"], c: [1] }).agree, false); // no common days
});

test("splitLike: whole-number ratios either way", () => {
  assert.equal(Q.splitLike(2), true);
  assert.equal(Q.splitLike(0.1), true);
  assert.equal(Q.splitLike(1 / 3.1), true);
  assert.equal(Q.splitLike(2.5), false);
  assert.equal(Q.splitLike(1.6), false);
  assert.equal(Q.splitLike(80), false);
});

test("S2 removes a print that comes straight back; S3 cuts at an unstored split, keeps a real move and a stored split", () => {
  const flat = (n: number, x: number) => Array.from({ length: n }, () => x);
  // a bad print at index 5
  const c1 = [...flat(5, 10), 30, ...flat(5, 10.2)];
  const s1 = Q.screenSeries(c1, null);
  assert.deepEqual(s1.badPrints, [5]);
  assert.equal(s1.keep.includes(5), false);
  assert.equal(s1.cutAt, null);
  // an unstored 1-for-10 split error at index 20: the longer side (after) is kept
  const c2 = [...flat(20, 100), ...flat(40, 10)];
  const s2 = Q.screenSeries(c2, null);
  assert.equal(s2.cutAt, 20);
  assert.deepEqual(s2.keep, Array.from({ length: 40 }, (_, i) => 20 + i));
  // the same jump with a stored split on that day: kept whole
  const sp = c2.map((_, i) => i === 21);
  assert.equal(Q.screenSeries(c2, sp).cutAt, null);
  // a real 70% fall that stays (not split-like): kept and counted
  const c3 = [...flat(20, 100), ...flat(20, 30)];
  const s3 = Q.screenSeries(c3, null);
  assert.equal(s3.cutAt, null);
  assert.deepEqual(s3.extremeKept, [20]);
  assert.equal(s3.keep.length, 40);
});

test("simulate: hysteresis keeps names inside the top third, monthly holds exactly the top tenth, trades pay half a round trip", () => {
  // 30 names in rank order; name 0 slides from 1st to 5th to 20th place
  const mk = (pos0: number) => {
    const order = Array.from({ length: 29 }, (_, i) => i + 1);
    order.splice(pos0, 0, 0);
    return order.map((s, q) => ({ s, score: 30 - q, cost: 0.01 }));
  };
  const checks = [{ m: 0, picks: mk(0) }, { m: 5, picks: mk(4) }, { m: 10, picks: mk(19) }, { m: 15, picks: mk(19) }];
  const ret = (s: number) => (s === 0 ? 0.1 : 0.0);
  const spy = () => 0;
  const H = Q.simulate(checks, "H", "BUY", ret, spy);
  assert.equal(H.length, 3);
  // first build: 3 names (top tenth of 30), each pays 0.5% at weight 1/3
  assert.equal(H[0].entries, 3);
  assert.ok(Math.abs(H[0].cost - 0.005) < 1e-12);
  // name 0 at 5th place stays (top third is 10 names); one new top-three name enters
  assert.equal(H[1].held, 4);
  assert.equal(H[1].exits, 0);
  // at 20th place it leaves
  assert.equal(H[2].exits, 1);
  const M = Q.simulate(checks, "M", "BUY", ret, spy);
  assert.equal(M[1].held, 3);
  assert.equal(M[1].exits, 1); // name 0 out of the top three at once
  // SELL earns minus the excess
  const S = Q.simulate(checks.slice(0, 2), "M", "SELL", () => -0.05, () => 0);
  assert.ok(Math.abs(S[0].gross - 0.05) < 1e-12);
});

test("armStats and armPasses: the registered minimum periods and t", () => {
  const ps = Array.from({ length: 160 }, (_, i) => ({ m0: i, m1: i + 1, held: 10, gross: 0.004 + (i % 2 ? 0.001 : -0.001), cost: 0.001, net: 0.003 + (i % 2 ? 0.001 : -0.001), entries: 1, exits: 1 }));
  const st = Q.armStats(ps, Q.L2.lagH, 5);
  assert.ok((st.t ?? 0) > 2);
  assert.ok(Math.abs((st.annual ?? 0) - 0.003 * 252 / 5) < 1e-9);
  assert.equal(Q.armPasses(st, "H", true), true);
  assert.equal(Q.armPasses(st, "H", false), false);
  assert.equal(Q.armPasses(Q.armStats(ps.slice(0, 100), Q.L2.lagH, 5), "H", true), false); // under 150 periods
});

test("winsorize clips at the 1st and 99th percentiles", () => {
  const xs = Array.from({ length: 101 }, (_, i) => i);
  xs[100] = 1e6;
  const w = Q.winsorize(xs);
  assert.ok(Math.max(...w.out) < 1e6);
  assert.equal(Math.min(...w.out), 1);
});

test("the inputs drop the market-condition ones", () => {
  for (const m of Q.DROPPED_MARKET) assert.equal((Q.INPUTS as readonly string[]).includes(m), false);
  assert.equal(Q.INPUTS.length, 16);
});

test("O3: a pack gets the stored daily rows after its last day, and only those", () => {
  const p = { d: ["2026-12-01", "2026-12-02"], c: [10, 11], vol: [100, 100], sf: [1, 1] };
  const out = withNewerRows(p, [
    { day: "2026-12-02", close: 99, volume: 1, split_factor: 1 },
    { day: "2026-12-04", close: 12.5, volume: 300, split_factor: 1 },
    { day: "2026-12-03", close: 12, volume: 200, split_factor: 2 },
  ]);
  assert.deepEqual(out.d, ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
  assert.deepEqual(out.c, [10, 11, 12, 12.5]);
  assert.deepEqual(out.sf, [1, 1, 2, 1]);
  assert.equal(withNewerRows(p, []), p);
});
