import { test } from "node:test";
import assert from "node:assert/strict";
import { entryFor, feeAt, resultOf, tally, verdictOf } from "./outside-ledger.ts";

test("Kalshi's fee is rounded up on a 20-share order; Polymarket is charged its highest rate", () => {
  assert.ok(Math.abs(feeAt("kalshi", 0.5) - 0.0175) < 1e-12);
  assert.ok(Math.abs(feeAt("kalshi", 0.03) - 0.0025) < 1e-12); // 20 x 0.002037 = 4.07 cents, rounded up to 5
  assert.ok(Math.abs(feeAt("polymarket", 0.5) - 0.0125) < 1e-12);
});

test("an entry needs a two-sided quote no wider than ten cents and five points left after the fee", () => {
  assert.equal(entryFor("kalshi", 0.6, 0.5, 0.52)?.side, "yes");
  assert.equal(entryFor("kalshi", 0.58, 0.5, 0.52), null); // 6 points less a 1.75 cent fee is under 5
  assert.equal(entryFor("kalshi", 0.4, 0.5, 0.52)?.side, "no");
  assert.equal(entryFor("kalshi", 0.9, 0.3, 0.5), null); // too wide
  assert.equal(entryFor("kalshi", 0.9, null, 0.5), null);
  assert.equal(entryFor("kalshi", 0.9, 0, 0.05), null); // nobody bidding
});

test("a paper trade's result is per dollar staked, fee included", () => {
  const e = entryFor("polymarket", 0.7, 0.48, 0.5)!;
  assert.ok(Math.abs(resultOf(e, true) - (1 - 0.5 - 0.0125) / 0.5125) < 1e-12);
  assert.equal(resultOf(e, false), -1);
  const no = entryFor("polymarket", 0.2, 0.5, 0.52)!;
  assert.ok(resultOf(no, false) > 0 && resultOf(no, true) === -1);
});

test("a source with no edge is not called usable, and too few blocks decides nothing", () => {
  let seed = 11;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  // Fair bets at 50 cents with a fee: the true mean result is below zero.
  const rows = Array.from({ length: 400 }, (_, i) => {
    const won = rand() < 0.5;
    return { block: `q${i}`, result: ((won ? 1 : 0) - 0.5 - 0.0125) / 0.5125, won, price: 0.5, fee: 0.0125 };
  });
  assert.notEqual(verdictOf(tally(rows)), "usable");
  assert.equal(verdictOf(tally(rows.slice(0, 50))), "filling in");
  // Entries on one question are one block, so repeating a question adds no evidence.
  const same = tally(rows.slice(0, 40).map((r) => ({ ...r, block: "one" })));
  assert.equal(same.blocks, 1);
  assert.equal(same.t, 0);
});
