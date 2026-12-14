// The closes-only big-move version (register 2026-12-14-explosive-closes-only): its inputs equal explosive4's on the
// same closes, the frozen fit is whole, the label and the running tally follow the entry. No network.
//   node --experimental-strip-types --test src/lib/explosive-closes.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { STOCK_FEATURES, stockBarFeatures, stockVector, type FrozenModel } from "./explosive4.ts";
import { CLOSES_FEATURES, CLOSES_ID, closesChance, closesLabel, closesTally, closesVector, gradeSession, tallyLine } from "./explosive-closes.ts";
import { explosiveClosesOnly } from "./explosive-closes-results.ts";

function series(n: number, seed: number): number[] {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const c = [12];
  for (let i = 1; i < n; i++) c.push(Math.max(1.2, c[i - 1] * (1 + 0.12 * (rnd() - 0.5))));
  return c;
}

test("closesVector equals explosive4's own inputs on the same closes, earnings flags included", () => {
  const c = series(200, 7);
  const b = { o: c, h: c.map((x) => x * 1.01), l: c.map((x) => x * 0.99), c, v: c.map(() => 1e6) };
  const bar = stockBarFeatures(b, c.length - 1);
  assert.ok(bar);
  const full = stockVector(bar!, { earnAhead: 3, earnSince: null, svRise: null, dtcRank: null, siChange: null });
  const mine = closesVector(c, { ahead: 3, since: null });
  assert.ok(mine);
  CLOSES_FEATURES.forEach((f, k) => assert.equal(mine![k], full[STOCK_FEATURES.indexOf(f)], f));
  assert.equal(closesVector(c.slice(0, 140), { ahead: null, since: null }), null, "under 141 closes");
  assert.equal(closesVector([...c.slice(0, 199), 0.8], { ahead: null, since: null }), null, "a close under $1");
});

test("the frozen fit is whole and scores a chance between 0 and 1", () => {
  assert.equal(explosiveClosesOnly.registerId, CLOSES_ID);
  assert.equal(explosiveClosesOnly.status, "fitted");
  assert.equal(explosiveClosesOnly.reproduces, true);
  assert.equal(explosiveClosesOnly.controls.placebo.meetsBar, false);
  assert.equal(explosiveClosesOnly.controls.shuffled.meetsBar, false);
  const m = explosiveClosesOnly.frozen as unknown as FrozenModel;
  assert.equal(m.w.length, CLOSES_FEATURES.length);
  assert.deepEqual([...m.features], [...CLOSES_FEATURES]);
  const p = closesChance(m, closesVector(series(200, 9), { ahead: null, since: null })!);
  assert.ok(p != null && p >= 0 && p <= 1);
  assert.equal(closesChance(m, [1, 2]), null, "a vector of the wrong length scores nothing");
});

test("label: 25% either way within the next 10 closes; null short of 10", () => {
  assert.equal(closesLabel(10, [10, 10.5, 11, 12.6, 10, 10, 10, 10, 10, 10]), 1);
  assert.equal(closesLabel(10, [10, 9, 8, 7.4, 10, 10, 10, 10, 10, 10]), 1);
  assert.equal(closesLabel(10, [10, 11, 12, 12.4, 10, 10, 10, 10, 10, 10, 20]), 0, "the 11th close does not count");
  assert.equal(closesLabel(10, [10, 11]), null);
});

test("grade and tally: Brier gain over the base rate; filling in until 60 sessions or the judging date", () => {
  const rec = { v: 1 as const, day: "2026-12-15", month: "2026-11", base: 0.04, n: 3, rows: [["A", 0.5, 10], ["B", 0.02, 10], ["C", 0.1, 10]] as Array<[string, number, number]> };
  const g = gradeSession(rec, new Map([["A", 1], ["B", 0]]))!;
  assert.equal(g.n, 2);
  assert.equal(g.dropped, 1);
  assert.equal(g.big, 1);
  assert.ok(Math.abs(g.gain - (((0.04 - 1) ** 2 - 0.25) + (0.04 ** 2 - 0.02 ** 2)) / 2) < 1e-12);
  const t = closesTally(5, [g, g], "2026-12-30");
  assert.equal(t.state, "filling in");
  assert.equal(t.graded, 2);
  assert.match(tallyLine(t), /running count, not a result/);
  assert.equal(closesTally(40, Array(40).fill({ ...g, big: 1 }), "2027-12-31").state, "too few to tell", "40 big moves is under 100");
  assert.match(tallyLine(null), /nothing is graded yet/);
});
