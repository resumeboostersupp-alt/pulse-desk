// kpm173 (register 2026-12-31-kpm173-old-prices-and-unused-chances): which names are asked for and where they stand, what an answer
// may say, and a row about news and price with a held chance.
import test from "node:test";
import assert from "node:assert/strict";
import { hardWords } from "../kpm157/words.ts";
import { ago, leg, madeRow, noneAdded, partOf, quote, T0 } from "../kpm164/made-up.ts";
import { oneList, type Added } from "../kpm164/one-row.ts";
import { faceOf } from "../kpm164/words.ts";
import { countLine, shortOf } from "../kpm170/short.ts";
import { coinPlaces } from "../card3/places.ts";
import { behindCoins, BEST_PLACES, bestPlaces, dueNames, heardIn, mergeKept, quoteFrom, whyOld } from "./places.ts";
import { kindOf, spareOf, type Spare } from "./spare.ts";

const ids = (n: number, a = "OWN") => Array.from({ length: n }, (_, i) => `${a}-${i}`);

test("only a price of 25 minutes or more is asked for, in the list's order", () => {
  const at: Record<string, string | null> = { A: ago(82), B: ago(24.9), C: ago(25), D: null };
  assert.deepEqual(dueNames(["C", "A", "B", "D", "A", "bad name"], (id) => at[id], T0), ["C", "A", "D"]);
  assert.equal(dueNames(ids(200), () => ago(90), T0).length, BEST_PLACES.most);
});

test("never more than 100 names, the check's own first, the coins next, ours last; a request that is not sent carries none", () => {
  const coins = coinPlaces({ kalshi: ids(50, "COIN"), polymarket: ids(5, "P") }, () => T0), best = bestPlaces(ids(40), () => T0), both = behindCoins(coins, best);
  assert.deepEqual([both.fill("kalshi", []), best.fill([])], [[], []]);
  const own = ids(30, "LADDER"), first = both.fill("kalshi", own);
  assert.deepEqual(first, [...ids(50, "COIN"), ...ids(20)]);
  assert.deepEqual(both.fill("polymarket", ["1"]), ids(5, "P"), "Polymarket is given none of ours");
  assert.deepEqual(both.fill("kalshi", ["X"]), ids(40).slice(20), "the rest in the next request, none twice");
  assert.deepEqual([best.asked, best.wanted, best.room, coins.asked], [40, 40, [20, 99], { kalshi: 50, polymarket: 5 }]);
  const full = bestPlaces(ids(5));
  assert.deepEqual([full.fill(ids(100, "Z")), full.room], [[], [0]]);
});

test("the coin places hear, count and keep what they would without ours", () => {
  const make = (withOurs: boolean) => {
    const coins = coinPlaces({ kalshi: ids(3, "COIN"), polymarket: [] }, () => T0), best = bestPlaces(["OWN-0"], () => T0), p = withOurs ? behindCoins(coins, best) : coins;
    const names = p.fill("kalshi", ["X"]);
    for (const id of ["X", ...names, "OWN-0"]) p.hear("kalshi", id, { bid: 0.4, ask: 0.42, bidSize: 5, askSize: 6 });
    return { coins: { quotes: coins.quotes, asked: coins.asked, wanted: coins.wanted }, best };
  };
  const a = make(false), b = make(true);
  assert.deepEqual(b.coins, a.coins);
  assert.deepEqual(Object.keys(b.best.quotes), ["OWN-0"]);
});

test("an answer is kept with the moment it was read; one without a price, or with a bid over its ask, is not", () => {
  assert.deepEqual(quoteFrom({ bid: 0.4, ask: 0.44, bidSize: 7 }, T0), { at: ago(0), price: 0.42000000000000004, bid: 0.4, ask: 0.44, bidSize: 7, askSize: null });
  assert.equal(quoteFrom({ bid: null, ask: 0.03 }, T0)?.price, 0.03);
  assert.deepEqual([quoteFrom({ bid: null, ask: null }, T0), quoteFrom({ bid: 0.5, ask: 0.4 }, T0)], [null, null]);
  const m = (ticker: string, o = {}) => ({ ticker, status: "active", yes_bid_dollars: "0.4000", yes_ask_dollars: "0.4200", yes_bid_size_fp: "10.00", ...o });
  const got = heardIn([{ markets: [m("A"), m("B", { status: "closed" }), m("C")] }, {}, { markets: null }, { markets: [m("D", { yes_bid_dollars: "0.0000", yes_ask_dollars: "1.0000" })] }], new Set(["A", "B", "D"]), T0);
  assert.deepEqual([Object.keys(got), got.A.bidSize, got.A.askSize], [["A"], 10, null]);
});

test("of two answers the later stands, whichever came last; none is kept over six hours or made younger", () => {
  const q = (min: number) => ({ at: ago(min), price: 0.4, bid: 0.39, ask: 0.41 });
  assert.deepEqual(mergeKept({ A: q(10), B: q(50), C: q(361) }, { A: q(20), B: q(5) }, T0), { A: q(10), B: q(5) });
});

test("why a price is old: the first reason that fits", () => {
  const l = { shut: new Set(["S"]), asked: new Set(["S", "A"]), waiting: new Set(["A", "W"]) };
  assert.deepEqual(["S", "A", "W", "N"].map((id) => whyOld(id, l)), ["Kalshi said it is not trading", "asked for by name each half hour, no newer price came", "waits for a place in a request by name", "on no list that is asked by name"]);
});

const closes = new Date(T0 + 86400_000).toISOString();
test("the outside view comes first, only when it is fresh; then our coin chance; else none", () => {
  const coin = { p: 0.3, low: 0.25, high: 0.35, at: ago(9), settles: closes };
  assert.deepEqual(spareOf({ chance: 0.6, low: null, high: null, at: ago(20), closes }, coin), { p: 0.6, low: 0.6, high: 0.6, at: ago(20), settles: closes, from: "others" });
  assert.equal(spareOf({ chance: 0.6, low: 0.6, high: 0.6, at: null, closes }, coin)?.from, "ours");
  assert.deepEqual([spareOf({ chance: 0.6, low: 0.6, high: 0.6, at: null, closes }, undefined), spareOf(undefined, undefined)], [null, null]);
});

/** Two rows about news and price: Vale at 33 cents for No, Dorn at 41 cents for Yes. */
const MOVED = "The price moved up 9 points in a day to 68%, and no story matched to this question is stored.", LEANS = "Matched headlines moved toward yes (6 for yes, 1 for no) while the price moved under a point.";
const rowsWith = (spare: Added["spare"], o: { min?: number } = {}) => {
  const min = o.min ?? 14, rows = [madeRow({ type: "divergence", event: "Will Corin Vale host the show?", leg: leg("polymarket", "cor", "no", quote(0.67, 0.7, min)), sentence: MOVED, score: 0.2 }), madeRow({ type: "divergence", event: "Will Asa Dorn run again?", leg: leg("kalshi", "DORN", "yes", quote(0.39, 0.41, min)), sentence: LEANS, score: 0.1 })];
  const part = partOf(rows);
  return oneList(part, noneAdded(part, spare ? { spare } : {}), {}, () => false, T0).part.rows;
};
const VALE = "divergence:polymarket:cor:no", DORN = "divergence:kalshi:DORN:yes";
const held = (p: number, o: Partial<Spare> = {}): Spare => ({ p, low: p, high: p, at: ago(20), settles: closes, from: "others", ...o });

test("a held chance gives such a row a most to pay; place, side, price and the rest of the row stay", () => {
  const without = rowsWith(undefined), rows = rowsWith({ [VALE]: held(0.64), [DORN]: held(0.55, { from: "ours" }) });
  assert.deepEqual(without.map((r) => r.one!.limit), [{ is: "none", why: "no chance of ours" }, { is: "none", why: "no chance of ours" }]);
  // Vale: No is right 36 in 100, 31 at the near end; No costs 33 cents and the fee. Dorn: Yes 55, near end 50, at 41 cents.
  assert.deepEqual(rows.map((r) => r.one!.limit.is), ["doubt", "upTo"]);
  const bare = (rs: typeof rows) => rs.map(({ one: _one, ...r }) => r);
  assert.deepEqual(bare(rows), bare(without));
});

test("a chance over an hour from the price or from now, or of a question that is over, is not used", () => {
  for (const [spare, min] of [[held(0.55, { at: ago(61) }), 14], [held(0.55, { at: ago(5) }), 70], [held(0.55, { settles: ago(1) }), 14]] as Array<[Spare, number]>)
    assert.equal(rowsWith({ [DORN]: spare }, { min })[1].one!.limit.is, "none");
});

test("the words: easy, and they name whose number it is", () => {
  const rows = rowsWith({ [VALE]: held(0.64), [DORN]: held(0.55, { from: "ours" }) }), none = rowsWith(undefined);
  const why = (r: (typeof rows)[number]) => faceOf(r, T0)!.lines.find((l) => l.label === "Why")!.text;
  assert.match(why(rows[0]), /^The price moved a lot in one day, and we found no news that explains it\. Other sources say No is right about 36 times in 100\. They can be wrong too\. At this cost No must be right about 3\d times in 100 to get your money back\.$/);
  assert.match(why(rows[1]), /^The news leans one way now, and the price has not moved\. Our own number says Yes is right about 55 times in 100\. We made it from past coin prices, and it is not proven\./);
  assert.equal(why(none[0]), "The price moved a lot in one day, and we found no news that explains it.");
  assert.equal(shortOf(none[0], T0)!.limit, "We cannot say what to pay: we have no number for this.");
  for (const r of rows) for (const t of [...faceOf(r, T0)!.lines.map((l) => l.text), shortOf(r, T0)!.limit]) assert.deepEqual(hardWords(t, ["Corin Vale", "Asa Dorn"]), [], t);
  assert.match(countLine(rows, T0)!, /1 of the 2 single bets/);
  assert.deepEqual([kindOf(MOVED), kindOf(LEANS)], ["the price moved, no news found", "the news moved, the price did not"]);
});

test("an old price stays called old, whatever chance is held", () => {
  const s = shortOf(rowsWith({ [DORN]: held(0.55, { at: ago(40) }) }, { min: 82 })[1], T0)!;
  assert.match(s.where, /read 82 minutes ago$/);
  assert.match(s.limit, /^Old price: look on Kalshi first\./);
  assert.doesNotMatch(s.limit, /low enough now/);
});
