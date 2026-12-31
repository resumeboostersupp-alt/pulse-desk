// card2: what a card from the bookmakers' odds says: whose number it is, on the closed card, in easy words, and nothing that sounds like a BUY.
import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { WHY, type Card, type CardIn } from "../kpm157/card.ts";
import { madeUp } from "../kpm157/made-up.ts";
import { closedCard, hardWords, moreOf } from "../kpm157/words.ts";
import { lineMaker } from "./cards.ts";
import { L0, madeLine } from "./made-up.ts";
import { LINE_FIRST } from "./words.ts";

tsxImports();
const { BetCardsPart } = await import("../../components/bet-cards.tsx");
const make = lineMaker(new Set(), new Set()), made = (x: CardIn): Card => { const r = make(x, L0); assert.ok("card" in r, JSON.stringify(r)); return r.card; };
const all = () => [made(madeLine()), made(madeLine({ venue: "polymarket", pick: { yes: '"Bears"', no: '"Foxes"' } }, "NFL")), made(madeLine({ chance: 0.3, low: 0.22, high: 0.38, bid: 0.08, ask: 0.1, askSize: 5000 }, "NCAAMB"))];

test("the closed card says the chance is the bookmakers' and not ours, and never BUY", () => {
  const c = closedCard(all()[0]);
  assert.deepEqual([c.state, c.note], ["PRACTICE ONLY", "This chance is the bookmakers', not ours. Check first: is a top player out? If so, leave this one."]);
  assert.match(c.why, /^The bookmakers' odds say this pick is right about \d+ times in \d+\. At \d+¢ plus the fee, it must be right about \d+ times in \d+ to get your money back\.$/);
  for (const card of all()) assert.doesNotMatch(JSON.stringify([closedCard(card), moreOf(card, L0, null)]), /\bBUY\b|We think|our number\b(?! is right)/);
  assert.equal(closedCard({ ...all()[0], state: "PASS", stateWhy: WHY.oldLine }).note, "Skip this one. The bookmakers' odds we hold are too old.");
  assert.doesNotMatch(closedCard({ ...all()[0], state: "DONE", stateWhy: "Over." }).why, /bookmakers/);
});

test("the easy-word rule holds for every line of every state", () => {
  for (const c of all()) for (const state of ["PRACTICE ONLY", "BET", "PASS", "DONE"] as const) {
    const k = closedCard({ ...c, state }, { shares: 3, cost: 1.5, win: 1.5 });
    for (const line of [k.note ?? "", k.what, k.pay, k.amount, k.why, ...moreOf({ ...c, state }, L0, { cards: 3, games: 2, over: 1 }).map((m) => `${m.label}. ${m.text}`)]) assert.deepEqual(hardWords(line, ["Bears", "Foxes"]), [], line);
  }
  assert.deepEqual(hardWords(LINE_FIRST), []);
});

test("behind the closed card: the words 'not proven yet', what the odds missed by, and a count of their own", () => {
  const more = (c: Card) => Object.fromEntries(moreOf(c, L0, { cards: 1, games: 1, over: 0 }).map((m) => [m.label, m.text])), a = more(all()[0]);
  assert.match(a['What "not proven yet" means'], /^Nobody has shown that cards like this one make money\./);
  assert.match(a["How sure are we"], /In football, over eight past seasons, such odds were off by up to 4 in 100\. We have not checked this sport\.$/);
  assert.doesNotMatch(more(all()[1])["How sure are we"], /not checked/);
  assert.match(a["What it rests on"], /^The odds of 7 bookmakers\./);
  assert.match(a["How we have done so far"], /^1 practice card from bookmakers' odds so far; 0 are over\. How they ended is counted once, on July 8, 2028\./);
});

test("drawn with a hockey card: each has its own count and its own test", () => {
  const nhl = { ...all()[0], line: undefined, kind: "nhl-spread-before", part: "spread-before", key: "n", eventKey: "n", id: madeUp().id } as Card, view = { at: new Date(L0).toISOString(), cards: [nhl, all()[0]], past: [], why: "", when: "We look again every half hour.", soFar: { cards: 9, games: 9, over: 1 }, linesSoFar: { cards: 2, games: 2, over: 1 } };
  const page = renderToStaticMarkup(h(BetCardsPart as unknown as ComponentType<Record<string, unknown>>, { view, now: L0 })), said = wordsOf(page);
  assert.equal(page.match(/data-bet-card="PRACTICE ONLY"/g)?.length, 2);
  assert.equal(said.split("This chance is the bookmakers").length, 2);
  assert.equal(said.split("We think this pick is right").length, 2);
  assert.doesNotMatch(page, /kalshi\.com|polymarket\.com/i);
});
