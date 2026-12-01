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

test("touch questions use the doubled chance; far-off or unclear levels get none", () => {
  const now = Date.parse("2026-12-01T16:00:00Z");
  const closesAt = Date.parse("2026-12-31T17:00:00Z");
  const touch = buildDeribitRead({ question: q({ title: "What price will Bitcoin hit in December?", outcomes: [{ label: "↑ 70,000", price: 0.2 }] }), coin: "BTC", dvol: { value: 47.94, time: now }, spot: 60337.92, now, closesAt })!;
  assert.equal(touch.chanceFor, "↑ 70,000");
  assert.ok(touch.chance! > 0.15 && touch.chance! < 0.4, String(touch.chance));
  // "by" with no close or touch word: the wording is unclear, so no chance.
  const unclear = buildDeribitRead({ question: q({ title: "Will Bitcoin be above $70,000 by December 31?", outcomes: [{ label: "Yes", price: 0.2 }] }), coin: "BTC", dvol: { value: 47.94, time: now }, spot: 60337.92, now, closesAt })!;
  assert.equal(unclear.chance, undefined);
  // A number nowhere near the price is not a price level.
  const far = buildDeribitRead({ question: q({ outcomes: [{ label: "1,000 or above", price: 0.9 }] }), coin: "BTC", dvol: { value: 47.94, time: now }, spot: 60337.92, now, closesAt })!;
  assert.equal(far.chance, undefined);
});
