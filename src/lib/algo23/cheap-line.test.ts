// algo23 patch a: the cheap-Yes line says what the Tests list holds, and stands only beside a Yes at 2 to 20 in 100.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calledPrice, cheapLimits, cheapRead, cheapYesLine, isCheapYes } from "./cheap-line.ts";
import { cheapRule } from "../algo22/cheap-yes.ts";
import { verdictFor } from "../test-ledger.ts";
import { ratingWords } from "../rating-words.ts";

const register = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8"));

test("the line's figures are the Tests list's, and the band is the test's own", async () => {
  const { verdict, said } = await verdictFor(cheapRead.id, register);
  assert.equal(verdict, "did not pass");
  assert.ok(said);
  assert.match(said, new RegExp(`at ${cheapRead.bets} settled bets on each`));
  assert.match(said, new RegExp(`Kalshi: asked ${cheapRead.kalshi.asked} cents on average, came true ${cheapRead.kalshi.came}%`));
  assert.match(said, new RegExp(`Polymarket: asked ${cheapRead.polymarket.asked} cents, came true ${cheapRead.polymarket.came}%`));
  assert.ok(said.includes(`Read once on ${cheapRead.on}`));
  assert.deepEqual([cheapRead.from, cheapRead.to, cheapRead.bets], [cheapRule.from, cheapRule.to, cheapRule.needs]);
});

test("a Yes at 2 to 20, both ends in; never a No, another price or another exchange", () => {
  for (const p of [0.02, 0.1, 0.2]) assert.ok(isCheapYes("yes", p));
  for (const p of [0.019, 0.201, 0.5, null, undefined, NaN]) assert.equal(isCheapYes("yes", p), false);
  assert.equal(isCheapYes("no", 0.1), false);
  assert.equal(cheapYesLine({ venue: "elsewhere", side: "yes", price: 0.1 }), null);
  assert.equal(cheapYesLine({ venue: "kalshi", side: "yes", price: 0.1 }), "Cheap Yes bets lost money in our test: 300 on Kalshi, asked about 12¢, came true 6% of the time.");
  assert.match(cheapYesLine({ venue: "polymarket", side: "yes", price: 0.1 })!, /300 on Polymarket.*7% of the time/);
  assert.match(cheapYesLine({ venue: "kalshi", side: "yes", price: 0.1, pair: true })!, /not a pair like this one/);
});

test("it is no call to buy No, and it says so", () => {
  assert.match(cheapLimits, /Buying No was not tested there/);
  assert.match(cheapLimits, /few days.*counted separately.*no fee/);
});

test("the price is the one the call pays; the call itself is not touched", () => {
  const edges = [{ kind: "fair", side: "yes", price: 0.08 }, { kind: "cross", side: "yes", price: 0.09, other: { venue: "polymarket" } }];
  assert.deepEqual(calledPrice({ call: "BUY YES", kind: "fair", edges }), { side: "yes", price: 0.08, pair: false });
  assert.deepEqual(calledPrice({ call: "BUY YES", kind: "cross", edges }), { side: "yes", price: 0.09, pair: true });
  assert.equal(calledPrice({ call: "NO BET", kind: null, edges }), null);
  assert.equal(calledPrice({ call: "BUY YES", kind: "own" }), null);
  assert.equal(ratingWords("kalshi", "yes", { passingRule: true }).word.includes("YES"), true);
});

test("every place that can lean to a Yes draws the line", () => {
  const src = (f: string) => readFileSync(new URL(`../../components/${f}.tsx`, import.meta.url), "utf8");
  for (const f of ["bet-verdict", "best-bets", "top-picks", "bet-mismatch", "bet-wrong", "outside-ledger", "bets-strategy", "bet-outside-view"]) assert.match(src(f), /<CheapYesLine /, f);
  for (const f of ["bet-board", "bet-value", "bets"]) for (const m of src(f).matchAll(/<VerdictLines [^>]*>/g)) assert.match(m[0], /venue=\{/, f);
});
