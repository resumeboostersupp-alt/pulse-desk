// kpm195: every kind of BUY has a clean made-up copy the second program passes, and planted faults it finds. No real bet here.
//   node --experimental-strip-types --test src/lib/kpm195/trace.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { EDGE_NAMES, VERDICT_RULE, verdictFor } from "../bet-verdict.ts";
import { shownVerdict } from "../bets6.ts";
import { REASON_LABEL } from "../best-bets.ts";
import type { BoardBet } from "../bets-board.ts";
import { fromBoard } from "./from.ts";
import { BEST_KINDS, BOARD_KINDS, FAULTS, buyFaults, levels, listFaults, nameFaults, ruleEnds, traceAll, type Fault, type Traced } from "./trace.ts";

const T = Date.UTC(2031, 2, 10, 12), at = (min: number) => new Date(T + min * 60_000).toISOString(), D = 1440;
const fee = (p: number, r = 0.07) => Math.ceil(r * 100 * p * (1 - p) * 100 - 1e-9) / 100 / 100;
/** A board's outside BUY: Yes at 40 cents, the chance 52%, on a level question. */
const fair = (o: Partial<Traced> = {}): Traced => ({
  where: "board", kind: "fair", venue: "kalshi", id: "K1", eventId: "E1", side: "yes", event: "Lake level on Mar 20, 2031?", outcome: "Above 50", closesAt: at(10 * D),
  rule: "If the lake level on Mar 20, 2031 is above 50, then the market resolves to Yes.", quote: { bid: 0.38, ask: 0.4, bidSize: 500, askSize: 600 }, feeRate: 0.07,
  price: 0.4, fee: fee(0.4), cost: 0.4 + fee(0.4), order: 100, priceAt: at(-5), chance: 0.52, chanceAt: at(-20), chanceFor: at(10 * D), lead: 0.52 - 0.4 - fee(0.4), saidSize: 600,
  reason: `fair value 52.0% for Yes (made-up source, 20 min old) vs ${((0.4 + fee(0.4)) * 100).toFixed(1)}¢ with the fee: 10.3¢ after fees, 5¢ at the range's near end`, ...o,
});
const SAID = (o: { side?: string; pct?: string; one?: string; cost?: string; gap?: string; market?: string } = {}) => `One outside source puts ${o.side ?? "No"} at ${o.pct ?? "70%"} (PredictIt ${o.one ?? o.pct ?? "70%"}) against ${o.cost ?? "61.7"}¢ here with the fee: ${o.gap ?? "10"}¢ from the market's ${o.market ?? "60% for No"}, more than the cost to act (2¢) and what the quote's age can move (0¢) together. It rests on one source.`;
/** A Best bets row on No at 60 cents with the fee, an outside chance of 70%. */
const outside = (o: Partial<Traced> = {}): Traced => ({
  where: "best", kind: "outside-view", venue: "kalshi", id: "K2", eventId: "E2", side: "no", event: "Who will lead the club?", outcome: "Ann Lee", closesAt: at(40 * D), rule: "If Ann Lee leads the club before Apr 15, 2031, then the market resolves to Yes.",
  feeRate: 0.07, price: 0.6, fee: fee(0.6), cost: 0.6 + fee(0.6), order: 100, priceAt: at(-5), chance: 0.7, reason: SAID(), ...o,
});

test("every kind of BUY the site can show has a line here, and one it does not know is a fault", () => {
  assert.deepEqual(Object.keys(BOARD_KINDS).sort(), Object.keys(EDGE_NAMES).sort());
  assert.deepEqual(Object.keys(BEST_KINDS).sort(), Object.keys(REASON_LABEL).sort());
  assert.deepEqual(buyFaults(fair({ kind: "a new kind" })), ["unchecked"]);
  assert.deepEqual(buyFaults(outside({ kind: "fair" })), ["unchecked"], "a board's kind is not one of Best bets");
});

test("a right BUY of each kind has no fault", () => {
  const plain = { chance: null, chanceAt: null, chanceFor: null, lead: null };
  for (const b of [fair(), fair({ kind: "own", reason: "our own chance 52.0% for Yes" }), fair({ ...plain, kind: "history", reason: `history: sides won more; Yes costs ${((0.4 + fee(0.4)) * 100).toFixed(1)}¢ with the fee` }),
    fair({ ...plain, kind: "cross", other: { venue: "polymarket", id: "P", side: "no", cost: 0.55 }, lead: 1 - 0.4 - fee(0.4) - 0.55, reason: "locked gap: Yes here at 40¢ + No on Polymarket at 54¢" }),
    fair({ ...plain, kind: "ladder", other: { venue: "kalshi", id: "K9", side: "no", cost: 0.55 }, lead: 1 - 0.4 - fee(0.4) - 0.55, reason: "two steps that cannot both lose" }),
    outside(), outside({ kind: "model-flag", reason: "The site's reference puts No at 70% (its own range 66% to 74%) against a cost of 61.7¢ with the fee" }),
    outside({ kind: "price-saving", chance: null, reason: "No on Ann Lee costs 61.7¢ with the fee on Kalshi" }), outside({ kind: "divergence", chance: null, reason: "The price moved up." }),
    outside({ kind: "lock-in", chance: null, lead: 0.02, other: { venue: "polymarket", id: "P2", side: "yes", cost: 1 - 0.02 - 0.6 - fee(0.6) }, reason: "both" }), outside({ kind: "lock-in", legs: ["Yes on Kalshi: A?", "No on Polymarket: A?"] })]) assert.deepEqual(buyFaults(b), [], `${b.where} ${b.kind}`);
});

// Each planted fault is one change to a right copy. The list is the hand-back's list of what is found.
const PLANTED: Array<[string, Traced, Fault]> = [
  ["the rule is about another number", fair({ rule: "If the lake level on Mar 20, 2031 is above 55, then the market resolves to Yes." }), "number"],
  ["the rule goes the other way", fair({ rule: "If the lake level on Mar 20, 2031 is below 50, then the market resolves to Yes." }), "direction"],
  ["at least for above", fair({ rule: "If the lake level on Mar 20, 2031 is at least 50, then the market resolves to Yes." }), "equal"],
  ["another day", fair({ rule: "If the lake level on Mar 27, 2031 is above 50, then the market resolves to Yes." }), "day"],
  ["another person", outside({ rule: "If Bob Ray leads the club before Apr 15, 2031, then the market resolves to Yes." }), "who"],
  ["the other team", fair({ outcome: "Lake Hawks", event: "Lake Hawks vs Hill Foxes", rule: "If Hill Foxes wins the game originally scheduled for Mar 20, 2031, then the market resolves to Yes." }), "who"],
  ["five in the afternoon for noon", fair({ event: "Lake level on Mar 20, 2031 at noon ET?", rule: "If the lake level on Mar 20, 2031 at 5 PM ET is above 50, then the market resolves to Yes." }), "hour"],
  ["another town", fair({ event: "Highest temperature in Oakton on Mar 20, 2031?", rule: "If the highest temperature recorded at Elmville on Mar 20, 2031 is above 50, then the market resolves to Yes." }), "place"],
  ["the rule runs a year on", outside({ rule: "If Ann Lee leads the club before Apr 15, 2032, then the market resolves to Yes." }), "late"],
  ["the chance is for midnight, the bet for noon", fair({ chanceFor: at(10 * D + 720) }), "moment"],
  ["a chance eleven hours older than the price", fair({ chanceAt: at(-665) }), "oldChance"],
  ["a line from before the game, a price from during it", fair({ startsAt: at(-60), chanceAt: at(-90), priceAt: at(-31) }), "started"],
  ["a source at its lowest price", outside({ side: "yes", price: 0.002, fee: 0.0001, cost: 0.0021, chance: 0.01, floor: 0.01, reason: "One outside source puts Yes at 1% (PredictIt 1%)" }), "floor"],
  ["the words name the other side", fair({ reason: "fair value 52.0% for No (made-up source)" }), "side"],
  ["the price of No on a Yes", fair({ price: 0.62, fee: fee(0.62), cost: 0.62 + fee(0.62), chance: 0.9, lead: 0.28 - fee(0.62), reason: "" }), "swapped"],
  ["the chance of Yes on a No", outside({ chance: 0.3, reason: "" }), "noLead"],
  ["a price nobody asks", fair({ quote: { bid: 0.43, ask: 0.45, bidSize: 500, askSize: 600 } }), "price"],
  ["a price of two hours ago on a board", fair({ madeAt: at(0), priceAt: at(-120), chanceAt: at(-130) }), "old"],
  ["no fee", fair({ fee: 0, cost: 0.4, lead: 0.12, reason: "" }), "fee"],
  ["more shares than are there", fair({ saidSize: 6000 }), "size"],
  ["a lead worked out without the fee", fair({ lead: 0.12 }), "lead"],
  ["good up to above the chance", outside({ most: 0.72 }), "limit"],
  ["another chance in the reason", outside({ reason: SAID({ pct: "75%" }) }), "words"],
  ["one figure said two ways", outside({ reason: SAID({ one: "69%" }) }), "words"],
  ["Yes's price beside No's chance", outside({ reason: SAID({ market: "40%" }) }), "otherSide"],
  ["a set without its sides", outside({ kind: "lock-in", legs: ["A? (In 2031)", "A?"] }), "noSides"],
  ["a pair's gap that is not there", fair({ kind: "cross", chance: null, other: { venue: "polymarket", id: "P", side: "no", cost: 0.6 }, lead: 0.03, reason: "" }), "lead"],
];
test("27 planted faults in single BUYs are found, each by its own name", () => {
  assert.equal(PLANTED.length, 27);
  for (const [what, b, f] of PLANTED) assert.ok(buyFaults(b).includes(f), `${what}: ${buyFaults(b).join(", ") || "nothing found"}`);
});

test("faults only a list can show: both sides, one bet twice, several winners, steps out of order", () => {
  const two = (a: Partial<Traced>, b: Partial<Traced>) => listFaults([fair(a), fair(b)]);
  assert.deepEqual(two({}, { side: "no", chance: 0.7 }), [["opposite"], ["opposite"]]);
  assert.deepEqual(two({ sameBet: "x" }, { venue: "polymarket", id: "P1", sameBet: "x" }), [["twice"], ["twice"]]);
  assert.deepEqual(two({ exclusive: true, outcome: "Ann", chance: 0.6 }, { id: "K3", exclusive: true, outcome: "Bob", chance: 0.55 }), [["twoWinners"], ["twoWinners"]]);
  assert.deepEqual(two({ exclusive: true, outcome: "Ann", chance: 0.5 }, { id: "K3", exclusive: true, outcome: "Bob", chance: 0.45 }), [[], []], "two that can share the chance");
  assert.deepEqual(two({ chance: 0.5 }, { id: "K3", outcome: "Above 60", chance: 0.56 }), [["ladder"], ["ladder"]]);
  assert.deepEqual(two({ chance: 0.5 }, { id: "K3", outcome: "Above 60", side: "no", chance: 0.56 }), [[], []], "No on the harder step at 56% is Yes at 44%");
  assert.deepEqual(two({}, { where: "best", kind: "outside-view" }), [[], []], "the same bet on a board and in Best bets is one answer in two places");
});

test("the name and the rule: what is the same said two ways is no fault", () => {
  const n = (outcome: string, rule: string, event = "Q", closesAt = at(10 * D)) => nameFaults({ event, outcome, rule, closesAt });
  assert.deepEqual(n("$46,250 or above", "If the average before 5 PM EST is above 46249.99 at 5 PM EST, then the market resolves to Yes."), []);
  assert.deepEqual(n("66° or below", "If the maximum temperature is less than 67° fahrenheit, then the market resolves to Yes."), []);
  assert.deepEqual(n("Above $50 billion", "If it reports Above 50000000000 in total, then the market resolves to Yes."), []);
  assert.deepEqual(n("Before Apr 1, 2031", "If it happens by Mar 31, 2031, then the market resolves to Yes.", "Q", at(22 * D)), []);
  assert.deepEqual(n("Cincy", "If Cincy wins the game originally scheduled for Mar 12, 2031, then the market resolves to Yes.", "A vs B (A vs B (Mar 12))"), []);
  assert.deepEqual(n("50,000", "This market will resolve to \"Yes\" if the Binance 1 minute candle has a final \"Close\" price higher than the price specified in the title.", "Coin above ___ on March 20?"), []);
  assert.deepEqual(n("7,225 or above", "If the value of the index on Mar 20, 2031 at 2:14:59 PM EST is at least 7225.00, then the market resolves to Yes.", "Index at 2:15pm ET"), []);
  assert.deepEqual(n("J.D. Vance", "If JD Vance wins it, then the market resolves to Yes."), []);
  assert.deepEqual(n("Ann", ""), [], "no rule stored: nothing is claimed about it");
  assert.equal(new Date(ruleEnds("This market will resolve to “Yes” if it is announced by December 31, 2031, 11:59 PM ET. Otherwise No.")! * 86400_000).toISOString().slice(0, 10), "2031-12-31");
  assert.deepEqual(levels("at least 5"), [{ n: 5, way: "up", with: true }]);
});

test("what it cannot see: a wrong chance that is wrong everywhere, and a rule that is not stored", () => {
  assert.deepEqual(buyFaults(fair({ chance: 0.6, lead: 0.6 - 0.4 - fee(0.4), reason: "fair value 60.0% for Yes" })), [], "a chance of another question, used throughout");
  assert.deepEqual(buyFaults(outside({ rule: "" })), []);
  const on = (more: string) => fair({ rule: `${fair().rule} ${more}` });
  assert.deepEqual(buyFaults(on("If the reading is called off, the market resolves to a 50-50 split.")), [], "a call-off our chance does not price");
  assert.deepEqual(buyFaults(on("Overtime does not count.")), [], "overtime left out");
  assert.deepEqual(buyFaults(fair({ event: "Lake level on Mar 20, 2031 at 5 PM?", rule: "If the lake level on Mar 20, 2031 at 5 PM PT is above 50, then the market resolves to Yes." })), [], "a time zone the name does not give");
});

test("a BUY the board itself makes passes, and the same row with its two prices crossed over does not", () => {
  const seen = at(-3), row = { venue: "kalshi", id: "K1", eventId: "E1", event: "Lake level on Mar 20, 2031?", outcome: "Above 50", category: "Climate", price: 0.39, bid: 0.38, ask: 0.4, bidSize: 500, askSize: 600, feeRate: 0.07, closesAt: at(10 * D), seenAt: seen, exclusive: false } as unknown as BoardBet;
  const ref = { family: "weather", p: 0.6, low: 0.55, high: 0.65, at: at(-10), asOf: at(-20), sources: ["made up"] };
  const v = shownVerdict(verdictFor(row, { ref }, T), row, T);
  assert.equal(v.call, "BUY YES");
  const rule = "If the lake level on Mar 20, 2031 is above 50, then the market resolves to Yes.", t = fromBoard(row, v, ref, rule)!;
  assert.deepEqual(buyFaults(t), []);
  assert.deepEqual(buyFaults({ ...t, quote: { bid: 0.6, ask: 0.62, bidSize: 500, askSize: 600 } }), ["swapped"]);
  assert.ok(VERDICT_RULE.maxQuoteAgeMin === 45);
  const { byKind } = traceAll([t, { ...t, id: "K7", outcome: "Above 52" }]);
  assert.deepEqual(byKind, { "board fair kalshi": { looked: 2, clean: 1, faults: { number: 1 } } });
  for (const f of Object.values(FAULTS)) assert.match(f, /^[a-z]/);
});
