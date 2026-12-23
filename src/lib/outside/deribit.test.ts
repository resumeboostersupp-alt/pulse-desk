import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDeribitRead, matchCoin, parseDvol, parseIndexPrice } from "./deribit.ts";
import type { OutsideQuestion } from "./types.ts";

const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "kalshi",
  title: "Bitcoin price on Dec 5, 2026 at 5pm EST?",
  category: "Crypto",
  closesAt: "2026-12-05T22:00:00Z",
  rules: "",
  outcomes: [{ label: "$62,000 or above", price: 0.35 }],
  ...over,
});

// Trimmed from www.deribit.com/api/v2/public/get_volatility_index_data?currency=BTC&resolution=3600, 2026-12-01.
const DVOL = { jsonrpc: "2.0", result: { data: [[1796151600000, 46.73, 46.77, 46.63, 46.69], [1796155200000, 46.69, 47.53, 46.68, 47.53], [1796158800000, 47.54, 48.01, 47.54, 47.94]], continuation: null }, testnet: false };
// Trimmed from get_index_price?index_name=btc_usd.
const INDEX = { jsonrpc: "2.0", result: { estimated_delivery_price: 60337.92, index_price: 60337.92 } };

test("DVOL and index price parse", () => {
  assert.deepEqual(parseDvol(DVOL), { value: 47.94, time: 1796158800000 });
  assert.equal(parseDvol({ result: { data: [] } }), null);
  assert.equal(parseDvol({ error: { code: 10028, message: "too_many_requests" } }), null);
  assert.equal(parseIndexPrice(INDEX), 60337.92);
  assert.equal(parseIndexPrice({ result: {} }), null);
});

test("coin matching is strict", () => {
  assert.equal(matchCoin(q({})), "BTC");
  assert.equal(matchCoin(q({ title: "Ethereum above ___ on December 5?" })), "ETH");
  assert.equal(matchCoin(q({ title: "What price will Bitcoin hit in December?" })), "BTC");
  assert.equal(matchCoin(q({ title: "Will MicroStrategy buy more bitcoin in December?" })), null);
  assert.equal(matchCoin(q({ title: "Bitcoin ETF inflows above $1B this week?" })), null);
  assert.equal(matchCoin(q({ title: "Will Solana flip Ethereum in market cap?" })), null);
  assert.equal(matchCoin(q({ title: "Bitcoin vs Ethereum: which performs better in December?" })), null);
  assert.equal(matchCoin(q({ title: "Will the Fed cut rates in December?" })), null);
  for (const title of ["Bitcoin Cash price above $500 on Dec 5?", "Ethereum Classic above $20 on Dec 5?", "Will ether.fi price be above $2 in December?", "Bitcoin Depot stock close above $5?", "Will BlackRock's Bitcoin fund (IBIT) close above $60?"]) {
    assert.equal(matchCoin(q({ title })), null, title);
  }
});

test("the built read gives a chance for a level near the price", () => {
  const now = Date.parse("2026-12-01T16:00:00Z");
  const read = buildDeribitRead({ question: q({}), coin: "BTC", dvol: { value: 47.94, time: now }, spot: 60337.92, now, closesAt: Date.parse("2026-12-05T22:00:00Z") })!;
  assert.equal(read.id, "deribit-dvol-btc");
  assert.equal(read.chanceFor, "$62,000 or above");
  // ln(62000/60338) = 0.027; sd = 0.4794 * sqrt(4.25/365) = 0.0517; z ~ 0.53 -> about 30%.
  assert.ok(read.chance! > 0.26 && read.chance! < 0.34, String(read.chance));
  assert.match(read.method!, /fatter tails/);
  assert.match(read.value, /±/);
});

test("touch questions get no chance (audit 2026-12-01); far-off or unclear levels get none", () => {
  const now = Date.parse("2026-12-01T16:00:00Z");
  const closesAt = Date.parse("2026-12-31T17:00:00Z");
  // Live 2026-12-01: the doubled bell curve gave 38.7 for "hit ↑ 67,500 in December" where the exchange said 31.5,
  // and 6.0 for "ETH hit ↓ 1,200 in December" where it said 12: off in a set pattern, so no chance for touches.
  const touch = buildDeribitRead({ question: q({ title: "What price will Bitcoin hit in December?", outcomes: [{ label: "↑ 70,000", price: 0.2 }] }), coin: "BTC", dvol: { value: 47.94, time: now }, spot: 60337.92, now, closesAt })!;
  assert.equal(touch.chance, undefined);
  assert.match(touch.detail, /touches a level/);
  assert.match(touch.value, /±/);
  // "by" with no close or touch word: the wording is unclear, so no chance.
  const unclear = buildDeribitRead({ question: q({ title: "Will Bitcoin be above $70,000 by December 31?", outcomes: [{ label: "Yes", price: 0.2 }] }), coin: "BTC", dvol: { value: 47.94, time: now }, spot: 60337.92, now, closesAt })!;
  assert.equal(unclear.chance, undefined);
  // A number nowhere near the price is not a price level.
  const far = buildDeribitRead({ question: q({ outcomes: [{ label: "1,000 or above", price: 0.9 }] }), coin: "BTC", dvol: { value: 47.94, time: now }, spot: 60337.92, now, closesAt })!;
  assert.equal(far.chance, undefined);
});

// Audit 2026-12-01 (live Polymarket questions): faults found and fixed.

test("a question about the volatility index itself is not a coin-price question", () => {
  assert.equal(matchCoin(q({ title: "What will the Bitcoin Implied Volatility Index hit by December 31?: ↑ 80" })), null);
  assert.equal(matchCoin(q({ title: "What will the Ethereum Implied Volatility Index hit by December 31?: ↑ 100" })), null);
  assert.equal(matchCoin(q({ title: "Bitcoin DVOL above 60 on Dec 5?" })), null);
});

test("no chance with under twelve hours left (settlement price vs Deribit's index)", () => {
  // Live 2026-12-01 at 19:23 New York: "Bitcoin above ___ on December 1, 8PM ET?: 59,600" settles on Binance's
  // BTC/USDT 37 minutes later. Deribit's index 59,689.51, DVOL 49.46: the bell curve said 64 in 100, the exchange 84.5.
  const now = Date.parse("2026-12-02T00:23:31Z");
  const args = { coin: "BTC" as const, dvol: { value: 49.46, time: now }, spot: 59689.51, now };
  const soon = buildDeribitRead({ ...args, question: q({ title: "Bitcoin above ___ on December 1, 8PM ET?: 59,600", outcomes: [{ label: "59,600", price: 0.845 }] }), closesAt: Date.parse("2026-12-02T01:00:00Z") })!;
  assert.equal(soon.chance, undefined);
  assert.match(soon.detail, /under 12 hours/);
  assert.match(soon.value, /±/); // the expected move is still shown
  // The noon-ET question 16.6 hours away keeps its chance: 40.1 in 100 (re-derived by hand; exchange 44.5).
  const noon = buildDeribitRead({ ...args, question: q({ title: "Bitcoin above ___ on December 2?: 60,000", outcomes: [{ label: "60,000", price: 0.445 }] }), closesAt: Date.parse("2026-12-02T17:00:00Z") })!;
  assert.ok(Math.abs(noon.chance! - 0.401) < 0.002, String(noon.chance));
});

test("no chance for a level more than three typical moves away (bell-curve tails are too thin)", () => {
  const now = Date.parse("2026-12-02T00:23:31Z");
  const closesAt = Date.parse("2026-12-07T17:00:00Z");
  const args = { coin: "BTC" as const, dvol: { value: 49.46, time: now }, spot: 59689.51, now, closesAt };
  // 48,000 at noon on December 7 is about 3.5 typical moves below the price: no chance.
  const tail = buildDeribitRead({ ...args, question: q({ title: "Bitcoin above ___ on December 7?: 48,000", outcomes: [{ label: "48,000", price: 0.99 }] }) })!;
  assert.equal(tail.chance, undefined);
  // 62,000 is under one typical move: 25.9 in 100 (exchange 25.5).
  const near = buildDeribitRead({ ...args, question: q({ title: "Bitcoin above ___ on December 7?: 62,000", outcomes: [{ label: "62,000", price: 0.255 }] }) })!;
  assert.ok(Math.abs(near.chance! - 0.259) < 0.002, String(near.chance));
});

test("a level two to three typical moves away keeps its chance (it matched the exchange within 2 points)", () => {
  const now = Date.parse("2026-12-02T00:23:31Z");
  const args = { coin: "BTC" as const, dvol: { value: 49.46, time: now }, spot: 59689.51, now, closesAt: Date.parse("2026-12-06T17:00:00Z") };
  // 52,000 at noon on December 6 is about 2.5 typical moves below: 99.2 in 100 (exchange 97.2).
  const mid = buildDeribitRead({ ...args, question: q({ title: "Bitcoin above ___ on December 6?: 52,000", outcomes: [{ label: "52,000", price: 0.972 }] }) })!;
  assert.ok(mid.chance! > 0.98 && mid.chance! < 0.996, String(mid.chance));
});
