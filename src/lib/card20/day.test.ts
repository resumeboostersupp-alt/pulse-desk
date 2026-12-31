// card20: a visitor's limit for one New York day holds after a card is over, across midnight, a changed budget and two open pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardOf, type Card } from "../kpm157/card.ts";
import { RULE } from "../kpm157/kinds.ts";
import { madeUp, T0 } from "../kpm157/made-up.ts";
import { dayAmounts, mergeBooks, readBook, shownToday, type DayBook } from "./day.ts";

const bet = (id: string, event = id): Card => { const r = cardOf(madeUp({ id, eventKey: event }), T0); assert.ok("card" in r); return { ...r.card, state: "BET" }; };
const round = (n: string, count = 4) => Array.from({ length: count }, (_, i) => bet(`${n}${i}`));
const costs = (m: Map<string, { cost: number }>) => [...m.values()].reduce((a, x) => a + x.cost, 0);
const EPS = 1e-9;

test("two rounds of cards on one day share one limit; before, the second round had a limit of its own", () => {
  const one = dayAmounts(round("a"), 1000, null, {}, T0);
  assert.ok(costs(one.amounts) > 100 && costs(one.amounts) <= 1000 * RULE.perDay + EPS);
  // The first round is over: its cards are gone from the list. 1.5 hours later four new ones stand there.
  const two = dayAmounts(round("b"), 1000, null, one.book, T0 + 90 * 60_000);
  assert.ok(shownToday(two.book, T0) <= 1000 * RULE.perDay + EPS, `${shownToday(two.book, T0)}`);
  assert.ok(costs(dayAmounts(round("b"), 1000, null, {}, T0).amounts) + costs(one.amounts) > 1000 * RULE.perDay, "without the book the limit is passed");
  const three = dayAmounts([{ ...round("a")[0], state: "DONE" }, ...round("c")], 1000, null, two.book, T0 + 120 * 60_000);
  assert.ok(shownToday(three.book, T0) <= 1000 * RULE.perDay + EPS);
  assert.equal(three.amounts.size, 4, "a card that is over gets no amount");
});

test("the same open cards read again keep their amounts, in any order, and a new card takes no room from them", () => {
  const cards = round("a", 3), one = dayAmounts(cards, 1000, null, {}, T0), again = dayAmounts([...cards].reverse(), 1000, null, one.book, T0 + 60_000);
  for (const c of cards) assert.equal(again.amounts.get(c.key)!.cost, one.amounts.get(c.key)!.cost);
  assert.deepEqual(again.book, one.book);
  const more = dayAmounts([bet("new"), ...cards], 1000, null, one.book, T0 + 60_000);
  for (const c of cards) assert.equal(more.amounts.get(c.key)!.cost, one.amounts.get(c.key)!.cost);
  assert.ok(shownToday(more.book, T0) <= 1000 * RULE.perDay + EPS);
});

test("one event keeps its limit, also after its first card is over", () => {
  const one = dayAmounts([bet("a", "game")], 1000, null, {}, T0), two = dayAmounts([bet("b", "game")], 1000, null, one.book, T0);
  assert.ok(costs(one.amounts) + costs(two.amounts) <= 1000 * RULE.perEvent + EPS);
});

test("midnight in New York starts a new day, in winter, in summer and on both days the clocks change", () => {
  for (const [before, after] of [["2030-01-11T04:59:00Z", "2030-01-11T05:01:00Z"], ["2030-07-11T03:59:00Z", "2030-07-11T04:01:00Z"], ["2030-03-11T03:59:00Z", "2030-03-11T04:01:00Z"], ["2030-11-04T04:59:00Z", "2030-11-04T05:01:00Z"]] as const) {
    const t = Date.parse(before), next = Date.parse(after), full = dayAmounts(round("a"), 1000, null, {}, t);
    assert.ok(shownToday(full.book, t) > 0);
    assert.equal(shownToday(full.book, next), 0, before);
    assert.ok(costs(dayAmounts(round("b"), 1000, null, full.book, next).amounts) > 100, "the new day has its own room");
  }
  // One hour earlier in UTC than in winter it is still the same day.
  assert.ok(shownToday(dayAmounts(round("a"), 1000, null, {}, Date.parse("2030-11-04T04:01:00Z")).book, Date.parse("2030-11-04T04:59:00Z")) > 0);
});

test("a card carried past midnight says no more than it said the day before, and does not count again", () => {
  const night = Date.parse("2030-01-11T04:50:00Z"), c = bet("a"), one = dayAmounts([c], 100, null, {}, night), was = one.amounts.get(c.key)!.cost;
  const next = dayAmounts([c], 1000, null, one.book, night + 20 * 60_000);
  assert.ok(next.amounts.get(c.key)!.cost <= was + EPS);
  assert.equal(shownToday(next.book, night + 20 * 60_000), 0);
});

test("a changed budget: what was shown before still counts, whether the budget rises or falls", () => {
  const one = dayAmounts(round("a"), 1000, null, {}, T0), low = dayAmounts(round("b"), 100, null, one.book, T0);
  assert.equal(costs(low.amounts), 0, "more was shown today than the new budget allows");
  assert.deepEqual(low.book, one.book);
  const small = dayAmounts(round("a"), 100, null, {}, T0), high = dayAmounts([...round("a"), ...round("b")], 1000, null, small.book, T0);
  assert.ok(shownToday(high.book, T0) <= 1000 * RULE.perDay + EPS);
  assert.equal(costs(dayAmounts(round("a"), 0, null, one.book, T0).amounts), 0);
});

test("the loss limit counts cards that are over too", () => {
  const one = dayAmounts([bet("a")], 1000, 60, {}, T0), two = dayAmounts([bet("b"), bet("c")], 1000, 60, one.book, T0);
  assert.ok(costs(one.amounts) > 0 && shownToday(two.book, T0) <= 60 + EPS);
});

test("practice cards never enter the book", () => {
  const r = dayAmounts([{ ...bet("a"), state: "PRACTICE ONLY" }], 1000, null, {}, T0);
  assert.deepEqual([r.amounts.size, r.book], [0, {}]);
});

test("the book on the device: broken text is empty, nine days are kept, two pages become one", () => {
  for (const bad of [null, undefined, "", "no", "[1]", "5", '{"a":null}', '{"a":{"day":"x","cost":1}}', '{"a":{"day":"2030-01-10","cost":"no"}}', '{"a":{"day":"2030-01-10","cost":-4}}']) assert.deepEqual(readBook(bad, T0), {}, String(bad));
  const x = (day: string, cost: number): DayBook[string] => ({ event: "e", day, cost });
  assert.deepEqual(Object.keys(readBook(JSON.stringify({ old: x("2029-12-31", 1), edge: x("2030-01-01", 1), now: x("2030-01-10", 1) }), T0)), ["edge", "now"]);
  assert.deepEqual(mergeBooks({ a: x("2030-01-10", 3) }, { a: x("2030-01-09", 2), b: x("2030-01-10", 1) }), { a: x("2030-01-09", 3), b: x("2030-01-10", 1) });
});
