// lists1: every stock's newest close against the stored one (pipeline4's price-step guard, wired into the Yahoo read).
//   node --experimental-strip-types --test src/lib/universe-wide-step.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { HELD_MAX, splitsFromFactors, stepSort, type HeldCloses, type KeptClose, type WideHit } from "./universe-wide-step.ts";

const NOW = Date.parse("2026-12-18T22:00:00Z");
const kept = new Map<string, KeptClose>([["AAA", { price: 10, day: "2026-12-17" }], ["BBB", { price: 50, day: "2026-12-17" }], ["NEW", { price: null, day: null }]]);
const hit = (symbol: string, close: number, day = "2026-12-18"): WideHit => ({ symbol, close, prev: null, day });

test("a close in pence (100x the stored close) is held back with the guard's reason; ordinary moves and first prices pass", () => {
  const r = stepSort([hit("AAA", 1000), hit("BBB", 61), hit("NEW", 3)], kept, {}, new Map(), NOW);
  assert.deepEqual(r.good.map((h) => h.symbol), ["BBB", "NEW"]);
  assert.equal(r.bad.length, 1);
  assert.match(r.bad[0].reason, /^guard price-step: close stepped up more than 3x from the kept value with no split to explain it/);
  assert.deepEqual(r.held, { AAA: { close: 1000, day: "2026-12-18" } });
});

test("a stored split explains the step (a 1-for-10 reverse split: price_adjustments factor 10)", () => {
  const splits = new Map([["AAA", splitsFromFactors([{ effective: "2026-12-18", factor: 10 }])]]);
  assert.deepEqual(splits.get("AAA"), [{ day: "2026-12-18", ratio: 0.1 }]);
  assert.equal(stepSort([hit("AAA", 98)], kept, {}, splits, NOW).good.length, 1);
});

test("a held close is written once a LATER session's bar agrees with it within 2%; a re-read of the same bar is held again", () => {
  const held: HeldCloses = { AAA: { close: 40, day: "2026-12-18" } };
  const same = stepSort([hit("AAA", 40)], kept, held, new Map(), NOW);
  assert.equal(same.good.length, 0, "the same session's bar proves nothing");
  const later = stepSort([hit("AAA", 40.5, "2026-12-21")], kept, held, new Map(), NOW);
  assert.equal(later.good.length, 1);
  assert.deepEqual(later.held, {}, "a confirmed move leaves nothing held");
  const moved = stepSort([hit("AAA", 46, "2026-12-21")], kept, held, new Map(), NOW);
  assert.equal(moved.good.length, 0);
  assert.deepEqual(moved.held.AAA, { close: 46, day: "2026-12-21" }, "the newest held close is kept for the next read");
});

test("the held list stays bounded, oldest dropped first", () => {
  const held: HeldCloses = {};
  for (let i = 0; i < HELD_MAX; i++) held[`S${i}`] = { close: 1, day: "2026-01-01" };
  const r = stepSort([hit("AAA", 1000)], kept, held, new Map(), NOW);
  assert.equal(Object.keys(r.held).length, HELD_MAX);
  assert.ok(r.held.AAA);
});
