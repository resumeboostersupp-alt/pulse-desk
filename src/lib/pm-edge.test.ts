// "Do we have an edge?": the price-ladder fair value, the registered paper trade, the forward scoring, the list of
// prediction-market tests against the register and the ledger, the board's search and order, and the history results
// file against its own rule.
//   node --experimental-strip-types --test src/lib/pm-edge.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { brierOf, clamp, groupedMean, kalshiFee, lognormalChance, logLoss, normalChance, normCdf, paperTrade, parseBand, tradeResult } from "./pm-fair-value.ts";
import { DATA_PAIRS, FORWARD_FROM, PM_TESTS, dayBefore, edgeWord, familyOf, ladderFor, liveLadderChance, scoreForward, sessionsBetween, sigmaFromCloses, type ForwardRow } from "./pm-edge.ts";
import { narrowRows, sortRows, searchWords, type BoardBet } from "./bets-board.ts";
import { LEDGER } from "./test-ledger.ts";
import { pmPriceLadder } from "./pm-fair-value-results.ts";

const root = new URL("../../", import.meta.url);
const register = (JSON.parse(readFileSync(new URL("research/register.json", root), "utf8")) as { entries: Array<{ id: string; passRule?: string }> }).entries;

test("the normal CDF", () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-9);
  assert.ok(Math.abs(normCdf(1.96) - 0.975) < 1e-4);
  assert.ok(Math.abs(normCdf(-1.96) - 0.025) < 1e-4);
});

test("bands read from Kalshi's outcome texts and titles", () => {
  assert.deepEqual(parseBand("$100,000 or above"), { lo: 100000, hi: null });
  assert.deepEqual(parseBand("$87,499.99 or below"), { lo: null, hi: 87500 });
  const r = parseBand("$99,750 to 99,999.99")!;
  assert.equal(r.lo, 99750);
  assert.ok(Math.abs((r.hi as number) - 100000) < 1e-6);
  const s = parseBand("7,050 to 7,074.9999")!;
  assert.ok(Math.abs((s.hi as number) - 7075) < 1e-6);
  const y = parseBand("4.29% to 4.31%", "", "yield")!;
  assert.ok(Math.abs((y.lo as number) - 4.285) < 1e-9 && Math.abs((y.hi as number) - 4.315) < 1e-9);
  assert.ok(Math.abs((parseBand("4.32% or above", "", "yield")!.lo as number) - 4.315) < 1e-9);
  assert.ok(Math.abs((parseBand("3.92% or below", "", "yield")!.hi as number) - 3.925) < 1e-9);
  assert.deepEqual(parseBand("At least 270000", "", "count"), { lo: 270000, hi: null });
  assert.deepEqual(parseBand("Above 240,000", "", "count"), { lo: 240000, hi: null });
  assert.deepEqual(parseBand("Up", "Will the S&P 500 be above 5241.53 at the end of Mar 22, 2024?"), { lo: 5241.53, hi: null });
  assert.equal(parseBand("Yes", "Will it rain?"), null);
});

test("the bell curves: symmetric at the money, ranges add up, more swing widens", () => {
  const atm = lognormalChance(100, { lo: 100, hi: null }, 0.01, 1)!;
  assert.ok(atm < 0.5 && atm > 0.49, "no drift: a hair under one half at the money (the log-normal's median is below its mean)");
  const lo = lognormalChance(100, { lo: null, hi: 99 }, 0.02, 1)!;
  const mid = lognormalChance(100, { lo: 99, hi: 101 }, 0.02, 1)!;
  const hi = lognormalChance(100, { lo: 101, hi: null }, 0.02, 1)!;
  assert.ok(Math.abs(lo + mid + hi - 1) < 1e-9);
  assert.ok(lognormalChance(100, { lo: 99, hi: 101 }, 0.04, 1)! < mid);
  assert.ok(Math.abs(normalChance(4.2, { lo: 4.2, hi: null }, 0.05, 1)! - 0.5) < 1e-9);
  assert.equal(lognormalChance(0, { lo: 1, hi: null }, 0.01, 1), null);
  assert.equal(clamp(1.2), 0.99);
});

test("Kalshi's fee, the registered paper trade and its result", () => {
  assert.ok(Math.abs(kalshiFee(0.5) - 0.0175) < 1e-12, "0.07 x .25 = 1.75 cents a contract; 35 cents on 20 contracts, already whole");
  assert.ok(Math.abs(kalshiFee(0.03) - 0.0025) < 1e-12, "0.07 x .03 x .97 x 20 = 4.07 cents, rounded up to 5 on the order");
  assert.equal(paperTrade(0.5, 0.48), null, "a 1-point gap does not clear cost, fee and the 5-point bar");
  const yes = paperTrade(0.7, 0.5)!;
  assert.equal(yes.side, "yes");
  assert.equal(yes.paid, 0.51);
  const no = paperTrade(0.2, 0.5)!;
  assert.equal(no.side, "no");
  assert.ok(Math.abs(tradeResult(yes, true) - (1 - 0.51 - yes.fee) / (0.51 + yes.fee)) < 1e-12);
  assert.ok(tradeResult(yes, false) < 0);
  assert.ok(logLoss(0.9, true) < logLoss(0.5, true));
  assert.equal(brierOf(1, true), 0);
});

test("the grouped mean treats a cluster as one draw", () => {
  const g = groupedMean([{ cluster: "a", x: 1 }, { cluster: "a", x: 1 }, { cluster: "b", x: -1 }, { cluster: "c", x: 0.5 }]);
  assert.equal(g.n, 4);
  assert.equal(g.clusters, 3);
  assert.ok(Math.abs((g.mean as number) - 0.375) < 1e-12);
  assert.ok((g.se as number) > 0);
  assert.equal(groupedMean([]).mean, null);
});

test("every prediction-market test on the page is registered and mapped in the ledger; the data list names only registered tests", () => {
  const ids = new Set(register.map((e) => e.id));
  for (const t of PM_TESTS) {
    assert.ok(ids.has(t.id), `${t.id} is not in research/register.json`);
    assert.ok(LEDGER[t.id], `${t.id} has no ledger mapping`);
  }
  assert.equal(new Set(PM_TESTS.map((t) => t.id)).size, PM_TESTS.length, "no test listed twice");
  for (const p of DATA_PAIRS) for (const id of p.tests) assert.ok(ids.has(id), `${p.data}: ${id} is not registered`);
  assert.ok(PM_TESTS.some((t) => t.id === "2026-12-07-pm-price-ladder-history") && PM_TESTS.some((t) => t.id === "2026-12-07-pm-source-vs-mid-forward"));
  assert.equal(edgeWord("did not pass", "history"), "failed");
  assert.equal(edgeWord("running", "forward"), "still collecting");
  assert.equal(edgeWord("passed in part", "history"), "passed in part");
  assert.equal(edgeWord("see results file", "history"), "void");
});

test("the history results file follows its registered rule arm by arm", () => {
  assert.equal(pmPriceLadder.registerId, "2026-12-07-pm-price-ladder-history");
  assert.equal(pmPriceLadder.arms.length, 5);
  for (const a of pmPriceLadder.arms) {
    if (a.verdict === "VOID") continue;
    const enough = a.clusters >= 30 && a.rows >= 200 && (a.trades.n ?? 0) >= 50;
    const pass = enough && (a.lossGap.t ?? 0) >= 2.58 && (a.trades.t ?? 0) >= 2.58;
    assert.equal(a.verdict, !enough ? "NOT ENOUGH DATA" : pass ? "EDGE FOUND" : "NO EDGE", a.label);
  }
  assert.match(pmPriceLadder.fairValuesSha256, /^[0-9a-f]{64}$/);
});

const row = (o: Partial<ForwardRow>): ForwardRow => ({ venue: "kalshi", id: "X-1", source: "fed-futures", event_id: "X", at: "2026-12-09T12:00:00Z", closes_at: "2026-12-10T12:00:00Z", chance: 0.6, bid: 0.45, ask: 0.5, yes: null, ...o });

test("the forward test keeps one row per bet and source, nearest a day before the close, never before its start", () => {
  const rows = [
    row({ at: "2026-12-09T06:00:00Z" }), // 30 h before
    row({ at: "2026-12-09T13:00:00Z" }), // 23 h before: nearest 24
    row({ at: "2026-12-10T06:00:00Z" }), // 6 h before: outside the window
    row({ at: "2026-12-07T12:00:00Z", closes_at: "2026-12-08T12:00:00Z", id: "OLD" }), // written before the start
  ];
  const kept = dayBefore(rows);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].at, "2026-12-09T13:00:00Z");
  assert.ok(FORWARD_FROM.startsWith("2026-12-08"));
  assert.equal(familyOf("cboe-vix1d"), "cboe");
  assert.equal(familyOf("deribit-options-btc"), "deribit");
  assert.equal(familyOf("treasury-par-yield-10y"), "treasury");
});

test("the forward scoring fills in until 100 events, then passes only on both bars", () => {
  const few = scoreForward([row({ yes: true })], "2026-12-20");
  assert.equal(few.length, 1);
  assert.equal(few[0].verdict, "filling in");
  assert.equal(few[0].events, 1);
  assert.equal(few[0].trades, 1, "a 10-point gap with a 5-cent spread is a paper trade");
  // 120 events where the source is always right and the quote sits at 50: the source wins on both bars.
  const many: ForwardRow[] = [];
  for (let i = 0; i < 120; i++) many.push(row({ id: `E${i}-1`, event_id: `E${i}`, yes: i % 2 === 0, chance: i % 2 === 0 ? 0.8 : 0.2, bid: 0.48, ask: 0.52 }));
  assert.equal(scoreForward(many, "2026-12-20")[0].verdict, "passed");
  // The same with the source always wrong: 120 events is past 100 but short of 300, so it keeps filling in; past the last day it is no edge.
  const wrong = many.map((r) => ({ ...r, yes: !r.yes }));
  assert.equal(scoreForward(wrong, "2026-12-20")[0].verdict, "filling in");
  assert.equal(scoreForward(wrong, "2028-01-01")[0].verdict, "no edge");
  assert.equal(scoreForward([row({ yes: true })], "2028-01-01")[0].verdict, "too few to tell");
});

test("open price-ladder questions are matched to their arm; touch and deadline questions are not", () => {
  assert.equal(ladderFor({ venue: "kalshi", id: "KXBTCD-26DEC0817-T99999.99", event: "Bitcoin price on Dec 8, 2026?", outcome: "$100,000 or above" })?.arm, "btc");
  assert.equal(ladderFor({ venue: "kalshi", id: "KXINX-26DEC08H1600-B6837", event: "S&P 500 on Dec 8?", outcome: "6,825 to 6,849.9999" })?.arm, "spx");
  assert.equal(ladderFor({ venue: "kalshi", id: "KXFED-26DEC-T4", event: "Fed decision", outcome: "Cut 25bps" }), null);
  const pm = ladderFor({ venue: "polymarket", id: "1", event: "Bitcoin above ___ on December 8?", outcome: "96,000" });
  assert.deepEqual(pm, { arm: "btc", band: { lo: 96000, hi: null }, kind: "price" });
  assert.equal(ladderFor({ venue: "polymarket", id: "2", event: "Will Bitcoin reach $150,000 by December 31?", outcome: "Yes" }), null);
});

test("the live bell curve needs inputs and an open close; S&P time counts sessions only", () => {
  const now = Date.parse("2026-12-08T15:00:00Z"); // 10:00 New York, a Tuesday
  const m = ladderFor({ venue: "kalshi", id: "KXBTCD-X", event: "Bitcoin", outcome: "$100,000 or above" })!;
  const p = liveLadderChance(m, { spot: 100000, sigmaHour: 0.03 / Math.sqrt(24), asOf: null }, "2026-12-09T22:00:00Z", now)!;
  assert.ok(p > 0.4 && p < 0.5);
  assert.equal(liveLadderChance(m, null, "2026-12-09T22:00:00Z", now), null);
  assert.equal(liveLadderChance(m, { spot: 100000, sigmaHour: 0.03 / Math.sqrt(24), asOf: null }, "2026-12-01T00:00:00Z", now), null);
  assert.ok(Math.abs(sessionsBetween(now, Date.parse("2026-12-08T21:00:00Z")) - 360 / 390) < 0.02, "10:00 to 16:00 is 6 of 6.5 hours");
  assert.equal(sessionsBetween(Date.parse("2026-12-12T15:00:00Z"), Date.parse("2026-12-12T20:00:00Z")), 0, "a Saturday has no session");
  assert.ok(Math.abs((sigmaFromCloses([100, 101, 100, 101, 100, 101, 100, 101, 100, 101, 100, 101, 100, 101, 100, 101, 100, 101, 100, 101, 100, 101]) as number) - 0.0102) < 0.001);
  assert.equal(sigmaFromCloses([1, 2, 3]), null);
});

const bet = (o: Partial<BoardBet>): BoardBet => ({ venue: "kalshi", id: "A", eventId: "E", event: "Fed decision in December", outcome: "Cut", category: "Economics", price: 0.5, bid: 0.49, ask: 0.51, bidSize: null, askSize: null, volumeDay: 1000, openInterest: null, changeDay: null, changeHour: null, closesAt: null, listedAt: null, url: "", settles: "", feeRate: null, matchKey: "", exclusive: false, seenAt: null, ...o });

test("the board's search, closes-within, volume floor and order", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  const rows = [
    bet({ id: "A", closesAt: "2026-12-08T18:00:00Z", volumeDay: 100 }),
    bet({ id: "B", event: "Bitcoin price on Dec 9", outcome: "$100,000 or above", category: "Crypto", closesAt: "2026-12-09T22:00:00Z", volumeDay: 50000 }),
    bet({ id: "C", event: "Super Bowl winner", outcome: "Kansas City", category: "Sports", closesAt: "2027-02-10T00:00:00Z", volumeDay: 5000 }),
  ];
  assert.deepEqual(searchWords("  Fed   DECEMBER "), ["fed", "december"]);
  assert.deepEqual(narrowRows(rows, { q: "fed cut" }, now).map((r) => r.id), ["A"]);
  assert.deepEqual(narrowRows(rows, { q: "bitcoin 100,000" }, now).map((r) => r.id), ["B"]);
  assert.deepEqual(narrowRows(rows, { within: 24 }, now).map((r) => r.id), ["A"]);
  assert.deepEqual(narrowRows(rows, { within: 168 }, now).map((r) => r.id), ["A", "B"]);
  assert.deepEqual(narrowRows(rows, { minDollars: 1000 }, now).map((r) => r.id), ["B", "C"], "Kalshi volume is contracts priced at 50 cents here");
  assert.equal(narrowRows(rows, {}, now), rows);
  assert.deepEqual(sortRows(rows, "closing", () => null).map((r) => r.id), ["A", "B", "C"]);
  assert.deepEqual(sortRows(rows, "gap", (r) => (r.id === "C" ? 0.02 : r.id === "A" ? -0.01 : null)).map((r) => r.id), ["C", "A", "B"]);
  assert.equal(sortRows(rows, "volume", () => null), rows);
});
