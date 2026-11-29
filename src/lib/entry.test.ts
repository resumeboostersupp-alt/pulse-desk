import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyVol, dipFor, entryLevels, entryVerdict, ENTRY_HORIZON } from "./entry.ts";

// Dips from 3 spreads below to a little above the market.
const grid = Array.from({ length: 101 }, (_, i) => -3 + (i / 100) * 3.2);

test("a deeper level is always quoted with a smaller chance", () => {
  const levels = entryLevels(grid, 100, 0.01);
  assert.deepEqual(levels.map((l) => l.odds), [0.75, 0.5, 0.25]);
  assert.ok(levels[0].price > levels[1].price && levels[1].price > levels[2].price);
});

test("no level is ever quoted above the market", () => {
  assert.equal(dipFor(grid, 0.99), 0);
  for (const level of entryLevels(grid, 250, 0.02)) assert.ok(level.price <= 250 && level.below >= 0);
});

test("levels widen with volatility and with the square root of the horizon", () => {
  const calm = entryLevels(grid, 100, 0.01)[1];
  const wild = entryLevels(grid, 100, 0.03)[1];
  assert.ok(wild.below > calm.below * 2.5);
  assert.ok(Math.abs(Math.log(calm.price / 100) - dipFor(grid, 0.5) * 0.01 * Math.sqrt(ENTRY_HORIZON)) < 1e-12);
});

test("volatility needs a full window and a moving price", () => {
  const flat = new Array(40).fill(100);
  assert.equal(dailyVol(flat, 39), null);
  assert.equal(dailyVol([100, 101, 102], 2), null);
  const moving = flat.map((v, i) => v * (1 + (i % 2 ? 0.01 : -0.01)));
  assert.ok(dailyVol(moving, 39)! > 0.015);
});

test("a result inside two standard errors is called no difference", () => {
  const row = { odds: 0.5, fills: { hits: 50, n: 100 }, discount: 0.02, improvement: 0.001, improvementSe: 0.001 };
  assert.equal(entryVerdict(row), "no difference");
  assert.equal(entryVerdict({ ...row, improvement: -0.003 }), "costs");
  assert.equal(entryVerdict({ ...row, improvement: 0.003 }), "pays");
});
