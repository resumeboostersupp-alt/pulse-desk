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

test("exit levels sit above the market and mirror the entry odds", async () => {
  const { exitLevels, riseFor } = await import("./entry.ts");
  const riseGrid = Array.from({ length: 101 }, (_, i) => -0.2 + (i / 100) * 3.2);
  const levels = exitLevels(riseGrid, 100, 0.01);
  assert.ok(levels[0].price < levels[1].price && levels[1].price < levels[2].price, "a higher level is less likely to trade");
  for (const level of levels) assert.ok(level.price >= 100);
  assert.equal(riseFor(riseGrid, 0.99), 0);
});

test("a plan reads sessions in order and gives a two-way session to the stop", async () => {
  const { planOutcome, planLevels } = await import("./entry.ts");
  const plan = { id: "t", label: "t", stop: 0.5, target: 1 };
  assert.equal(planOutcome([{ lo: -0.1, hi: 0.4 }, { lo: -0.2, hi: 1.2 }], plan), "target");
  assert.equal(planOutcome([{ lo: -0.6, hi: 0.2 }, { lo: 0, hi: 2 }], plan), "stop");
  assert.equal(planOutcome([{ lo: -0.7, hi: 1.5 }], plan), "stop");
  assert.equal(planOutcome([{ lo: -0.1, hi: 0.3 }], plan), "none");
  for (const level of planLevels(100, 0.01)) assert.ok(level.stopPrice < 100 && level.targetPrice > 100);
});
