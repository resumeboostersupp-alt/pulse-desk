// strat3: the currency line on made-up rates, its stored check against the registered bars, and what the pages and the ledger say.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { verdictFor } from "../test-ledger.ts";
import { rateGap, type PolicyRate } from "../tab-extras.ts";
import { barsOf, basketOf, COUNTRY, EIGHT, gainsOf, monthBefore, parsePolicy, parseRates, SEVEN, type Check } from "./line.ts";
import { strat3 } from "./results.ts";
import { interestWords } from "./said.ts";

const read = (p: string) => JSON.parse(readFileSync(new URL(`../../../research/strat3/${p}.json`, import.meta.url), "utf8"));
const file = (days: string[], rate: (c: string, i: number) => string) => ["Date,Country,Exchange rate", ...EIGHT.flatMap((c) => days.map((d, i) => `${d},${COUNTRY[c]},${rate(c, i)}`))].join("\n");
const areas = ["US", "XM", "JP", "GB", "CH", "CA", "AU", "NZ", "SE"], policy = parsePolicy(["FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE", ...areas.flatMap((a) => [`M,${a},1999-01,${a === "US" ? 5 : 2}`, `M,${a},1999-02,${a === "JP" ? "" : 3}`])].join("\n"));

test("a currency with a lower rate loses the gap when prices stand still, by the month-end rate before the month", () => {
  const p = parseRates(file(["1999-01-29", "1999-02-01", "1999-02-26", "1999-03-01"], () => "2")), g = gainsOf(p, policy);
  assert.equal(monthBefore("1999-01-04"), "1998-12"); assert.equal(p.price.EUR[0], 0.5, "the file holds units for one dollar"); assert.equal(g.EUR[0], null);
  assert.ok(Math.abs((g.EUR[1] as number) - ((1 + (2 * 3) / 36500) / (1 + (5 * 3) / 36500) - 1)) < 1e-15);
  assert.ok(Math.abs(g.EUR[3] as number) < 1e-15, "March is paid at February's rates, equal here"); assert.ok((g.JPY[3] as number) < 0, "a month without a figure keeps the last one");
  const b = basketOf(p, g); assert.equal(b.spot[3], 1); assert.ok(b.held[3] > 1, "holding dollars earned the gap");
});
test("a day counts only when all eight have a rate, and no gain changes when later days do", () => {
  const D = ["1999-01-29", "1999-02-01", "1999-02-02", "1999-02-03"], p = parseRates(file(D, (c, i) => (c === "SEK" && i === 2 ? "" : String(2 + i / 10)))); assert.deepEqual(p.days, [D[0], D[1], D[3]]);
  const q = parseRates(file(D, (c, i) => (c === "SEK" && i === 2 ? "" : String(i === 3 ? 9 : 2 + i / 10)))); assert.equal(gainsOf(p, policy).EUR[1], gainsOf(q, policy).EUR[1]);
});
test("the stored check, read again by its bars: two missed, the two programs the same, and the ledger says it did not pass", async () => {
  const j = read("line-check"), bars = barsOf(j.check as Check);
  assert.deepEqual(bars, j.bars); assert.deepEqual(bars.filter((b) => !b.ok).map((b) => b.what), strat3.missed); assert.deepEqual(strat3.missed, ["the interest by year", "JPY prices"]);
  assert.equal(j.programs.linesApart + j.programs.figuresApart, 0); assert.equal(strat3.holds, false);
  const v = await verdictFor(strat3.registerId, [{ id: strat3.registerId }]); assert.equal(v.verdict, "did not pass"); assert.match(v.said ?? "", /no currency strategy was tried/);
  const good = structuredClone(j.check) as Check; good.interest.rms = 0.005; good.yahoo.JPY.corr = 0.98; assert.ok(barsOf(good).every((b) => b.ok));
});
test("the reasons were looked at later and move nothing: the mean the page says is the stored one", () => {
  const w = read("why"); assert.equal(w.of, strat3.registerId); assert.equal(w.noonAgainstPolicy.mean, strat3.interest.mean); assert.equal(w.years.length, 18); assert.equal(Object.keys(w.pairs).length, SEVEN.length);
});
test("a currency page says what the interest gap pays or costs, with the dates, and never where the price goes", () => {
  const r = (ccy: string, rate: number, date: string) => ({ ccy, rate, date }) as PolicyRate, rates = { USD: r("USD", 3.625, "2026-12-28"), EUR: r("EUR", 2, "2026-12-29"), JPY: r("JPY", 1.25, "2026-12-22"), CHF: r("CHF", 1.25, "2026-12-22") }, say = (feed: string) => interestWords(rateGap(feed, rates), rates);
  assert.match(say("EURUSD=X"), /holds EUR against USD for a year pays about 1\.6% of the amount in interest \(EUR 2\.00% as of December 29, 2026; USD 3\.63% as of December 28, 2026\)/);
  assert.match(say("JPY=X"), /holds USD against JPY for a year earns about 2\.4%/); assert.match(say("CHFJPY=X"), /neither earns nor pays much interest/); assert.doesNotMatch(say("EURJPY=X"), /UUP/); assert.match(say("EURUSD=X"), /about 0\.6 points a year less/);
  assert.match(say("USDBSD=X"), /no current central bank rate for BSD/); assert.match(interestWords(null, rates), /keep no central bank rates/);
  for (const f of ["EURUSD=X", "JPY=X", "EURJPY=X", "USDBSD=X"]) assert.doesNotMatch(say(f), /\bBUY\b|should|bullish|bearish|will (rise|fall)|undefined|NaN/);
});
