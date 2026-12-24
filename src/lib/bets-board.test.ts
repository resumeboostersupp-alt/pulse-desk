// The market board's arithmetic and parsers, on made-up rows and fixtures shaped like the exchanges' answers. No network.
//   node --experimental-strip-types --test src/lib/bets-board.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  bandOf,
  brier,
  calibrationAt,
  crossGap,
  dollarsDay,
  historyPrices,
  kalshiFeeCents,
  leadLists,
  matchedKeys,
  parseBigTrades,
  parseClosedMarkets,
  parseKalshiBook,
  parseKalshiCandles,
  parseSeriesHistory,
  parseSettlementSources,
  passes,
  pmTime,
  poolAtlas,
  priceNear,
  spreadAfterFees,
  stackedShares,
  subjectCounts,
  subjectOf,
  subjectRows,
  sumCheck,
  type BoardBet,
} from "./bets-board.ts";
import { fromKalshi, fromPolymarket } from "./bets.ts";

const NOW = Date.parse("2026-12-07T12:00:00Z");
const at = (h: number) => new Date(NOW + h * 3600000).toISOString();
const bet = (o: Partial<BoardBet> & { id: string }): BoardBet => ({
  venue: "kalshi", eventId: `${o.id}-E`, event: "Question", outcome: "Yes", category: "", price: 0.5, bid: 0.49, ask: 0.51, bidSize: null, askSize: null,
  volumeDay: 1000, openInterest: null, changeDay: null, changeHour: null, closesAt: at(100), listedAt: null, url: "", settles: "", feeRate: null, matchKey: "", exclusive: false, seenAt: at(-0.5), ...o,
});

test("subjects: the exchange's category wins, the title decides only when the category says nothing", () => {
  assert.equal(subjectOf("Climate and Weather"), "Weather");
  assert.equal(subjectOf("Economics"), "Economy");
  assert.equal(subjectOf("Financials"), "Economy");
  assert.equal(subjectOf("Elections"), "Politics");
  assert.equal(subjectOf("Entertainment"), "Culture");
  assert.equal(subjectOf("Crypto", "Will the Fed cut?"), "Crypto");
  assert.equal(subjectOf("", "Highest temperature in Chicago on Dec 7?"), "Weather");
  assert.equal(subjectOf("", "Lakers vs. Celtics"), "Sports");
  assert.equal(subjectOf("", "Will OpenAI release a new model?"), "Other", "'Open' in a name is not a tennis open");
  assert.equal(subjectOf("Mentions"), "Culture");
});

test("dollars a day: Kalshi contracts are priced at the price, Polymarket is dollars already", () => {
  assert.equal(dollarsDay({ venue: "kalshi", volumeDay: 1000, price: 0.25 }), 250);
  assert.equal(dollarsDay({ venue: "kalshi", volumeDay: 1000, price: null }), 500);
  assert.equal(dollarsDay({ venue: "polymarket", volumeDay: 1000, price: 0.25 }), 1000);
});

test("spread after fees: Kalshi rounds each one-contract fee up to a cent; Polymarket uses the listed rate", () => {
  // 40/45: spread 5¢, fee at 45¢ = 0.07*0.45*0.55 = 1.73¢ -> 2¢, at 40¢ = 1.68¢ -> 2¢.
  assert.ok(Math.abs((spreadAfterFees("kalshi", 0.4, 0.45) as number) - 0.09) < 1e-9);
  assert.ok(Math.abs((spreadAfterFees("polymarket", 0.4, 0.45, 0) as number) - 0.05) < 1e-9);
  assert.equal(spreadAfterFees("kalshi", null, 0.45), null);
  assert.deepEqual(kalshiFeeCents(0.5), [{ contracts: 1, cents: 2 }, { contracts: 10, cents: 18 }, { contracts: 100, cents: 175 }]);
  assert.equal(kalshiFeeCents(null), null);
});

test("lead lists: movers need two points and $500; new means opened in 3 days; closing means within 24h; closed markets never show", () => {
  const rows = [
    bet({ id: "MOVE-BIG", changeDay: -0.12, volumeDay: 4000 }),
    bet({ id: "MOVE-SMALL", changeDay: 0.01, volumeDay: 9000 }),
    bet({ id: "MOVE-THIN", changeDay: 0.3, volumeDay: 10 }),
    bet({ id: "NEW", listedAt: at(-5) }),
    bet({ id: "OLD", listedAt: at(-24 * 10) }),
    bet({ id: "SOON", closesAt: at(3), volumeDay: 50 }),
    bet({ id: "PAST", closesAt: at(-1), volumeDay: 999999, changeDay: 0.5 }),
    bet({ id: "TOP", venue: "polymarket", volumeDay: 90000 }),
  ];
  const lead = leadLists(rows, NOW);
  assert.deepEqual(lead.movers.map((r) => r.id), ["MOVE-BIG"]);
  assert.deepEqual(lead.fresh.map((r) => r.id), ["NEW"]);
  assert.deepEqual(lead.closing.map((r) => r.id), ["SOON"]);
  assert.equal(lead.volume[0].id, "TOP");
  assert.ok(!lead.volume.some((r) => r.id === "PAST"));
});

test("lead lists (2026-12-07): a 65¢-wide quote is not a mover; closing and most traded set aside 98.5¢/1.5¢ markets and count them", () => {
  const rows = [
    bet({ id: "WIDE", changeDay: 0.7, volumeDay: 9000, price: 0.72, bid: 0.05, ask: 0.7 }),
    bet({ id: "MOVE", changeDay: 0.2, volumeDay: 9000, price: 0.6, bid: 0.59, ask: 0.61 }),
    bet({ id: "OVER", venue: "polymarket", volumeDay: 900000, price: 0.999, bid: null, ask: null, closesAt: at(2) }),
    bet({ id: "GONE", venue: "polymarket", volumeDay: 800000, price: 0.001, bid: null, ask: null }),
    bet({ id: "LIVE", venue: "polymarket", volumeDay: 50000, price: 0.31, closesAt: at(3) }),
    bet({ id: "EDGE", venue: "polymarket", volumeDay: 40000, price: 0.985 }),
  ];
  const lead = leadLists(rows, NOW);
  assert.deepEqual(lead.movers.map((r) => r.id), ["MOVE"]);
  assert.deepEqual(lead.closing.map((r) => r.id), ["LIVE"]);
  assert.equal(lead.volume[0].id, "LIVE");
  assert.ok(!lead.volume.some((r) => ["OVER", "GONE", "EDGE"].includes(r.id)));
  assert.equal(lead.setAside, 3);
});

test("filters and counts: spread, dollars, matched on both exchanges (one each), a site model", () => {
  const rows = [
    bet({ id: "K1", bid: 0.4, ask: 0.42, matchKey: "fed cut", category: "Economics", volumeDay: 5000, price: 0.41 }),
    bet({ id: "P1", venue: "polymarket", bid: 0.41, ask: 0.43, matchKey: "fed cut", category: "Economy", volumeDay: 500 }),
    bet({ id: "K2", bid: 0.3, ask: 0.4, matchKey: "only here", category: "Politics" }),
    bet({ id: "P2", venue: "polymarket", matchKey: "twice", category: "Sports" }),
    bet({ id: "P3", venue: "polymarket", matchKey: "twice", category: "Sports" }),
    bet({ id: "K3", matchKey: "twice", category: "Sports" }),
  ];
  const matched = matchedKeys(rows);
  assert.deepEqual([...matched], ["fed cut"], "a key held twice on one exchange cannot say which is meant");
  const modelled = new Set(["kalshi|K2"]);
  assert.equal(passes(rows[0], "tight", NOW, matched, modelled), true);
  assert.equal(passes(rows[2], "tight", NOW, matched, modelled), false);
  assert.equal(passes(rows[0], "traded", NOW, matched, modelled), true, "5,000 contracts at 41¢ is $2,050");
  assert.equal(passes(rows[1], "traded", NOW, matched, modelled), false);
  assert.equal(passes(rows[0], "matched", NOW, matched, modelled), true);
  assert.equal(passes(rows[2], "model", NOW, matched, modelled), true);
  const kalshi = rows.filter((r) => r.venue === "kalshi");
  const counts = subjectCounts(kalshi, NOW, matched, modelled);
  assert.equal(counts.find((c) => c.subject === "Economy")?.n, 1);
  assert.equal(counts.find((c) => c.subject === "Economy")?.filters.matched, 1);
  assert.equal(counts.find((c) => c.subject === "Politics")?.filters.model, 1);
  assert.equal(counts.length, 7);
  assert.deepEqual(subjectRows(kalshi, { subject: "Sports", filter: "matched" }, NOW, matched, modelled), []);
  assert.deepEqual(subjectRows(kalshi, { subject: "nonsense", filter: "nonsense" }, NOW, matched, modelled).length, 3, "unknown subject and filter read as none");
});

test("cross gap: the better way to hold both sides, after a fee on each leg", () => {
  // Kalshi 40/42, Polymarket 47/49 (no fee): Yes on Kalshi at 42 + No on Polymarket at 53. dataaudit9 stage B: the fee is
  // the event cards' (a 100-contract order, 171 cents, so 1.71¢ a contract; it was a 1-contract order's 2¢), pays 3.29¢.
  const g = crossGap({ venue: "kalshi", price: 0.41, bid: 0.4, ask: 0.42, feeRate: null }, { venue: "polymarket", id: "P", bid: 0.47, ask: 0.49, price: 0.48, feeRate: 0, url: "", seenAt: null });
  assert.equal(g.way, "yes here, no there");
  assert.ok(Math.abs((g.afterFees as number) - 0.0329) < 1e-9);
  assert.ok(Math.abs((g.gap as number) + 0.07) < 1e-9);
  const none = crossGap({ venue: "kalshi", price: 0.41, bid: null, ask: null, feeRate: null }, { venue: "polymarket", id: "P", bid: null, ask: null, price: 0.48, feeRate: 0, url: "", seenAt: null });
  assert.equal(none.afterFees, null);
});

test("calibration: atlas bands pooled by markets at one horizon; a price finds its band; too few is none", () => {
  assert.deepEqual(bandOf("[10,20)"), { from: 0.1, to: 0.2 });
  assert.equal(bandOf("10-20"), null);
  const bands = poolAtlas([
    { exchange: "kalshi", horizon: "1d", band: "[10,20)", markets: 100, cameTrue: 0.1, shown: true },
    { exchange: "kalshi", horizon: "1d", band: "[10,20)", markets: 300, cameTrue: 0.2, shown: true },
    { exchange: "kalshi", horizon: "1d", band: "[20,30)", markets: 500, cameTrue: 0.3, shown: false },
    { exchange: "kalshi", horizon: "7d", band: "[10,20)", markets: 500, cameTrue: 0.9, shown: true },
    { exchange: "polymarket", horizon: "1d", band: "[10,20)", markets: 500, cameTrue: 0.9, shown: true },
  ], "kalshi");
  assert.equal(bands.length, 1);
  assert.equal(bands[0].n, 400);
  assert.ok(Math.abs(bands[0].came - 0.175) < 1e-9);
  const v = calibrationAt(0.15, bands, "atlas")!;
  assert.equal(v.source, "atlas");
  assert.ok(v.lo < 0.175 && v.hi > 0.175);
  assert.equal(calibrationAt(0.5, bands, "atlas"), null);
  assert.equal(calibrationAt(null, bands, "atlas"), null);
  assert.equal(calibrationAt(0.15, [{ from: 0.1, to: 0.2, n: 5, came: 0.2 }], "x"), null);
});

test("sum check: flagged only when every outcome is quoted and the asks, fees in, come under $1", () => {
  const field = [
    { id: "a", outcome: "A", price: 0.5, bid: 0.48, ask: 0.5, feeRate: null },
    { id: "b", outcome: "B", price: 0.3, bid: 0.28, ask: 0.3, feeRate: null },
    { id: "c", outcome: "C", price: 0.1, bid: 0.08, ask: 0.1, feeRate: null },
  ];
  const s = sumCheck("kalshi", field);
  // asks 90¢; audit21: fees on 100 of each, 1.75 + 1.47 + 0.63 = 3.85¢ a set -> 93.85¢: under. One of each: 2 + 2 + 1 = 5¢ -> 95¢.
  assert.ok(Math.abs((s.asks as number) - 0.9) < 1e-9);
  assert.ok(Math.abs((s.asksAfterFees as number) - 0.9385) < 1e-9);
  assert.ok(Math.abs((s.asksAfterFees1 as number) - 0.95) < 1e-9);
  assert.equal(s.under, true);
  const unquoted = sumCheck("kalshi", [...field, { id: "d", outcome: "D", price: 0.05, bid: null, ask: null, feeRate: null }]);
  assert.equal(unquoted.asks, null);
  assert.equal(unquoted.under, false);
  assert.equal(sumCheck("polymarket", [{ ...field[0], ask: 0.6 }, { ...field[1], ask: 0.45 }]).under, false);
});

test("stacked shares fill the bar and fold the tail into one piece", () => {
  const s = stackedShares([{ outcome: "A", price: 0.5 }, { outcome: "B", price: 0.3 }, { outcome: "C", price: 0.1 }, { outcome: "D", price: 0.1 }, { outcome: "E", price: null }], 2);
  assert.deepEqual(s.map((x) => x.label), ["A", "B", "2 others"]);
  assert.ok(Math.abs(s.reduce((a, x) => a + x.share, 0) - 1) < 1e-9);
  assert.deepEqual(stackedShares([]), []);
});

test("brier is descriptive and skips rows without a price", () => {
  assert.deepEqual(brier([]), { n: 0, score: null });
  const b = brier([{ before: 0.9, yes: true }, { before: 0.2, yes: false }, { before: null, yes: true }]);
  assert.equal(b.n, 2);
  assert.ok(Math.abs((b.score as number) - (0.01 + 0.04) / 2) < 1e-12);
});

test("Polymarket closed markets: posted result, open long enough, inside the week; closedTime's odd format reads", () => {
  assert.equal(pmTime("2026-12-06 14:01:54.22885+00"), "2026-12-06T14:01:54.228Z");
  const list = [
    { id: "1", question: "Will Aurora win?", closed: true, outcomes: '["Yes","No"]', outcomePrices: '["0","1"]', closedTime: "2026-12-06 14:01:54.22885+00", startDate: "2026-11-01T00:00:00Z", clobTokenIds: '["1234567","7654321"]', events: [{ slug: "aurora" }] },
    { id: "2", question: "BTC up 8:45-8:50?", closed: true, outcomes: '["Up","Down"]', outcomePrices: '["1","0"]', closedTime: "2026-12-06 13:50:22+00", startDate: "2026-12-06T13:40:00Z", clobTokenIds: '["2234567","2"]' },
    { id: "3", question: "Unresolved", closed: true, outcomes: '["Yes","No"]', outcomePrices: '["0.5","0.5"]', closedTime: "2026-12-06 13:50:22+00", startDate: "2026-11-01T00:00:00Z", clobTokenIds: '["3234567","3"]' },
    { id: "4", question: "Old", closed: true, outcomes: '["Yes","No"]', outcomePrices: '["1","0"]', closedTime: "2026-11-01 13:50:22+00", startDate: "2026-10-01T00:00:00Z", clobTokenIds: '["4234567","4"]' },
  ];
  const picks = parseClosedMarkets(list, NOW);
  assert.deepEqual(picks.map((p) => [p.id, p.yes, p.slug]), [["1", false, "aurora"]]);
  assert.deepEqual(parseClosedMarkets("nope", NOW), []);
  assert.equal(priceNear({ history: [{ t: 100, p: 0.2 }, { t: 1000, p: 0.3 }, { t: 5000, p: 0.9 }] }, 1100, 500), 0.3);
  assert.equal(priceNear({ history: [{ t: 100, p: 0.2 }] }, 100000, 500), null);
});

test("largest trades: the day's largest first, no wallets, and how far back the list reached", () => {
  const ts = Math.floor(NOW / 1000);
  const body = { data: [
    { side: "BUY", size: 23400, price: 0.99, timestamp: ts - 60, title: "Map 2 Winner", event_slug: "cs2", outcome: "Spirit", proxy_wallet: "0xabc", pseudonym: "x", transaction_hash: `0x${"a".repeat(64)}` },
    { side: "SELL", size: 100000, price: 0.5, timestamp: ts - 3600, title: "Big", slug: "big", outcome: "No" },
    { side: "BUY", size: 1e6, price: 0.5, timestamp: ts - 2 * 86400, title: "Too old", outcome: "Yes" },
  ], pagination: { has_more: true } };
  const r = parseBigTrades(body, NOW);
  assert.deepEqual(r.trades.map((t) => t.title), ["Big", "Map 2 Winner"]);
  assert.equal(r.covers, 24, "an older row was seen, so the day is covered");
  assert.ok(!JSON.stringify(r).includes("0xabc"));
  assert.equal(r.trades[1].tx.length, 66);
  const short = parseBigTrades({ data: [body.data[0]], pagination: { has_more: true } }, NOW);
  assert.ok(short.covers < 1);
});

test("Kalshi order book: both shapes; No bids become Yes offers; running totals", () => {
  const fp = parseKalshiBook({ orderbook_fp: { yes_dollars: [["0.40", "100"], ["0.42", "50"]], no_dollars: [["0.55", "30"], ["0.50", "70"]] } })!;
  assert.deepEqual(fp.bids.map((l) => [l.price, l.total]), [[0.42, 50], [0.4, 150]]);
  assert.deepEqual(fp.asks.map((l) => [l.price, l.total]), [[0.45, 30], [0.5, 100]]);
  const cents = parseKalshiBook({ orderbook: { yes: [[40, 10]], no: [[58, 5]] } })!;
  assert.deepEqual(cents.bids[0], { price: 0.4, size: 10, total: 10 });
  assert.deepEqual(cents.asks[0], { price: 0.42, size: 5, total: 5 });
  assert.deepEqual(parseKalshiBook({ orderbook: { yes: null, no: null } }), { bids: [], asks: [] });
  assert.equal(parseKalshiBook(null), null);
});

test("Kalshi series history, settlement sources and candles", () => {
  const h = parseSeriesHistory({ markets: [
    { ticker: "KXHIGHNY-1", title: "High in NYC", yes_sub_title: "40-41", result: "no", close_time: "2026-12-01T05:00:00Z", last_price_dollars: "0.03" },
    { ticker: "KXHIGHNY-2", title: "High in NYC", yes_sub_title: "42-43", result: "yes", close_time: "2026-12-02T05:00:00Z", last_price: 97 },
  ] });
  assert.deepEqual(h.map((x) => [x.ticker, x.result, x.last]), [["KXHIGHNY-2", "yes", 0.97], ["KXHIGHNY-1", "no", 0.03]]);
  assert.deepEqual(parseSettlementSources({ series: { settlement_sources: [{ name: "National Weather Service", url: "https://www.weather.gov/" }, { name: "", url: "javascript:x" }] } }), [{ name: "National Weather Service", url: "https://www.weather.gov/" }]);
  const candles = parseKalshiCandles({ candlesticks: [
    { end_period_ts: 2, yes_bid: { close_dollars: "0.40" }, yes_ask: { close_dollars: "0.44" } },
    { end_period_ts: 1, yes_bid: { close_dollars: "0.10" }, yes_ask: { close_dollars: "0.90" }, price: { close_dollars: "0.30" } },
  ] });
  assert.equal(candles.length, 2);
  assert.equal(candles[0], 0.3, "a very wide quote falls back to the last trade");
  assert.ok(Math.abs(candles[1] - 0.42) < 1e-9);
  assert.deepEqual(historyPrices({ history: [{ t: 3, p: 0.3 }, { t: 1, p: 0.1 }, { t: 2, p: 0.2 }] }, 2), [0.1, 0.3]);
});

test("the listings now carry the opening time, the hour's move and Kalshi's open interest", () => {
  const [k] = fromKalshi({ event_ticker: "KXFED-26DEC", series_ticker: "KXFED", title: "Fed in December?", markets: [{ ticker: "KXFED-26DEC-T4", status: "active", yes_bid_dollars: "0.40", yes_ask_dollars: "0.42", volume_fp: "10", open_time: "2026-12-05T15:00:00Z", open_interest_fp: "1234.00" }] });
  assert.equal(k.listedAt, "2026-12-05T15:00:00.000Z");
  assert.equal(k.openInterest, 1234);
  assert.equal(k.changeHour, null);
  const [p] = fromPolymarket({ id: 1, title: "Will X happen?", markets: [{ id: "9", question: "Will X happen?", outcomes: '["Yes","No"]', outcomePrices: '["0.3","0.7"]', bestBid: 0.29, bestAsk: 0.31, volumeNum: 5, startDate: "2026-12-06T00:00:00Z", createdAt: "2026-12-05T00:00:00Z", oneHourPriceChange: -0.04 }] });
  assert.equal(p.listedAt, "2026-12-06T00:00:00.000Z");
  assert.equal(p.changeHour, -0.04);
  assert.equal(p.openInterest, null);
});
