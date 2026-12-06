import assert from "node:assert/strict";
import { test } from "node:test";
import { atmIv, atmRow, daysTo, expectedMove, expiriesOf, ivMove, ladder, mid, newestQuote, ratios, termStructure, unusualActivity } from "./options-chain.ts";
import type { LiveContract } from "./outside/alpaca-options.ts";

const c = (type: "C" | "P", strike: number, expiry: string, over: Partial<LiveContract> = {}): LiveContract => ({
  id: `X${expiry.slice(2).replace(/-/g, "")}${type}${String(strike * 1000).padStart(8, "0")}`,
  expiry,
  type,
  strike,
  bid: 1,
  ask: 1.2,
  bidSize: null,
  askSize: null,
  quoteAt: null,
  last: null,
  lastSize: null,
  lastAt: null,
  volume: 0,
  prevClose: null,
  iv: 0.3,
  delta: null,
  gamma: null,
  theta: null,
  vega: null,
  openInterest: null,
  openInterestDate: null,
  ...over,
});

const E1 = "2026-12-11";
const E2 = "2027-01-15";

test("mid needs a two-sided quote", () => {
  assert.equal(mid({ bid: 1, ask: 1.2 }), 1.1);
  assert.equal(mid({ bid: 0, ask: 0.1 }), 0.05);
  assert.equal(mid({ bid: null, ask: 1 }), null);
  assert.equal(mid({ bid: 1, ask: 0 }), null);
  assert.equal(mid({ bid: 2, ask: 1 }), null, "a crossed quote is not used");
});

test("expiries, days to expiry and the ladder", () => {
  assert.equal(daysTo(E1, "2026-12-07"), 4);
  const list = [c("C", 100, E2), c("P", 100, E1), c("C", 100, E1), c("C", 95, E1), c("C", 90, "2026-12-01")];
  assert.deepEqual(expiriesOf(list, "2026-12-07"), [{ expiry: E1, dte: 4, contracts: 3 }, { expiry: E2, dte: 39, contracts: 1 }]);
  const rows = ladder(list, E1);
  assert.deepEqual(rows.map((r) => [r.strike, r.call != null, r.put != null]), [[95, true, false], [100, true, true]]);
});

test("ATM row: nearest strike with both legs; ATM IV averages them", () => {
  const list = [c("C", 95, E1, { iv: 0.5 }), c("C", 100, E1, { iv: 0.2 }), c("P", 100, E1, { iv: 0.3 }), c("C", 105, E1), c("P", 105, E1)];
  const row = atmRow(ladder(list, E1), 97);
  assert.equal(row?.strike, 100, "95 has no put, so 100 is the at-the-money strike");
  assert.ok(Math.abs((atmIv(row) ?? 0) - 0.25) < 1e-12);
  assert.equal(atmRow(ladder(list, E1), 102.5)?.strike, 100, "a tie goes to the lower strike");
  assert.equal(atmIv(null), null);
});

test("expected move is the ATM straddle mid, in dollars and as a share of the price", () => {
  const list = [c("C", 100, E1, { bid: 2, ask: 2.2 }), c("P", 100, E1, { bid: 1.8, ask: 2 })];
  const move = expectedMove(atmRow(ladder(list, E1), 100), 100);
  assert.ok(move);
  assert.ok(Math.abs(move.dollars - 4) < 1e-12);
  assert.ok(Math.abs(move.fraction - 0.04) < 1e-12);
  assert.equal(move.strike, 100);
  assert.equal(expectedMove(atmRow(ladder([c("C", 100, E1), c("P", 100, E1, { ask: null })], E1), 100), 100), null, "a one-sided leg gives no move");
  assert.ok(Math.abs((ivMove(0.2, 365, 100) ?? 0) - 20) < 1e-9);
  assert.equal(ivMove(null, 10, 100), null);
});

test("put/call ratios; open interest totals only when at least 80% of contracts carry it", () => {
  const list = [c("C", 100, E1, { volume: 200, openInterest: 1000 }), c("P", 100, E1, { volume: 100, openInterest: 500 }), c("P", 95, E1, { volume: 50, openInterest: 250 })];
  assert.deepEqual(ratios(list), { callVolume: 200, putVolume: 150, putCallVolume: 0.75, callOi: 1000, putOi: 750, putCallOi: 0.75 });
  const partial = ratios([...list, c("C", 105, E1, { volume: 10 })]);
  assert.equal(partial.putCallOi, null);
  assert.equal(partial.callOi, null);
  // 9 of 10 contracts with open interest: the one new listing is left out, the ratio stands.
  const most = [...Array.from({ length: 5 }, (_, i) => c("C", 100 + i, E1, { volume: 1, openInterest: 100 })), ...Array.from({ length: 4 }, (_, i) => c("P", 100 + i, E1, { volume: 1, openInterest: 50 })), c("P", 110, E1, { volume: 1 })];
  assert.equal(ratios(most).putCallOi, 0.4);
  assert.equal(ratios([c("P", 1, E1, { volume: 5 })]).putCallVolume, null, "no calls traded: no ratio");
});

test("term structure gives each expiry's ATM IV and straddle move", () => {
  const list = [c("C", 100, E1, { iv: 0.2 }), c("P", 100, E1, { iv: 0.22 }), c("C", 100, E2, { iv: 0.3, bid: 4, ask: 4.2 }), c("P", 100, E2, { iv: 0.32, bid: 3.8, ask: 4 })];
  const term = termStructure(list, 100, "2026-12-07");
  assert.equal(term.length, 2);
  assert.equal(term[0].expiry, E1);
  assert.ok(Math.abs((term[0].atmIv ?? 0) - 0.21) < 1e-12);
  assert.ok(Math.abs((term[1].move ?? 0) - 8) < 1e-12);
  assert.ok(Math.abs((term[1].moveFraction ?? 0) - 0.08) < 1e-12);
});

test("unusual activity: volume above open interest, minimum size, largest premium first", () => {
  const list = [
    c("C", 100, E1, { volume: 500, openInterest: 100, bid: 1, ask: 1.2 }),
    c("P", 95, E1, { volume: 300, openInterest: 50, bid: 4, ask: 4.2 }),
    c("C", 105, E1, { volume: 500, openInterest: 900 }),
    c("C", 110, E1, { volume: 50, openInterest: 1 }),
    c("C", 115, E1, { volume: 900, openInterest: null }),
    c("P", 90, E1, { volume: 200, openInterest: 0, bid: null, ask: null, last: 0.5 }),
  ];
  const got = unusualActivity(list);
  assert.deepEqual(got.map((u) => u.contract.strike), [95, 100, 90]);
  assert.ok(Math.abs((got[0].premium ?? 0) - 300 * 4.1 * 100) < 1e-6);
  assert.equal(got[0].volumeOverOi, 6);
  assert.equal(got[2].volumeOverOi, null, "zero open interest gives no ratio");
  assert.equal(got[2].premium, 200 * 0.5 * 100, "falls back to the last trade with no quote");
});

test("newestQuote", () => {
  assert.equal(newestQuote([c("C", 1, E1, { quoteAt: 5 }), c("C", 2, E1, { quoteAt: 9 }), c("C", 3, E1)]), 9);
  assert.equal(newestQuote([]), null);
});
