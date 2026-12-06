// Unit and scale checks across the parsers (sweep 3, 2026-12-06): percent against fraction, thousands separators and
// thousands-of-dollars tables, cents against dollars, and New York time. Each case is a fixture shaped like the
// source's own answer, so a parser that drifts by a factor of 100 or 1,000, or by a day at midnight, fails here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseMoney, parseStatements, STATEMENT_UNIT } from "./cheap-growth.ts";
import { parseListing } from "./explosive-board.ts";
import { fromKalshi } from "./bets.ts";
import { parseDay } from "./outside/binance.ts";
import { easternToUtc } from "./outside/release-calendar.ts";
import { newYorkNow } from "./nyse-calendar.ts";
import { parseNasdaqDividends } from "./catalysts.ts";
import { dayIn, ecbByCurrency } from "./data-quality.ts";
import { cashPile } from "./cash-pile.ts";

test("thousands separators, signs and unit suffixes in Nasdaq money cells", () => {
  assert.deepEqual(parseMoney("$1,234,567"), { value: 1_234_567, step: 0 });
  assert.deepEqual(parseMoney("-$1,070,732"), { value: -1_070_732, step: 0 });
  assert.deepEqual(parseMoney("($2,500)"), { value: -2_500, step: 0 });
  assert.equal(parseMoney("$1.2(B)")?.value, 1.2e9);
  assert.equal(parseMoney("$45(M)")?.value, 45e6);
  assert.equal(parseMoney("1.234")?.value, 1.234, "a dot is a decimal point, never a thousands separator");
});

test("the quarterly statements are in thousands of dollars and come out in dollars", () => {
  assert.equal(STATEMENT_UNIT, 1000);
  const fixture = JSON.parse(readFileSync(new URL("./cheap-growth-fixtures/nasdaq-statements-SOUN.json", import.meta.url), "utf8"));
  const s = parseStatements(fixture)!;
  assert.equal(s[3].cash, 207_579_000, "the page's $207,579 is $207.6 million, not $207,579");
  // A cash pile in dollars: a company of this size has hundreds of millions, never hundreds of thousands.
  const cp = cashPile(s.map((q) => ({ end: q.end, cash: q.cash, shortTerm: q.shortTerm, ocf: q.ocf, debt: q.debt ?? null })), "2026-12-06")!;
  assert.ok(cp.now > 1e8 && cp.now < 1e9);
});

test("percent against fraction: the listing's pctchange and Binance's change are percents turned into fractions", () => {
  const rows = [{ symbol: "ABC", lastsale: "$1,234.50", pctchange: "-3.21%", volume: "1,200,000", marketCap: "12,345,678,901", sector: "Technology", industry: "Software", name: "ABC Inc. Common Stock" }];
  const l = parseListing({ data: { rows } }, 1)!.get("ABC")!;
  assert.equal(l.price, 1234.5);
  assert.ok(Math.abs(l.chg! - -0.0321) < 1e-12);
  assert.equal(l.vol, 1_200_000);
  assert.equal(l.cap, 12_345_678_901);
  assert.equal(parseDay({ highPrice: "101", lowPrice: "99", priceChangePercent: "2.5" })!.change, 0.025);
});

test("cents against dollars: Kalshi's _dollars fields are prices between 0 and 1; Nasdaq's dividend is dollars a share", () => {
  const bets = fromKalshi({ event_ticker: "E", title: "Will it rain", markets: [{ status: "active", ticker: "E-1", yes_bid_dollars: "0.4500", yes_ask_dollars: "0.4700", last_price_dollars: "0.4600", volume_fp: "10" }] });
  assert.equal(bets.length, 1);
  assert.equal(bets[0].bid, 0.45);
  assert.equal(bets[0].ask, 0.47);
  assert.ok(bets[0].price! > 0 && bets[0].price! < 1);
  assert.equal(parseNasdaqDividends({ data: { dividends: { rows: [{ exOrEffDate: "12/12/2026", amount: "$0.26", paymentDate: "01/02/2027" }] } } })?.amount, 0.26);
});

test("currencies: the ECB quotes units per euro, the same way round as Yahoo's EURUSD=X", () => {
  const ecb = ecbByCurrency(JSON.parse(readFileSync(new URL("./data-quality-fixtures/ecb-exr-2026-12-06.json", import.meta.url), "utf8")));
  const usd = ecb.get("USD")!.at(-1)!.close;
  const jpy = ecb.get("JPY")!.at(-1)!.close;
  assert.ok(usd > 0.8 && usd < 1.6, "dollars per euro, not euros per dollar inverted");
  assert.ok(jpy > 100, "yen per euro");
});

test("New York time: release times, the session day at midnight UTC, and daylight saving", () => {
  assert.equal(new Date(easternToUtc("2026-12-10", 8, 30)).toISOString(), "2026-12-10T13:30:00.000Z", "8:30 ET in winter is 13:30 UTC");
  assert.equal(new Date(easternToUtc("2026-07-15", 8, 30)).toISOString(), "2026-07-15T12:30:00.000Z", "8:30 ET in summer is 12:30 UTC");
  assert.equal(newYorkNow(Date.parse("2026-12-05T02:00:00Z")).day, "2026-12-04", "9 pm in New York is still the 4th");
  assert.equal(newYorkNow(Date.parse("2026-12-05T02:00:00Z")).minute, 21 * 60);
  assert.equal(dayIn(Date.parse("2026-12-04T05:00:00Z"), "America/New_York"), "2026-12-04", "Alpaca's daily bar stamp is midnight New York");
});
