// kpm159: every line a card can say is held to the written rule for easy words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardOf, WHY, type Card, type CardIn } from "./card.ts";
import { CLOSED } from "./kinds.ts";
import { madeUp, madeUpLive, T0 } from "./made-up.ts";
import { closedCard, FOOT, hardWords, inTen, rangeTen, moreOf, NOTHING, usualLosingRun } from "./words.ts";

const made = (x: CardIn): Card => { const r = cardOf(x, T0); assert.ok("card" in r, JSON.stringify(r)); return r.card; };
const all = () => [made(madeUp()), made(madeUpLive()), made(madeUp({ chance: 0.24, low: 0.18, high: 0.32, bid: 0.08, ask: 0.1, askSize: 5000 }))];

test("closed card: a state word and four short lines, with the amount that can be lost", () => {
  const c = closedCard(all()[0]);
  assert.deepEqual([c.state, c.note, closedCard(all()[1]).note], ["PRACTICE ONLY", null, "Game on: Bears 2, Foxes 1. This card is good only at this score."]);
  assert.equal(c.what, "Will the Bears win by 2 goals or more? Pick YES on Kalshi.");
  assert.match(c.pay, /^54¢ a share\. It was 50¢ at 5:55 p\.m\. \(New York\)\. A share pays \$1 if right, \$0 if wrong\.$/);
  assert.match(c.amount, /^\$0 of real money: not proven yet\. For practice, buy nothing: write down \$\d\.\d\d out of a made-up \$100\. You can lose all \$\d\.\d\d\.$/);
  assert.match(c.why, /^We think this pick is right about 13 times in 20\. At 50¢ plus the fee, it must be right about 11 times in 20 to get your money back\.$/);
});

test("a card that is off names no price to pay now, so its lines cannot argue with its state word", () => {
  const c = closedCard({ ...all()[0], state: "PASS", stateWhy: "The price is now too high." });
  assert.deepEqual([c.pay, c.amount], ["Nothing now. Before, we said up to 54¢ a share, when it cost 50¢.", "$0. If you did not make this bet, you can lose $0. If you made the practice bet before, you can still lose all $3.11 of that made-up money."]);
  assert.doesNotMatch(c.why, /times in/);
});

test("the easy-word rule: every line of every state, every reason and every closed kind", () => {
  for (const c of all()) for (const state of ["PRACTICE ONLY", "BET", "PASS", "DONE"] as const) {
    const k = closedCard({ ...c, state }, { shares: 3, cost: 1.5, win: 1.5 });
    for (const line of [k.note ?? "", k.what, k.pay, k.amount, k.why, ...moreOf({ ...c, state }, T0, { cards: 3, games: 2, over: 1 }).map((m) => `${m.label}. ${m.text}`)]) assert.deepEqual(hardWords(line, ["Bears", "Foxes"]), [], line);
  }
  for (const line of [FOOT, NOTHING, ...Object.values(WHY), ...Object.values(CLOSED).map((k) => k.why)]) assert.deepEqual(hardWords(line), [], line);
  assert.ok(hardWords("The Kelly edge will win").length > 0, "the rule can fail");
  assert.ok(hardWords(Array(25).fill("word").join(" ")).length > 0);
});

test("chances in tens where that tells them apart, else finer; and a losing run worked out exactly", () => {
  assert.deepEqual(inTen(0.66, 0.52), { a: 13, b: 11, of: 20 });
  assert.deepEqual(inTen(0.66, 0.57), { a: 7, b: 6, of: 10 });
  assert.equal(inTen(0.54, 0.46).of, 20);
  assert.equal(inTen(0.545, 0.541).of, 100);
  // card47: the range is rounded to the nearest at both ends.
  assert.deepEqual([rangeTen(0.3315, 0.4915), rangeTen(0.6445, 0.8045), rangeTen(0.5, 0.52), rangeTen(0.02, 0.97)], [{ a: 3, b: 5, of: 10 }, { a: 6, b: 8, of: 10 }, { a: 50, b: 52, of: 100 }, { a: 1, b: 19, of: 20 }]);
  assert.equal(usualLosingRun(0.999), 0);
  // 50 fair coins: the chance of a run of 5 or more losses is over a half, of 6 or more under it.
  assert.equal(usualLosingRun(0.5), 5);
  assert.ok(usualLosingRun(0.1) > usualLosingRun(0.5));
});
