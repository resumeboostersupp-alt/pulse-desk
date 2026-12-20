// tabs13: the share count a company is valued on. The live Undervalued list of 2026-12-18 valued Fox at 1 share (a 2019
// cover page), Chewy at 100 (2019), Houlihan Lokey at 0.6 million (2015) and CME at 67 million (2010): companies with
// several share classes whose newest undivided count is years old, or one class. Their market values read $0 to $75
// million, P/E 0.0 and free-cash-flow yields in the millions of percent.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FundPeriod, Fundamentals } from "../outside/sec-facts.ts";
import { coverShareCounts, parseFundamentals, valuation } from "../outside/sec-facts.ts";
import { ONE_CLASS_SHARE, classSafeShares, figuresOf, type ShareCount, type ValueInput } from "./score.ts";

const M = 1e6;
function period(end: string, p: Partial<FundPeriod> = {}): FundPeriod {
  return { end, form: "10-Q", revenue: null, grossProfit: null, operatingIncome: null, netIncome: null, epsDiluted: null, operatingCashFlow: null, capex: null, freeCashFlow: null, cash: null, totalDebt: null, netDebt: null, totalAssets: null, equity: null, sharesOutstanding: null, dilutedShares: null, grossMargin: null, operatingMargin: null, netMargin: null, derived: [], ...p };
}
const f = (shares: Fundamentals["shares"], diluted: number | null, end = "2026-09-30"): Pick<Fundamentals, "shares" | "quarters" | "years"> => ({ shares, quarters: [period(end, { dilutedShares: diluted })], years: [] });

test("a cover count far below the diluted average is one class: the diluted average is used and says why", () => {
  // CME-like: cover 66.6M, diluted 360M (66.6 / 360 = 0.185 < 0.25).
  const c = classSafeShares(f({ value: 66.6 * M, asOf: "2026-10-20", basis: "cover page" }, 360 * M), []);
  assert.equal(c?.value, 360 * M);
  assert.equal(c?.basis, "diluted average");
  assert.equal(c?.asOf, "2026-09-30");
  assert.match(c?.note ?? "", /one share class/);
  // Fox-like: one share.
  assert.equal(classSafeShares(f({ value: 1, asOf: "2026-10-31", basis: "cover page" }, 450 * M), [])?.value, 450 * M);
});

test("an ordinary cover count is kept: buybacks, issuance and a count at the bar's edge", () => {
  const keep = (v: number) => classSafeShares(f({ value: v, asOf: "2026-10-20", basis: "cover page" }, 100 * M), [])?.value;
  assert.equal(keep(97 * M), 97 * M);
  assert.equal(keep(ONE_CLASS_SHARE * 100 * M), ONE_CLASS_SHARE * 100 * M);
  assert.equal(keep(140 * M), 140 * M);
  // A diluted count is kept as it is; a balance-sheet count of one class (MIR: 18.75M against 256M) is replaced.
  assert.equal(classSafeShares(f({ value: 1 * M, asOf: "2026-09-30", basis: "diluted average" }, 100 * M), [])?.value, 1 * M);
  assert.equal(classSafeShares(f({ value: 18.75 * M, asOf: "2025-09-30", basis: "balance sheet" }, 255.662 * M, "2025-09-30"), [])?.value, 255.662 * M);
});

test("a reverse split the site holds between the period and the cover date keeps the smaller cover count", () => {
  // 1-for-10 on 2026-10-10: diluted 100M becomes 10M on the cover's basis; the cover's 10M is right.
  const c = classSafeShares(f({ value: 10 * M, asOf: "2026-10-20", basis: "cover page" }, 100 * M), [{ day: "2026-10-10", ratio: 0.1 }]);
  assert.equal(c?.value, 10 * M);
  assert.equal(c?.basis, "cover page");
});

test("a count over a year older than the newest diluted average is stale: Chewy's 2019 count of 100", () => {
  const c = classSafeShares(f({ value: 100, asOf: "2019-06-17", basis: "balance sheet" }, 420 * M, "2026-11-01"), []);
  assert.equal(c?.value, 420 * M);
  assert.match((c && c.value != null && c.note) || "", /older than the figures/);
  // A big count that is old is stale too (CME's 2010 cover page).
  assert.equal(classSafeShares(f({ value: 66.6 * M, asOf: "2010-02-17", basis: "cover page" }, 360 * M), [])?.value, 360 * M);
});

test("no comparison when the dates are 200 days to a year apart, or when there is no diluted average", () => {
  const cover = { value: 1 * M, asOf: "2026-10-20", basis: "cover page" as const };
  assert.equal(classSafeShares(f(cover, 100 * M, "2026-01-31"), [])?.value, 1 * M);
  assert.equal(classSafeShares(f(cover, null), [])?.value, 1 * M);
  assert.equal(classSafeShares(null, []), null);
  // A diluted period after the count's date is compared on the count's basis (a 2-for-1 between: 100M is 50M before it).
  assert.equal(classSafeShares(f({ value: 40 * M, asOf: "2026-06-30", basis: "balance sheet" }, 100 * M, "2026-09-30"), [{ day: "2026-08-01", ratio: 2 }])?.value, 40 * M);
  assert.equal((classSafeShares(f({ value: 10 * M, asOf: "2026-06-30", basis: "balance sheet" }, 100 * M, "2026-09-30"), [{ day: "2026-08-01", ratio: 2 }]) as ShareCount | null)?.basis, "diluted average");
});

test("the stock page's market value uses the same count", () => {
  const fund = { ...f({ value: 100, asOf: "2026-10-31", basis: "cover page" }, 420 * M), entity: null, ttm: { end: "2026-09-30", basis: "four quarters", revenue: 12_000 * M, netIncome: 200 * M, eps: 0.48, operatingCashFlow: null, freeCashFlow: 600 * M }, latest: null, filed: "2026-11-01", tags: {} } as unknown as Fundamentals;
  const v = valuation(fund, 26.31, [], "2026-12-18");
  assert.ok(v.marketValue != null && Math.abs(v.marketValue - 26.31 * 420 * M) < 1);
  assert.equal(v.shares?.basis, "diluted average");
});

test("cover counts filed per class in one filing are added up; a later filing for the same date wins", () => {
  const rows = [
    { end: "2026-10-31", val: 200 * M, form: "10-K", filed: "2026-11-10", accn: "0001-26-000001" },
    { end: "2026-10-31", val: 235 * M, form: "10-K", filed: "2026-11-10", accn: "0001-26-000001" },
    { end: "2026-07-31", val: 440 * M, form: "10-Q", filed: "2026-08-05", accn: "0001-26-000000" },
    { end: "2026-07-31", val: 441 * M, form: "10-Q/A", filed: "2026-08-20", accn: "0001-26-000009" },
  ];
  const m = coverShareCounts(rows);
  assert.equal(m.get("2026-10-31")?.val, 435 * M);
  assert.equal(m.get("2026-10-31")?.derived, true);
  assert.equal(m.get("2026-07-31")?.val, 441 * M);
  // The same value repeated in one filing is counted once; rows without an accession keep the first one.
  assert.equal(coverShareCounts([{ end: "2026-10-31", val: 5 * M, form: "10-K", filed: "2026-11-10", accn: "a" }, { end: "2026-10-31", val: 5 * M, form: "10-K", filed: "2026-11-10", accn: "a" }]).get("2026-10-31")?.val, 5 * M);
  assert.equal(coverShareCounts([{ end: "2026-10-31", val: 5 * M, form: "10-K", filed: "2026-11-10" }, { end: "2026-10-31", val: 7 * M, form: "10-K", filed: "2026-11-10" }]).get("2026-10-31")?.val, 5 * M);
});

test("parseFundamentals takes the summed cover count", () => {
  const json = { facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [
    { end: "2026-10-31", val: 200 * M, form: "10-K", filed: "2026-11-10", accn: "x1" },
    { end: "2026-10-31", val: 235 * M, form: "10-K", filed: "2026-11-10", accn: "x1" },
  ] } } }, "us-gaap": {} } };
  const p = parseFundamentals(json);
  assert.equal(p.shares?.value, 435 * M);
  assert.equal(p.shares?.basis, "cover page");
});

test("a diluted average that does not agree with profit over profit a share is not trusted (RPAY filed 83.5 billion)", () => {
  const bad = { shares: { value: 6.47 * M, asOf: "2018-06-18", basis: "balance sheet" as const }, years: [], quarters: [period("2026-09-30", { dilutedShares: 83_502 * M, netIncome: 10 * M, epsDiluted: 0.11 })] };
  const c = classSafeShares(bad, []);
  assert.equal(c?.value, null);
  assert.match((c && c.value == null && c.why) || "", /newest share count on file is from 2018-06-18/);
  // The same period with a diluted average that agrees (10M / 0.11 = 90.9M) is used.
  const good = { ...bad, quarters: [period("2026-09-30", { dilutedShares: 90 * M, netIncome: 10 * M, epsDiluted: 0.11 })] };
  assert.equal(classSafeShares(good, [])?.value, 90 * M);
  // An old count with no diluted average at all (Berkshire's 2011 class A count): no count.
  const brk = { shares: { value: 941_481, asOf: "2011-04-29", basis: "cover page" as const }, years: [], quarters: [period("2026-09-30")] };
  assert.equal(classSafeShares(brk, [])?.value, null);
  // A stored diluted average that disagrees is no count either (TEM-like 181,311).
  assert.equal(classSafeShares({ shares: { value: 181_311, asOf: "2026-09-30", basis: "diluted average" }, years: [], quarters: [period("2026-09-30", { dilutedShares: 181_311, netIncome: -50 * M, epsDiluted: -0.29 })] }, [])?.value, null);
});

test("figuresOf: a company with no usable count is not ranked and says why", () => {
  const fund = { entity: null, tags: {}, filed: "2026-11-01", latest: null, shares: { value: 941_481, asOf: "2011-04-29", basis: "cover page" }, years: [], quarters: [period("2026-09-30")], ttm: { end: "2026-09-30", basis: "four quarters", revenue: 100 * M, netIncome: 10 * M, eps: 1, operatingCashFlow: null, freeCashFlow: null } } as unknown as Fundamentals;
  const x = { s: "BRK-B", n: "Berkshire", sector: "Finance", close: 490, day: "2026-12-18", fund, secReadAt: null, facts: null, splits: [], months: null, monthsReadDay: null, dividend: null, forecast: null, signal: null } as unknown as ValueInput;
  const r = figuresOf(x);
  assert.ok("why" in r);
  assert.match((r as { why: string }).why, /^no share count to value it on: the newest share count on file is from 2011-04-29/);
});
