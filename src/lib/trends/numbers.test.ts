// earn8: the finder of trends in reported figures on made-up companies: every kind once, and every trap that must not make a trend.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HISTORY_KEYS, type HistoryRow } from "../filings/history.ts";
import { moreRows } from "./figures-more.ts";
import type { FigureRow } from "./figures.ts";
import { JUDGED_NOW, KINDS, SIDE, grossMargin, knownDay, leftOut, quartersOf, readAt, unbroken, type Kind } from "./numbers.ts";

const END = (i: number) => new Date(Date.UTC(2019, 3 + 3 * i, 0)).toISOString().slice(0, 10);
const plus = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);
const M = 1e6, TAG = "Revenues";
type Made = { sales?: number[]; ni?: number[]; cfo?: number[]; gm?: number[]; shares?: number[]; equity?: number[] };
const row = (i: number, m: Made, day = plus(END(i), 40)): HistoryRow => {
  const v = HISTORY_KEYS.map(() => null as number | null), set = (k: (typeof HISTORY_KEYS)[number], x: number | undefined) => { v[HISTORY_KEYS.indexOf(k)] = x ?? null; };
  const s = m.sales?.[i], ni = m.ni?.[i] ?? 5, cfo = m.cfo?.[i] ?? 9, assets = 200;
  set("ttm_rev", s == null ? undefined : s * M); set("ttm_ni", ni * M); set("ttm_cfo", cfo * M); set("shares_out", (m.shares?.[i] ?? 50) * M); set("equity", (m.equity?.[i] ?? 80) * M);
  if (m.gm && s != null) { set("asset_growth", 0); set("accruals", (ni - cfo) / assets); set("gross_prof", (m.gm[i] * s) / assets); }
  return [day, END(i), END(i), v, s == null ? {} : { [TAG]: s * M }];
};
const flat = (x: number) => Array(9).fill(x) as number[], base: Made = { sales: flat(100) };
const read = (m: Made, months: Array<number | null> = []) => { const qs = quartersOf(Array.from({ length: 9 }, (_, i) => row(i, { ...base, ...m })), months.map((x, i) => ({ filed: plus(END(i), 40), end: END(i), months: x }))); return readAt(qs, 8); };
const kinds = (r: ReturnType<typeof read>) => r.found.map((f) => f.kind);

test("a company where nothing changes shows nothing, and every kind has a side", () => {
  assert.deepEqual(kinds(read({ gm: flat(0.4) })), []);
  assert.ok(KINDS.every((k) => SIDE[k]) && JUDGED_NOW.every((k) => KINDS.includes(k)));
});
test("sales growing faster and more slowly, against the same twelve months a year before", () => {
  const up = read({ sales: [100, 100, 100, 100, 102, 105, 109, 113, 118] });
  assert.deepEqual(kinds(up), ["sales-faster"]); assert.ok(Math.abs(up.found[0].from.x! - (102 / 100 - 1)) < 1e-9 && Math.abs(up.found[0].to.x! - (118 / 102 - 1)) < 1e-9); assert.equal(up.found[0].to.end, END(8)); assert.equal(up.found[0].to.day, plus(END(8), 40));
  assert.deepEqual(kinds(read({ sales: [100, 105, 110, 115, 120, 122, 123, 124, 124] })), ["sales-slower"]);
  assert.deepEqual(kinds(read({ sales: [100, 90, 80, 70, 60, 58, 56, 54, 52] })), [], "still falling, only more slowly, is no growth");
});
test("a purchase that makes the growth in one quarter is no trend, nor are sales too small to say", () => {
  const r = read({ sales: [100, 100, 100, 100, 100, 100, 100, 101, 140] }); assert.deepEqual(kinds(r), []); assert.equal(r.caught["sales-faster"], "lone");
  assert.deepEqual(kinds(read({ sales: [1, 1, 1, 1, 1.02, 1.05, 1.09, 1.13, 1.18] })), []);
});
test("gross margin up and down; one quarter's leap is caught", () => {
  const gm = (...x: number[]) => [0.4, 0.4, 0.4, 0.4, ...x];
  assert.deepEqual(kinds(read({ gm: gm(0.4, 0.41, 0.42, 0.43, 0.44) })), ["gross-better"]); assert.deepEqual(kinds(read({ gm: gm(0.4, 0.39, 0.38, 0.37, 0.36) })), ["gross-worse"]);
  assert.equal(read({ gm: gm(0.4, 0.4, 0.4, 0.401, 0.45) }).caught["gross-better"], "lone");
  const v = row(0, { sales: [100], gm: [0.37] })[3]; assert.ok(Math.abs(grossMargin(v)! - 0.37) < 1e-6, "worked out of the stored ratios");
});
test("first profit and first loss; a one-time item that cash does not follow is caught", () => {
  assert.deepEqual(kinds(read({ ni: [-9, -9, -9, -9, -8, -6, -4, -2, 1], cfo: [3, 3, 3, 3, 3, 3, 4, 5, 6] })), ["first-profit"]);
  assert.deepEqual(kinds(read({ ni: [9, 9, 9, 9, 8, 6, 4, 2, -1], cfo: [9, 9, 9, 9, 8, 7, 6, 5, 3] })), ["first-loss"]);
  assert.equal(read({ ni: [-9, -9, -9, -9, -9, -9, -9, -9, 20], cfo: flat(-9) }).caught["first-profit"], "lone"); assert.equal(read({ ni: [9, 9, 9, 9, 9, 9, 9, 9, -40], cfo: flat(12) }).caught["first-loss"], "lone");
  assert.deepEqual(kinds(read({ ni: [-9, -9, -9, -9, -8, 2, -4, -2, 1] })), [], "a profit within the year before is no first profit");
});
test("cash: the first year without a burn, and less than a year of cash left", () => {
  assert.deepEqual(kinds(read({ cfo: [-9, -9, -9, -9, -8, -6, -4, -2, 1], ni: flat(-3) })), ["cash-turned"]);
  const low = read({ cfo: flat(-9), ni: flat(-9) }, [30, 28, 26, 24, 22, 18, 14, 12, 9]); assert.deepEqual(kinds(low), ["cash-low"]); assert.deepEqual([low.found[0].from.x, low.found[0].to.x], [22, 9]);
  assert.deepEqual(kinds(read({ cfo: flat(-9), ni: flat(-9) }, flat(10))), [], "always short is nothing new");
  assert.equal(read({ cfo: [5, 5, 5, 5, 2, -3, -5, -6, -8], ni: flat(-9) }, [null, null, null, null, null, 40, 20, 14, 9]).found[0].from.x, null);
});
test("share count: more, fewer, one sale and a split", () => {
  assert.deepEqual(kinds(read({ shares: [50, 50, 50, 50, 50, 51, 52, 53, 54] })), ["shares-more"]); assert.deepEqual(kinds(read({ shares: [50, 50, 50, 50, 50, 49.5, 49, 48.5, 48] })), ["shares-fewer"]);
  assert.equal(read({ shares: [50, 50, 50, 50, 50, 50.2, 50.3, 50.4, 60] }).caught["shares-more"], "lone"); assert.equal(read({ shares: [50, 50, 50, 50, 50, 51, 52, 53, 106] }).caught["shares-more"], "split");
});
test("a changed year end ends the line, a corrected figure silences it, and the first figure filed stands", () => {
  const s = [100, 100, 100, 100, 102, 105, 109, 113, 118], rows = s.map((_, i) => row(i, { sales: s }));
  const gap = rows.filter((_, i) => i !== 4), qs = quartersOf(gap); assert.equal(unbroken(qs, 7), 4); assert.deepEqual(readAt(qs, 7).found, []);
  const later = [...rows.slice(0, 7), row(6, { sales: s.map((x) => 1.2 * x) }, plus(END(6), 60)), ...rows.slice(7)], q2 = quartersOf(later);
  assert.equal(q2[6].sales[TAG][0], 109 * M); assert.equal(q2[6].corrected, plus(END(6), 60)); assert.equal(readAt(q2, 8).caught["sales-faster"], "corrected");
  assert.equal(knownDay(quartersOf(rows), 8), plus(END(8), 40)); assert.equal(knownDay(qs, 7), null);
});
test("the kept figures: goods, money owed, debt due and plant, on what no older store held", () => {
  const s = [100, 100, 100, 100, 100, 101, 102, 103, 104], kept = (goods: number[], owed: number[], due: number[], plant: number[]): FigureRow[] => s.map((x, i) => [plus(END(i), 40), END(i), { [TAG]: x * M }, [5 * M, plant[i] * M, goods[i] * M, owed[i] * M, due[i] * M, 20 * M, null, null, null]]);
  const has = (rows: FigureRow[]) => readAt(quartersOf([], [], rows), 8).found.map((f) => f.kind), f = flat;
  assert.deepEqual(has(kept(f(10), f(10), f(5), f(4))), []);
  assert.deepEqual(has(kept([10, 10, 10, 10, 10, 11, 12, 13, 14], f(10), f(5), f(4))), ["goods-up"]); assert.deepEqual(has(kept(f(10), [10, 10, 10, 10, 10, 9.5, 9, 8.5, 8], f(5), f(4))), ["owed-down"]);
  assert.deepEqual(has(kept(f(10), f(10), [5, 5, 5, 5, 5, 5, 5, 25, 30], f(4))), ["due-over"]); assert.deepEqual(has(kept(f(10), f(10), f(5), [4, 4, 4, 4, 4, 4.4, 4.8, 5.2, 5.6])), ["plant-more"]);
});
test("banks, insurers, funds, trusts, shells and companies without an industry are left out; others are not", () => {
  for (const s of ["Major Banks", "Life Insurance", "Property-Casualty Insurers", "Real Estate Investment Trusts", "Investment Managers", "Finance: Consumer Services", "Savings Institutions", "Blank Checks", "", null]) assert.ok(leftOut(s), String(s));
  for (const s of ["Semiconductors", "Homebuilding", "Rental/Leasing Companies", "Precious Metals", "Oil & Gas Production"]) assert.ok(!leftOut(s), s);
});
test("five more figures out of the SEC file, each as known on the day of its own paper", () => {
  const facts = (tag: string, unit: string, pts: Array<[string | null, string, number, string]>) => ({ [tag]: { units: { [unit]: pts.map(([start, end, val, filed]) => ({ ...(start ? { start } : {}), end, val, filed, accn: "x", form: "10-K" })) } } });
  const y = (v: number): Array<[string, string, number, string]> => [["2020-01-01", "2020-12-31", v, "2021-02-20"], ["2021-01-01", "2021-12-31", v * 1.1, "2022-02-20"]], at = (v: number): Array<[null, string, number, string]> => [[null, "2020-12-31", v, "2021-02-20"], [null, "2021-12-31", v, "2022-02-20"]];
  const raw = { cik: 1, facts: { "us-gaap": { ...facts("Revenues", "USD", y(1000)), ...facts("CostOfRevenue", "USD", y(600)), ...facts("OperatingIncomeLoss", "USD", y(100)), ...facts("NetCashProvidedByUsedInOperatingActivities", "USD", y(150)), ...facts("Assets", "USD", at(5000)), ...facts("StockholdersEquity", "USD", at(3000)) }, dei: facts("EntityCommonStockSharesOutstanding", "shares", [[null, "2021-02-10", 70, "2021-02-20"], [null, "2022-02-10", 77, "2022-02-20"]]) } };
  assert.deepEqual(moreRows(raw), [["2021-02-20", "2020-12-31", [150, 1000, 0.4, 0.1, 70, 3000]], ["2022-02-20", "2021-12-31", [165, 1100, 0.4, 0.1, 77, 3000]]]);
  const all: Kind[] = ["operating-better", "operating-worse"]; assert.ok(all.every((k) => !JUDGED_NOW.includes(k)));
});
