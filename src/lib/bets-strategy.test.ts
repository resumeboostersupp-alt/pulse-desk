// The strategy view's arithmetic on made-up rows. No network, no database.
//   node --experimental-strip-types --test src/lib/bets-strategy.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  adverseFlags,
  bothSidesCost,
  clusteredMean,
  clusteredSlope,
  correlatedGroups,
  expectedProfit,
  fillResult,
  flowEvents,
  flowStatus,
  h10Table,
  kalshiMakerFee,
  kalshiTakerFee,
  leadRows,
  leadStatus,
  mmStatus,
  paperFills,
  parseKalshiTrades,
  parsePolymarketTrades,
  polymarketFee,
  qualityOf,
  settlementSourceOf,
  STRATEGY_TESTS,
  takerFeeOne,
  topicOf,
  topicTab,
  type TapeTrade,
  type Tick,
} from "./bets-strategy.ts";

const NOW = Date.parse("2026-12-06T15:00:00Z");
const close = (h: number) => new Date(NOW + h * 3600000).toISOString();

test("fees: Kalshi taker 0.07 p(1-p) rounded up per order, maker 0 unless designated (0.0175), Polymarket its listed rate", () => {
  assert.equal(kalshiTakerFee(0.5, 1), 0.02); // 1.75 cents rounds up to 2
  assert.equal(kalshiTakerFee(0.5, 100), 1.75);
  assert.equal(kalshiMakerFee(0.5, 100), 0);
  assert.equal(kalshiMakerFee(0.5, 100, true), 0.44); // 43.75 cents rounds up
  assert.equal(kalshiMakerFee(0.5, 1, true), 0.01);
  assert.ok(Math.abs(polymarketFee(0.5, 0.02) - 0.005) < 1e-12);
  assert.equal(polymarketFee(0.5, 0), 0);
  assert.equal(polymarketFee(0.5, null), 0);
  assert.equal(takerFeeOne("kalshi", 0.95), 0.01);
  // q - p - fee
  assert.ok(Math.abs(expectedProfit(0.6, 0.55, 0.02) - 0.03) < 1e-12);
});

test("one market's yes ask plus no ask is always a dollar plus the spread", () => {
  assert.ok(Math.abs(bothSidesCost(0.4, 0.43) - 1.03) < 1e-12);
  assert.ok(bothSidesCost(0.5, 0.5) >= 1);
});

test("market quality: spread, round trip after fees, depth, dollars a day, time to close, and the brief's filter", () => {
  const k = qualityOf({ venue: "kalshi", bid: 0.45, ask: 0.5, bidSize: 120, askSize: 0, volumeDay: 4000, price: 0.475, closesAt: close(30), settles: "Bureau of Labor Statistics" }, NOW);
  assert.equal(k.spreadC, 5);
  // 5 cents + 2 cents to buy at 50 + 2 cents to sell at 45 (buying "no" at 55).
  assert.equal(k.roundTripC, 9);
  assert.equal(k.depthBid, 120);
  assert.equal(k.depthAsk, null);
  assert.equal(k.dayDollars, 4000 * 0.475);
  assert.equal(k.dayDollarsApprox, true);
  assert.ok(Math.abs((k.hoursToClose ?? 0) - 30) < 1e-9);
  assert.equal(k.passes, true);
  const tight = qualityOf({ venue: "polymarket", bid: 0.5, ask: 0.51, volumeDay: 50000, price: 0.505, closesAt: close(5), settles: "" }, NOW);
  assert.equal(tight.passes, false);
  assert.deepEqual(tight.misses, ["spread under 3¢", "no settlement source named in the listing"]);
  const oneSided = qualityOf({ venue: "polymarket", bid: null, ask: 0.2, volumeDay: 10, price: 0.2, closesAt: null, settles: "x" }, NOW);
  assert.equal(oneSided.spreadC, null);
  assert.ok(oneSided.misses.includes("no two-sided quote"));
});

test("the settlement source is read from the listing's own words", () => {
  assert.equal(settlementSourceOf("If the unemployment rate, as reported by the U.S. Bureau of Labor Statistics, is above 4.3%, then the market resolves to Yes."), "US Bureau of Labor Statistics");
  assert.equal(settlementSourceOf("Resolves according to the National Weather Service's Climatological Report."), "National Weather Service's Climatological Report");
  assert.equal(settlementSourceOf("", "https://www.bls.gov/cpi/"), "bls.gov");
  assert.equal(settlementSourceOf("Nothing named here."), "");
});

test("warnings: the Fed's statement, the claims release, the market's own close, a jump", () => {
  const fed = adverseFlags({ title: "Fed decision in December: cut 25bps?", closesAt: close(200), changeDay: 0.02 }, Date.parse("2026-12-09T10:00:00Z"), 24);
  assert.deepEqual(fed.map((f) => f.kind), ["release"]);
  assert.match(fed[0].text, /Fed statement/);
  const none = adverseFlags({ title: "Fed decision in December: cut 25bps?", closesAt: close(200), changeDay: null }, Date.parse("2026-11-20T10:00:00Z"), 24);
  assert.equal(none.length, 0);
  const claims = adverseFlags({ title: "Initial jobless claims above 230k?", closesAt: null, changeDay: null }, Date.parse("2026-12-09T20:00:00Z"), 24);
  assert.deepEqual(claims.map((f) => f.kind), ["release"]);
  const jump = adverseFlags({ title: "Will it snow?", closesAt: close(3), changeDay: -0.14 }, NOW, 24);
  assert.deepEqual(jump.map((f) => f.kind), ["closing", "jump"]);
  assert.match(jump[1].text, /down 14 points/);
});

test("groups: questions that move together, counted by question, not by outcome", () => {
  assert.equal(topicOf("Fed decision in January?"), "Federal Reserve decisions");
  assert.equal(topicOf("Highest temperature in Chicago on Dec 7?", "Climate and Weather"), "Weather: Chicago");
  const groups = correlatedGroups([
    { venue: "kalshi", eventId: "FED-26DEC", title: "Fed decision in December?", category: "Economics", volumeDay: 10 },
    { venue: "kalshi", eventId: "FED-26DEC", title: "Fed decision in December?", category: "Economics", volumeDay: 10 },
    { venue: "kalshi", eventId: "FED-27JAN", title: "Fed decision in January?", category: "Economics", volumeDay: 5 },
    { venue: "polymarket", eventId: "9", title: "Fed rate cut in March?", category: "Economy", volumeDay: 50 },
    { venue: "polymarket", eventId: "10", title: "Bitcoin above 100k?", category: "Crypto", volumeDay: 50 },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].label, "Federal Reserve decisions");
  assert.equal(groups[0].questions, 3);
  assert.deepEqual(groups[0].venues, ["kalshi", "polymarket"]);
  assert.equal(groups[0].examples[0], "Fed rate cut in March?");
  assert.equal(topicTab("Politics"), "politics");
  assert.equal(topicTab("Climate and Weather"), "weather");
  assert.equal(topicTab("Economics"), "economy");
  assert.equal(topicTab("Sports", "Lakers vs Celtics"), null);
});

test("clustered mean and slope: standard errors grouped by cluster", () => {
  const m = clusteredMean([{ cluster: "a", x: 1 }, { cluster: "a", x: 1 }, { cluster: "b", x: -1 }, { cluster: "c", x: 2 }]);
  assert.equal(m.n, 4);
  assert.equal(m.clusters, 3);
  assert.ok(Math.abs((m.mean ?? 0) - 0.75) < 1e-12);
  assert.ok((m.se ?? 0) > 0);
  const rows = Array.from({ length: 40 }, (_, i) => ({ cluster: `p${i % 8}`, x: (i % 5) - 2, y: 2 * ((i % 5) - 2) + ((i * 7) % 3) / 10 }));
  const s = clusteredSlope(rows);
  assert.ok(Math.abs((s.slope ?? 0) - 2) < 0.1);
  assert.ok((s.t ?? 0) > 5);
});

test("H10 table: spells per kind, seen once, how long, dollars", () => {
  const t0 = NOW;
  const table = h10Table(
    [
      { kind: "cross", firstSeen: t0, lastSeen: t0, checks: 1, bestProfit: 2, outlay: 100 },
      { kind: "cross", firstSeen: t0, lastSeen: t0 + 30 * 60000, checks: 3, bestProfit: 6, outlay: 300 },
      { kind: "field-yes", firstSeen: t0, lastSeen: t0 + 90 * 60000, checks: 4, bestProfit: 1, outlay: 50 },
    ],
    { total: 10, withAny: 3, since: "2026-12-06" },
  );
  const cross = table.rows.find((r) => r.kind === "cross")!;
  assert.equal(cross.spells, 2);
  assert.equal(cross.seenOnce, 1);
  assert.equal(cross.medianMinutes, 15);
  assert.equal(cross.longestMinutes, 30);
  assert.equal(cross.totalProfit, 8);
  assert.equal(table.checksWithAny, 3);
});

test("paper market making: filled only when the tape trades strictly through the quote, within the quote's life", () => {
  const ticks: Tick[] = [
    { venue: "kalshi", id: "A", at: NOW, bid: 0.4, ask: 0.45 },
    { venue: "kalshi", id: "A", at: NOW + 15 * 60000, bid: 0.41, ask: 0.42 }, // too tight: no quote
    { venue: "kalshi", id: "A", at: NOW + 30 * 60000, bid: 0.3, ask: 0.36 },
  ];
  const tr = (at: number, yesPrice: number, takerSide: "yes" | "no", n = 1): TapeTrade => ({ venue: "kalshi", id: "A", tradeId: `t${at}${yesPrice}`, at, yesPrice, size: n, takerSide });
  const fills = paperFills(ticks, [
    tr(NOW + 60000, 0.4, "no"), // at the bid, not through: no fill
    tr(NOW + 120000, 0.39, "no"), // through the bid: bought yes at 0.40
    tr(NOW + 180000, 0.38, "no"), // second fill on the same side of the same quote: not counted
    tr(NOW + 240000, 0.46, "no"), // through the ask but the taker sold: not a fill of the offer
    tr(NOW + 300000, 0.46, "yes"), // through the ask with a buying taker: sold yes at 0.45
    tr(NOW + 31 * 60000, 0.37, "yes"), // the third quote: through the ask at 0.36
    tr(NOW + 70 * 60000, 0.2, "no"), // after the third quote's 30 minutes: not a fill
  ]);
  assert.deepEqual(fills.map((f) => [f.side, f.price]), [["bought yes", 0.4], ["sold yes", 0.45], ["sold yes", 0.36]]);
  // Held to a "yes": the bid made 60 cents less the maker fee, each offer lost.
  assert.ok(Math.abs(fillResult(fills[0], true) - (0.6 - 0.0175 * 0.4 * 0.6)) < 1e-12);
  assert.ok(Math.abs(fillResult(fills[1], true) - (0.45 - 1 - 0.0175 * 0.55 * 0.45)) < 1e-12);
  assert.equal(fillResult({ ...fills[0], venue: "polymarket" }, false), -0.4);
});

test("paper market making verdict: filling in until the bar, then by the registered rule", () => {
  const fills = Array.from({ length: 50 }, (_, i) => ({ venue: "kalshi", id: `M${i % 10}`, at: NOW + i, side: "bought yes" as const, price: 0.5 }));
  const results = new Map(Array.from({ length: 10 }, (_, i) => [`kalshi|M${i}`, i % 2 === 0] as [string, boolean]));
  const s = mmStatus(fills, results, NOW);
  assert.equal(s.state, "filling in");
  assert.equal(s.settled, 50);
  assert.equal(s.markets, 10);
  assert.equal(mmStatus(fills, results, Date.parse("2027-07-01T00:00:00Z")).state, "too few to tell");
});

test("lead/lag: Polymarket's move followed by Kalshi's is found, and the measure is quiet on noise", () => {
  const ticks: Tick[] = [];
  let k = 0.5;
  let p = 0.5;
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) - 0.5;
  for (let pair = 0; pair < 30; pair++) {
    k = 0.5;
    p = 0.5;
    let lastDp = 0;
    for (let i = 0; i < 80; i++) {
      const at = NOW + i * 15 * 60000;
      const dp = rnd() * 0.02;
      k = Math.min(0.9, Math.max(0.1, k + 0.8 * lastDp + rnd() * 0.002));
      p = Math.min(0.9, Math.max(0.1, p + dp));
      lastDp = dp;
      ticks.push({ venue: "kalshi", id: `K${pair}`, at, bid: k - 0.01, ask: k + 0.01, pair: `pair${pair}` });
      ticks.push({ venue: "polymarket", id: `P${pair}`, at, bid: p - 0.01, ask: p + 0.01, pair: `pair${pair}` });
    }
  }
  const rows = leadRows(ticks);
  assert.equal(rows.length, 30 * 78);
  const s = leadStatus(rows, NOW);
  assert.ok((s.polyLeads.t ?? 0) > 5, `t ${s.polyLeads.t}`);
  assert.ok(Math.abs(s.kalshiLeads.t ?? 0) < 3);
  assert.equal(s.state, "passed");
  assert.match(s.finding, /Polymarket/);
  // A gap over 40 minutes between runs breaks the chain: runs 2-4 of one pair missing leaves runs 5-79, 73 intervals.
  const gapped = ticks.filter((t) => t.pair === "pair0" && !(t.at >= NOW + 2 * 15 * 60000 && t.at <= NOW + 4 * 15 * 60000));
  assert.equal(leadRows(gapped).length, 73);
});

test("large-trade imbalance: an event needs $1,000 of large trades leaning 0.5 or more, and its move is read two hours on", () => {
  const ticks: Tick[] = [0, 30, 60, 90, 120, 150, 180].map((m) => ({ venue: "polymarket", id: "X", at: NOW + m * 60000, bid: m >= 120 ? 0.55 : 0.48, ask: m >= 120 ? 0.57 : 0.5 }));
  const trades: TapeTrade[] = [
    { venue: "polymarket", id: "X", tradeId: "1", at: NOW - 30 * 60000, yesPrice: 0.5, size: 2000, takerSide: "yes" }, // $1,000 buying yes
    { venue: "polymarket", id: "X", tradeId: "2", at: NOW - 20 * 60000, yesPrice: 0.5, size: 100, takerSide: "no" }, // $50: not large
  ];
  const ev = flowEvents(ticks, trades, undefined, () => 0);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].sign, 1);
  assert.ok(Math.abs(ev[0].move - (0.56 - 0.49)) < 1e-12);
  // Bought at the ask 0.50, sold at the bid 0.55 two hours on, no fee on a market whose stored rate is none.
  assert.ok(Math.abs(ev[0].afterCost - 0.05) < 1e-12);
  assert.equal(flowStatus(ev, NOW).state, "filling in");
  assert.equal(flowEvents(ticks, trades.slice(1)).length, 0);
  // algo12: a market whose rate was never read is charged the 5% ceiling, both ways.
  assert.ok(Math.abs(flowEvents(ticks, trades)[0].afterCost - (0.05 - 0.05 * 0.5 * 0.5 - 0.05 * 0.55 * 0.45)) < 1e-9);
});

test("the public tapes are read in yes terms", () => {
  const k = parseKalshiTrades({ trades: [
    { trade_id: "a", ticker: "T", yes_price_dollars: "0.0400", count_fp: "10.00", taker_side: "yes", created_time: "2026-12-06T14:00:00Z" },
    { trade_id: "b", ticker: "T", yes_price: 96, count: 3, taker_side: "no", created_time: "2026-12-06T14:01:00Z" },
    { trade_id: "c", ticker: "T", yes_price: 100, count: 3, taker_side: "no", created_time: "2026-12-06T14:01:00Z" },
    { trade_id: "d", ticker: "OTHER", yes_price: 50, count: 3, taker_side: "no", created_time: "2026-12-06T14:01:00Z" },
  ] }, "T");
  assert.deepEqual(k.map((t) => [t.tradeId, t.yesPrice, t.size, t.takerSide]), [["a", 0.04, 10, "yes"], ["b", 0.96, 3, "no"]]);
  const fixture = JSON.parse(readFileSync(fileURLToPath(new URL("./__fixtures__/free-feeds/sweep-pm-trades.json", import.meta.url)), "utf8"));
  const p = parsePolymarketTrades(fixture, "m", "Yes", "No");
  assert.ok(p.length > 0);
  const row0 = (fixture.data as Array<Record<string, unknown>>)[0];
  // Row 0 SELLs the second outcome ("No") at 0.999: a taker buying "yes" at 0.001.
  assert.equal(row0.outcome_index, 1);
  assert.equal(p[0].takerSide, "yes");
  assert.ok(Math.abs(p[0].yesPrice - 0.001) < 1e-9);
  assert.equal(new Set(p.map((t) => t.tradeId)).size, p.length);
  const named = parsePolymarketTrades({ data: [{ side: "BUY", outcome: "Lakers", price: 0.6, size: 5, timestamp: 1796522000 }] }, "g", "Lakers", "Celtics");
  assert.deepEqual(named.map((t) => [t.takerSide, t.yesPrice]), [["yes", 0.6]]);
});

test("every strategy test is in the register", () => {
  const register = JSON.parse(readFileSync(fileURLToPath(new URL("../../research/register.json", import.meta.url)), "utf8")) as { entries: Array<{ id: string }> };
  for (const id of Object.values(STRATEGY_TESTS)) assert.ok(register.entries.some((e) => e.id === id), id);
});
