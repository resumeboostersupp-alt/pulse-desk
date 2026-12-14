import assert from "node:assert/strict";
import { test } from "node:test";
import { readFrame } from "./live-feed.ts";
import { readCoinbaseFrame } from "./live-hub.ts";
import { countLive, feedStateOf, planLanes, diffSubscriptions, isLive, newerQuote, pickPrice, sessionLabel, streamStatusText, subscriptionFrames, SubscriptionBook, type StreamQuote, type StreamStats } from "./stream-hub.ts";

// Real frames read 2026-12-06 19:10 UTC (a Sunday: coins and currencies trading, stocks shut).
const YAHOO_BTC = '{"type":"pricing","message":"CgdCVEMtVVNEFbP5M0cY0NehzMloIgNVU0QqA0NDQzApOAFF42vZQEiAwIfGtgJVOhY4R11VtydHZXA0N0V9rAsoR7ABgMCHxrYC2AEE4AGAwIfGtgLoAYDAh8a2AvIBA0JUQ4ECAAAAQBcwc0GJAgAAUEIF/WpC9QJwNDdF/QLja9lA"}';
const YAHOO_EUR = '{"type":"pricing","message":"CghFVVJVU0Q9WBWYboo/GIDFoszJaCoDQ0NZMA44AUUbSfK8ZQDAp7nYAQj1AgDAp7n9AhtJ8rw="}';
const COINBASE_BTC = '{"type":"ticker","sequence":141297249447,"product_id":"BTC-USD","price":"46073.7","open_24h":"43142.42","volume_24h":"29556.06445730","low_24h":"42462.49","high_24h":"47405.75","volume_30d":"537241.71599402","best_bid":"46073.70","best_bid_size":"0.03563000","best_ask":"46073.71","best_ask_size":"0.00236452","side":"sell","time":"2026-12-06T19:10:56.160070Z","trade_id":1171953325,"last_size":"0.00000008"}';

test("decoders read the real Yahoo and Coinbase frames", () => {
  const btc = readFrame(YAHOO_BTC);
  assert.ok(btc);
  assert.equal(btc.id, "BTC-USD");
  assert.ok(Math.abs(btc.price - 46073.7) < 0.01);
  assert.equal(new Date(btc.time).toISOString(), "2026-12-06T19:10:57.000Z");
  assert.equal(btc.session, 1);
  const eur = readFrame(YAHOO_EUR);
  assert.equal(eur?.id, "EURUSD=X");
  assert.ok(eur && Math.abs(eur.price - 1.0815) < 1e-4);
  assert.deepEqual(readCoinbaseFrame(COINBASE_BTC), { id: "BTC-USD", price: 46073.7, time: Date.parse("2026-12-06T19:10:56.160Z"), open24h: 43142.42 });
  assert.equal(readCoinbaseFrame('{"type":"subscriptions","channels":[]}'), null);
  assert.equal(readFrame("not json"), null);
});

test("the book counts watchers: first add subscribes, last remove unsubscribes", () => {
  const book = new SubscriptionBook();
  assert.equal(book.add("yahoo", "AAPL"), true);
  assert.equal(book.add("yahoo", "AAPL"), false);
  assert.equal(book.add("coinbase", "AAPL"), true, "feeds are separate");
  assert.deepEqual(book.wanted("yahoo"), ["AAPL"]);
  assert.equal(book.remove("yahoo", "AAPL"), false);
  assert.equal(book.remove("yahoo", "AAPL"), true);
  assert.equal(book.remove("yahoo", "AAPL"), false, "removing again is a no-op");
  assert.deepEqual(book.wanted("yahoo"), []);
  assert.deepEqual(book.wanted("coinbase"), ["AAPL"]);
});

test("diffSubscriptions sends only the difference, and everything after a reconnect", () => {
  assert.deepEqual(diffSubscriptions(["A", "B"], ["B", "C", "C", " ", ""]), { add: ["C"], drop: ["A"] });
  assert.deepEqual(diffSubscriptions([], ["B", "A"]), { add: ["A", "B"], drop: [] });
  assert.deepEqual(diffSubscriptions(["A"], ["A"]), { add: [], drop: [] });
});

test("subscriptionFrames writes each feed's message shape, drops first, in parts", () => {
  assert.deepEqual(subscriptionFrames("yahoo", { add: ["AAPL"], drop: ["MSFT"] }), ['{"unsubscribe":["MSFT"]}', '{"subscribe":["AAPL"]}']);
  assert.deepEqual(subscriptionFrames("coinbase", { add: ["BTC-USD"], drop: [] }), ['{"type":"subscribe","product_ids":["BTC-USD"],"channels":["ticker"]}']);
  assert.deepEqual(subscriptionFrames("coinbase", { add: [], drop: ["ETH-USD"] }), ['{"type":"unsubscribe","product_ids":["ETH-USD"],"channels":["ticker"]}']);
  assert.equal(subscriptionFrames("yahoo", { add: ["A", "B", "C", "D", "E"], drop: [] }, 2).length, 3);
});

const q = (over: Partial<StreamQuote>): StreamQuote => ({ id: "AAPL", source: "yahoo", price: 100, asOf: 1_000_000, receivedAt: 1_000_000, session: 1, change: null, ...over });

test("newer quote wins; an out-of-order older tick is ignored", () => {
  const a = q({ asOf: 2000, price: 101 });
  assert.equal(newerQuote(a, q({ asOf: 1000, price: 99 })), a);
  assert.equal(newerQuote(a, q({ asOf: 3000, price: 102 })).price, 102);
  assert.equal(newerQuote(a, q({ asOf: 3000, price: 0 })), a, "a zero price is not used");
});

test("live only while the trade time is under a minute old", () => {
  assert.equal(isLive(q({ asOf: 0 }), 59_999), true);
  assert.equal(isLive(q({ asOf: 0 }), 60_000), false);
  assert.equal(isLive(null, 0), false);
});

test("session labels: pre-market, after hours, overnight; none in regular hours", () => {
  assert.equal(sessionLabel(0), "Pre-market");
  assert.equal(sessionLabel(1), null);
  assert.equal(sessionLabel(2), "After hours");
  assert.equal(sessionLabel(3), "Overnight");
  assert.equal(sessionLabel(null), null);
});

test("pickPrice keeps the page's price when it is newer than the last tick", () => {
  assert.deepEqual(pickPrice(q({ asOf: 5, price: 10 }), { price: 11, asOf: 6 }), { price: 11, asOf: 6, from: "page" });
  assert.deepEqual(pickPrice(q({ asOf: 7, price: 10 }), { price: 11, asOf: 6 }), { price: 10, asOf: 7, from: "stream" });
  assert.deepEqual(pickPrice(null, { price: 0, asOf: 6 }), { price: null, asOf: 6, from: "page" });
  assert.deepEqual(pickPrice(q({ asOf: 1, price: 10 }), null), { price: 10, asOf: 1, from: "stream" });
});

const stats = (over: Partial<StreamStats>): StreamStats => ({ stocks: 0, coins: 0, wantedStocks: 0, wantedCoins: 0, newestTickAt: null, feeds: { yahoo: "idle", coinbase: "idle", pyth: "idle" }, liveIds: { yahoo: [], coinbase: [] }, ...over });

test("countLive counts only wanted symbols with fresh trades", () => {
  const now = 100_000;
  const quotes = [q({ id: "AAPL", asOf: now - 1000, receivedAt: now - 900 }), q({ id: "MSFT", asOf: now - 120_000, receivedAt: now - 5000 }), q({ id: "BTC-USD", source: "coinbase", asOf: now - 10, receivedAt: now - 5 }), q({ id: "OLD", asOf: now, receivedAt: now })];
  const got = countLive(quotes, { yahoo: new Set(["AAPL", "MSFT"]), coinbase: new Set(["BTC-USD"]) }, now);
  assert.deepEqual(got, { stocks: 1, coins: 1, newestTickAt: now - 5, liveIds: { yahoo: ["AAPL"], coinbase: ["BTC-USD"] } });
});

test("status line merges the board's sockets without double counting and names a failed feed", () => {
  const s = stats({ liveIds: { yahoo: ["AAPL", "SPY"], coinbase: ["BTC-USD"] }, newestTickAt: 9_000, wantedStocks: 2, wantedCoins: 1, feeds: { yahoo: "up", coinbase: "up", pyth: "idle" } });
  assert.deepEqual(streamStatusText(s, 10_000, { stocks: ["SPY", "QQQ"], coins: [], newestTickAt: 8_000 }), { text: "Live: 3 stocks, 1 coin traded in the last minute · 3 subscribed · last tick 1 s ago", problems: [], retryable: false });
  const down = stats({ wantedStocks: 3, feeds: { yahoo: "down", coinbase: "idle", pyth: "idle" } });
  const line = streamStatusText(down, 0);
  assert.equal(line.text, "Live: no trade in the last minute · 3 subscribed");
  assert.equal(streamStatusText(stats({}), 0).text, "Live: nothing streaming", "nothing asked for");
  assert.deepEqual(line.problems, ["Yahoo stock stream down, reconnecting — stock prices fall back to a 15-second poll"]);
  assert.equal(line.retryable, true);
  assert.match(streamStatusText(stats({ wantedCoins: 1, feeds: { yahoo: "idle", coinbase: "gave up", pyth: "idle" } }), 0).problems[0], /Coinbase coin stream stopped answering/);
  assert.deepEqual(streamStatusText(stats({ feeds: { yahoo: "down", coinbase: "down", pyth: "idle" } }), 0).problems, [], "a feed nobody asked for is not reported");
});

test("planLanes keeps symbols in place, fills emptied room first, opens another socket only when full", () => {
  assert.deepEqual(planLanes([], ["A", "B", "C", "D", "E"], 2, 2), { lanes: [["A", "B"], ["C", "D"]], overflow: ["E"] });
  // B leaves and F arrives: F takes B's place; C and D do not move.
  assert.deepEqual(planLanes([["A", "B"], ["C", "D"]], ["A", "C", "D", "E", "F"], 2, 2), { lanes: [["A", "E"], ["C", "D"]], overflow: ["F"] });
  // The first socket empties: it stays as an empty slot so the second keeps its symbols.
  assert.deepEqual(planLanes([["A", "B"], ["C", "D"]], ["C", "D"], 2, 2), { lanes: [[], ["C", "D"]], overflow: [] });
  // Trailing empty sockets are dropped; repeats and blanks ignored.
  assert.deepEqual(planLanes([["A"], ["B"]], ["A", "A", " ", ""], 1, 3), { lanes: [["A"]], overflow: [] });
  // A lowered cap trims an over-full socket; the trimmed symbols are placed like new ones.
  assert.deepEqual(planLanes([["A", "B", "C"]], ["A", "B", "C"], 2, 2), { lanes: [["A", "B"], ["C"]], overflow: [] });
  assert.deepEqual(planLanes([], ["A"], Number.POSITIVE_INFINITY, 1), { lanes: [["A"]], overflow: [] });
  assert.deepEqual(planLanes([], ["A"], 5, 0), { lanes: [], overflow: ["A"] });
});

test("SubscriptionBook.wantedInOrder keeps first-asked order", () => {
  const b = new SubscriptionBook();
  b.add("yahoo", "Z");
  b.add("yahoo", "A");
  b.add("yahoo", "Z");
  b.remove("yahoo", "Z");
  assert.deepEqual(b.wantedInOrder("yahoo"), ["Z", "A"]);
  b.remove("yahoo", "Z");
  b.add("yahoo", "Z");
  assert.deepEqual(b.wantedInOrder("yahoo"), ["A", "Z"]);
});

test("a feed's state reports a socket that is down before the ones that are up", () => {
  assert.equal(feedStateOf([]), "idle");
  assert.equal(feedStateOf(["idle", "up"]), "up");
  assert.equal(feedStateOf(["up", "down"]), "down");
  assert.equal(feedStateOf(["up", "gave up"]), "gave up");
  assert.equal(feedStateOf(["connecting", "up"]), "connecting");
});

test("the status line counts symbols past the sockets' room as on the poll, plainly, not as a fault", () => {
  const line = streamStatusText(stats({ wantedStocks: 1300, overflow: { yahoo: 100, coinbase: 0, pyth: 0 }, feeds: { yahoo: "up", coinbase: "idle", pyth: "idle" } }), 0);
  assert.deepEqual(line.problems, []);
  assert.match(line.text, /1,200 on the live stream, 100 on the 15-second poll \(past the stream's room\)/);
});

test("a feed that is down says when it is tried next and what streams meanwhile; offline says so once; a quiet market is not a fault", () => {
  const down = stats({ wantedStocks: 300, wantedCoins: 20, feeds: { yahoo: "down", coinbase: "down", pyth: "up", kraken: "up" }, nextTryAt: { yahoo: 12_400, coinbase: 200_000 }, fallback: { pythStocks: 40, krakenCoins: 15 } });
  const line = streamStatusText(down, 0);
  assert.deepEqual(line.problems, [
    "Yahoo stock stream down, next try in 12 s — 40 of its 300 symbols stream from Pyth meanwhile, the rest fall back to a 15-second poll",
    "Coinbase coin stream down, next try in 3 min — 15 of its 20 coins stream from Kraken meanwhile, the rest fall back to a 15-second poll",
  ]);
  assert.equal(line.retryable, true);
  assert.match(streamStatusText({ ...down, nextTryAt: { yahoo: -5 } }, 0).problems[0], /next try now/);
  const off = streamStatusText({ ...down, offline: true }, 0);
  assert.deepEqual(off.problems, ["Offline — the price streams reconnect as soon as the network is back; prices shown keep their age"]);
  const quiet = streamStatusText(stats({ wantedStocks: 300, feeds: { yahoo: "up", coinbase: "idle", pyth: "idle" }, marketsClosed: true }), 0);
  assert.deepEqual(quiet, { text: "Live: connected, markets closed · 300 subscribed", problems: [], retryable: false });
  const weekend = streamStatusText(stats({ wantedStocks: 300, wantedCoins: 5, liveIds: { yahoo: [], coinbase: ["BTC-USD"] }, feeds: { yahoo: "up", coinbase: "up", pyth: "idle" }, marketsClosed: true }), 0);
  assert.equal(weekend.text, "Live: 1 coin traded in the last minute, stock markets closed · 305 subscribed");
  // On a Saturday in New York the closed clause names the weekend.
  const sat = Date.parse("2026-12-12T17:00:00Z");
  assert.equal(streamStatusText({ ...stats({ wantedStocks: 300, wantedCoins: 5, liveIds: { yahoo: [], coinbase: ["BTC-USD"] }, feeds: { yahoo: "up", coinbase: "up", pyth: "idle" }, marketsClosed: true }) }, sat).text, "Live: 1 coin traded in the last minute, US stocks closed (weekend) · 305 subscribed");
});
