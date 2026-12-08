// The money line under "The likeliest winners": readers for Kalshi's and Polymarket's quote replies, the fee and
// break-even arithmetic, the "loses on average" logic and the named thin/stale reasons. No network.
//   node --experimental-strip-types --test src/lib/favourite-quote.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { closeInfo, favouriteLine, hiddenRow, kalshiQuote, polymarketQuote, polyRateOf, readBooks, storedQuote, verdictOf, STALE_MS, type TwoSidedQuote } from "./favourite-quote.ts";

const NOW = Date.parse("2026-12-07T22:00:00Z");
const READ = "2026-12-07T21:55:00Z";
const near = (a: number | null, b: number, eps = 1e-9) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} ≈ ${b}`);

// Shaped like GET /trade-api/v2/markets?tickers=… (docs.kalshi.com, Get Markets: the market object's fixed-point dollar
// fields; the older cent fields kept beside them).
const KALSHI_MARKET = {
  ticker: "KXNFLGAME-26DEC07KCDEN-KC",
  event_ticker: "KXNFLGAME-26DEC07KCDEN",
  status: "active",
  yes_bid_dollars: "0.9400",
  yes_ask_dollars: "0.9500",
  no_bid_dollars: "0.0500",
  no_ask_dollars: "0.0600",
  yes_bid_size_fp: "2500.00",
  yes_ask_size_fp: "830.00",
  last_price_dollars: "0.9450",
  close_time: "2026-12-21T23:00:00Z",
  expected_expiration_time: "2026-12-08T04:00:00Z",
  volume_24h_fp: "120000.00",
};

test("Kalshi: both sides read in dollars, sizes, the close and the event kept apart", () => {
  const q = kalshiQuote(KALSHI_MARKET, READ)!;
  near(q.yesBid, 0.94);
  near(q.yesAsk, 0.95);
  near(q.noBid, 0.05);
  near(q.noAsk, 0.06);
  assert.equal(q.yesAskSize, 830);
  // The No buyer trades against the Yes bid's size.
  assert.equal(q.noAskSize, 2500);
  assert.equal(q.closeTime, "2026-12-21T23:00:00.000Z");
  assert.equal(q.eventTime, "2026-12-08T04:00:00.000Z");
});

test("Kalshi: No ask = 100 − Yes bid when the reply leaves the No side out; old cent fields read", () => {
  const q = kalshiQuote({ ticker: "X", yes_bid: 62, yes_ask: 65 }, READ)!;
  near(q.yesBid, 0.62);
  near(q.yesAsk, 0.65);
  near(q.noAsk, 0.38);
  near(q.noBid, 0.35);
});

test("Kalshi: a bid of 0 and an ask of 100 are nobody there", () => {
  const q = kalshiQuote({ ticker: "X", yes_bid_dollars: "0.0000", yes_ask_dollars: "1.0000" }, READ)!;
  assert.equal(q.yesBid, null);
  assert.equal(q.yesAsk, null);
  assert.equal(q.noAsk, null);
  assert.equal(kalshiQuote({ nope: 1 }, READ), null);
});

// Shaped like POST https://clob.polymarket.com/books: one book per token, prices and sizes as strings, levels in any order.
const BOOKS = [
  { asset_id: "111", bids: [{ price: "0.70", size: "50" }, { price: "0.72", size: "1200" }], asks: [{ price: "0.75", size: "80" }, { price: "0.74", size: "300" }] },
  { asset_id: "222", bids: [{ price: "0.25", size: "300" }], asks: [{ price: "0.28", size: "1200" }] },
];
const GAMMA_MARKET = { id: "999", clobTokenIds: '["111","222"]', endDate: "2026-12-31T12:00:00Z", gameStartTime: "2026-12-08 01:00:00+00", feesEnabled: true, feeSchedule: { rate: 0.03 }, lastTradePrice: 0.73 };

test("Polymarket: best levels whatever the order, both tokens, listed fee rate", () => {
  const books = readBooks(BOOKS);
  assert.deepEqual(books.get("111"), { bid: 0.72, ask: 0.74, bidSize: 1200, askSize: 300 });
  const q = polymarketQuote(GAMMA_MARKET, books, READ)!;
  near(q.yesBid, 0.72);
  near(q.yesAsk, 0.74);
  near(q.noBid, 0.25);
  near(q.noAsk, 0.28);
  assert.equal(q.yesAskSize, 300);
  assert.equal(q.noAskSize, 1200);
  assert.equal(q.feeRate, 0.03);
  assert.equal(q.eventTime, "2026-12-08T01:00:00.000Z");
});

test("Polymarket: a missing No book falls back to the mirror of the Yes book", () => {
  const q = polymarketQuote(GAMMA_MARKET, readBooks([BOOKS[0]]), READ)!;
  near(q.noAsk, 0.28);
  near(q.noBid, 0.26);
  assert.equal(q.noAskSize, 1200);
});

test("Polymarket fee rate: off is 0, on reads the schedule, unknown is null", () => {
  assert.equal(polyRateOf({ feesEnabled: false }), 0);
  assert.equal(polyRateOf({ feesEnabled: true, feeSchedule: { rate: 0.02 } }), 0.02);
  assert.equal(polyRateOf({}), null);
});

test("Kalshi fee rounds up per order: 1 contract at 95¢ pays a whole cent, 100 pay 34¢ (0.34¢ each)", () => {
  const line = favouriteLine("kalshi", "yes", kalshiQuote(KALSHI_MARKET, READ)!, NOW);
  // 0.07 × 0.95 × 0.05 = 0.3325¢ a contract: one contract rounds up to 1¢; a hundred to 34¢.
  near(line.feeOne, 0.01);
  near(line.fee, 0.0034);
  near(line.breakEven, 0.9534);
  near(line.breakEvenOne, 0.96);
  near(line.returns, (1 - 0.9534) / 0.9534);
  near(line.returnsOne, 0.04 / 0.96);
  near(line.spread, 0.01);
  assert.equal(line.depth, 830);
  // Middle 94.5 is below the break-even 95.34: loses on average at this price.
  near(line.mid, 0.945);
  assert.equal(line.losesOnAverage, true);
  assert.deepEqual(line.thin, []);
  assert.match(verdictOf(line), /above 95\.3%.*94\.5%.*loses on average/);
});

test("Buying the No favourite uses the No ask (100 − Yes bid) and the Yes-bid size", () => {
  const q = kalshiQuote({ ticker: "X", yes_bid_dollars: "0.20", yes_ask_dollars: "0.21", yes_bid_size_fp: "40", yes_ask_size_fp: "500" }, READ)!;
  const line = favouriteLine("kalshi", "no", q, NOW);
  near(line.ask, 0.8);
  near(line.bid, 0.79);
  assert.equal(line.depth, 40);
  assert.deepEqual(line.thin, ["small"]);
});

test("A tight quote whose middle clears the break-even does not say 'loses on average'", () => {
  const q: TwoSidedQuote = { yesBid: 0.7, yesAsk: 0.7, noBid: 0.3, noAsk: 0.3, yesAskSize: 1000, noAskSize: 1000, last: null, closeTime: null, eventTime: null, readAt: READ, feeRate: 0 };
  const line = favouriteLine("polymarket", "yes", q, NOW);
  near(line.fee, 0);
  assert.equal(line.losesOnAverage, false);
  assert.equal(line.feeBasis, "polymarket listed");
  assert.match(verdictOf(line), /above 70\.0%/);
});

test("Polymarket at the listed rate, and at the 5% ceiling when the rate is unknown", () => {
  const q = polymarketQuote(GAMMA_MARKET, readBooks(BOOKS), READ)!;
  const line = favouriteLine("polymarket", "yes", q, NOW);
  near(line.fee, 0.03 * 0.74 * 0.26);
  near(line.breakEven, 0.74 + 0.03 * 0.74 * 0.26);
  const unknown = favouriteLine("polymarket", "yes", { ...q, feeRate: null }, NOW);
  near(unknown.fee, 0.05 * 0.74 * 0.26);
  assert.equal(unknown.feeBasis, "polymarket ceiling");
});

test("Thin or stale is named: wide, small, stale, one-sided, no ask", () => {
  const base: TwoSidedQuote = { yesBid: 0.8, yesAsk: 0.86, noBid: 0.14, noAsk: 0.2, yesAskSize: 20, noAskSize: 500, last: null, closeTime: null, eventTime: null, readAt: new Date(NOW - STALE_MS - 60000).toISOString() };
  assert.deepEqual(favouriteLine("kalshi", "yes", base, NOW).thin, ["wide", "small", "stale"]);
  assert.deepEqual(favouriteLine("kalshi", "yes", { ...base, yesBid: null, readAt: READ }, NOW).thin, ["one-sided", "small"]);
  assert.deepEqual(favouriteLine("kalshi", "yes", { ...base, yesAsk: null, readAt: READ }, NOW).thin, ["no ask"]);
  // A spread of exactly 4 cents is not wide.
  assert.deepEqual(favouriteLine("kalshi", "yes", { ...base, yesAsk: 0.84, yesAskSize: 100, readAt: READ }, NOW).thin, []);
});

test("A stored quote 70 minutes old is stale; read 5 minutes ago it is not (the flag on every row)", () => {
  const old = storedQuote({ bid: 0.9, ask: 0.91, bidSize: 500, askSize: 500, closesAt: null, readAt: new Date(NOW - 70 * 60000).toISOString() });
  assert.ok(favouriteLine("kalshi", "yes", old, NOW).thin.includes("stale"));
  const fresh = storedQuote({ bid: 0.9, ask: 0.91, bidSize: 500, askSize: 500, closesAt: null, readAt: READ });
  assert.deepEqual(favouriteLine("kalshi", "yes", fresh, NOW).thin, []);
  near(fresh.noAsk, 0.1);
});

test("Hidden from the top list: stale by default, wide only while hide-wide is on", () => {
  const stale = favouriteLine("kalshi", "yes", storedQuote({ bid: 0.9, ask: 0.91, closesAt: null, readAt: "2026-12-07T10:00:00Z" }), NOW);
  assert.equal(hiddenRow(stale, { showThin: false, hideWide: false }), true);
  assert.equal(hiddenRow(stale, { showThin: true, hideWide: false }), false);
  const wide = favouriteLine("kalshi", "yes", storedQuote({ bid: 0.8, ask: 0.86, closesAt: null, readAt: READ }), NOW);
  assert.equal(hiddenRow(wide, { showThin: false, hideWide: false }), false);
  assert.equal(hiddenRow(wide, { showThin: false, hideWide: true }), true);
});

test("Close and event kept apart only when they differ by an hour or more", () => {
  assert.deepEqual(closeInfo("2026-12-21T23:00:00.000Z", "2026-12-08T04:00:00.000Z"), { closeTime: "2026-12-21T23:00:00.000Z", eventTime: "2026-12-08T04:00:00.000Z", closesLate: true });
  assert.equal(closeInfo("2026-12-08T04:30:00.000Z", "2026-12-08T04:00:00.000Z").eventTime, null);
  assert.equal(closeInfo("2026-12-08T04:30:00.000Z", null).eventTime, null);
});

test("Why every row read 'Thin or stale': a Kalshi quote stored 2.5 hours ago (one lap of the list) is stale; the live re-read is not", async () => {
  const { predict } = await import("./predict.ts");
  const row = (readAt: string) =>
    predict({ venue: "kalshi", title: "Q", closesAt: "2026-12-20T00:00:00Z", exclusive: false, outcomes: [{ id: "X", label: "Yes", price: 0.905, bid: 0.9, ask: 0.91, fresh: false, readAt }], now: NOW, audit: { record: undefined } })!;
  assert.equal(row("2026-12-07 19:30").tier, "thin or stale");
  assert.notEqual(row("2026-12-07T21:58:00Z").tier, "thin or stale");
});
