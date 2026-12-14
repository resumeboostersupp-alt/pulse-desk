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

import { backdropOf } from "./after-hours.ts";

test("M1: the overnight backdrop's day change is against the previous session, not the close before a 2-day window", () => {
  // Yahoo's spark at range=2d leaves previousClose out; chartPreviousClose is the close BEFORE the first of the two
  // sessions. Nikkei: session 1 closes 100 -> 102, session 2 closes 102 -> 103.02 (+1%); chartPreviousClose 100.
  const t0 = Date.parse("2026-12-11T00:00:00Z") / 1000; // 09:00 Tokyo, Friday
  const t1 = Date.parse("2026-12-14T00:00:00Z") / 1000; // 09:00 Tokyo, Monday
  const timestamp = [t0, t0 + 3600, t0 + 2 * 3600, t1, t1 + 3600, t1 + 2 * 3600];
  const close = [100.5, 101, 102, 102.5, 103, 103.02];
  const r = { meta: { regularMarketPrice: 103.02, chartPreviousClose: 100, regularMarketTime: t1 + 5 * 3600 }, timestamp, indicators: { quote: [{ close }] } };
  const day = backdropOf("^N225", "Nikkei", "day change", r, "2026-12-11", Date.parse("2026-12-14T06:00:00Z"));
  assert.equal(day.ref, 102);
  assert.ok(Math.abs(day.move! - 0.01) < 1e-9, `move ${day.move}`);
  // A previousClose when Yahoo gives one still wins; a one-session window falls back to chartPreviousClose.
  assert.equal(backdropOf("^N225", "N", "day change", { ...r, meta: { ...r.meta, previousClose: 101.9 } }, "2026-12-11", Date.parse("2026-12-14T06:00:00Z")).ref, 101.9);
  const one = { ...r, timestamp: timestamp.slice(3), indicators: { quote: [{ close: close.slice(3) }] } };
  assert.equal(backdropOf("^N225", "N", "day change", one, "2026-12-11", Date.parse("2026-12-14T06:00:00Z")).ref, 100);
});

import { fromExtra, moveMultiple } from "./explosive-assets.ts";

test("M2: a currency's move multiple de-annualises its volatility by the sqrt(260) it was annualised with", () => {
  // sd of daily log moves 0.5%: the Fx tab now shows vol20 = 0.005 * sqrt(260) (dataaudit3 B4). A 1.0% day is 2.0 sd.
  const vol20 = 0.005 * Math.sqrt(260);
  const row = { id: "EURUSD=X", symbol: "EURUSD=X", name: "Euro / US dollar", changes: { price: 1.1, d1: Math.exp(0.01) - 1 }, vol20 } as never;
  const [r] = fromExtra([row], "currency", null);
  assert.ok(Math.abs((r as { unusual: number }).unusual - 2) < 1e-9, `currency multiple ${(r as { unusual: number }).unusual}`);
  // Commodities keep sqrt(252).
  assert.ok(Math.abs(moveMultiple(Math.exp(0.01) - 1, 0.005 * Math.sqrt(252))! - 2) < 1e-9);
});
