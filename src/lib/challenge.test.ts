import assert from "node:assert/strict";
import { test } from "node:test";
import { CHALLENGE_COST, CHALLENGE_START, mark, openAccount, rebalance, valueOf, yearsTo } from "./challenge.ts";

const prices = new Map([["A", 10], ["B", 20], ["C", 50]]);
const picks = [{ symbol: "A", name: "A" }, { symbol: "B", name: "B" }];

test("opening buys equal dollar amounts and charges the cost once", () => {
  const account = rebalance(openAccount("2026-11-27"), picks, prices, "2026-11-27", "2026-10");
  const value = valueOf(account, prices);
  assert.ok(Math.abs(value - CHALLENGE_START * (1 - CHALLENGE_COST)) < 0.01);
  assert.ok(Math.abs(account.positions[0].shares * 10 - account.positions[1].shares * 20) < 1e-9);
  assert.equal(account.cash, 0);
  assert.equal(account.trades.length, 2);
});

test("a rebalance sells what left the list and never creates money", () => {
  const first = rebalance(openAccount("d1"), picks, prices, "d1", "m1");
  const moved = new Map([["A", 12], ["B", 18], ["C", 50]]);
  const before = valueOf(first, moved);
  const second = rebalance(first, [{ symbol: "A", name: "A" }, { symbol: "C", name: "C" }], moved, "d2", "m2");
  const after = valueOf(second, moved);
  assert.ok(after < before && after > before * 0.995);
  assert.deepEqual(second.positions.map((p) => p.symbol), ["A", "C"]);
  assert.ok(second.trades.some((t) => t.symbol === "B" && t.side === "sell"));
  assert.equal(second.rebalances, 2);
});

test("picks without a price are skipped, and no picks changes nothing", () => {
  const account = rebalance(openAccount("d1"), [...picks, { symbol: "ZZZ", name: "?" }], prices, "d1", "m1");
  assert.equal(account.positions.length, 2);
  const same = rebalance(account, [{ symbol: "ZZZ", name: "?" }], prices, "d2", "m2");
  assert.equal(same, account);
});

test("marking a day twice keeps one point", () => {
  let account = rebalance(openAccount("d1"), picks, prices, "d1", "m1");
  account = mark(account, prices, "2026-11-27");
  account = mark(account, new Map([["A", 11], ["B", 20]]), "2026-11-27");
  assert.equal(account.history.length, 1);
  assert.ok(account.history[0].value > 1000);
});

test("years to the goal", () => {
  assert.equal(yearsTo(1000, 1000, 0.1), 0);
  assert.equal(yearsTo(1000, 2000, 0), null);
  assert.ok(Math.abs(yearsTo(1000, 1_000_000, 0.1)! - 72.48) < 0.05);
});

test("the benchmark starts level and follows the average stock, and the journal records each step", () => {
  let account = rebalance(openAccount("d1"), picks, prices, "2026-11-27", "2026-10");
  account = mark(account, prices, "2026-11-27", 0.5);
  assert.equal(account.history[0].bench, CHALLENGE_START);
  account = mark(account, prices, "2026-11-30", 0.01);
  assert.ok(Math.abs(account.history[1].bench! - 1010) < 1e-9);
  // Marking the same day again does not compound it twice.
  account = mark(account, prices, "2026-11-30", 0.01);
  assert.equal(account.history.length, 2);
  assert.ok(Math.abs(account.history[1].bench! - 1010) < 1e-9);
  assert.match(account.log![0].text, /^Opened with \$1,000/);
  const next = rebalance(account, [{ symbol: "A", name: "A" }, { symbol: "C", name: "C" }], prices, "2026-12-01", "2026-11");
  assert.match(next.log![1].text, /sold 1 that left, bought 1 new, kept and re-weighted 1/);
});
