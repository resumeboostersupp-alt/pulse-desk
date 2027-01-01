// card33: how a bet ends, in words: a result only where one may be told, both sums until then, the rule only as held, and the page as it was while the switch is off.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ruleLine } from "../card20/rules.ts";
import { fourCards } from "../card20/made-up.ts";
import { rowOf } from "../card29/list.ts";
import { cardOf, laterState, type Card } from "../kpm157/card.ts";
import { JUDGE } from "../kpm157/kinds.ts";
import { madeUp, T0 } from "../kpm157/made-up.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { closedCard, hardWords } from "../kpm157/words.ts";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { doneNote, endMore, endOf, LEAVE_IT, payEasy, ruleMore } from "./ends.ts";

tsxImports();
const { BetCard, BetCardsPart, CardMore } = await import("../../components/bet-cards.tsx");
type Any = ComponentType<Record<string, unknown>>;
// Two made-up evenings, one before and one after the day the results are counted; both are handed in.
const BEFORE = Date.parse("2027-01-15T00:12:00Z"), AFTER = T0;
const made = (t: number): Card => { const r = cardOf(madeUp({}, t), t); assert.ok("card" in r); return r.card; };
const over = (t: number, free: boolean, won: boolean | null): [Card, number] => { const c = made(t), end = Date.parse(c.endsAt!); return [laterState(c, end, null, JUDGE.on, free, won), end]; };
const right = over(AFTER, true, true), wrong = over(AFTER, true, false), none = over(AFTER, true, null), held = over(BEFORE, false, null), open: [Card, number] = [made(AFTER), AFTER];
const pass: [Card, number] = [{ ...open[0], state: "PASS", stateWhy: "The price is now too high." }, AFTER];
const text = (x: [Card, number]) => [doneNote(...x) ?? "", ...endMore(...x).map((m) => m.text)].join(" ");

test("a result is told only where the card's own state holds one; before the day it is not, and both sums are given", () => {
  assert.deepEqual([right, wrong, none, held, open, pass].map((x) => endOf(...x)), ["right", "wrong", "none", "held", null, null]);
  assert.equal(doneNote(...right), "The pick was right. The practice bet won $2.89 of made-up money, after the fee.");
  assert.equal(doneNote(...wrong), "The pick was wrong. The practice bet lost all $3.11 of its made-up money, fee included.");
  for (const x of [held, none]) { assert.doesNotMatch(text(x), /The pick was (?:right|wrong)\b\. /); assert.match(text(x), /it won \$2\.89\. If it was wrong, it lost \$3\.11\./); }
  assert.match(text(held), /once, on July 1, 2027, and at none before/);
  // A card kept with the old sentence after the day has come does not name a day that is past.
  assert.equal(endOf(held[0], Date.parse("2027-07-01T12:00:00Z")), "none");
  assert.deepEqual([doneNote(...open), doneNote(...pass)], [null, null]);
});

test("the sums are the card's own: shares at $1 less the cost", () => {
  const p = right[0].practice;
  assert.equal(Math.round((p.shares - p.cost) * 100) / 100, p.win);
  assert.match(text(right), /It cost \$3\.11 and paid \$6\. So it won \$2\.89/);
});

test("a game is never said to be over by our guess; a coin's minute and a weather day are exact", () => {
  const four = fourCards(), done = (c: Card): string => doneNote({ ...c, state: "DONE", stateWhy: "x" }, AFTER)!;
  assert.match(done(four.hockey), /^It should be over by now\./);
  assert.match(done(four.coin), /^The time is up\./);
  assert.match(done(four.weather), /^The day is over\./);
  assert.equal(endMore({ ...four.coin, state: "DONE" }, AFTER).some((m) => m.label === "If the game was not played"), false);
  assert.equal(endMore(...held).some((m) => m.label === "If the game was not played"), true);
});

test("the rule: only what is held; 50 cents a share is worked out for this bet; nothing held is said so", () => {
  const key = "kalshi|MADE-UP-1", say = (rule: string | null, c: Card = none[0]) => ruleMore(c, { [key]: ruleLine("game", "kalshi", rule == null ? undefined : { rule, terms: null }) }).text;
  assert.match(say("If the game ends in a tie, this market will resolve 50-50."), /^A tie: a share pays 50¢, whichever side you picked\. The practice bet then gets \$3 back\. It cost \$3\.11\. /);
  assert.match(say("The winner is taken from the final score (including overtime)."), /^Overtime: what happens in it counts\./);
  assert.match(say("The winner is taken from normal time (excluding overtime)."), /^Overtime: what happens in it does not count\./);
  assert.equal(say(null), "We hold no rule from Kalshi for this bet, so we cannot say. Read the full rule on Kalshi.");
  assert.match(say(null, open[0]), /Read the full rule on Kalshi first\.$/);
  assert.match(ruleMore(none[0], null).text, /could not read the rule/);
  assert.doesNotMatch(say("The winner takes it."), /50¢|pays/);
});

test("a sentence on a call-off is not quoted under a move as well, with and without kpm177's switch", () => {
  const rule = "If the game is canceled entirely, with no make-up game, this market will resolve 50-50.";
  for (const tell of [false, true]) {
    const s = ruleLine("game", "kalshi", { rule, terms: null }, tell);
    assert.match(s, /^Called off for good: a share pays 50¢, on both sides\./);
    assert.doesNotMatch(s, /the rule says/);
  }
  assert.match(ruleLine("game", "kalshi", { rule: "A make-up game counts if it is played by Friday.", terms: null }), /Moved to another day: the rule says/, "a real move is still quoted");
});

test("every sentence is in easy words", () => {
  const four = fourCards(), all: Array<[Card, number]> = [right, wrong, none, held, open, pass, [four.coin, AFTER], [four.weather, AFTER], [{ ...four.weather, state: "DONE" }, AFTER]];
  for (const x of all) for (const s of [doneNote(...x) ?? "", ...endMore(...x).flatMap((m) => [m.label, m.text])]) assert.deepEqual(hardWords(s, ["Bears", "Foxes"]), [], s);
});

const view = (o: Partial<CardsView> = {}): CardsView => ({ at: new Date(AFTER).toISOString(), cards: [], past: [], why: "", when: "", soFar: { cards: 3, games: 2, over: 1 }, ...o });
const draw = (C: unknown, p: Record<string, unknown>) => renderToStaticMarkup(h(C as Any, p));

test("the four lines are the same on and off in every state; only DONE has another sentence beside it", () => {
  const four = (html: string) => html.slice(html.indexOf("<dl"), html.indexOf("</dl>"));
  for (const [card, now] of [right, wrong, none, held, open, pass]) {
    const off = draw(BetCard, { card, view: view(), mine: null, now }), on = draw(BetCard, { card, view: view({ ends: true }), mine: null, now });
    assert.ok(four(off).length > 100);
    assert.equal(four(on), four(off));
    assert.equal(on === off, card.state !== "DONE");
    assert.ok(wordsOf(off).includes(closedCard(card).note ?? ""));
  }
});

test("Show me more: the end first, each entry once, nothing about picking on a card that is over; off, none of it", () => {
  for (const easy of [false, true]) {
    const more = (x: [Card, number], ends: boolean) => draw(CardMore, { card: x[0], now: x[1], mine: null, view: view({ easy, ends, rules: { "kalshi|MADE-UP-1": "The rule line." } }) });
    assert.doesNotMatch(more(right, false), /data-ends|What is left to do/);
    const done = more(right, true), before = more(open, true);
    assert.match(done, /^<d\w+[^>]*>(?:<dl[^>]*>)?<div><dt[^>]*>What happened to the practice bet/);
    assert.doesNotMatch(done, /What would change our mind|If you are wrong|How long your money/);
    assert.match(before, /^<d\w+[^>]*>(?:<dl[^>]*>)?<div><dt[^>]*>What happens next/);
    assert.match(before, /What would change our mind/);
    for (const html of [done, before]) assert.equal(html.match(/The rule line\./g)!.length, 1);
  }
});

test("the list: two places said easier while it is on, the same figures, and the state word as it was", () => {
  const row = rowOf(...open).pay!, easy = payEasy(row);
  assert.equal(easy, "The most a share may cost: 54¢. Only practice, so buy nothing: write down $3.11 of a made-up $100.");
  assert.deepEqual(easy.match(/[\d.]+\d/g), row.match(/[\d.]+\d/g));
  assert.equal(payEasy("Pay up to 9.5¢. Real money: $0, your limits leave no room."), "The most a share may cost: 9.5¢. Real money: $0, your limits leave no room.");
  const look = { now: new Date(AFTER).toISOString(), when: "We look again soon." }, v = view({ cards: [open[0]], past: [{ ...pass[0], key: "other" }], look });
  const off = wordsOf(draw(BetCardsPart, { view: v, now: AFTER })), on = wordsOf(draw(BetCardsPart, { view: { ...v, ends: true }, now: AFTER }));
  assert.ok(off.includes(row) && !off.includes(LEAVE_IT));
  assert.ok(on.includes(easy) && on.includes(`PASS ${LEAVE_IT}`));
});
