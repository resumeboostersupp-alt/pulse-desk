// The Live tab's second round: session lead, timeline, internals, intraday VWAP, the live strip and the crypto line.
// Pure rules with fixtures; the Yahoo answers are real reads saved on 2026-12-06 (data/fixtures/live-now/).
//   node --experimental-strip-types --test src/lib/live-now.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  addSnapshot,
  biggestMovers,
  catalystAt,
  cryptoLines,
  eveningEarnings,
  leadOf,
  liveBreadth,
  liveStrip,
  parseIntraday,
  parseSpark,
  putCallOf,
  releaseText,
  rotation,
  squeezeStage,
  storedBreadth,
  termStructure,
  timeline,
  usd,
  vwapSeries,
  windowMoves,
  type Px,
  type Snapshot,
} from "./live-now.ts";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../data/fixtures/live-now/${name}`, import.meta.url), "utf8")) as unknown;

test("session lead: pre-market, regular, after hours, overnight, weekend and holiday", () => {
  assert.deepEqual(leadOf(Date.parse("2026-12-07T13:00:00Z")), { lead: "pre", day: "2026-12-07", nextDay: "2026-12-07" }); // Mon 8:00 ET
  assert.equal(leadOf(Date.parse("2026-12-07T15:00:00Z")).lead, "regular");
  const after = leadOf(Date.parse("2026-12-07T22:00:00Z")); // Mon 17:00 ET
  assert.equal(after.lead, "after");
  assert.equal(after.nextDay, "2026-12-08");
  assert.equal(leadOf(Date.parse("2026-12-08T02:00:00Z")).lead, "closed"); // Mon 21:00 ET
  const sat = leadOf(Date.parse("2026-12-12T17:00:00Z"));
  assert.equal(sat.lead, "closed");
  assert.equal(sat.nextDay, "2026-12-14");
  const xmas = leadOf(Date.parse("2026-12-25T15:00:00Z"));
  assert.equal(xmas.lead, "closed");
  assert.equal(xmas.nextDay, "2026-12-28");
  assert.equal(leadOf(Date.parse("2026-12-07T08:00:00Z")).nextDay, "2026-12-07"); // Mon 3:00 ET: today's open is next
});

test("catalyst times and the evening earnings order", () => {
  assert.equal(new Date(catalystAt("2026-12-10", "8:30 AM ET")!).toISOString(), "2026-12-10T13:30:00.000Z");
  assert.equal(new Date(catalystAt("2026-12-10", "2:00 PM ET")!).toISOString(), "2026-12-10T19:00:00.000Z");
  assert.equal(new Date(catalystAt("2026-12-10", "after the close")!).toISOString(), "2026-12-10T21:00:00.000Z");
  assert.equal(catalystAt("2026-12-10", null), null);
  assert.equal(catalystAt("2026-12-10", "during the day"), null);
  const rows = [
    { who: "BBB", date: "2026-12-08", time: "before the open" },
    { who: "AAA", date: "2026-12-07", time: "after the close" },
    { who: "CCC", date: "2026-12-07", time: "before the open" },
    { who: "DDD", date: "2026-12-08", time: null },
    { who: "EEE", date: "2026-12-09", time: "before the open" },
  ];
  assert.deepEqual(eveningEarnings(rows, "2026-12-07", "2026-12-08").map((r) => r.who), ["AAA", "BBB", "DDD"]);
});

const px = (id: string, change: number | null, status: Px["status"] = "live", price = 10): Px => ({ id, price, change, status, asOf: 0 });

test("movers and live breadth skip stocks with no price", () => {
  const rows = [px("A", 0.02), px("B", -0.05), px("C", null), px("D", 0.1, "waiting"), px("E", 0), px("F", 0.01, "closed")];
  assert.deepEqual(biggestMovers(rows, 3).map((r) => r.id), ["B", "A", "F"]);
  assert.deepEqual(liveBreadth(rows), { up: 2, down: 1, flat: 1, counted: 4, shareUp: 0.5 });
  assert.equal(liveBreadth([]).shareUp, null);
});

test("minute snapshots and window moves: a full window, and a page open for less time says since when", () => {
  const t0 = Date.parse("2026-12-07T15:00:00Z");
  let list: Snapshot[] = [];
  for (let m = 0; m <= 70; m++) list = addSnapshot(list, { at: t0 + m * 60_000, prices: new Map([["A", 100 + m], ["B", 50]]) });
  assert.equal(addSnapshot(list, { at: t0 + 70 * 60_000 + 30_000, prices: new Map() }), list, "under a minute: unchanged");
  assert.ok(list[0].at >= t0 + 9 * 60_000 && list.length <= 62, "keeps about an hour");
  const now = t0 + 70 * 60_000;
  const cur = new Map([["A", 170], ["B", 50.1]]);
  const w15 = windowMoves(list, cur, now, 15);
  assert.equal(w15.full, true);
  assert.equal(w15.since, t0 + 55 * 60_000);
  assert.deepEqual(w15.moves.map((m) => m.id), ["A"], "B's 0.2% is under the 0.5% floor");
  assert.ok(Math.abs(w15.moves[0].move - (170 / 155 - 1)) < 1e-12);
  const young = windowMoves(list.slice(-5), cur, now, 15);
  assert.equal(young.full, false);
  assert.equal(young.since, now - 4 * 60_000);
  assert.deepEqual(windowMoves([], cur, now, 15), { since: null, full: false, moves: [] });
});

test("timeline keeps the window, newest first; releases with and without figures", () => {
  const now = Date.parse("2026-12-10T14:00:00Z");
  const items = timeline(
    [
      [{ at: now - 5 * 60_000, kind: "halt", symbol: "X", text: "x", tone: "down" }],
      [{ at: now - 20 * 60_000, kind: "flow", symbol: "Y", text: "y", tone: "up" }, { at: NaN, kind: "alert", symbol: "Z", text: "z", tone: "muted" }],
      [{ at: now - 90 * 60_000, kind: "release", symbol: null, text: "r", tone: "muted" }],
    ],
    now,
    60,
  );
  assert.deepEqual(items.map((i) => i.symbol), ["X", "Y"]);
  assert.deepEqual(timeline([items], now, 15).map((i) => i.symbol), ["X"]);
  assert.equal(releaseText("CPI", null, null).text, "CPI out · actual – vs consensus – · surprise –");
  assert.deepEqual(releaseText("CPI", 0.4, 0.3), { text: "CPI out · actual 0.4 vs consensus 0.3 · surprise +", tone: "up" });
  assert.equal(releaseText("Payrolls", 100, 150).tone, "down");
});

test("internals: VIX term structure, put/call over today's chains, sector rotation", () => {
  assert.equal(termStructure(15, 18)!.words, "normal upward slope (contango)");
  assert.equal(termStructure(22, 20)!.words.startsWith("inverted"), true);
  assert.equal(termStructure(19.5, 20)!.words, "nearly flat");
  assert.equal(termStructure(null, 20), null);
  const pc = putCallOf(
    [
      { day: "2026-12-07", callPremium: 100, putPremium: 50, callVolume: 1000, putVolume: 800 },
      { day: "2026-12-07", callPremium: 100, putPremium: 150, callVolume: 1000, putVolume: 200 },
      { day: "2026-12-04", callPremium: 1, putPremium: 999, callVolume: 1, putVolume: 999 },
    ],
    "2026-12-07",
  );
  assert.deepEqual(pc, { chains: 2, byPremium: 1, byVolume: 0.5 });
  assert.deepEqual(putCallOf([], "2026-12-07"), { chains: 0, byPremium: null, byVolume: null });
  const rot = rotation([{ id: "XLE", label: "Energy", today: 0.02, five: null }, { id: "XLK", label: "Tech", today: -0.01, five: 0.03 }, { id: "XLU", label: "Utilities", today: null, five: 0.01 }], { today: 0.005, five: 0.01 });
  assert.deepEqual(rot.map((r) => r.id), ["XLE", "XLK", "XLU"]);
  assert.ok(Math.abs(rot[0].today! - 0.015) < 1e-12);
  assert.equal(rot[0].five, null);
  assert.ok(Math.abs(rot[1].five! - 0.02) < 1e-12);
});

test("stored breadth: advancers, above the 50-day, new 52-week highs and lows only with enough history", () => {
  const b = storedBreadth("2026-12-04", [
    { symbol: "A", close: 12, ret1: 0.01, ma50: 10, n50: 50, hi: 11, lo: 5, n: 252 },
    { symbol: "B", close: 4, ret1: -0.02, ma50: 6, n50: 50, hi: 9, lo: 4.5, n: 252 },
    { symbol: "C", close: 20, ret1: 0, ma50: 15, n50: 30, hi: 10, lo: 5, n: 30 },
    { symbol: "D", close: 7, ret1: null, ma50: 8, n50: 50, hi: 9, lo: 5, n: 245 },
  ]);
  assert.deepEqual(b, { day: "2026-12-04", stocks: 4, up: 1, down: 1, flat: 1, above50: 1 / 3, counted50: 3, highs: 1, lows: 1, counted52: 3 });
});

test("intraday: Yahoo's 5-minute SPY answer and its VWAP", () => {
  const spy = parseIntraday(fixture("yahoo-spy-5m.json"), "SPY")!;
  assert.equal(spy.symbol, "SPY");
  assert.equal(spy.bars.length, 79);
  assert.equal(spy.prevClose, 739.18);
  assert.equal(new Date(spy.regular!.start).toISOString(), "2026-12-04T14:30:00.000Z");
  const vw = vwapSeries(spy.bars);
  assert.equal(vw.length, spy.bars.length);
  const lows = Math.min(...spy.bars.map((b) => b.l ?? Infinity)), highs = Math.max(...spy.bars.map((b) => b.h ?? -Infinity));
  assert.ok(vw.every((v) => v != null && v >= lows && v <= highs), "VWAP stays inside the day's range");
  assert.deepEqual(vwapSeries([{ t: 0, o: null, h: null, l: null, c: 10, v: 0 }, { t: 1, o: null, h: 12, l: 9, c: 9, v: 100 }, { t: 2, o: null, h: null, l: null, c: 30, v: 300 }]), [null, 10, 25]);
  assert.equal(parseIntraday({ chart: { result: [] } }, "SPY"), null);
  assert.equal(parseIntraday(null, "SPY"), null);
});

test("spark: today's and the five-session change from daily closes", () => {
  const s = parseSpark(fixture("yahoo-spark-1mo.json"));
  assert.equal(s.size, 12);
  const xle = s.get("XLE")!;
  assert.equal(xle.last, 62.91);
  assert.ok(Math.abs(xle.today! - (62.91 / 62.83 - 1)) < 1e-12);
  assert.ok(xle.five != null);
  assert.equal(parseSpark({}).size, 0);
  const stamps = ["2026-12-16", "2026-12-17", "2026-12-18"].map((d) => Date.parse(`${d}T14:30:00Z`) / 1000);
  const short = parseSpark({ spark: { result: [{ symbol: "Q", response: [{ timestamp: stamps, indicators: { quote: [{ close: [null, 1, 2] }] } }] }] } }).get("Q")!;
  assert.equal(short.today, 1);
  assert.equal(short.five, null);
});

test("live strip: both lists merged, biggest live movers first, unpriced last", () => {
  const rows = liveStrip(
    [
      { symbol: "aaa", list: "Explosive", rvol: 3, rvolBasis: "50d", listPrice: 5 },
      { symbol: "BBB", list: "Explosive", rvol: null, rvolBasis: null, listPrice: 8 },
      { symbol: "AAA", list: "Under $10", rvol: 2, rvolBasis: "volume multiple", listPrice: 5 },
      { symbol: "CCC", list: "Under $10", rvol: 1.5, rvolBasis: "volume multiple", listPrice: 3 },
    ],
    new Map([["AAA", px("AAA", 0.03)], ["CCC", px("CCC", -0.08)], ["BBB", px("BBB", 0.5, "waiting")]]),
    new Map([["CCC", "Stage 2"]]),
  );
  assert.deepEqual(rows.map((r) => r.symbol), ["CCC", "AAA", "BBB"]);
  assert.equal(rows[1].lists, "Explosive + Under $10");
  assert.equal(rows[1].rvol, 3);
  assert.equal(rows[0].squeeze, "Stage 2");
  assert.equal(rows[2].change, null, "a waiting price has no change");
});

test("squeeze stage words from the watch's five chips", () => {
  const chips = (on: Array<boolean | null>) => ["accumulation", "supply", "catalyst", "initiation", "acceleration"].map((id, i) => ({ id, on: on[i] }));
  assert.equal(squeezeStage(chips([true, true, false, true, null]), true), "On watch · 3/5 · Initiation");
  assert.equal(squeezeStage(chips([false, false, false, false, false]), false), "0/5");
  assert.equal(squeezeStage(chips([null, null, null, null, null]), false), null);
  assert.equal(squeezeStage(null, true), "On watch");
  assert.equal(squeezeStage([], false), null);
});

test("crypto: funding by venue, open interest change, liquidation-sized windows", () => {
  const lines = cryptoLines(
    { focus: [{ coin: "BTC", venues: [{ venue: "Hyperliquid", rate8h: 0.0001 }, { venue: "Binance", rate8h: 0.00008 }] }] },
    [{ coin: "BTC", openInterest: 1.1e10, openInterestWeekAgo: 1e10 }, { coin: "ETH", openInterest: 5e9, openInterestWeekAgo: null }],
    { perps: [{ coin: "BTC", openInterestUsd: 2e9, funding8h: 0.00012 }] },
    [
      { coin: "BTC", minutes: 30, longUsd: 2e6, shortUsd: 1e5, newest: "2026-12-07T15:00:00Z", largest: { side: "long", usd: 1.2e6 } },
      { coin: "ETH", minutes: 90, longUsd: 3e5, shortUsd: 2e5, newest: "2026-12-07T15:00:00Z", largest: { side: "short", usd: 9e4 } },
    ],
  );
  const [btc, eth] = lines;
  assert.deepEqual(btc.funding.map((f) => f.venue), ["Hyperliquid", "Binance", "Kraken"]);
  assert.equal(btc.oiUsd, 2e9);
  assert.ok(Math.abs(btc.oiChangeWeek! - 0.1) < 1e-12);
  assert.equal(btc.big, true);
  assert.equal(eth.big, false);
  assert.equal(eth.oiUsd, 5e9);
  assert.equal(eth.oiChangeWeek, null);
  assert.deepEqual(cryptoLines(null, null, null, null).map((l) => [l.funding.length, l.oiUsd, l.liq, l.big]), [[0, null, null, false], [0, null, null, false]]);
  assert.equal(usd(12_340_000), "$12.3M");
  assert.equal(usd(840_000), "$840k");
  assert.equal(usd(null), "–");
});
