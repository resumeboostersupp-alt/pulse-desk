// dataaudit4 (owner 2026-12-14: "I want 0 incorrect data on any tab"): the check's new rules and the figures fixed.
//
//   node --experimental-strip-types --test src/lib/dataaudit4.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAnswer } from "./accuracy-check.ts";
import { checkPageText, nyDay } from "./accuracy-dom.ts";

const NOW = Date.parse("2026-12-14T15:00:00Z");

test("M4: a No-side bet row's price is judged against 1 - the Yes middle (the 12-14 run's false alarm)", () => {
  // Polymarket 7681556 on the deployed today/buy answers: side no, price 0.63, Yes bid 0.37 ask 0.38.
  const row = { venue: "polymarket", id: "7681556", side: "no", price: 0.63, bid: 0.37, ask: 0.38 };
  assert.deepEqual(checkAnswer(row, NOW).filter((f) => f.rule === "bet-mid"), []);
  // The same price on the Yes side is 25 cents from the middle: still flagged.
  assert.equal(checkAnswer({ ...row, side: "yes" }, NOW).filter((f) => f.rule === "bet-mid").length, 1);
});

test("page text: a value that is not a number, a chance over 100%, a negative volume, a future 'as of' date", () => {
  const rules = (t: string) => checkPageText(t, NOW).map((f) => f.rule);
  assert.deepEqual(rules("Gain NaN%"), ["dom-number"]);
  assert.deepEqual(rules("Gain Infinity%"), ["dom-number"]);
  assert.deepEqual(rules("price $undefined"), ["dom-number"]);
  assert.deepEqual(rules("142% chance of rain"), ["dom-chance"]);
  assert.deepEqual(rules("Chance: 101.5%"), ["dom-chance"]);
  assert.deepEqual(rules("64% chance"), []);
  assert.deepEqual(rules("Volume -1,200"), ["dom-volume"]);
  assert.deepEqual(rules("Read -3 min ago"), ["dom-ago"]);
  assert.deepEqual(rules("As of Dec 20, 2026"), ["dom-date"]);
  assert.deepEqual(rules("As of Dec 15, 2026"), [], "tomorrow in New York is inside the one-day slack");
  assert.deepEqual(rules("Earnings Jan 28, 2027"), [], "a schedule is not a stamp");
  assert.deepEqual(rules("Change -0.00%"), ["dom-minus-zero"]);
  assert.deepEqual(rules("Change -0.05%"), []);
  assert.deepEqual(rules("undefined-behaviour is a word"), []);
});

test("nyDay is the New York calendar day", () => {
  assert.equal(nyDay(Date.parse("2026-12-15T03:00:00Z")), Date.UTC(2026, 11, 14));
  assert.equal(nyDay(Date.parse("2026-12-15T06:00:00Z")), Date.UTC(2026, 11, 15));
});
