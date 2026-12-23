// Every stock and asset on the board (owner 2026-12-07: "We need live tickers on everything. Fix this and add every
// stock and asset"): the widened Stocks board, Toronto listings and their session, the stream's priority order and the
// stream/poll wording. No network.
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports } from "./test-pglite.ts";
import { EVERY_US_LISTING } from "./every-stock-data.ts";
import { PYTH_EQUITY } from "./pyth-feeds-data.ts";
import { ADDED_ETFS, CANADA_GROUP, CANADA_TSX, everyListingItems, isTorontoListing, MORE_COIN_ITEMS } from "./market-lists.ts";
import { WORLD_LISTINGS } from "./world-listings-data.ts";
import { isTsxSession, tsxCloseMinute, tsxHolidays, tsxLastTradingMoment, tsxOpen } from "./tsx-calendar.ts";
import { priceAge, quoteKeepMs } from "./feed-freshness.ts";
import { planLanes, streamSplit, streamSplitText, tableSplitText, STREAM_ROOM, FEED_LIMITS } from "./stream-hub.ts";
import { boardStreamPriority, kindOfTab, throttleLatest } from "./use-visible-ids.ts";
import { StreamClient, type SocketLike } from "./stream-client.ts";

aliasImports();
const M = await import("./market.functions.ts");

test("the every-listing file covers Pyth's whole US equity list, once each, with a group and a type", () => {
  const tickers = EVERY_US_LISTING.map((r) => r[0]);
  assert.equal(new Set(tickers).size, tickers.length);
  assert.deepEqual([...tickers].sort(), Object.keys(PYTH_EQUITY).sort());
  for (const [t, name, group, type] of EVERY_US_LISTING) {
    assert.ok(name.trim(), t);
    assert.ok(group.trim(), t);
    assert.ok(["s", "a", "f", "l", "p", "n"].includes(type), t);
    if (type === "l") assert.equal(group, "Leveraged and inverse ETFs (reset daily)", t);
    if (type === "s" || type === "a") assert.match(group, /^(US stocks: |Other US stocks$)/, t);
  }
  const of = (t: string) => EVERY_US_LISTING.find((r) => r[0] === t)!;
  assert.equal(of("AAPL")[2], "US stocks: Technology");
  assert.equal(of("SQQQ")[3], "l");
  assert.equal(of("SPY")[3], "f");
  // A short-term bond fund is not a leveraged one.
  assert.equal(of("JPST")[3], "f");
  assert.equal(of("GOOGL")[1], "Alphabet Inc. Class A");
});

test("new listings skip what the board already has and say what they are when the group does not", () => {
  const rows = [["AAA", "Alpha", "US stocks: Technology", "s"], ["BBB", "Beta ADR Co", "US stocks: Finance", "a"], ["LLL", "Daily 2X Fund", "Leveraged and inverse ETFs (reset daily)", "l"], ["AAA", "dup", "x", "s"], ["OLD", "Old", "x", "s"]] as const;
  const out = everyListingItems(rows, new Set(["OLD"]));
  assert.deepEqual(out.map((x) => x.symbol), ["AAA", "BBB", "LLL"]);
  assert.match(out[1].name, /\(ADR\)$/);
  assert.match(out[2].name, /resets daily/);
});

test("the widened board: counts by kind, no id twice, frozen lists untouched, every new name searchable", () => {
  const all = M.wideBoardItems(null);
  const ids = all.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length, "no duplicate ids");
  const by: Record<string, number> = {};
  for (const i of all) by[i.kind] = (by[i.kind] ?? 0) + 1;
  // Every Pyth US listing plus the 22 Toronto ones and the board's own stocks and funds outside Pyth's list.
  assert.ok(by.equity >= Object.keys(PYTH_EQUITY).length + CANADA_TSX.length, `equity ${by.equity}`);
  // Assets round 2 (2026-12-07) added the world listings (world-listings-data.ts) and further coins (MORE_COIN_ITEMS).
  const worldNew = WORLD_LISTINGS.filter((r) => !CANADA_TSX.some((c) => c.symbol === r[0])).length;
  assert.ok(by.equity < 1300 + worldNew, `equity ${by.equity}`);
  assert.equal(by.crypto, 62 + MORE_COIN_ITEMS.length);
  assert.ok(by.fx >= 200 && by.futures >= 130);
  for (const t of Object.keys(PYTH_EQUITY)) assert.ok(ids.includes(t), t);
  for (const e of ADDED_ETFS) assert.equal(all.find((i) => i.id === e.symbol)?.group, e.group, e.symbol);
  const search = new Set(M.BOARD_MARKETS.map((m) => m.id));
  for (const id of ids) assert.ok(search.has(id), id);
  // Under-$10 names Pyth carries (a few stand for the cheap list's coverage) stay on the board.
  for (const t of ["SOFI", "PLUG", "NIO", "RIG"].filter((x) => x in PYTH_EQUITY)) assert.ok(ids.includes(t), t);
});

test("Toronto listings: their own group, CAD named, one each, and judged by the Toronto session", () => {
  const all = M.wideBoardItems("equity");
  const to = all.filter((i) => isTorontoListing(i.id));
  // The 22 of 2026-12-07 plus the TSX's 100 largest companies (assets round 2), each once.
  assert.equal(to.length, new Set([...CANADA_TSX.map((c) => c.symbol), ...WORLD_LISTINGS.filter((r) => r[2] === "TO").map((r) => r[0])]).size);
  for (const i of to) {
    assert.equal(i.group, CANADA_GROUP);
    assert.match(i.name, /CAD/);
    assert.equal(i.yahoo, i.id);
  }
  assert.match(CANADA_GROUP, /CAD/);
});

test("the TSX calendar: Canadian holidays, weekend holidays moved, early closes", () => {
  const h2026 = tsxHolidays(2026);
  for (const d of ["2026-01-01", "2026-02-16", "2026-04-03", "2026-05-18", "2026-07-01", "2026-08-03", "2026-09-07", "2026-10-12", "2026-12-25", "2026-12-28"]) assert.ok(h2026.has(d), d);
  // Christmas 2027 is a Saturday: closed Monday the 27th and (Boxing Day) Tuesday the 28th.
  assert.ok(tsxHolidays(2027).has("2027-12-27") && tsxHolidays(2027).has("2027-12-28"));
  // Canada Day 2028 is a Saturday: kept on Monday July 3.
  assert.ok(tsxHolidays(2028).has("2028-07-03"));
  // US-only holidays are Toronto sessions; Canadian-only ones are NYSE sessions.
  assert.equal(isTsxSession("2026-11-26"), true, "US Thanksgiving");
  assert.equal(isTsxSession("2026-07-03"), true, "US Independence Day observed");
  assert.equal(isTsxSession("2026-10-12"), false, "Canadian Thanksgiving");
  assert.equal(tsxCloseMinute("2026-12-24"), 13 * 60);
  assert.equal(tsxCloseMinute("2026-12-07"), 16 * 60);
  // 2026-12-07 15:00 New York (20:00 UTC) is in session; 2026-10-12 is not.
  assert.equal(tsxOpen(Date.parse("2026-12-07T20:00:00Z")), true);
  assert.equal(tsxOpen(Date.parse("2026-10-12T15:00:00Z")), false);
  // On Canadian Thanksgiving the last trading moment is the Friday close (16:00 New York, 20:00 UTC).
  assert.equal(tsxLastTradingMoment(Date.parse("2026-10-12T15:00:00Z")), Date.parse("2026-10-09T20:00:00Z"));
});

test("a Toronto price on a Canadian holiday is 'closed', not late; a US stock that day is judged by the NYSE", () => {
  const now = Date.parse("2026-10-12T15:00:00Z"); // Monday, Canadian Thanksgiving, NYSE open
  const fridayClose = Date.parse("2026-10-09T19:59:00Z");
  assert.equal(priceAge(fridayClose, "equity", now, "RY.TO").state, "closed");
  assert.equal(priceAge(fridayClose, "equity", now, "AAPL").state, "late");
  // US Thanksgiving: NYSE shut, Toronto open, so an old Toronto print is late and an old US one is closed.
  const usHoliday = Date.parse("2026-11-26T17:00:00Z");
  const wedClose = Date.parse("2026-11-25T20:59:00Z");
  assert.equal(priceAge(wedClose, "equity", usHoliday, "TD.TO").state, "late");
  assert.equal(priceAge(wedClose, "equity", usHoliday, "AAPL").state, "closed");
  assert.equal(quoteKeepMs("equity", now, "RY.TO"), 10 * 60_000);
  assert.equal(quoteKeepMs("equity", now, "AAPL"), 60_000);
});

const board = [
  { id: "AAPL", kind: "equity", feed: "AAPL" },
  { id: "MSFT", kind: "equity", feed: "MSFT" },
  { id: "NVDA", kind: "equity", feed: "NVDA" },
  { id: "ES=F", kind: "futures", feed: "ES=F" },
  { id: "GC=F", kind: "futures", feed: "GC=F" },
  { id: "EURUSD", kind: "fx", feed: "EURUSD=X" },
  { id: "BTC-USD", kind: "crypto" },
];

test("stream priority: the open chart, then the active tab's rows on screen, then its rest, then other kinds", () => {
  assert.deepEqual(boardStreamPriority(board, "equity", new Set(["NVDA"])), ["NVDA", "AAPL", "MSFT", "ES=F", "GC=F", "EURUSD=X"]);
  assert.deepEqual(boardStreamPriority(board, "fx", new Set(["NVDA"])), ["EURUSD=X", "AAPL", "MSFT", "NVDA", "ES=F", "GC=F"]);
  assert.deepEqual(boardStreamPriority(board, "futures", new Set(["GC=F"]), new Set(["MSFT"])), ["MSFT", "GC=F", "ES=F", "AAPL", "NVDA", "EURUSD=X"]);
  // Coins ride their own socket: never in the Yahoo order.
  assert.ok(!boardStreamPriority(board, "crypto", new Set(["BTC-USD"])).includes("BTC-USD"));
  assert.equal(kindOfTab("today"), "equity");
  assert.equal(kindOfTab("fx"), "fx");
});

test("stream priority is stable under scroll when the active kind fits: who gets a socket does not change", () => {
  const room = 4;
  const a = planLanes([], boardStreamPriority(board, "equity", new Set(["AAPL"])), room, 1);
  const b = planLanes(a.lanes, boardStreamPriority(board, "equity", new Set(["MSFT", "NVDA"])), room, 1);
  assert.deepEqual(b.lanes, a.lanes, "a scroll moves nothing");
  assert.deepEqual(b.overflow.sort(), a.overflow.sort());
});

test("planLanes gives room by priority: a symbol on a socket yields only to one ahead of it", () => {
  // Full: A..D on sockets. E is asked for ahead of D: D goes to the poll, E takes its place; nothing else moves.
  const got = planLanes([["A", "B"], ["C", "D"]], ["A", "B", "E", "C", "D"], 2, 2);
  assert.deepEqual(got, { lanes: [["A", "B"], ["C", "E"]], overflow: ["D"] });
  // The old rule still holds when everything fits or the new symbol is last.
  assert.deepEqual(planLanes([["A", "B"], ["C", "D"]], ["A", "C", "D", "E", "F"], 2, 2), { lanes: [["A", "E"], ["C", "D"]], overflow: ["F"] });
});

test("the client re-plans by setPriority and sends only the difference", () => {
  const sent: string[] = [];
  const sockets: SocketLike[] = [];
  const timers: Array<() => void> = [];
  const client = new StreamClient({
    open: () => {
      const ws: SocketLike = { readyState: 1, send: (d) => sent.push(d), close() {}, onopen: null, onmessage: null, onclose: null };
      sockets.push(ws);
      setTimeout(() => ws.onopen?.({}), 0);
      return ws;
    },
    setTimer: (fn) => (timers.push(fn), timers.length),
    clearTimer: () => {},
    now: () => 0,
    limits: { yahoo: { perSocket: 2, maxSockets: 1 } },
  });
  const run = () => {
    while (timers.length) timers.shift()!();
  };
  for (const id of ["A", "B", "C"]) client.watch("yahoo", id, () => {});
  run();
  sockets[0].onopen?.({});
  assert.deepEqual(client.sent("yahoo"), ["A", "B"]);
  assert.deepEqual(client.overflow("yahoo"), ["C"]);
  sent.length = 0;
  client.setPriority("yahoo", ["C", "A", "B"]);
  run();
  assert.deepEqual(client.sent("yahoo"), ["A", "C"]);
  assert.deepEqual(client.overflow("yahoo"), ["B"]);
  assert.deepEqual(sent, [JSON.stringify({ unsubscribe: ["B"] }), JSON.stringify({ subscribe: ["C"] })]);
  assert.deepEqual([...client.streamingSet("yahoo")].sort(), ["A", "C"]);
  // The same order again sends nothing.
  sent.length = 0;
  client.setPriority("yahoo", ["C", "A", "B"]);
  run();
  assert.deepEqual(sent, []);
});

test("priorities are re-planned at most every 2 seconds, with the newest order", () => {
  let now = 0;
  const pending: Array<{ at: number; fn: () => void }> = [];
  const applied: string[][] = [];
  const t = throttleLatest<string[]>((ids) => applied.push(ids), 2000, { now: () => now, set: (fn, ms) => (pending.push({ at: now + ms, fn }), pending.length), clear: () => {} });
  t.push(["A"]);
  now = 500;
  t.push(["B"]);
  now = 900;
  t.push(["C"]);
  assert.deepEqual(applied, [["A"]]);
  now = 2000;
  pending.shift()!.fn();
  assert.deepEqual(applied, [["A"], ["C"]]);
});

test("the header and tables say plainly how many stream and how many are on the 15-second poll", () => {
  assert.equal(STREAM_ROOM, FEED_LIMITS.yahoo.perSocket * FEED_LIMITS.yahoo.maxSockets);
  const stats = { wantedStocks: 1500, wantedCoins: 62, overflow: { yahoo: 100, coinbase: 0, pyth: 0 } };
  assert.deepEqual(streamSplit(stats), { streaming: 1462, polled: 100 });
  assert.equal(streamSplitText(stats), "1,462 on the live stream, 100 on the 15-second poll (past the stream's room)");
  assert.equal(streamSplitText({ ...stats, overflow: { yahoo: 0, coinbase: 0, pyth: 0 } }), "");
  assert.equal(tableSplitText(["A", "B"], new Set(["A", "B"])), "All 2 rows here ride the live stream.");
  assert.match(tableSplitText(["A", "B", "C"], new Set(["A"])), /^1 of the 3 rows here ride the live stream; 2 are priced by the 15-second poll/);
});
