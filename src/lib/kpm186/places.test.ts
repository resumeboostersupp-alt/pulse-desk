// kpm186: which game bets stand in the empty places, in what order and how many; that they stand behind every older name; and when an
// answer's size may be used. All made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { coinPlaces } from "../card3/places.ts";
import { cardOf, type CardIn } from "../kpm157/card.ts";
import { RULE } from "../kpm157/kinds.ts";
import { behindCoins, bestPlaces } from "../kpm173/places.ts";
import { daysOf, stepsOf, type Kept } from "./funnel.ts";
import { behind, GAME, gameWants, namesOf, withAnswer, type Name } from "./places.ts";

const NOW = Date.parse("2027-01-05T18:00:00Z"), MIN = 60_000, iso = (t: number) => new Date(t).toISOString();
const bet = (o: Partial<CardIn> = {}): CardIn => ({ kind: "nhl-spread-before", venue: "polymarket", id: "1", eventKey: "G1", eventDay: "2027-01-05", what: { yes: "a", no: "b" }, pick: { yes: "YES", no: "NO" }, event: "A at B", chance: 0.6, low: 0.52, high: 0.68, chanceAt: iso(NOW - MIN), bid: 0.39, ask: 0.4, bidSize: null, askSize: null, feeRate: null, priceAt: iso(NOW - 5 * MIN), startsAt: iso(NOW + 120 * MIN), endsAt: null, ...o });

test("names: only kinds before a start, at most a day ahead; ready means a card but for size and age", () => {
  const list = [bet(), bet({ id: "2", ask: 0.6, bid: 0.59 }), bet({ id: "3", startsAt: iso(NOW + 25 * 60 * MIN) }), bet({ id: "4", kind: "nhl-winner-live" }), bet({ id: "5", priceAt: iso(NOW - 300 * MIN) }), bet({ id: "6", bid: null, ask: null })];
  assert.deepEqual(namesOf(list, cardOf, NOW).map((n) => [n[1], n[3]]), [["1", 1], ["2", 0], ["5", 1], ["6", 0]]);
  assert.ok("why" in cardOf(bet(), NOW) && (cardOf(bet(), NOW) as { why: string }).why === "thin", "the rule itself still says too few shares");
});

test("wants: the ready ones first, then the soonest start; the window, the shut list and the most are kept", () => {
  const n = (id: string, min: number, ready: 0 | 1, room: number | null = null, venue: "kalshi" | "polymarket" = "polymarket"): Name => [venue, id, NOW + min * MIN, ready, room];
  const w = gameWants({ hockey: [n("late", 300, 0), n("soon", 60, 0), n("ready", 600, 1), n("gone", 20, 1), n("far", GAME.to + 1, 1), n("shut", 60, 1), n("bad name", 60, 1), n("roomy", 60, 0, 0.01)], odds: [n("odds", 90, 0, null, "kalshi"), n("oddsLater", 200, 0, null, "kalshi")] }, { "polymarket|shut": { at: iso(NOW), why: "settled" } }, NOW);
  assert.deepEqual(w, { kalshi: ["odds"], polymarket: ["ready", "roomy", "soon", "late"] });
  assert.equal(gameWants({ hockey: Array.from({ length: 90 }, (_, i) => n(`x${i}`, 60 + i, 0)) }, {}, NOW).polymarket.length, GAME.most);
});

test("behind the coins and the Best bets names: theirs are unchanged, no name twice, never over 100", () => {
  const coins = () => coinPlaces({ kalshi: Array.from({ length: 50 }, (_, i) => `C${i}`), polymarket: ["7"] }), best = () => bestPlaces(Array.from({ length: 20 }, (_, i) => `B${i}`));
  const own = Array.from({ length: 25 }, (_, i) => `O${i}`), alone = behindCoins(coins(), best()), c = coins(), ours = coinPlaces({ kalshi: ["B3", "O1", ...Array.from({ length: 40 }, (_, i) => `G${i}`)], polymarket: ["7", "8"] }), all = behind(behindCoins(c, best()), ours);
  const before = alone.fill("kalshi", own), after = all.fill("kalshi", own);
  assert.deepEqual(after.slice(0, before.length), before);
  assert.deepEqual([own.length + after.length, new Set([...own, ...after]).size, after.slice(before.length)], [100, 100, ["G0", "G1", "G2", "G3", "G4"]]);
  assert.deepEqual([all.fill("polymarket", ["1"]), all.fill("polymarket", []), all.asked === c.asked], [["7", "8"], [], true]);
  assert.deepEqual(behind(null, coinPlaces({ kalshi: ["G"], polymarket: [] })).fill("kalshi", ["O"]), ["G"]);
});

test("an answer: newer stands whole; beside a later read its size counts only at the same price and while it is not too old", () => {
  const q = { at: iso(NOW - 10 * MIN), price: 0.395, bid: 0.39, ask: 0.4, bidSize: 500, askSize: 600 }, x = { bid: 0.41, ask: 0.42, bidSize: null, askSize: null, at: iso(NOW - 100 * MIN) };
  assert.deepEqual(withAnswer(x, q, NOW), { bid: 0.39, ask: 0.4, bidSize: 500, askSize: 600, at: q.at });
  const later = { bid: 0.39, ask: 0.41, bidSize: null, askSize: null, at: iso(NOW - MIN) };
  assert.deepEqual(withAnswer(later, q, NOW), { ...later, bidSize: 500 }, "the asking price has moved: its size is not known");
  assert.equal(withAnswer({ ...later, bidSize: 3, askSize: 4 }, q, NOW).bidSize, 3, "a stored size stays");
  const old = { ...q, at: iso(NOW - (RULE.priceMin + 1) * MIN) };
  assert.equal(withAnswer(later, old, NOW), later);
  assert.equal(withAnswer(x, { ...q, ask: null }, NOW), x);
  assert.equal(withAnswer(x, { ...q, at: iso(NOW + 5 * MIN) }, NOW), x, "a time ahead of the clock is not used");
  const y = withAnswer({ bid: 0.39, ask: 0.4, bidSize: null, askSize: null, at: iso(NOW - 2 * MIN) }, q, NOW);
  assert.ok("card" in cardOf(bet({ bidSize: y.bidSize, askSize: y.askSize }), NOW));
});

test("the steps: each question falls out once, and size and age alone are told apart", () => {
  const s = stepsOf([bet(), bet({ id: "2", priceAt: iso(NOW - 90 * MIN), eventKey: "G2" }), bet({ id: "3", ask: 0.6, bid: 0.59, bidSize: 900, askSize: 900 }), bet({ id: "4", bidSize: 900, askSize: 900 }), bet({ id: "5", bidSize: 2, askSize: 2 }), bet({ id: "6", bid: null }), bet({ id: "7", startsAt: iso(NOW + 5 * MIN) })], cardOf, NOW);
  assert.deepEqual([s.chances, s.inTime, s.priceOnBothSides, s.priceFresh, s.sizeKnown, s.insideTheLimit, s.cards, s.games], [7, 6, 5, 4, 3, 2, 1, 1]);
  assert.deepEqual([s.butForTheSize, s.butForTheAge, s.gamesButForThese], [1, 1, 2]);
  assert.equal(Object.values(s.whyOut).reduce((a, b) => a + b, 0), s.chances - s.cards);
});

test("the days kept: the rule's room and range, fresh or at any age, by day, exchange and kind", () => {
  const k = (o: Partial<Kept>): Kept => ({ day: "2026-12-30", venue: "kalshi", kind: "nhl-spread-before", game: "G", p: 0.6, bid: 0.39, ask: 0.4, age: 5, ...o });
  const [d, ...rest] = daysOf([k({}), k({ age: 80, game: "H" }), k({ ask: 0.52, bid: 0.51 }), k({ bid: null }), k({ kind: "nhl-total-before" })], () => 0.02);
  assert.equal(rest.length, 0, "a kind that may have no card is not counted");
  assert.deepEqual([d.chances, d.priceOnBothSides, d.priceFresh, d.insideTheLimit, d.gamesInside, d.insideAtAnyAge, d.gamesAtAnyAge], [4, 3, 2, 1, 1, 2, 2]);
});
