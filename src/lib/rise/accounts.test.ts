import assert from "node:assert/strict";
import { test } from "node:test";
import type { HistoryRow, SalesByTag } from "../filings/history.ts";
import { HISTORY_KEYS } from "../filings/history.ts";
import * as A from "./accounts.ts";

const none = () => 1;
type V = Partial<Record<(typeof HISTORY_KEYS)[number], number>>;
const row = (filed: string, end: string, v: V, sales?: SalesByTag, at: string | null = end): HistoryRow => [filed, end, at, HISTORY_KEYS.map((k) => v[k] ?? null), ...(sales ? [sales] : [])] as unknown as HistoryRow;
const good: V = { ttm_rev: 120, ttm_ni: 12, ttm_cfo: 15, share_chg_12m: Math.log(1.01), debt_assets: 0.2 };

test("a figure counts from the day after it was filed, and never before", () => {
  const rows = [row("2014-05-01", "2014-03-31", { ttm_rev: 100, ttm_ni: -5, ttm_cfo: 1 }), row("2015-05-01", "2015-03-31", good)];
  assert.equal(A.figuresAt(rows, "2015-05-01", none), null, "the day it was filed: still the old period, by then too old");
  const f = A.figuresAt(rows, "2015-05-02", none)!;
  assert.equal(f.filed, "2015-05-01"); assert.equal(f.end, "2015-03-31");
  assert.ok(Math.abs(f.salesGrowth! - 0.2) < 1e-12); assert.equal(f.profitBefore, -5);
  assert.equal(A.MARKS.find((m) => m.id === "turned")!.of(f), true);
  assert.equal(A.figuresAt(rows, "2016-05-01", none), null, "figures over 200 days old are not used");
});
test("the first filed value stands, on both sides, when a later paper changes it", () => {
  const rows = [row("2014-05-01", "2014-03-31", { ttm_rev: 100, ttm_ni: 5 }), row("2015-05-01", "2015-03-31", good), row("2015-06-01", "2014-03-31", { ttm_rev: 50 }), row("2015-06-02", "2015-03-31", { ...good, ttm_rev: 500, interest_cover: 9 })];
  const f = A.figuresAt(rows, "2015-07-01", none)!;
  assert.ok(Math.abs(f.salesGrowth! - 0.2) < 1e-12); assert.equal(f.sales, 120); assert.equal(f.filed, "2015-05-01");
  assert.equal(f.interestCover, 9, "a figure the first paper lacked comes from the next one");
});
test("sales: the largest heading; not known when less than what was made from them", () => {
  assert.equal(A.salesOf(row("2015-05-01", "2015-03-31", { ttm_rev: 8, ttm_ni: 5, ttm_cfo: 57 }, { Revenues: 100, OperatingLeasesIncomeStatementLeaseRevenue: 92 })), 100);
  assert.equal(A.salesOf(row("2015-05-01", "2015-03-31", { ttm_rev: 8, ttm_cfo: 57 })), null);
  assert.equal(A.salesOf(row("2015-05-01", "2015-03-31", { ttm_rev: 0 })), null);
});
test("a split is not an issue of shares", () => {
  const rows = [row("2015-05-01", "2015-03-31", { ...good, share_chg_12m: Math.log(2.02) })];
  assert.ok(Math.abs(A.figuresAt(rows, "2015-06-01", () => 2)!.shareChange! - 0.01) < 1e-12);
  assert.ok(Math.abs(A.figuresAt(rows, "2015-06-01", none)!.shareChange! - 1.02) < 1e-12);
});
test("splits are read from the two prices, and a cent's rounding is not one", () => {
  const f = A.splitsOf(["2015-01-02", "2015-06-01", "2015-06-02"], [10.004, 10, 10.1], [20, 20, 10.1]);
  assert.ok(Math.abs(f("2015-01-05", "2015-06-02") - 2) < 0.01); assert.equal(f("2015-01-05", "2015-06-01"), 1);
  assert.ok(Math.abs(f("2010-01-01", "2016-01-01") - 2) < 0.01, "before the first price: the first price");
});
test("all four marks: yes only when each is known, no as soon as one is missing", () => {
  const f = A.figuresAt([row("2014-05-01", "2014-03-31", { ttm_rev: 100, ttm_ni: 5 }), row("2015-05-01", "2015-03-31", good)], "2015-06-01", none)!;
  assert.equal(A.allFour(f), true);
  assert.equal(A.allFour({ ...f, salesGrowth: null }), null);
  assert.equal(A.allFour({ ...f, salesGrowth: null, cash: -1 }), false);
  assert.equal(A.allFour({ ...f, shareChange: 0.05 }), false);
});

const T = 800, flat = Array.from({ length: T }, () => 100);
const grow = (total: number) => Array.from({ length: T }, (_, t) => 50 * total ** (t / 756));
test("a long slow rise is steady: half as far again as SPY, ahead each year, no one day", () => {
  assert.equal(A.pathOf(grow(1.6), flat, 0)!.slow, true);
  assert.equal(A.pathOf(grow(1.4), flat, 0)!.slow, false);
  assert.equal(A.pathOf(grow(1.6), grow(1.6), 0)!.slow, false, "SPY did the same");
  const jump = flat.map((x, t) => (t < 300 ? x + t / 100 : 2 * x + t / 100)), p = A.pathOf(jump, flat, 0)!;
  assert.ok(p.lead > A.SLOW.lead && p.parts.every((x) => x > 0)); assert.equal(p.slow, false, "one day made it");
  const late = Array.from({ length: T }, (_, t) => (t <= 504 ? 100 - t / 100 : (100 - 5.04) * 2 ** ((t - 504) / 252)));
  assert.equal(A.pathOf(late, flat, 0)!.slow, false, "behind in two of the three years");
});
test("three years that cannot be read give nothing", () => {
  assert.equal(A.pathOf(grow(2), flat, T - 700), null);
  const holes = grow(2).map((x, t) => (t % 5 === 1 ? Number.NaN : x));
  assert.equal(A.pathOf(holes, flat, 0), null, "a fifth of the sessions missing");
  const end = grow(2); end[756] = Number.NaN;
  assert.equal(A.pathOf(end, flat, 0)!.slow, true, "a close at most four sessions before the end stands in");
});
