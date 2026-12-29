// The registered rules on made-up companies, each through the site's own reader of an SEC file: what is wrong reads as
// not known or is mended from a filed figure, what is right stays, and the figures as filed come back exactly.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFundamentals, type Fundamentals } from "../outside/sec-facts.ts";
import { valueFacts } from "../value/facts.ts";
import { figuresOf, type ValueInput } from "../value/score.ts";
import { settled, type OtherQuarter } from "../sig19/revenue.ts";
import { figuresSettled, mostQuarters, notKnown, putBackFigures, secondSourceOdd } from "./figures.ts";

type Row = { start?: string; end: string; val: number; form: string; filed: string };
const QE = ["03-31", "06-30", "09-30", "12-31"], QS = ["01-01", "04-01", "07-01", "10-01"], FILED = ["05-01", "08-01", "11-01", "02-15"];
const filedOn = (y: number, q: number) => `${q === 3 ? y + 1 : y}-${FILED[q]}`;
/** Three-month figures for quarters 1 to 3, the year so far, and the year: the fourth quarter is never filed, as most companies do. */
const flow = (at: (y: number, q: number) => number, whole = 1): Row[] => [2024, 2025, 2026].flatMap((y) => [0, 1, 2, 3].filter((q) => y < 2026 || q < 3).flatMap((q): Row[] => {
  const so = [0, 1, 2, 3].slice(0, q + 1).reduce((a, i) => a + at(y, i), 0) * whole, form = q === 3 ? "10-K" : "10-Q", filed = filedOn(y, q), end = `${y}-${QE[q]}`;
  return [...(q < 3 ? [{ start: `${y}-${QS[q]}`, end, val: at(y, q), form, filed }] : []), ...(q > 0 ? [{ start: `${y}-01-01`, end, val: so, form, filed }] : [])];
}));
const point = (at: (y: number, q: number) => number | null): Row[] => [2024, 2025, 2026].flatMap((y) => [0, 1, 2, 3].filter((q) => (y < 2026 || q < 3) && at(y, q) != null).map((q) => ({ end: `${y}-${QE[q]}`, val: at(y, q)!, form: q === 3 ? "10-K" : "10-Q", filed: filedOn(y, q) })));
const SALES = "RevenueFromContractWithCustomerExcludingAssessedTax";
type Tags = Record<string, Row[]>;
const BASE: Tags = {
  [SALES]: flow(() => 100e6), NetIncomeLoss: flow(() => 10e6), OperatingIncomeLoss: flow(() => 14e6), NetCashProvidedByUsedInOperatingActivities: flow(() => 12e6),
  PaymentsToAcquirePropertyPlantAndEquipment: flow(() => 3e6), CashAndCashEquivalentsAtCarryingValue: point(() => 50e6), Assets: point(() => 1000e6), StockholdersEquity: point(() => 400e6), LongTermDebt: point(() => 300e6),
};
const EPS = { EarningsPerShareDiluted: flow(() => 0.5) }, COUNT = { WeightedAverageNumberOfDilutedSharesOutstanding: [2024, 2025, 2026].flatMap((y) => [0, 1, 2].map((q) => ({ start: `${y}-${QS[q]}`, end: `${y}-${QE[q]}`, val: 20e6, form: "10-Q", filed: filedOn(y, q) }))) };
const file = (over: Tags = {}, drop: string[] = []) => ({ entityName: "Made Up", facts: { dei: {}, "us-gaap": Object.fromEntries(Object.entries({ ...BASE, ...EPS, ...COUNT, ...over }).filter(([t]) => !drop.includes(t)).map(([t, rows]) => [t, { units: { [t.includes("PerShare") ? "USD/shares" : t.startsWith("Weighted") ? "shares" : "USD"]: rows } }])) } });
const copy = (j: unknown) => ({ data: parseFundamentals(j), value: valueFacts(j, "2026-12-01") });
type C = ReturnType<typeof copy>;
const run = (j: unknown, splits: Array<{ day: string; ratio: number }> = []): C => {
  const c = copy(j), before = JSON.stringify(c), out = figuresSettled(c, splits);
  assert.equal(JSON.stringify(c), before, "the copy handed in is not changed");
  assert.deepEqual(JSON.parse(JSON.stringify(putBackFigures(out))), JSON.parse(before), "the figures as filed come back exactly");
  assert.deepEqual(figuresSettled(out, splits), out, "worked again it is the same");
  return out;
};
const q = (d: Fundamentals, end: string) => d.quarters.find((p) => p.end === end)!;

test("a company whose filings agree is not touched", () => {
  const out = run(file());
  assert.equal(out.data.wrong, undefined);
  assert.deepEqual([out.data.ttm.netIncome, out.data.ttm.eps, out.data.latest!.totalDebt], [40e6, 2, 300e6]);
});

test("four quarters that miss the filed year are not known, and the twelve months with them", () => {
  // The quarters were filed for a part of the business; the year holds it all and the nine months are missing.
  const rows = flow(() => 10e6).filter((r) => !(r.end === "2025-09-30" && r.start === "2025-01-01")).map((r) => (r.end === "2025-12-31" ? { ...r, val: 90e6 } : r));
  const direct: Row = { start: "2025-10-01", end: "2025-12-31", val: 10e6, form: "10-K", filed: "2026-02-15" };
  const out = run(file({ NetIncomeLoss: [...rows, direct] }));
  assert.equal(out.data.ttm.netIncome, null);
  assert.equal(q(out.data, "2025-12-31").netIncome, null);
  assert.equal(q(out.data, "2026-09-30").netIncome, 10e6, "the quarters of the next year stand");
  assert.match(notKnown(out.data, "netIncome")!, /do not add up/);
  assert.equal(out.data.ttm.operatingCashFlow, 48e6, "each figure on its own");
  assert.equal(out.value!.quality.fscore, null);
});

test("a quarter filed with the whole year's figure is the year less the three others", () => {
  const direct: Row = { start: "2025-10-01", end: "2025-12-31", val: 40e6, form: "10-K", filed: "2026-02-15" };
  const out = run(file({ NetIncomeLoss: [...BASE.NetIncomeLoss, direct] }));
  assert.deepEqual([q(out.data, "2025-12-31").netIncome, out.data.ttm.netIncome, out.data.wrong!.mended], [10e6, 40e6, ["netIncome"]]);
  assert.equal(notKnown(out.data, "netIncome"), null);
});

test("nine months filed again after the year make the fourth quarter not known, though the four then add up", () => {
  // A business was sold: every period to September 2025 is filed again at 60% of the size with the next year's reports.
  const again = (rows: Row[]) => [...rows, ...rows.filter((r) => r.end.startsWith("2025") && r.end < "2025-12").map((r) => ({ ...r, val: r.val * 0.6, filed: "2026-11-01" }))];
  const out = run(file({ [SALES]: again(BASE[SALES]), OperatingIncomeLoss: again(BASE.OperatingIncomeLoss) }));
  const filed = putBackFigures(out).data;
  assert.equal(q(filed, "2025-12-31").revenue, 220e6);
  assert.ok(Math.abs(filed.quarters.filter((p) => p.end.startsWith("2025")).reduce((a, p) => a + p.revenue!, 0) - 400e6) < 1, "the sum cannot show it");
  assert.deepEqual([q(out.data, "2025-12-31").revenue, out.data.ttm.revenue, q(out.data, "2025-12-31").operatingIncome], [null, null, null]);
  assert.match(notKnown(out.data, "revenue")!, /restated/);
  assert.equal(out.data.ttm.netIncome, 40e6);
  assert.deepEqual(filed.mixed, { revenue: ["2025-12-31"], operatingIncome: ["2025-12-31"] });
});

test("a year filed again without its nine months is the same fault, and both filed again is none", () => {
  const year = (rows: Row[]) => [...rows, ...rows.filter((r) => r.end === "2025-12-31").map((r) => ({ ...r, val: r.val * 0.6, filed: "2026-11-20" }))];
  assert.deepEqual(copy(file({ [SALES]: year(BASE[SALES]) })).data.mixed, { revenue: ["2025-12-31"] });
  const both = [...BASE[SALES], ...BASE[SALES].filter((r) => r.end.startsWith("2025")).map((r) => ({ ...r, val: r.val * 0.6, filed: "2026-11-20" }))];
  assert.equal(copy(file({ [SALES]: both })).data.mixed, undefined);
  const little = [...BASE[SALES], ...BASE[SALES].filter((r) => r.end === "2025-09-30").map((r) => ({ ...r, val: r.val * 1.03, filed: "2026-11-01" }))];
  assert.equal(copy(file({ [SALES]: little })).data.mixed, undefined, "a small correction passes");
});

test("profit a share across a ten for one split: worked again on the newest share count, and hidden when it cannot be", () => {
  // The split came in January 2026: the 2025 quarters are filed at 5.00 a share on 2 million, the 2026 ones at 0.50 on 20 million.
  const eps = flow((y) => (y < 2026 ? 5 : 0.5)), counts = COUNT.WeightedAverageNumberOfDilutedSharesOutstanding.map((r) => (r.end < "2026" ? { ...r, val: 2e6 } : r));
  const j = file({ EarningsPerShareDiluted: eps, WeightedAverageNumberOfDilutedSharesOutstanding: counts });
  assert.equal(copy(j).data.ttm.eps, 6.5);
  const out = run(j, [{ day: "2026-01-20", ratio: 10 }]);
  assert.ok(Math.abs(out.data.ttm.eps! - 2) < 1e-9);
  assert.deepEqual(out.data.wrong!.mended, ["eps"]);
  const none = run(file({ EarningsPerShareDiluted: eps }, ["WeightedAverageNumberOfDilutedSharesOutstanding"]));
  assert.equal(none.data.ttm.eps, null);
  assert.match(notKnown(none.data, "eps")!, /share split/);
});

test("a debt that is only the part due within a year is not known, and the value score does not read it as no debt", () => {
  const long = point((y, k) => (y === 2026 && k === 2 ? null : 300e6)), due = point((y, k) => (y === 2026 && k === 2 ? 20e6 : null));
  const out = run(file({ LongTermDebt: long, LongTermDebtCurrent: due }));
  assert.equal(putBackFigures(out).data.latest!.totalDebt, 20e6);
  assert.deepEqual([out.data.latest!.totalDebt, out.data.latest!.netDebt], [null, null]);
  assert.match(notKnown(out.data, "debt")!, /only a part/);
  // Paid down with the assets that went: a true fall.
  const paid = run(file({ LongTermDebt: point((y, k) => (y === 2026 && k === 2 ? 40e6 : 300e6)), Assets: point((y, k) => (y === 2026 && k === 2 ? 740e6 : 1000e6)) }));
  assert.equal(paid.data.latest!.totalDebt, 40e6);
  const input = (c: C): ValueInput => ({ s: "MADEX", n: "Made Up", sector: "Technology", close: 20, day: "2026-12-11", fund: { ...c.data, shares: { value: 20e6, asOf: "2026-10-30", basis: "cover page" } }, secReadAt: null, facts: c.value, splits: [], months: null, monthsReadDay: null, dividend: null, forecast: null, signal: null });
  const a = figuresOf(input(out));
  assert.ok("row" in a);
  assert.deepEqual([a.row.ev, a.row.asOf.debtNotFiled], [null, false]);
  assert.match(a.row.ratios.evSales.why!, /^debt not known: /);
  const b = figuresOf(input(paid));
  assert.ok("row" in b && b.row.ev === 390e6);
});

test("audit31: sales worked out below zero are not known, nor the twelve months that add them, nor a year filed with one quarter's figure", () => {
  // The first quarter of 2025 filed as the whole year: the fourth quarter works out at 100 - 330.
  const sales = flow((_, k) => 100e6 + k * 10e6), wrong = (v: number) => file({ [SALES]: sales.map((r) => (r.start === "2025-01-01" && r.end === "2025-12-31" ? { ...r, val: v } : r)) });
  const out = run(wrong(100e6));
  assert.deepEqual([q(out.data, "2025-12-31").revenue, out.data.ttm.revenue, out.data.years.find((y) => y.end === "2025-12-31")!.revenue], [null, null, null]);
  assert.match(notKnown(out.data, "revenue")!, /comes out below zero/);
  assert.equal(q(out.data, "2026-03-31").revenue, 100e6, "the quarters it filed stand");
  // A year that is too small but no quarter's figure stands as filed; the quarter does not.
  const small = run(wrong(200e6));
  assert.deepEqual([q(small.data, "2025-12-31").revenue, small.data.ttm.revenue, small.data.years.find((y) => y.end === "2025-12-31")!.revenue], [null, null, 200e6]);
  assert.equal(run(wrong(460e6)).data.wrong, undefined);
});

test("audit31: a rise in assets does not explain a fall in debt; assets sold or shares issued do", () => {
  const last = (now: number, before: number) => point((y, k) => (y === 2026 && k === 2 ? now : before));
  const debt = (assets: number, equity: number) => run(file({ LongTermDebt: last(20e6, 300e6), Assets: last(assets, 1000e6), StockholdersEquity: last(equity, 400e6) })).data;
  const grew = debt(1200e6, 410e6);
  assert.equal(grew.latest!.totalDebt, null, "assets rose by 200 million, so nothing was paid out of them");
  assert.match(notKnown(grew, "debt")!, /only a part/);
  assert.equal(debt(800e6, 400e6).latest!.totalDebt, 20e6, "200 million of assets went");
  assert.equal(debt(1000e6, 600e6).latest!.totalDebt, 20e6, "200 million of shares were issued");
  assert.equal(debt(800e6, 100e6).latest!.totalDebt, null, "the assets were lost, not used to repay");
});

test("audit31: a fourth quarter that does not fit the filed ones is not known until the copy holds the filing days", () => {
  // Costs of 6 a quarter; the year's operating income is of an older version, so the fourth quarter reads costs of 1.
  const tags = file({ GrossProfit: flow(() => 20e6), OperatingIncomeLoss: flow((y, k) => (y === 2025 && k === 3 ? 19e6 : 14e6)) });
  const now = copy(tags), old = { data: now.data, value: { ...now.value!, v: 2 } } as typeof now;
  assert.equal(q(figuresSettled(now).data, "2025-12-31").operatingIncome, 19e6, "a copy with the filing days is judged by them");
  const out = figuresSettled(old);
  assert.equal(q(out.data, "2025-12-31").operatingIncome, null);
  assert.match(notKnown(out.data, "operatingIncome")!, /next reading of its filings settles it/);
  assert.equal(q(figuresSettled({ data: out.data, value: now.value }).data, "2025-12-31").operatingIncome, 19e6, "the next read ends it");
  const plain = copy(file({ GrossProfit: flow(() => 20e6) }));
  assert.equal(figuresSettled({ data: plain.data, value: { ...plain.value!, v: 2 } } as typeof plain).data.wrong, undefined);
});

test("sales, a share count, an equity or a dividend filed in another unit are not known", () => {
  const out = run(file({ StockholdersEquity: point(() => 1100e6), WeightedAverageNumberOfDilutedSharesOutstanding: COUNT.WeightedAverageNumberOfDilutedSharesOutstanding.map((r) => ({ ...r, val: 20e3 })), [SALES]: BASE[SALES].map((r) => (r.end.endsWith("12-31") ? r : { ...r, val: r.val / 1000 })) }));
  assert.deepEqual([out.data.latest!.equity, out.data.ttm.revenue, q(out.data, "2026-06-30").dilutedShares], [null, null, null]);
  assert.deepEqual([out.data.wrong!.why.equity, out.data.wrong!.why.revenue, out.data.wrong!.why.dilutedShares], ["more than owned", "units", "units"]);
  const paid = { CommonStockDividendsPerShareDeclared: flow(() => 0.25), PaymentsOfDividendsCommonStock: flow(() => 200e6) };
  const off = run(file(paid));
  assert.deepEqual([off.data.payouts!.ttm!.dividendsPerShare, putBackFigures(off).data.payouts!.ttm!.dividendsPerShare], [null, 1]);
  assert.equal(run(file({ ...paid, PaymentsOfDividendsCommonStock: flow(() => 5e6) })).data.payouts!.ttm!.dividendsPerShare, 1);
});

test("a lender whose fees are read as its sales is set aside, a company with one large quarter is not", () => {
  const fees = file({ [SALES]: flow((_, k) => (k === 1 ? 30e6 : 8e6)) });
  assert.equal(settled(copy(fees), null).data.held!.why, "most");
  const quarters = (ni: number[]) => ni.map((n, i) => ({ end: `2026-0${i + 1}-28`, revenue: 100, netIncome: n, operatingCashFlow: 90 }));
  assert.equal(mostQuarters(quarters([10, 10, 500, 10, 10, 10])), false);
  assert.equal(mostQuarters(quarters([110, 110, 110, 110, 110])), false, "under six quarters is too few");
});

test("a second source that jumps by itself in the newest quarter does not hide the filed sales", () => {
  const quarters = copy(file()).data.quarters;
  const other = (last: number, before = 100e6): OtherQuarter[] => quarters.map((p, i) => ({ end: p.end, revenue: ((v) => ({ lo: v, hi: v }))(i === quarters.length - 1 ? last : i === quarters.length - 2 ? before : 100e6) }));
  assert.equal(secondSourceOdd(quarters, other(200e6)), true);
  assert.equal(settled(copy(file()), other(200e6)).data.held, undefined);
  assert.equal(secondSourceOdd(quarters, other(200e6, 200e6)), false);
  assert.equal(settled(copy(file()), other(200e6, 200e6)).data.held!.why, "second source");
});
