import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { BOARD_COINS, MAX_SYMBOLS, answersFor, monitorItems, pool, rankCoinProducts, readSpark } from "./live-monitor.functions.ts";

// Shaped like Yahoo's spark answer read on 2026-12-02 (fields trimmed to the ones read).
const SPARK = {
  spark: {
    result: [
      {
        symbol: "AAPL",
        response: [{ meta: { regularMarketPrice: 351.3, chartPreviousClose: 351.19, regularMarketTime: 1796232436, instrumentType: "EQUITY", longName: "Apple Inc.", currentTradingPeriod: { pre: { start: 1796202000, end: 1796221800 }, regular: { start: 1796221800, end: 1796245200 }, post: { start: 1796245200, end: 1796259600 } } } }],
      },
      {
        symbol: "GC=F",
        response: [{ meta: { regularMarketPrice: 3668, chartPreviousClose: 3627.7, regularMarketTime: 1796231831, instrumentType: "FUTURE", shortName: "Gold Feb 27", currentTradingPeriod: { pre: { start: 1796187600, end: 1796187600 }, regular: { start: 1796187600, end: 1796273940 }, post: { start: 1796273940, end: 1796273940 } } } }],
      },
      { symbol: "BAD", response: [{ meta: { regularMarketPrice: 0 } }] },
      { symbol: "NOPE", response: [] },
    ],
  },
};

test("Yahoo's spark answer reads into prices, previous closes, times and non-empty trading windows", () => {
  const quotes = readSpark(SPARK);
  assert.deepEqual(quotes.map((q) => q.id), ["AAPL", "GC=F"]);
  const aapl = quotes[0];
  assert.equal(aapl.price, 351.3);
  assert.equal(aapl.prevClose, 351.19);
  assert.equal(aapl.asOf, 1796232436000);
  assert.equal(aapl.type, "EQUITY");
  assert.equal(aapl.name, "Apple Inc.");
  assert.equal(aapl.windows.length, 3);
  // Zero-length pre and post windows are dropped.
  assert.deepEqual(quotes[1].windows, [{ start: 1796187600000, end: 1796273940000 }]);
  assert.deepEqual(readSpark(null), []);
  assert.deepEqual(readSpark({ spark: {} }), []);
});

test("the monitor list keeps board symbols first, then the caller's, then the largest stocks, without repeats", () => {
  const markets = [{ s: "AAPL", n: "Apple Inc." }, { s: "ZZZZ", n: "Zed Co" }, { s: "YYYY", n: "Why Co" }, { s: "XXXX", n: "Ex Co" }];
  const items = monitorItems(markets, [{ symbol: "CHEAP", name: "Cheap Co" }, { symbol: "AAPL" }, { symbol: "XXXX" }, { symbol: "BTC-USD", kind: "coin" }], 2);
  const ids = items.map((i) => i.id);
  assert.equal(ids[0], "SPY");
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.indexOf("CHEAP") < ids.indexOf("ZZZZ"));
  assert.ok(ids.includes("XXXX"), "a caller's symbol past the top cut is still watched");
  assert.ok(!ids.includes("YYYY"), "past the top cut");
  assert.ok(!ids.includes("BTC-USD"), "coins go through the coin list");
  assert.equal(items.find((i) => i.id === "SPY")?.kind, "fund");
  assert.equal(items.find((i) => i.id === "AAPL")?.kind, "stock");
  assert.equal(items.find((i) => i.id === "GC=F")?.kind, "future");
  assert.equal(items.find((i) => i.id === "GC=F")?.symbol, "GC");
  assert.equal(items.find((i) => i.id === "JPY=X")?.symbol, "USD/JPY");
  assert.equal(items.find((i) => i.id === "XXXX")?.name, "Ex Co");
  const many = Array.from({ length: 3_000 }, (_, i) => ({ s: `S${i}`, n: `S${i}` }));
  assert.equal(monitorItems(many, [], 3_000).length, MAX_SYMBOLS);
});

test("Coinbase products: online USD only, ranked by dollar volume, the board's coins always kept", () => {
  const products = [
    { id: "BTC-USD", base_currency: "BTC", quote_currency: "USD", status: "online", trading_disabled: false },
    { id: "ETH-USD", base_currency: "ETH", quote_currency: "USD", status: "online", trading_disabled: false },
    { id: "PEPE-USD", base_currency: "PEPE", quote_currency: "USD", status: "online", trading_disabled: false },
    { id: "MINA-EUR", base_currency: "MINA", quote_currency: "EUR", status: "online", trading_disabled: false },
    { id: "OLD-USD", base_currency: "OLD", quote_currency: "USD", status: "delisted", trading_disabled: true },
    { id: "USDT-USD", base_currency: "USDT", quote_currency: "USD", status: "online", fx_stablecoin: true },
  ];
  const stats = {
    "BTC-USD": { stats_24hour: { last: "60000", volume: "10" } },
    "ETH-USD": { stats_24hour: { last: "1600", volume: "100" } },
    "PEPE-USD": { stats_24hour: { last: "0.00001", volume: "1e12" } },
  };
  const ranked = rankCoinProducts(products, stats, [{ id: "BTC", name: "Bitcoin" }], 10);
  assert.deepEqual(ranked.map((p) => p.id), ["PEPE-USD", "BTC-USD", "ETH-USD"]);
  assert.equal(ranked[1].name, "Bitcoin");
  assert.equal(ranked[2].name, "ETH");
  const top1 = rankCoinProducts(products, stats, [], 1);
  assert.deepEqual(top1.map((p) => p.id), ["PEPE-USD", "BTC-USD", "ETH-USD"], "board coins are appended past the limit");
  assert.ok(BOARD_COINS.includes("BTC-USD"));
});

test("a symbol with no answer at all is failed, not missing, so the page asks for it again", () => {
  const quote = { id: "AAPL", price: 1, prevClose: null, asOf: null, type: null, name: null, windows: [] };
  const held = new Map([["AAPL", { quote }], ["NOPE", { quote: null }]]);
  const out = answersFor(["AAPL", "NOPE", "TIMEDOUT"], held);
  assert.deepEqual(out.quotes.map((q) => q.id), ["AAPL"]);
  assert.deepEqual(out.missing, ["NOPE"]);
  assert.deepEqual(out.failed, ["TIMEDOUT"]);
});

test("the batch pool never rejects, and a failed batch does not stop the batches queued behind it", async () => {
  const ran: number[] = [];
  const tasks = [0, 1, 2, 3, 4, 5].map((i) => async () => {
    if (i % 2 === 0) throw new Error(`batch ${i} failed`);
    ran.push(i);
  });
  await pool(tasks, 2);
  assert.deepEqual(ran.sort(), [1, 3, 5]);
  await pool([], 3);
});
