import assert from "node:assert/strict";
import { test } from "node:test";
import { recommendAsset, recommendEvent } from "./recommend.ts";
import type { EntryClass } from "./entry.ts";
import type { TrendRow } from "./trend.ts";

const scored = (improvement: number, se: number): EntryClass => ({
  kind: "equity", names: 60, cases: 1000, from: "2023-01-01", to: "2026-11-01", grid: [], riseGrid: [], exits: [], plans: [], hold: 0.003,
  regimes: { calm: { hits: 1, n: 2 }, middle: { hits: 1, n: 2 }, wild: { hits: 1, n: 2 } },
  rows: [{ odds: 0.5, fills: { hits: 500, n: 1000 }, discount: 0.02, improvement, improvementSe: se }],
});
const trend = (alwaysFall: number, trendFall: number, alwaysRatio: number, trendRatio: number): TrendRow => ({
  kind: "equity", rule: "mom12", names: 60, from: "1971-01", to: "2026-09",
  first: { months: 300, afterUp: 0.01, afterDown: 0.005, gap: 0.005, t: 1.8 }, second: { months: 300, afterUp: 0.01, afterDown: 0.009, gap: 0.001, t: 0.6 },
  always: { yearly: 0.17, swing: 0.18, ratio: alwaysRatio, worstFall: alwaysFall }, trend: { yearly: 0.12, swing: 0.11, ratio: trendRatio, worstFall: trendFall }, verdict: "no edge",
});
test("a candidate carries the rule's record and its risk", () => {
  const record = { first: 0.007, second: 0.008, winMonths: 0.63, months: 309, proven: true, worstFall: -0.56, allWorstFall: -0.51 };
  const rec = recommendAsset({ ...base, up12: true, scored: scored(-0.003, 0.0003), trend: undefined, momentum: { rank: 14, of: 2391, gain: 2.01 }, momentumRecord: record });
  assert.equal(rec.headline, "Candidate");
  assert.match(rec.text, /rank 14 of 2,391/);
  assert.ok(rec.why[0].includes("63% of 309 months"));
  assert.ok(rec.why[1].includes("56%"));
  assert.equal(recommendAsset({ ...base, up12: true, scored: scored(-0.003, 0.0003), trend: undefined, momentum: { rank: 14, of: 2391, gain: 2.01 }, momentumRecord: { ...record, proven: false } }).headline, "Candidate, unproven");
  assert.equal(recommendAsset({ ...base, up12: true, scored: scored(-0.003, 0.0003), trend: undefined }).headline, "No signal");
});

const base = { kind: "equity", symbol: "TEST", levels: [{ odds: 0.5, price: 98, below: 0.02 }], price: (n: number) => n.toFixed(2) };

test("it never says buy or sell", () => {
  for (const up12 of [true, false, null]) {
    for (const row of [scored(-0.003, 0.0003), scored(0.008, 0.002), scored(0.0001, 0.001)]) {
      const rec = recommendAsset({ ...base, up12, scored: row, trend: trend(-0.51, -0.26, 0.95, 1.07) });
      assert.ok(!/\b(buy now|sell now|strong buy|will rise|will fall|going up|going down)\b/i.test(rec.text), rec.text);
      assert.match(rec.text, /No call on direction|Caution/);
      assert.ok(rec.why.length >= 3);
    }
  }
});

test("where waiting cost money it says not to wait, with the number", () => {
  const rec = recommendAsset({ ...base, up12: true, scored: scored(-0.0032, 0.0003), trend: undefined });
  assert.match(rec.text, /buy at the market rather than waiting/);
  assert.ok(rec.why.some((line) => line.includes("0.32% worse")));
});

test("where waiting paid it names the level, and where it made no difference it says so", () => {
  assert.match(recommendAsset({ ...base, up12: true, scored: scored(0.008, 0.002), trend: undefined }).text, /resting order near 98\.00/);
  assert.match(recommendAsset({ ...base, up12: true, scored: scored(0.0001, 0.001), trend: undefined }).text, /no measurable difference/);
});

test("the trend flag shows only below the twelve-month level, and only where the rule earned it", () => {
  const useful = trend(-0.51, -0.26, 0.95, 1.07);
  assert.equal(recommendAsset({ ...base, up12: false, scored: scored(-0.003, 0.0003), trend: useful }).tone, "caution");
  assert.equal(recommendAsset({ ...base, up12: true, scored: scored(-0.003, 0.0003), trend: useful }).tone, "act");
  const useless = trend(-0.78, -0.5, 0.99, 0.72);
  assert.notEqual(recommendAsset({ ...base, up12: false, scored: scored(-0.003, 0.0003), trend: useless }).tone, "caution");
});

test("for an event it sides with whichever scored better, and stands down when the day is decided", () => {
  const input = { subject: "Chicago's high", crowdFavorite: { label: "41° to 42°", p: 0.61 }, oursFavorite: { label: "43° to 44°", p: 0.4 }, settled: false, crowdScore: 0.094, oursScore: 0.137, scoredOn: 1007 };
  const rec = recommendEvent(input);
  assert.match(rec.text, /41° to 42°/);
  assert.match(rec.text, /no edge/);
  assert.ok(rec.why.some((line) => line.includes("0.094")));
  assert.match(recommendEvent({ ...input, settled: true }).text, /Nothing to act on/);
  assert.match(recommendEvent({ ...input, crowdFavorite: null }).text, /Nothing to act on/);
});
