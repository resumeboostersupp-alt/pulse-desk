import { test } from "node:test";
import assert from "node:assert/strict";
import { bandsHolding, buildGasRead, inBand, matchGasQuestion, parseAaaNational, parseAmount, parseBand } from "./gas-prices.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://gasprices.aaa.com/ (2026-12-02): the "Price as of" line and the national table, whitespace squeezed.
const HTML = "<p>Price as of 12/2/26</p></div><h1 class=\"nati\"><span>National</span> average gas prices </h1> </div> <div class=\"tblwrap\"><table class=\"table-mob\"> <thead> <tr> <th></th> <th>Regular</th> <th>Mid-Grade</th> <th>Premium</th> <th>Diesel</th> <th>E85</th> </tr> </thead> <tbody> <tr> <td>Current Avg.</td> <td>$3.4961</td> <td>$4.0363</td> <td>$4.4244</td> <td>$5.5961</td> <td>$2.5712</td> </tr> <tr> <td>Yesterday Avg.</td> <td>$3.4889</td> <td>$4.0136</td> <td>$4.4058</td> <td>$5.6155</td> <td>$2.5661</td> </tr> <tr> <td>Week Ago Avg.</td> <td>$3.5866</td> <td>$4.1249</td> <td>$4.5141</td> <td>$5.7645</td> <td>$2.6765</td> </tr> <tr> <td>Month Ago Avg.</td> <td>$4.1694</td> <td>$4.6600</td> <td>$5.0644</td> <td>$6.2921</td> <td>$3.2545</td> </tr> <tr> <td>Year Ago Avg.</td> <td>$2.9975</td> <td>$3.4944</td> <td>$3.8569</td> <td>$3.7392</td> <td>$2.3957</td> </tr> </tbody> </table>";

// Polymarket's rules for "Gas prices on December 2?" (2026-12-02), shortened.
const RULES = "This market will resolve according to the US national average price of regular gasoline published by AAA for December 2, 2026. This market resolves based on the US national average price of regular gasoline published by AAA at https://gasprices.aaa.com/ in the \"National Average Gas Prices\" table under the \"Regular\" column and the \"Current Avg.\" row.";
const TOUCH_RULES = "This market will resolve to \"Yes\" if the US national average price of regular gasoline published by AAA is equal to or above the specified price for any date from Monday, November 30, 2026 through Sunday, December 6, 2026. The resolution source for this market will be the American Automobile Association (AAA) (https://gasprices.aaa.com/).";
const NOW = Date.parse("2026-12-02T14:00:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Gas prices on December 2?", category: "Economy", closesAt: "2026-12-02T15:00:00Z", rules: RULES,
  outcomes: [
    { label: "$3.4900-3.4999", price: 0.978 }, { label: "$3.5100+", price: 0.0225 }, { label: "$3.4800-3.4899", price: 0.02 },
    { label: "<$3.4700", price: 0.015 }, { label: "$3.4700-3.4799", price: 0.015 }, { label: "$3.5000-3.5099", price: 0.002 },
  ],
  ...over,
});

test("AAA national table parses", () => {
  const g = parseAaaNational(HTML);
  assert.deepEqual(g, { current: 3.4961, yesterday: 3.4889, weekAgo: 3.5866, monthAgo: 4.1694, yearAgo: 2.9975, asOf: "2026-12-02" });
  assert.equal(parseAaaNational("<html>Access denied</html>"), null);
  assert.equal(parseAaaNational(HTML.replace("<th>Regular</th>", "<th>Diesel</th>")), null);
  assert.equal(parseAaaNational(undefined as unknown as string), null);
});

test("amounts and bands", () => {
  assert.equal(parseAmount("$3.4700"), 3.47);
  assert.equal(parseAmount("225,000"), 225000);
  assert.equal(parseAmount("225K"), 225000);
  assert.equal(parseAmount("1.2M"), 1200000);
  assert.equal(parseAmount("abc"), null);
  assert.deepEqual(parseBand("$3.4700-3.4799"), { lo: 3.47, hi: 3.4799, loIn: true, hiIn: true });
  assert.deepEqual(parseBand("<$3.4700"), { lo: null, hi: 3.47, loIn: false, hiIn: false });
  assert.deepEqual(parseBand("$3.5100+"), { lo: 3.51, hi: null, loIn: true, hiIn: false });
  assert.deepEqual(parseBand("82+"), { lo: 82, hi: null, loIn: true, hiIn: false });
  assert.deepEqual(parseBand("Above 80"), { lo: 80, hi: null, loIn: false, hiIn: false });
  assert.deepEqual(parseBand("200-210K"), { lo: 200000, hi: 210000, loIn: true, hiIn: true });
  assert.deepEqual(parseBand("Between 3.40 and 3.50"), { lo: 3.4, hi: 3.5, loIn: true, hiIn: true });
  assert.deepEqual(parseBand("225,000 or more"), { lo: 225000, hi: null, loIn: true, hiIn: false });
  assert.equal(parseBand("↑ $3.62"), null);
  assert.equal(parseBand("Yes"), null);
  assert.ok(inBand(3.4961, parseBand("$3.4900-3.4999")!));
  assert.ok(!inBand(80, parseBand("Above 80")!));
  assert.ok(inBand(80, parseBand("80+")!));
  assert.deepEqual(bandsHolding(3.4961, q().outcomes), { parsed: 6, holding: ["$3.4900-3.4999"] });
});

test("a Polymarket daily gas question gets AAA's figure, its range and the settling note; no chance", () => {
  const m = matchGasQuestion(q());
  assert.deepEqual(m, { touch: false });
  const read = buildGasRead(q(), parseAaaNational(HTML)!, m!, NOW);
  assert.equal(read.id, "aaa-gas");
  assert.equal(read.chance, undefined);
  assert.equal(read.chanceFor, undefined);
  assert.match(read.value, /^\$3\.4961 today \(price as of 2026-12-02\); yesterday \$3\.4889; a week ago \$3\.5866; a month ago \$4\.1694$/);
  assert.match(read.detail, /in the range "\$3\.4900-3\.4999"/);
  assert.match(read.detail, /normally the figure the question settles on/);
  assert.match(read.detail, /down 9\.0¢ on the week/);
  assert.equal(read.url, "https://gasprices.aaa.com/");
  // The week's "will it touch" ladder: matched, but only as a starting point.
  const touch = q({ title: "What will gas hit the week of November 30?: ↑ $3.62", rules: TOUCH_RULES, closesAt: "2026-12-06T15:00:00Z", outcomes: [{ label: "↑ $3.62", price: 0.065 }] });
  const tm = matchGasQuestion(touch);
  assert.deepEqual(tm, { touch: true });
  const tr = buildGasRead(touch, parseAaaNational(HTML)!, tm!, NOW);
  assert.match(tr.detail, /reaches a level on any day/);
  assert.equal(tr.chance, undefined);
  // A Kalshi monthly title that names AAA in its rules.
  assert.ok(matchGasQuestion({ title: "Will average gas prices be above $3.30?", rules: "If the national average price of regular gas, according to AAA, is above $3.30 on Dec 31, 2026, the market resolves to Yes." }));
});

test("Kalshi's yearly high / low gas questions are read as reaching a level, not one day's figure", () => {
  assert.deepEqual(matchGasQuestion({ title: "Will average gas prices be above or below $4 by Dec 31, 2025?", rules: "AAA national average price of regular gas" }), { touch: true });
});

test("questions that must NOT match", () => {
  for (const over of [
    { title: "Natural Gas (NG) Up or Down on December 2?", rules: "Resolves per CME NG futures." },
    { title: "What will Natural Gas (NG) hit in December 2026?", rules: "Resolves per the front-month contract." },
    { title: "Will average gas prices in California be above $5?", rules: "According to AAA's California average." },
    { title: "Will average gas prices be above $3.30?", rules: "If the Texas average price of regular gas, according to AAA, is above $3.30." },
    { title: "Gas prices on December 2?", rules: "Resolves per the EIA weekly retail price." },
    { title: "Will ETH gas fees be above 20 gwei?", rules: "Per Etherscan; AAA not involved." },
    { title: "Diesel prices on December 2?", rules: "AAA national average diesel." },
    { title: "Will Congress suspend the federal gas tax?", rules: "AAA" },
    { title: "Will average gas prices be above or below $5 by Dec 31, 2025?", rules: "Per AAA, gasprices.aaa.com/?state=CA, national" },
    { title: "Will gas prices be higher in January than December?", rules: "AAA national average" },
  ]) assert.equal(matchGasQuestion(over), null, over.title);
});
