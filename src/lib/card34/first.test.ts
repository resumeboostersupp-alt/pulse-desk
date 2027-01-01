// card34 and card35: what the ear hears of the bet cards, and the three sentences for a first visit. What needs a browser (large type, focus, touch) is measured by research/card34/measure.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ABOUT } from "../card11/look.ts";
import { fourCards } from "../card20/made-up.ts";
import { firstWords } from "../card29/list.ts";
import { T0 } from "../kpm157/made-up.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { closedCard, hardWords } from "../kpm157/words.ts";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { betName, changeWords, FIRST, FIRST_TITLE, firstOpen, lessSaid } from "./first.ts";

tsxImports();
const { BetCardsPart, CardMore } = await import("../../components/bet-cards.tsx");
const four = fourCards(), cards = [four.hockey, four.nba, four.coin, four.weather], over = { ...four.hockey, key: "done", what: "Will the Colts win?", state: "DONE" as const, stateWhy: "Over." };
const view = (o: Partial<CardsView> = {}): CardsView => ({ at: new Date(T0).toISOString(), cards, past: [over], why: "", when: "", soFar: { cards: 3, games: 2, over: 1 }, ...o });
const draw = (C: unknown, p: Record<string, unknown>) => renderToStaticMarkup(h(C as ComponentType<Record<string, unknown>>, p)), part = (o: Partial<CardsView> = {}) => draw(BetCardsPart, { view: view(o), now: T0 });
const look = { now: new Date(T0).toISOString(), when: "We look again soon." };
/** The page as the eye gets it: without what only a screen reader hears. */
const seen = (html: string) => html.replace(/<(\w+)[^>]*class="sr-only"[^>]*>[^<]*<\/\1>/g, "");

test("a card has one heading, which bet it is, before its state; its button says the same bet; no two are alike", () => {
  const html = part(), one = html.split("<li id=\"bet-card-").slice(1);
  assert.equal(one.length, 4);
  const names = one.map((x) => { assert.equal(x.match(/<h3/g)?.length, 1); return /<h3 class="sr-only">([^<]*)</.exec(x)![1]; });
  assert.equal(new Set(names).size, 4);
  one.forEach((x, i) => {
    assert.ok(x.indexOf("<h3") < x.indexOf("PRACTICE ONLY<"));
    assert.ok(x.includes(`Show me more<span class="sr-only"> about this bet: ${names[i]}</span>`));
  });
  for (const c of cards) assert.equal(betName(c), closedCard(c).what);
});

test("the eye reads the page as before: what is for the ear stands in nothing else, and no new word is seen while the switch is off", () => {
  for (const o of [{}, { look }]) {
    const words = wordsOf(seen(part(o)));
    assert.doesNotMatch(words, /about this bet|New to this|✓/);
    assert.equal(words.split("Show me more").length, 5);
    assert.equal(words.split("Will the Lynx beat the Kites?").length, 3, "once in the list, once on the card");
  }
});

test("read out: once when a bet opens or ends, by its question if it is one; nothing while the same bets are open", () => {
  const a = { key: "a", what: "Will A win?" }, b = { key: "b", what: "Will B win?" }, c = { key: "c", what: "Will C win?" };
  assert.equal(changeWords([a, b], [b, { ...a, what: "Will A win now?" }]), null);
  assert.equal(changeWords([], []), null);
  assert.equal(changeWords([a], [a, b]), "New: Will B win? 2 bets open now.");
  assert.equal(changeWords([a, b], [a]), "No longer open: Will B win? 1 bet open now.");
  assert.equal(changeWords([a], [b, c]), "2 bets are new. No longer open: Will A win? 2 bets open now.");
  assert.equal(changeWords([a, b], []), "2 bets are no longer open. No bet is open now.");
  assert.match(part(), /<p role="status" class="sr-only"><\/p>/, "nothing is read out when the page comes");
});

test("a list of terms holds terms only; the link to the test stands after it", () => {
  const html = draw(CardMore, { card: four.hockey, view: view(), mine: null, now: T0 });
  assert.match(html, /<\/dl><p><a [^>]*>How these cards are tested<\/a><\/p><\/div>$/);
  assert.doesNotMatch(html, /<div><a /);
});

test("the three sentences: easy words, no promise, and what they say is not said again below while they are open", () => {
  assert.equal(FIRST.length, 3);
  for (const s of [...FIRST, FIRST_TITLE]) assert.deepEqual(hardWords(s), [], s);
  assert.doesNotMatch(FIRST.join(" "), /will win|sure|always|easy money/i);
  const bet = { ...four.hockey, state: "BET" as const };
  assert.equal(lessSaid(firstWords([four.hockey])), "Real money stays at $0: no kind of bet here has made money in a test yet.");
  assert.equal(lessSaid(firstWords([bet])), "BET means that this kind made money in its test. It can still lose.");
  assert.equal(lessSaid(ABOUT), "Real money stays at $0 until a kind of bet makes money in a test.");
  for (const o of [{}, { look }, { cards: [], look }]) {
    const on = wordsOf(part({ ...o, first: true }));
    for (const s of FIRST) assert.equal(on.split(s).length, 2);
    assert.ok(on.indexOf(FIRST[2]) < (on.indexOf("open now") < 0 ? Infinity : on.indexOf("open now")));
    assert.doesNotMatch(on, /We place no bets|nothing is bought here/);
  }
  assert.deepEqual([firstOpen(null), firstOpen("closed"), firstOpen("x")], [true, false, true]);
});

test("with the switch on the four lines of every card are the same to the letter, and the help stands there as before", () => {
  const lines = (html: string) => html.split("<li id=\"bet-card-").slice(1).map((x) => x.slice(x.indexOf("<dl"), x.indexOf("</dl>")));
  for (const o of [{}, { look, easy: true, ends: true }]) assert.deepEqual(lines(part({ ...o, first: true })), lines(part(o)));
  for (const html of [part(), part({ first: true })]) assert.match(wordsOf(html), /Is betting no longer fun\? Get help: National Problem Gambling Helpline \(US\) ?,? 1-800-697-3738/);
  assert.match(wordsOf(part({ first: true })), /✓ All cards Big payouts/);
});
