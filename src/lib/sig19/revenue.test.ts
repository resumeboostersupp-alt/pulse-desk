// sig19: the check on a kept copy's revenue, setting it aside and back, and the total-revenue rule on hand-made files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFundamentals, valuation, type Fundamentals } from "../outside/sec-facts.ts";
import { valueFacts } from "../value/facts.ts";
import { chooseRevenue, otherTwelveMonths, putBack, readByRule, setAside, settled, whyNotKnown, RULE_ON, type OtherQuarter, type RevTags } from "./revenue.ts";
import { heldOut, judge } from "./revenue.server.ts";

const E = ["2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const checked = (rev: Array<number | null>, ocf: Array<number | null>, years: Array<[number | null, number | null]> = []) => ({
  quarters: E.map((end, i) => ({ end, revenue: rev[i], operatingCashFlow: ocf[i] })),
  years: years.map(([revenue, netIncome], i) => ({ end: `${2023 + i}-12-31`, revenue, netIncome })),
});
const other = (lo: number, hi = lo, ends = E): OtherQuarter[] => ends.map((end) => ({ end, revenue: { lo, hi } }));
const four = <T,>(x: T) => [x, x, x, x];

test("revenue is not known when cash is above it every quarter, profit above it every year, or the second source is over 20% away", () => {
  assert.equal(whyNotKnown(checked(four(4), four(150)), null), "cash");
  assert.equal(whyNotKnown(checked(four(4), [150, 150, 150, 3]), null), null, "one ordinary quarter keeps it");
  assert.equal(whyNotKnown(checked(four(4), [150, 150, 150, null]), null), null, "a missing cash figure keeps it");
  assert.equal(whyNotKnown(checked([null, 4, 4, 4], four(150)), null), null, "three quarters are too few");
  assert.equal(whyNotKnown(checked(four(100), four(10), [[10, 30], [10, 20]]), null), "margin");
  assert.equal(whyNotKnown(checked(four(100), four(10), [[10, 30], [50, 20]]), null), null);
  assert.equal(whyNotKnown(checked(four(100), four(10), [[10, 30]]), null), null, "one odd year is not a pattern");
  assert.equal(whyNotKnown(checked(four(79), four(10)), other(100)), "second source");
  assert.equal(whyNotKnown(checked(four(121), four(10)), other(100)), "second source");
  assert.equal(whyNotKnown(checked(four(80), four(10)), other(100)), null, "exactly 20% passes");
  assert.equal(whyNotKnown(checked(four(79), four(10)), other(95, 105)), null, "a rounded range is measured from its near edge");
  assert.equal(whyNotKnown(checked(four(79), four(10)), other(100, 100, ["2024-12-31"])), null, "no quarter in common");
});

// A company's file: each tag's quarters of 2024 to 2026 (a year's four add up to its 10-K figure).
type Row = { start?: string; end: string; val: number; form: string; filed: string };
const QE = ["03-31", "06-30", "09-30", "12-31"], QS = ["01-01", "04-01", "07-01", "10-01"];
const flow = (v: number, last = 11): Row[] => [2024, 2025, 2026].flatMap((y, yi) => [0, 1, 2, 3].filter((q) => yi * 4 + q < last).map((q): Row => (q === 3
  ? { start: `${y}-01-01`, end: `${y}-12-31`, val: v * 4, form: "10-K", filed: `${y + 1}-02-15` }
  : { start: `${y}-${QS[q]}`, end: `${y}-${QE[q]}`, val: v, form: "10-Q", filed: `${y}-${["05", "08", "11"][q]}-01` })))
  .flatMap((r) => (r.form === "10-K" ? [r, { ...r, start: `${r.end.slice(0, 4)}-10-01`, val: v }] : [r]));
const CONTRACT = "RevenueFromContractWithCustomerExcludingAssessedTax";
const file = (tags: Record<string, number | Row[]>) => ({ entityName: "Made Up", facts: { dei: {}, "us-gaap": Object.fromEntries(Object.entries({ NetIncomeLoss: 40, NetCashProvidedByUsedInOperatingActivities: 60, ...tags }).map(([t, v]) => [t, { units: { USD: Array.isArray(v) ? v : flow(v) } }])) } });
const copy = (tags: Record<string, number | Row[]>) => { const j = file(tags); return { at: 1, data: parseFundamentals(j), value: valueFacts(j, "2026-12-01") }; };
const newest = (f: Fundamentals) => f.quarters.at(-1)!;

test("a landlord read with a sliver of its sales: every figure that rests on revenue is set aside, and comes back whole", () => {
  const c = copy({ [CONTRACT]: 4, OperatingLeaseLeaseIncome: 96, CostOfRevenue: 1 });
  assert.equal(newest(c.data).revenue, 4, "today's fixed order takes the contract tag");
  assert.equal(newest(c.data).grossProfit, 3);
  const s = settled(c, null, false);
  assert.equal(s.data.held?.why, "cash");
  for (const p of [...s.data.quarters, ...s.data.years]) assert.deepEqual([p.revenue, p.grossProfit, p.grossMargin, p.netMargin, p.operatingMargin], [null, null, null, null, null]);
  assert.equal(s.data.ttm.revenue, null);
  assert.equal(s.data.ttm.netIncome, 160, "profit stands");
  assert.deepEqual([...new Set(s.value!.years.map((y) => y.revenue))], [null]);
  assert.equal(s.value!.quality.fscore, null);
  assert.equal(valuation(s.data, 10).priceToSales.value, null);
  assert.deepEqual(putBack(s), c, "nothing is lost");
  assert.deepEqual(settled(s, null, false), s, "asked again, the same answer");
  assert.deepEqual(settled(settled(c, other(1000), false), null, false), s, "the reason follows what is known now");
});
test("gross profit a company files itself is kept", () => {
  const s = settled(copy({ [CONTRACT]: 4, GrossProfit: 3 }), null, false);
  assert.deepEqual([newest(s.data).revenue, newest(s.data).grossProfit, newest(s.data).grossMargin], [null, 3, null]);
});
test("the second source's twelve months need four quarters in a row", () => {
  const c = copy({ [CONTRACT]: 4 });
  assert.deepEqual(otherTwelveMonths(setAside(c, "cash", other(95, 105)).data.held), { end: "2026-09-30", lo: 380, hi: 420, source: "Nasdaq's company page" });
  assert.equal(otherTwelveMonths(setAside(c, "cash", other(95, 105, [E[0], E[2], E[3]])).data.held), null);
  assert.equal(setAside(c, "cash", null).data.held!.other, null);
  assert.equal(otherTwelveMonths(null), null);
});

const pick = (tags: Record<string, number | Row[]>) => { const x = chooseRevenue(copy(tags).data.revTags); return x && [x.kind, x.tags.join("+"), x.q["2026-09-30"]]; };
test("the rule: a stated total, else the sum of its parts, else contract revenue", () => {
  assert.deepEqual(pick({ [CONTRACT]: 100 }), ["contract", CONTRACT, 100]);
  assert.deepEqual(pick({ [CONTRACT]: 4, Revenues: 100 }), ["total stated", "Revenues", 100]);
  assert.deepEqual(pick({ [CONTRACT]: 100, Revenues: 90 }), ["contract", CONTRACT, 100], "a total below its own part is not a total");
  assert.deepEqual(pick({ [CONTRACT]: 100, Revenues: 99.5 })![0], "total stated", "within 1%");
  assert.deepEqual(pick({ [CONTRACT]: 100, Revenues: flow(300, 7) }), ["contract", CONTRACT, 100], "a tag the company stopped using is not chosen");
  assert.deepEqual(pick({ [CONTRACT]: 5, InterestAndDividendIncomeOperating: 80, NoninterestIncome: 20 }), ["bank", "InterestAndDividendIncomeOperating+NoninterestIncome", 100]);
  assert.deepEqual(pick({ [CONTRACT]: 5, InterestAndDividendIncomeOperating: 80 })![0], "contract", "a lender's total needs both parts");
  assert.deepEqual(pick({ PremiumsEarnedNet: 80, NetInvestmentIncome: 15, [CONTRACT]: 5 }), ["insurer", `PremiumsEarnedNet+NetInvestmentIncome+${CONTRACT}`, 100]);
  assert.deepEqual(pick({ [CONTRACT]: 4, OperatingLeaseLeaseIncome: 96 }), ["landlord", `OperatingLeaseLeaseIncome+${CONTRACT}`, 100]);
  assert.deepEqual(pick({ [CONTRACT]: 100, OperatingLeaseLeaseIncome: 5 }), ["contract", CONTRACT, 100], "a shop that sublets a little is not a landlord");
  assert.deepEqual(pick({ RegulatedAndUnregulatedOperatingRevenue: 100, [CONTRACT]: 97 })![2], 100);
  assert.equal(pick({}), null);
  assert.equal(chooseRevenue(undefined), null);
});
test("one measure for the whole series: a period it does not hold stays empty", () => {
  const c = copy({ [CONTRACT]: 4, Revenues: flow(100).filter((r) => r.end !== "2026-03-31") });
  const r = readByRule(c);
  assert.deepEqual(r.data.quarters.slice(-4).map((q) => q.revenue), [100, null, 100, 100]);
  assert.equal(r.data.ttm.revenue, null, "no twelve months from three quarters");
  assert.equal(r.data.tags.revenue, "Revenues");
  assert.equal(r.value!.years.at(-1)!.revenue, 400);
  assert.equal(c.data.quarters.at(-3)!.revenue, 4, "today's reading fills it from another tag");
});
test("by the rule the landlord's sales are whole, with cost and margins worked again; the rule is off", () => {
  assert.equal(RULE_ON, false);
  const c = copy({ [CONTRACT]: 4, OperatingLeaseLeaseIncome: 96, CostOfRevenue: 1 });
  const s = settled(settled(c, null, false), null, true);
  assert.equal(s.data.held, undefined);
  assert.deepEqual([newest(s.data).revenue, newest(s.data).grossProfit, newest(s.data).netMargin, s.data.ttm.revenue], [100, 99, 0.4, 400]);
  assert.deepEqual(settled(s, null, true), s);
});
test("a company read whole today reads the same by the rule", () => {
  const c = copy({ [CONTRACT]: 100, CostOfRevenue: 60 });
  assert.deepEqual(readByRule(c), c);
});
test("nothing kept is not a finite number, and the evidence is small", () => {
  const c = copy({ [CONTRACT]: 100, Revenues: 104, OperatingLeaseLeaseIncome: 4 });
  assert.ok(JSON.stringify(c.data.revTags as RevTags).length < 1_500);
  assert.doesNotMatch(JSON.stringify(settled(c, other(50), false)), /NaN|Infinity/);
});
test("the registered pass rule and halves", () => {
  const a = (compared: number, before: number, after: number, better: number, worse: number) => ({ compared, before, after, better, worse, noFigure: 0 });
  assert.equal(judge({ all: a(300, 250, 260, 12, 2), bySector: { X: a(100, 80, 78, 0, 2) } }).passed, true);
  assert.equal(judge({ all: a(300, 250, 260, 12, 2), bySector: { X: a(100, 80, 77, 0, 3) } }).noSectorFalls, false);
  assert.equal(judge({ all: a(300, 250, 257, 10, 3), bySector: {} }).fewWorse, false);
  assert.equal(judge({ all: a(300, 250, 250, 0, 0), bySector: {} }).passed, false);
  const odd = Array.from({ length: 1000 }, (_, i) => `T${i}`).filter(heldOut).length;
  assert.ok(odd > 430 && odd < 570, String(odd));
});

// audit30 (register 2026-12-28-audit30-year-and-quarters-disagree): made-up quarters of 2025 and 2026 and the years as filed.
const Q8 = ["2024-12-31", "2025-03-31", "2025-06-30", "2025-09-30", ...E];
const kept = (rev: Array<number | null>, years: Array<[string, number]>, ends = Q8) => {
  const c = copy({ [CONTRACT]: 100 }), p = c.data.quarters[0], y = c.data.years[0];
  const quarters = ends.map((end, i) => ({ ...p, end, revenue: rev[i], grossMargin: null, operatingMargin: null, netMargin: rev[i] ? 40 / rev[i]! : null }));
  const last = rev.slice(-4);
  return { ...c, value: null, data: { ...c.data, quarters, years: years.map(([end, revenue]) => ({ ...y, end, revenue, netMargin: y.netIncome! / revenue })), ttm: { ...c.data.ttm, end: ends.at(-1)!, revenue: last.every((x) => x != null) ? last.reduce<number>((a, x) => a + x!, 0) : null } } };
};
test("quarters that miss their filed year by over 5% take the twelve months with them, and nothing is lost", () => {
  // The nine months were restated to 120 after a sale, the year of 400 was not: the fourth quarter reads 280.
  const c = kept([100, 100, 100, 40, 280, 100, 100, 40], [["2024-12-31", 400], ["2025-12-31", 400]]);
  const s = settled(c, other(100), false);
  assert.equal(s.data.held?.why, "year", "named before the second source, whose fourth quarter is made the same way");
  assert.equal(s.data.held?.other, null);
  assert.equal(s.data.ttm.revenue, null);
  assert.ok(s.data.quarters.every((q) => q.revenue == null && q.netMargin == null));
  assert.equal(valuation(s.data, 10).priceToSales.value, null);
  assert.deepEqual(putBack(s), c);
  assert.deepEqual(settled(s, other(100), false), s);
  assert.equal(settled(kept([100, 100, 100, 100, 120, 100, 100, 100], [["2025-12-31", 400]]), null, false).data.held, undefined, "exactly 5% passes");
  assert.equal(settled(kept([100, 100, 100, 100, 121, 100, 100, 100], [["2025-12-31", 400]]), null, false).data.held?.why, "year");
  assert.equal(settled(kept([100, null, 100, 40, 280, 100, 100, 40], [["2025-12-31", 400]]), null, false).data.held, undefined, "three quarters of a year are not checked");
});
test("when the twelve months are the year itself, the year as filed is shown and its quarters are not", () => {
  const c = kept([100, 100, 100, 100, 100, 100, 40, 280], [["2025-09-30", 400], ["2026-09-30", 400]]);
  const s = settled(c, null, false);
  assert.equal(s.data.held, undefined);
  assert.equal(c.data.ttm.revenue, 520);
  assert.equal(s.data.ttm.revenue, 400);
  assert.deepEqual(s.data.ttm.fromYear, ["revenue"]);
  assert.deepEqual(s.data.quarters.map((q) => q.revenue), [100, 100, 100, 100, null, null, null, null]);
  assert.deepEqual(s.data.off?.years, ["2026-09-30"]);
  assert.deepEqual(putBack(s), c);
  assert.deepEqual(settled(s, null, false), s);
});
test("once the twelve months hold none of that year's quarters the figure is back by itself, and growth cannot use the old ones", () => {
  const next = ["2025-03-31", "2025-06-30", "2025-09-30", ...E, "2026-12-31"];
  const c = kept([100, 100, 40, 280, 100, 100, 40, 160], [["2025-12-31", 400], ["2026-12-31", 400]], next);
  const s = settled(c, null, false);
  assert.equal(s.data.held, undefined);
  assert.equal(s.data.ttm.revenue, 400);
  assert.equal(s.data.ttm.fromYear, undefined);
  assert.deepEqual(s.data.quarters.map((q) => q.revenue), [null, null, null, null, 100, 100, 40, 160]);
  assert.deepEqual(putBack(s), c);
});
