// Regression cases for the faults scripts/check-picks.mjs found in the pick, each built from a real, resolved
// Polymarket question as it was priced a day before it closed (prices from Polymarket's own hourly history; the
// bids and asks are set a cent either side, as the check does, because the history keeps none).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fromPolymarket, leaderOf, listLine } from "./bets.ts";
import { feeAt } from "./outside-ledger.ts";
import { predict, type PredictInput } from "./predict.ts";
import { picksCheck } from "./picks-check-results.ts";

const near = (a: number | null | undefined, b: number, eps = 1e-9) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} != ${b}`);
const NOW = Date.parse("2026-11-19T23:27:43Z");

/** Red Star FC vs. Pau FC - Exact Score (Polymarket event 1330621, closed 2026-11-20): a one-winner field of 35. */
const RED_STAR: Array<[string, string, number]> = [
  ["6775565", "Red Star FC 0 - 0 Pau FC", 0.07], ["6775566", "Red Star FC 0 - 1 Pau FC", 0.07], ["6775567", "Red Star FC 1 - 0 Pau FC", 0.1],
  ["6775568", "Red Star FC 0 - 2 Pau FC", 0.0385], ["6775569", "Red Star FC 1 - 1 Pau FC", 0.13], ["6775570", "Red Star FC 2 - 0 Pau FC", 0.08],
  ["6775571", "Red Star FC 0 - 3 Pau FC", 0.0145], ["6775572", "Red Star FC 1 - 2 Pau FC", 0.07], ["6775573", "Red Star FC 2 - 1 Pau FC", 0.1],
  ["6775574", "Red Star FC 3 - 0 Pau FC", 0.043], ["6775575", "Red Star FC 0 - 4 Pau FC", 0.025], ["6775576", "Red Star FC 1 - 3 Pau FC", 0.0235],
  ["6775577", "Red Star FC 2 - 2 Pau FC", 0.0615], ["6775578", "Red Star FC 3 - 1 Pau FC", 0.05], ["6775579", "Red Star FC 4 - 0 Pau FC", 0.0315],
  ["6775580", "Red Star FC 0 - 5 Pau FC", 0.045], ["6775581", "Red Star FC 1 - 4 Pau FC", 0.023], ["6775582", "Red Star FC 2 - 3 Pau FC", 0.0215],
  ["6775583", "Red Star FC 3 - 2 Pau FC", 0.0315], ["6775584", "Red Star FC 4 - 1 Pau FC", 0.0325], ["6775585", "Red Star FC 5 - 0 Pau FC", 0.055],
  ["6775586", "Red Star FC 1 - 5 Pau FC", 0.055], ["6775587", "Red Star FC 2 - 4 Pau FC", 0.027], ["6775588", "Red Star FC 3 - 3 Pau FC", 0.012],
  ["6775589", "Red Star FC 4 - 2 Pau FC", 0.025], ["6775590", "Red Star FC 5 - 1 Pau FC", 0.055], ["6775591", "Red Star FC 2 - 5 Pau FC", 0.0445],
  ["6775592", "Red Star FC 3 - 4 Pau FC", 0.0395], ["6775593", "Red Star FC 4 - 3 Pau FC", 0.0865], ["6775594", "Red Star FC 5 - 2 Pau FC", 0.055],
  ["6775595", "Red Star FC 3 - 5 Pau FC", 0.115], ["6775596", "Red Star FC 4 - 4 Pau FC", 0.0345], ["6775597", "Red Star FC 5 - 3 Pau FC", 0.115],
  ["6775598", "Red Star FC 4 - 5 Pau FC", 0.13], ["6775599", "Red Star FC 5 - 4 Pau FC", 0.115], ["6775600", "Red Star FC 5 - 5 Pau FC", 0.05],
  ["6775601", "Any Other Score", 0.12],
];

/** The event as Polymarket lists it, shaped into stored-list rows by the real fromPolymarket(). */
function redStarBets() {
  return fromPolymarket({
    id: 1330621,
    title: "Red Star FC vs. Pau FC - Exact Score",
    negRisk: true,
    endDate: "2026-11-20T19:00:00Z",
    markets: RED_STAR.map(([id, label, p]) => ({ id, groupItemTitle: label, question: `Exact Score: ${label}?`, outcomes: '["Yes", "No"]', outcomePrices: JSON.stringify([String(p), String(1 - p)]), bestBid: Math.round((p - 0.005) * 1e4) / 1e4, bestAsk: Math.round((p + 0.005) * 1e4) / 1e4, lastTradePrice: p, volumeNum: 1 })),
  });
}
const fieldInput = (order: "as listed" | "reversed"): PredictInput => {
  const bets = redStarBets();
  if (order === "reversed") bets.reverse();
  return { venue: "polymarket", title: "Red Star FC vs. Pau FC - Exact Score", closesAt: "2026-11-20T19:00:00Z", exclusive: true, total: bets.length, outcomes: bets.map((b) => ({ id: b.id, label: b.outcome, price: b.price, bid: b.bid, ask: b.ask, fresh: true })), now: NOW };
};

test("Red Star FC vs. Pau FC: two scores tied at 13 in 100 give the same pick in any order, on the panel and on the list", () => {
  const listed = predict(fieldInput("as listed"))!;
  const reversed = predict(fieldInput("reversed"))!;
  // Before the fix the pick was whichever tied score the database happened to return first, so the list (top five
  // by price) and the panel (the whole field by price) could name different scores. Ties are now settled by name.
  assert.equal(listed.pick.label, "Red Star FC 1 - 1 Pau FC");
  assert.equal(reversed.pick.label, "Red Star FC 1 - 1 Pau FC");
  near(listed.chance, 0.13);
  const bets = redStarBets();
  const top = (xs: typeof bets) => xs.map((b) => ({ id: b.id, outcome: b.outcome, other: b.other, price: b.price, bid: b.bid, ask: b.ask }));
  assert.equal(leaderOf(top(bets), true)!.label, "Red Star FC 1 - 1 Pau FC");
  assert.equal(leaderOf(top([...bets].reverse()), true)!.label, "Red Star FC 1 - 1 Pau FC");
  // "Any Other Score" (12) is listed but is not the favourite, so it is never the pick.
  assert.notEqual(listed.pick.label, "Any Other Score");
});

/** Hornets vs. Lakers, Spread -1.5 (Polymarket market 7105581, closed 2026-11-18): Hornets priced 25.5 a day before. */
const SPREAD = fromPolymarket({ id: 1306312, title: "Hornets vs. Lakers", endDate: "2026-11-18T03:00:00Z", markets: [{ id: "7105581", groupItemTitle: "Spread -1.5", question: "Spread: Hornets (-1.5)", outcomes: '["Hornets", "Lakers"]', outcomePrices: '["0.255", "0.745"]', bestBid: 0.245, bestAsk: 0.265, lastTradePrice: 0.255, oneDayPriceChange: 0.002, volumeNum: 1 }] })[0];

test("Hornets vs. Lakers spread: the pick is the second named side, and every figure and the day's move are turned to it", () => {
  assert.equal(SPREAD.outcome, "Hornets");
  assert.equal(SPREAD.other, "Lakers");
  const lead = leaderOf([{ id: SPREAD.id, outcome: SPREAD.outcome, other: SPREAD.other, price: SPREAD.price, bid: SPREAD.bid, ask: SPREAD.ask }], false)!;
  assert.equal(lead.label, "Lakers");
  near(lead.chance, 0.745);
  // `against` is only for a plain "No", so bets.tsx, which turned the day's move round only when `against` was set,
  // showed the Hornets' move (+0.2 points) as the Lakers' own. `yesSide` is false for the second named side.
  assert.equal(lead.against, false);
  assert.equal(lead.yesSide, false);
  const shown = lead.yesSide ? (SPREAD.changeDay as number) : -(SPREAD.changeDay as number);
  near(shown, -0.002);

  const p = predict({ venue: "polymarket", title: SPREAD.event, closesAt: "2026-11-18T07:18:31Z", exclusive: false, outcomes: [{ id: SPREAD.id, label: SPREAD.outcome, other: SPREAD.other, price: SPREAD.price, bid: SPREAD.bid, ask: SPREAD.ask, fresh: true }], now: Date.parse("2026-11-17T07:18:31Z") })!;
  assert.equal(p.pick.label, "Lakers");
  assert.equal(p.pick.yesSide, false);
  assert.equal(p.pick.no, false);
  near(p.chance, 0.745);
  near(p.range!.low, 0.735);
  near(p.range!.high, 0.755);
  near(p.cost, 0.755);
  const fee = feeAt("polymarket", 0.755);
  near(p.returns, (1 - 0.755 - fee) / (0.755 + fee));
});

/** Will Bitcoin reach $84,000 November 9-15? (Polymarket market 6891177, a ladder rung): 0.05 in 100 a day before. */
test("Bitcoin $84,000 rung: a long shot is a No pick whose figures are the No side's, on the panel and the list", () => {
  const rung = fromPolymarket({ id: 1346285, title: "What price will Bitcoin hit November 9-15?", endDate: "2026-11-16T05:00:00Z", markets: [{ id: "6891177", groupItemTitle: "↑ 84,000", question: "Will Bitcoin reach $84,000 November 9-15?", outcomes: '["Yes", "No"]', outcomePrices: '["0.0005", "0.9995"]', bestBid: 0.0001, bestAsk: 0.001, lastTradePrice: 0.0005, volumeNum: 1 }] })[0];
  const lead = leaderOf([{ id: rung.id, outcome: rung.outcome, price: rung.price, bid: rung.bid, ask: rung.ask }], false)!;
  assert.equal(lead.label, "No");
  assert.equal(lead.against, true);
  assert.equal(lead.yesSide, false);
  const p = predict({ venue: "polymarket", title: `${rung.event}: ${rung.outcome}`, closesAt: rung.closesAt, exclusive: false, outcomes: [{ id: rung.id, label: rung.outcome, price: rung.price, bid: rung.bid, ask: rung.ask, fresh: true }], now: Date.parse("2026-11-15T05:12:30Z") })!;
  assert.equal(p.pick.label, "No");
  near(p.chance, 1 - (rung.price as number));
  near(p.cost, 1 - 0.0001);
  assert.ok(p.returns! > 0 && p.returns! < 0.001);
  near(lead.chance, p.chance);
});

test("the list line (listLine): the second named side's move is turned round, and a tie at the top never shows the pick twice", () => {
  // Hornets vs. Lakers: the pick is the Lakers, so the Hornets' +0.2 points over the day is the Lakers' -0.2.
  const spread = listLine([{ id: SPREAD.id, outcome: SPREAD.outcome, other: SPREAD.other, price: SPREAD.price, bid: SPREAD.bid, ask: SPREAD.ask, change: SPREAD.changeDay }], false)!;
  assert.equal(spread.pick, "Lakers");
  near(spread.moved, -0.002);
  assert.deepEqual(spread.next, []);

  // Red Star FC vs. Pau FC as the list's SQL may return its top five, with the tied "4 - 5" ahead of "1 - 1" (each
  // given its own made-up move). bets.tsx took the move from the first row and the runners-up from rows 2 and 3, so
  // it showed "1 - 1" as the pick with 4 - 5's move and "then 1 - 1 13%" beneath it.
  const row = (id: string, label: string, price: number, change: number) => ({ id, outcome: label, other: "", price, bid: price - 0.005, ask: price + 0.005, change });
  const top = [row("6775598", "Red Star FC 4 - 5 Pau FC", 0.13, 0.03), row("6775569", "Red Star FC 1 - 1 Pau FC", 0.13, -0.01), row("6775601", "Any Other Score", 0.12, 0), row("6775595", "Red Star FC 3 - 5 Pau FC", 0.115, 0), row("6775597", "Red Star FC 5 - 3 Pau FC", 0.115, 0)];
  for (const order of [top, [...top].reverse()]) {
    const line = listLine(order, true)!;
    assert.equal(line.pick, "Red Star FC 1 - 1 Pau FC");
    near(line.moved, -0.01);
    assert.deepEqual(line.next.map((o) => o.outcome), ["Red Star FC 4 - 5 Pau FC", "Any Other Score"]);
  }
});

test("the generated check found no fault left in the pick itself, and the day's move turns right with yesSide", () => {
  assert.match(picksCheck.label, /not a test of the market/);
  assert.ok(picksCheck.questions >= 200, `only ${picksCheck.questions} questions were checked`);
  for (const c of picksCheck.checks) if (c.id !== "j") assert.equal(c.failures, 0, `check (${c.id}) ${c.what}: ${JSON.stringify(c.examples[0])}`);
  // (j) copies bets.tsx as it reads leaderOf today; with yesSide in place of against it has no failure.
  assert.equal(picksCheck.moveFixedByYesSide.failures, 0);
  assert.equal(picksCheck.flagged, 0);
});
