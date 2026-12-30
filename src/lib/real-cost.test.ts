// kpm3-c: one function says what a bet really costs, and every surface shows its figure.
//   node --experimental-strip-types --test src/lib/real-cost.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bothCostWords, realCost, realCostOfBook, realCosts, realCostWords } from "./real-cost.ts";
import { tsxImports, wordsOf } from "./test-tsx.ts";

tsxImports();
const { Question } = await import("../components/bets.tsx");
const { BestBets } = await import("../components/best-bets.tsx");
const { MarketLine } = await import("../components/bet-board.tsx");
const { shownBest } = await import("./best-bets-shown.ts");
const { bestPickRows } = await import("./best-bets-record.ts");
const { marketPick } = await import("./bet-value.ts");
const html = (c: unknown, props: Record<string, unknown>) => renderToStaticMarkup(h(c as ComponentType<Record<string, unknown>>, props));
const near = (a: number | undefined, b: number, why = "") => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${why} ${a} is not ${b}`);

// Ten made-up bets worked by hand. Kalshi: rate x shares x p x (1 - p), up to the cent; Polymarket: the same, to 5 places.
const TEN: Array<[string, string, number, number | null, number | null, number, number, string]> = [
  // venue, what it is, price, shares standing there, rate, fee on the order in dollars, cost of a share, words
  ["kalshi", "1: 0.07 x 100 x 0.46 x 0.54 = 1.7388, up to 1.74", 0.46, 500, null, 1.74, 0.4774, "47.7¢ with the fee, for 100 shares"],
  ["kalshi", "2: the same with 12 there: 0.208656, up to 0.21, 1.75¢ each", 0.46, 12, null, 0.21, 0.4775, "47.8¢ with the fee, for the 12 on offer"],
  ["kalshi", "3: one share: 0.0174, up to 0.02", 0.46, 1, null, 0.02, 0.48, "48.0¢ with the fee, for the 1 on offer"],
  ["kalshi", "4: an index series at half the rate: 0.035 x 100 x 0.25 = 0.875, up to 0.88", 0.5, 100, 0.035, 0.88, 0.5088, "50.9¢ with the fee, for 100 shares"],
  ["kalshi", "5: a series with no fee", 0.3, 250, 0, 0, 0.3, "30.0¢ with the fee, for 100 shares"],
  ["kalshi", "6: a cheap Yes: 0.07 x 100 x 0.05 x 0.95 = 0.3325, up to 0.34", 0.05, null, null, 0.34, 0.0534, "5.3¢ with the fee, for 100 shares, size not known"],
  ["kalshi", "7: 3 shares at 5¢: 0.009975, up to 0.01, a third of a cent each", 0.05, 3, null, 0.01, 0.05 + 0.01 / 3, "5.3¢ with the fee, for the 3 on offer"],
  ["polymarket", "8: 4% listed: 0.04 x 100 x 0.4 x 0.6 = 0.96", 0.4, null, 0.04, 0.96, 0.4096, "41.0¢ with the fee, for 100 shares, size not known"],
  ["polymarket", "9: no fee listed", 0.72, null, 0, 0, 0.72, "72.0¢ with the fee, for 100 shares, size not known"],
  ["polymarket", "10: the listing gives no rate: the highest, 5%: 0.05 x 40 x 0.2 x 0.8 = 0.32", 0.2, 40, null, 0.32, 0.208, "20.8¢ with the fee, for the 40 on offer"],
];
test("ten made-up bets, worked by hand", () => {
  for (const [venue, what, price, size, rate, order, cost, words] of TEN) {
    const got = realCost(venue, price, size, rate)!;
    near(got.fee * got.shares, order, what);
    near(got.cost, cost, what);
    assert.equal(realCostWords(got), words, what);
  }
});

test("through a book the average price is used, each level with its own fee; a side nobody sells has no cost", () => {
  // 40 at 46¢ (0.695520, up to 0.70) and 60 at 48¢ (1.048320, up to 1.05): $47.20 and $1.75 of fees on 100.
  const got = realCostOfBook("kalshi", [{ price: 0.48, size: 900 }, { price: 0.46, size: 40 }], null)!;
  near(got.price, 0.472);
  near(got.cost, 0.4895);
  assert.equal(realCostOfBook("kalshi", [{ price: 0.46, size: 40 }], null)!.size, "part");
  assert.equal(realCostOfBook("kalshi", [], null), null);
  assert.deepEqual(realCosts({ venue: "kalshi", bid: 0, ask: 1 }), { yes: null, no: null });
  assert.deepEqual(realCosts({ venue: "kalshi", bid: 0.5, ask: 0.4 }), { yes: null, no: null });
  assert.equal(bothCostWords({ venue: "kalshi", bid: null, ask: 0.46, askSize: 12 }), "Yes 47.8¢ with the fee, for the 12 on offer");
  assert.equal(bothCostWords({ venue: "kalshi", bid: 0.44, ask: 0.46, bidSize: 900, askSize: 900 }), "Yes 47.7¢, No 57.7¢ with the fee, for 100 shares");
});

const NOW = Date.now();
const at = new Date(NOW - 5 * 60_000).toISOString();
const closes = new Date(NOW + 20 * 86400_000).toISOString();
const leg = (more: Record<string, unknown> = {}) => ({ venue: "kalshi", side: "yes", id: "A", url: "", price: 0.46, fee: 0.0174, cost: 0.4774, size: 12, quoteAt: at, ageMin: 5, feeRate: null, ...more });
const best = (more: Record<string, unknown> = {}) => ({
  key: "k", rank: 1, score: 1, scoreLine: "s", eventKey: "E", eventTitle: "Who wins?", outcome: "Alice", name: "Alice", leg: leg(), second: null, other: null, cost: 0.4774, stale: false, staleLine: null, lead: "BUY YES", also: [],
  reason: { type: "outside-view", label: "Outside view", sentence: "It costs 47.7¢." }, tested: { badge: "Untested", record: "", testId: null }, wrongIf: "", closesAt: closes, payoff: { days: 20, perShare: 0.5226, pct: 1.09, annual: null, line: "" }, rules: [], comparable: null, setLegs: [], drawer: { venue: "kalshi", id: "A" }, ...more,
});
const partOf = (rows: unknown[]) => ({ rows, total: rows.length, setAside: [], at, header: { lockIns: 0, outsideGaps: 1, modelFlags: 0, modelLeans: 0, savings: 0, divergences: 0, line: "", pairs: 0, rawUnderDollar: 0, belowNoise: 0 } }) as never;

test("card, board, Questions, Best bets and a pair show one figure for one quote", () => {
  for (const [bidSize, askSize] of [[900, 12], [900, 900], [null, null]] as const) {
    const quote = { venue: "kalshi", bid: 0.44, ask: 0.46, bidSize, askSize, feeRate: null };
    const said = realCostWords(realCosts(quote).yes!);
    const row = { id: "A", eventId: "E", event: "Who wins?", outcome: "Alice", category: "Politics", price: 0.55, volumeDay: 900, openInterest: null, changeDay: null, changeHour: null, closesAt: closes, listedAt: null, url: "", settles: "", matchKey: "", exclusive: false, seenAt: at, spread: 0.02, spreadAfterFees: null, other: null, verdict: null, ...quote };
    // The board line says both sides; the Yes figure in it must be the same one.
    const board = wordsOf(html(MarketLine, { row, open: false, onToggle: () => {} }));
    assert.ok(board.includes(bothCostWords(quote)), board);
    assert.ok(bothCostWords(quote).includes(said.split(" with")[0]));
    const question = { venue: "kalshi", key: "E", title: "Who wins?", url: "", category: "", closesAt: closes, volumeDay: 900, outcomes: 1, exclusive: false, move: null, sure: null, top: [{ id: "A", outcome: "Alice", other: "", change: null, at, price: 0.55, ...quote }] };
    assert.ok(wordsOf(html(Question, { row: question, rank: 1, open: false, onToggle: () => {}, watched: false, onWatch: () => {}, stored: false })).includes(`Yes really costs ${said}`));
    const pick = marketPick([{ ...row, price: 0.55 } as never], false, () => ({ venue: "polymarket", id: "P", bid: 0.4, ask: 0.42, price: 0.41, feeRate: 0.04, url: "", seenAt: at }))!;
    assert.equal(realCostWords(pick.real!), said, "the event card");
    near(pick.breakEven!, pick.real!.cost);
    assert.equal(realCostWords(pick.there!.real!), realCostWords(realCost("polymarket", 0.42, null, 0.04)!));
    const shown = shownBest(partOf([best({ leg: leg({ size: askSize }) })]), NOW).part.rows[0];
    assert.equal(realCostWords(shown.leg.real!), said, "Best bets");
    near(shown.cost, realCosts(quote).yes!.cost);
  }
});

test("a pair buys the same number of both legs, and its total is the sum of the two figures shown", () => {
  const second = leg({ venue: "polymarket", side: "no", id: "P", price: 0.5, fee: 0.01, cost: 0.51, size: 300, feeRate: 0.04 });
  const [r] = shownBest(partOf([best({ second, cost: 0.9874, reason: { type: "lock-in", label: "Lock-in", sentence: "Both cost 98.7¢." } })]), NOW).part.rows;
  assert.deepEqual([r.leg.real!.shares, r.second!.real!.shares], [12, 12]);
  near(r.cost, r.leg.cost + r.second!.cost);
  near(r.payoff.perShare, 1 - r.cost);
});

test("the stored list and the daily record keep the figures they were written with", () => {
  const part = partOf([best({ leg: leg({ size: 3 }) })]);
  const before = JSON.stringify(bestPickRows(part, "2026-12-30", NOW));
  const [r] = shownBest(part, NOW).part.rows;
  assert.match(r.reason.sentence, /worked out for 100 shares; for what is on offer it costs 48\.0¢ with the fee, for the 3 on offer\./);
  assert.match(r.payoff.line, /pays \$1 for 48\.0¢/);
  assert.equal(JSON.stringify(bestPickRows(part, "2026-12-30", NOW)), before);
  assert.doesNotMatch(before, /feeRate|real/);
  // A list kept before the fee rate was carried shows what it stored.
  assert.equal(shownBest(partOf([best({ leg: leg({ feeRate: undefined }) })]), NOW).part.rows[0].leg.cost, 0.4774);
  void BestBets;
});
