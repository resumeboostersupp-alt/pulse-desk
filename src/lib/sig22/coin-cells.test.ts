// sig22: five published rules on coins (register 2026-12-30-sig22-coin-cells-batch). Invented prices only.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MANY, panelOf, SET } from "../sig21/study.ts";
import { COIN_CELLS } from "./coin-cells.ts";
import { brief, panelOfCoins, scoreAll } from "../../../scripts/sig22-coins.mjs";
import { madeUp } from "../../../scripts/sig22-pages.mjs";

const world = (kind: string, seed: number) => brief(scoreAll(panelOfCoins(madeUp("coins", kind, seed)), 0));

test("sig22 coins: nothing planted, nothing found; drifts are found by the squeeze and lose money for one-month reversal", () => {
  const none = world("none", 11), trends = world("trends", 11);
  for (const c of COIN_CELLS) assert.ok(Math.abs(none[c].t) < 4 && none[c].monthly <= none[c].before, `${c}: cost comes off`);
  assert.ok(trends.SQ.t > 3 && trends.REV.t < -3);
});

test("sig22 coins: a coin may double in a day, a fund may not", () => {
  const d = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10)), c = d.map((_, i) => (i < 20 ? 1 : 2.5)), spy = { d, c: d.map(() => 100) };
  assert.equal(panelOf("K", { A: { d, c } }, spy, null).dropped, 0);
  assert.equal(panelOf("F", { A: { d, c } }, spy, null).dropped, 1);
});

test("sig22 coins: costs and the count of tries are as registered", () => {
  assert.equal(SET.roundTrip.K, 0.01);
  assert.equal(SET.minFunds.K, 8);
  assert.equal(MANY["2026-12-29-sig21-empty-cells-batch"], 20);
});
