// A share count that is not of what is priced leaves no market value, on the stock page, on Undervalued and under $10.
import { test } from "node:test";
import assert from "node:assert/strict";
import { contextRow, type SymbolContext } from "../cheap-context.ts";
import { valuation, type Fundamentals } from "../outside/sec-facts.ts";
import { figuresOf, type ValueInput } from "../value/score.ts";
import { countDoubt, countsApart, type ListedCount } from "./share-count.ts";
import { listedCounts } from "./share-count.server.ts";

const listed = (shares: number | null, depositary = false): ListedCount => ({ shares, day: "2026-12-02", depositary });
const count = (value: number, asOf = "2026-10-30") => ({ value, asOf });

test("the two counts agree within half as much again, either way, on one share basis", () => {
  assert.equal(countDoubt(count(140e6), listed(100e6)), null);
  assert.equal(countDoubt(count(70e6), listed(100e6)), null);
  assert.match(countDoubt(count(160e6), listed(100e6))!, /160,000,000 shares \(2026-10-30\) and the exchange's own list about 100,000,000 \(2026-12-02\)/);
  assert.match(countDoubt(count(20e6), listed(100e6))!, /does not count every share/);
  // A split between the two days, before or after the list was built.
  assert.equal(countsApart(count(10e6), listed(100e6), [{ day: "2026-11-10", ratio: 10 }]), 1);
  assert.equal(countsApart(count(1000e6, "2027-01-30"), listed(100e6), [{ day: "2026-12-20", ratio: 10 }]), 1);
  // A listed change of unknown kind in between: not compared.
  assert.equal(countDoubt(count(10e6), listed(100e6), [{ day: "2026-11-10", ratio: 6.665 }]), null);
  assert.equal(countDoubt(null, listed(1)), null);
  assert.equal(countDoubt(count(1), null), null);
});

test("depositary shares: one for one stands, several for one and unchecked do not, and no ratio is guessed", () => {
  assert.equal(countDoubt(count(100e6), listed(100e6, true)), null);
  const thirteen = countDoubt(count(1300e6), listed(100e6, true))!;
  assert.match(thirteen, /depositary shares/);
  assert.doesNotMatch(thirteen, /\b13\b/);
  assert.match(countDoubt(count(100e6), listed(null, true))!, /nothing on file checks the count/);
  assert.equal(countDoubt(count(100e6), listed(null)), null);
});

const period = (end: string) => ({ end, revenue: 100e6, netIncome: 10e6, epsDiluted: null, dilutedShares: null, operatingIncome: 14e6, derived: [] });
const fund = { entity: "Made Up", filed: "2026-11-01", tags: {}, quarters: ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"].map(period), years: [], shares: { value: 1300e6, asOf: "2026-10-30", basis: "cover page" },
  ttm: { end: "2026-09-30", basis: "four quarters", revenue: 400e6, netIncome: 40e6, eps: 0.4, operatingCashFlow: 50e6, freeCashFlow: 45e6 }, latest: { end: "2026-09-30", totalDebt: 0, netDebt: -50e6, cash: 50e6, equity: 300e6, totalAssets: 600e6 } } as unknown as Fundamentals;

test("the stock page: no market value and no ratio on it, P/E stands, and the reason is said", () => {
  const v = valuation(fund, 10, [], "2026-12-11", listed(100e6, true));
  assert.deepEqual([v.marketValue, v.priceToSales.value, v.priceToBook.value, v.fcfYield.value], [null, null, null, null]);
  assert.equal(v.priceToEarnings.value, 25);
  assert.match(v.basisNote!, /^Market value not clear: .*depositary shares/);
  const right = valuation(fund, 10, [], "2026-12-11", listed(1300e6, true));
  assert.deepEqual([right.marketValue, right.unclear], [13e9, null]);
});

test("Undervalued does not rank it, and says why", () => {
  const input = (l: ListedCount | null): ValueInput => ({ s: "MADEX", n: "Made Up", sector: "Technology", close: 10, day: "2026-12-11", fund, secReadAt: null, facts: null, splits: [], months: null, monthsReadDay: null, dividend: null, forecast: null, signal: null, listed: l });
  const a = figuresOf(input(listed(100e6, true)));
  assert.ok(!("row" in a) && /^market value not clear: /.test(a.why));
  assert.ok("row" in figuresOf(input(listed(1300e6))));
  assert.ok("row" in figuresOf(input(null)));
});

test("under $10: the list's own market value stands in, under its own name", () => {
  const stored = { chart: { at: 1, data: { last: 5, splits: [] } }, shares: { at: 1, data: { now: 1300e6, nowAsOf: "2026-10-30", yearAgo: null, yearAgoAsOf: null, growth: null } } } as unknown as SymbolContext;
  const row = (l: ListedCount) => contextRow("MADEX", stored, null, { sector: null, industry: null, capM: 500, listed: l }, null, "2026-12-11");
  assert.deepEqual([row(listed(100e6, true)).marketCap, row(listed(100e6, true)).marketCapBasis], [500e6, "list build"]);
  assert.deepEqual([row(listed(1300e6)).marketCap, row(listed(1300e6)).marketCapBasis], [6500e6, "shares × close"]);
});

test("the site's own lists are read once: depositary listings are marked, and most stocks have a count", async () => {
  const m = await listedCounts();
  const all = [...m.values()];
  assert.ok(all.filter((x) => x.depositary).length > 100);
  assert.ok(all.filter((x) => (x.shares ?? 0) > 0).length > 2000);
  assert.equal(await listedCounts(), m);
});
