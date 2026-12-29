// sig19: is a company's kept revenue its whole revenue, and which filed tags would give it (registers
// 2026-12-28-sig19-revenue-not-known-when-wrong and -total-revenue-tag-rule, written before this file; every number here
// is fixed there). Pure. The reader's fixed tag order takes contract revenue first; rent, interest and premiums are
// outside that tag, so a landlord, a lender or an insurer can be kept with a small part of its sales.
import type { FundPeriod, Fundamentals } from "../outside/sec-facts.ts";
import type { ValueFacts } from "../value/facts.ts";
import { sameTwelveYear, ttmWithYear } from "../e2e4/ttm-year.ts";
import { mostQuarters, secondSourceOdd } from "../sig20/figures.ts";

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const over = (a: number | null, b: number | null): number | null => (fin(a) && fin(b) && b > 0 ? a / b : null);

// ------------------------------------------------------------------ the check

export const CHECK = { offBy: 0.2, minQuarters: 4, minYears: 2, sameQuarterDays: 10 } as const;
export type OtherQuarter = { end: string; revenue: { lo: number; hi: number } | null };
export type Why = "cash" | "margin" | "most" | "year" | "second source";
export const WHY_WORDS: Readonly<Record<Why, string>> = {
  cash: "the revenue read from its filings is below the cash it took in every quarter, so it may be only a part of its sales; that is not clear for a company that also takes in cash by selling land or loans",
  margin: "the revenue read from its filings is below its profit in every year, so it may be only a part of its sales",
  most: "the revenue read from its filings is below its profit or the cash it took in most quarters, so it may be only a part of its sales",
  year: "the four quarters read from its filings do not add up to the sales it filed for the same year, so the last twelve months cannot be worked out from them",
  "second source": "the revenue read from its filings is more than 20% away from Nasdaq's company page, and it is not clear which of the two is right",
};
/** What a check reads of a copy: the periods' own figures as filed. */
export type Checked = { quarters: ReadonlyArray<Pick<FundPeriod, "end" | "revenue" | "operatingCashFlow"> & { netIncome?: number | null }>; years: ReadonlyArray<Pick<FundPeriod, "end" | "revenue" | "netIncome">> };

/** The newest quarter both hold, and whether the copy is over 20% away from the other's nearer edge (which rounds some figures to a range). */
export function against(quarters: ReadonlyArray<Pick<FundPeriod, "end" | "revenue">>, other: readonly OtherQuarter[] | null | undefined): { end: string; off: "below" | "above" | null; ratio: number } | null {
  for (const q of [...quarters].sort((a, b) => (a.end < b.end ? 1 : -1))) {
    if (!fin(q.revenue)) continue;
    const o = (other ?? []).find((x) => x.revenue && x.revenue.hi > 0 && daysApart(x.end, q.end) <= CHECK.sameQuarterDays);
    if (!o) continue;
    const { lo, hi } = o.revenue!;
    return { end: q.end, off: q.revenue < lo * (1 - CHECK.offBy) ? "below" : q.revenue > hi * (1 + CHECK.offBy) ? "above" : null, ratio: q.revenue / ((lo + hi) / 2) };
  }
  return null;
}

/** audit30 (register 2026-12-28-audit30-year-and-quarters-disagree): how far a year's four quarters may be from the year as filed, and which quarters are the year's. */
export const YEAR = { offBy: 0.05, from: 300, after: 7 } as const;
type Dated = Pick<FundPeriod, "end" | "revenue">;
/** The fiscal years whose four quarters on file miss the year's own filed sales, oldest first, and whether the newest four quarters kept hold one of them. */
export function missingYears(f: { quarters: readonly Dated[]; years: readonly Dated[] }): Array<{ end: string; ends: string[]; inTwelve: boolean }> {
  const qs = [...f.quarters].sort((a, b) => (a.end < b.end ? -1 : 1)), newest = new Set(qs.slice(-4).map((q) => q.end));
  return [...f.years].sort((a, b) => (a.end < b.end ? -1 : 1)).flatMap((y) => {
    const of = qs.filter((q) => { const d = (Date.parse(y.end) - Date.parse(q.end)) / 86_400_000; return fin(q.revenue) && d >= -YEAR.after && d <= YEAR.from; });
    if (!fin(y.revenue) || !(y.revenue > 0) || of.length !== 4) return [];
    const sum = of.reduce((a, q) => a + (q.revenue as number), 0);
    return Math.abs(sum / y.revenue - 1) > YEAR.offBy + 1e-9 ? [{ end: y.end, ends: of.map((q) => q.end), inTwelve: of.some((q) => newest.has(q.end)) }] : [];
  });
}
/** Whether the newest four quarters kept are that year, so the filed year is the twelve months. */
const isTwelve = (quarters: readonly Dated[], end: string): boolean => sameTwelveYear(quarters as FundPeriod[], [{ end }] as FundPeriod[]) != null;

/** Why the copy's revenue is not known, or null when nothing speaks against it. */
export function whyNotKnown(f: Checked, other: readonly OtherQuarter[] | null | undefined): Why | null {
  const q = f.quarters.filter((x) => fin(x.revenue));
  if (q.length >= CHECK.minQuarters && q.every((x) => fin(x.operatingCashFlow) && x.operatingCashFlow > (x.revenue as number))) return "cash";
  const y = f.years.filter((x) => fin(x.revenue) && fin(x.netIncome));
  if (y.length >= CHECK.minYears && y.every((x) => (x.netIncome as number) > (x.revenue as number))) return "margin";
  if (missingYears(f).some((m) => m.inTwelve && !isTwelve(f.quarters, m.end))) return "year";
  // sig20 (2026-12-28-sig20-worked-out-figures-not-known-when-wrong, rules 11 and 12).
  if (mostQuarters(f.quarters)) return "most";
  return against(f.quarters, other)?.off && !secondSourceOdd(f.quarters, other) ? "second source" : null;
}

// ------------------------------------------------------------------ setting revenue aside, and back

type AsFiled = [end: string, revenue: number | null, grossProfit: number | null];
/** The figures set aside in a copy, as filed, and the second source's quarters for the page. */
export type Held = { why: Why; quarters: AsFiled[]; years: AsFiled[]; ttm: number | null; fromYear?: string[]; valueYears: Array<[string, number | null]>; fscore: number | null; other: { source: string; quarters: Array<[end: string, lo: number, hi: number]> } | null };
export const OTHER_NAME = "Nasdaq's company page";
/** audit30: the sales of a missing year's four quarters, set aside while the rest of the copy stands. */
export type Off = { years: string[]; quarters: AsFiled[]; ttm: number | null; fromYear?: string[] };
type Copy = { data: Fundamentals; value?: ValueFacts | null };

const margins = (p: FundPeriod): FundPeriod => ({ ...p, grossMargin: over(p.grossProfit, p.revenue), operatingMargin: over(p.operatingIncome, p.revenue), netMargin: over(p.netIncome, p.revenue) });

export function setAside<C extends Copy>(c: C, why: Why, other: readonly OtherQuarter[] | null | undefined): C {
  const d = c.data;
  // Gross profit filed under its own tag stands; one worked out as revenue less cost goes with the revenue.
  const worked = d.tags?.grossProfit == null;
  const asFiled = (p: FundPeriod): AsFiled => [p.end, p.revenue, p.grossProfit];
  const blank = (p: FundPeriod): FundPeriod => margins({ ...p, revenue: null, grossProfit: worked ? null : p.grossProfit });
  // The second source works its fourth quarters out the same way, so it is not shown beside "year".
  const oq = (why === "year" ? [] : other ?? []).filter((x) => x.revenue && x.revenue.hi > 0).map((x): [string, number, number] => [x.end, x.revenue!.lo, x.revenue!.hi]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-8);
  const held: Held = {
    why, quarters: d.quarters.map(asFiled), years: d.years.map(asFiled), ttm: d.ttm.revenue, ...(d.ttm.fromYear ? { fromYear: d.ttm.fromYear } : {}),
    valueYears: (c.value?.years ?? []).map((y) => [y.end, y.revenue]), fscore: c.value?.quality?.fscore ?? null, other: oq.length ? { source: OTHER_NAME, quarters: oq } : null,
  };
  const fromYear = d.ttm.fromYear?.filter((k) => k !== "revenue");
  const { fromYear: _drop, ...ttm } = d.ttm;
  return {
    ...c,
    data: { ...d, quarters: d.quarters.map(blank), years: d.years.map(blank), ttm: { ...ttm, revenue: null, ...(fromYear?.length ? { fromYear } : {}) }, held },
    ...(c.value ? { value: { ...c.value, years: c.value.years.map((y) => ({ ...y, revenue: null })), quality: { ...c.value.quality, fscore: null } } } : {}),
  };
}

/** audit30: the missing years' quarters read as not known. Twelve months that are such a year are the year as filed. The same object when no year misses. */
export function quartersAside<C extends Copy>(c: C): C {
  const d = c.data, miss = missingYears(d);
  if (!miss.length) return c;
  const ends = new Set(miss.flatMap((m) => m.ends)), worked = d.tags?.grossProfit == null;
  const year = miss.find((m) => m.inTwelve && isTwelve(d.quarters, m.end));
  const revenue = year ? d.years.find((y) => y.end === year.end)!.revenue : d.ttm.revenue;
  const off: Off = { years: miss.map((m) => m.end), quarters: d.quarters.filter((p) => ends.has(p.end)).map((p) => [p.end, p.revenue, p.grossProfit]), ttm: d.ttm.revenue, ...(d.ttm.fromYear ? { fromYear: d.ttm.fromYear } : {}) };
  const quarters = d.quarters.map((p) => (ends.has(p.end) ? margins({ ...p, revenue: null, grossProfit: worked ? null : p.grossProfit }) : p));
  return { ...c, data: { ...d, quarters, ttm: { ...d.ttm, revenue, ...(year ? { fromYear: [...new Set([...(d.ttm.fromYear ?? []), "revenue"])] } : {}) }, off } };
}

/** The copy as filed again (the same object when nothing was set aside). */
export function putBack<C extends Copy>(c: C): C {
  const o = c.data.off;
  if (o) {
    const { off: _o, ...d } = c.data, { fromYear: _f, ...ttm } = d.ttm;
    const quarters = d.quarters.map((p) => { const a = o.quarters.find((x) => x[0] === p.end); return a ? margins({ ...p, revenue: a[1], grossProfit: a[2] }) : p; });
    return { ...c, data: { ...d, quarters, ttm: { ...ttm, revenue: o.ttm, ...(o.fromYear ? { fromYear: o.fromYear } : {}) } } };
  }
  const h = c.data.held;
  if (!h) return c;
  const { held: _h, ...d } = c.data;
  const back = (ps: FundPeriod[], as: AsFiled[]) => ps.map((p) => { const a = as.find((x) => x[0] === p.end); return a ? margins({ ...p, revenue: a[1], grossProfit: a[2] }) : p; });
  return {
    ...c,
    data: { ...d, quarters: back(d.quarters, h.quarters), years: back(d.years, h.years), ttm: { ...d.ttm, revenue: h.ttm, ...(h.fromYear ? { fromYear: h.fromYear } : {}) } },
    ...(c.value ? { value: { ...c.value, years: c.value.years.map((y) => ({ ...y, revenue: h.valueYears.find((x) => x[0] === y.end)?.[1] ?? null })), quality: { ...c.value.quality, fscore: h.fscore } } } : {}),
  };
}

/** The second source's last four quarters in a row added up, for a page that names the source. Null when they are not there. */
export function otherTwelveMonths(h: Held | null | undefined): { end: string; lo: number; hi: number; source: string } | null {
  const q = (h?.other?.quarters ?? []).slice(-4);
  if (q.length !== 4 || q.some((x, i) => i > 0 && !(daysApart(q[i - 1][0], x[0]) >= 80 && daysApart(q[i - 1][0], x[0]) <= 100))) return null;
  return { end: q[3][0], lo: q.reduce((a, x) => a + x[1], 0), hi: q.reduce((a, x) => a + x[2], 0), source: h!.other!.source };
}

// ------------------------------------------------------------------ the total-revenue rule (judged before it is used)

/** The one constant that switches the rule on, after its registered corpus test passes. */
export const RULE_ON = false;
export const LEASE_TAGS = ["OperatingLeaseLeaseIncome", "LeaseIncome", "OperatingLeasesIncomeStatementLeaseRevenue"] as const;
export const TOTAL_TAGS = ["Revenues", "RevenuesNetOfInterestExpense", "RegulatedAndUnregulatedOperatingRevenue", "RealEstateRevenueNet", "SalesRevenueNet"] as const;
const CONTRACT = "RevenueFromContractWithCustomerExcludingAssessedTax", CONTRACT_TAXED = "RevenueFromContractWithCustomerIncludingAssessedTax";
const INTEREST = "InterestAndDividendIncomeOperating", FEES = "NoninterestIncome", PREMIUMS = "PremiumsEarnedNet", INVESTED = "NetInvestmentIncome";
/** Every tag kept beside the figures. InterestIncomeExpenseNet is kept as evidence only: the rule does not read it. */
export const REVENUE_EVIDENCE_TAGS: readonly string[] = [CONTRACT, CONTRACT_TAXED, ...TOTAL_TAGS, ...LEASE_TAGS, INTEREST, FEES, PREMIUMS, INVESTED, "InterestIncomeExpenseNet"];
export const RULE = { part: 0.99, leaseShare: 0.1, periods: 4 } as const;

type Periods = Record<string, number>;
/** What the company filed under each tag for the periods kept: tag -> quarters and fiscal years by their last day. */
export type RevTags = Record<string, { q?: Periods; y?: Periods }>;
export type Kind = "total stated" | "bank" | "insurer" | "landlord" | "contract";
export type Chosen = { kind: Kind; tags: string[]; q: Periods; y: Periods };

export function chooseRevenue(t: RevTags | null | undefined): Chosen | null {
  if (!t) return null;
  const has = (tag: string, p: "q" | "y") => Object.keys(t[tag]?.[p] ?? {});
  const readable = REVENUE_EVIDENCE_TAGS.filter((x) => x !== "InterestIncomeExpenseNet");
  // The newest quarter any measure holds; for a company with no quarters, the newest fiscal year.
  const on: "q" | "y" = readable.some((x) => has(x, "q").length) ? "q" : "y";
  const add = (tags: string[]): { q: Periods; y: Periods } => {
    const sum = (p: "q" | "y") => Object.fromEntries(has(tags[0], p).filter((e) => tags.every((x) => fin(t[x]?.[p]?.[e]))).map((e) => [e, tags.reduce((a, x) => a + t[x][p]![e], 0)]));
    return { q: sum("q"), y: sum("y") };
  };
  const singles = [CONTRACT, CONTRACT_TAXED, ...TOTAL_TAGS, ...LEASE_TAGS].map((x) => [x]);
  const newest = [...singles, [INTEREST, FEES], [PREMIUMS, INVESTED]].flatMap((x) => Object.keys(add(x)[on])).sort().pop();
  if (!newest) return null;
  const holds = (...tags: string[]) => tags.every((x) => fin(t[x]?.[on]?.[newest]));
  const lease = LEASE_TAGS.find((x) => holds(x)) ?? null;
  const parts = [CONTRACT, ...(lease ? [lease] : []), PREMIUMS, FEES];
  const whole = (tag: string) => has(tag, on).sort().slice(-RULE.periods).every((e) => parts.every((p) => !fin(t[p]?.[on]?.[e]) || t[tag][on]![e] >= RULE.part * t[p][on]![e]));
  const made = (kind: Kind, tags: string[]): Chosen => ({ kind, tags, ...add(tags) });
  const total = TOTAL_TAGS.find((x) => holds(x) && whole(x));
  if (total) return made("total stated", [total]);
  const withContract = holds(CONTRACT) ? [CONTRACT] : [];
  if (holds(INTEREST, FEES)) return made("bank", [INTEREST, FEES]);
  if (holds(PREMIUMS, INVESTED)) return made("insurer", [PREMIUMS, INVESTED, ...withContract]);
  if (lease) {
    const shared = Object.keys(add([lease, CONTRACT])[on]).sort().slice(-RULE.periods);
    const of = (x: string) => shared.reduce((a, e) => a + t[x][on]![e], 0);
    if (!withContract.length || of(lease) >= RULE.leaseShare * of(CONTRACT)) return made("landlord", [lease, ...withContract]);
  }
  const contract = [CONTRACT, CONTRACT_TAXED].find((x) => holds(x));
  return contract ? made("contract", [contract]) : null;
}

/** The copy with its revenue read by the rule from the tag figures kept beside it (unchanged when it holds none). */
export function readByRule<C extends Copy>(c: C): C {
  const by = chooseRevenue(c.data.revTags);
  if (!by) return c;
  const worked = c.data.tags?.grossProfit == null;
  const put = (kind: "q" | "y") => (p: FundPeriod): FundPeriod => {
    const revenue = by[kind][p.end] ?? null;
    const cost = worked && fin(p.revenue) && fin(p.grossProfit) ? p.revenue - p.grossProfit : null;
    return margins({ ...p, revenue, grossProfit: worked ? (cost != null && revenue != null ? revenue - cost : null) : p.grossProfit });
  };
  const quarters = c.data.quarters.map(put("q")), years = c.data.years.map(put("y"));
  const four = quarters.slice(-4), basis = c.data.ttm.basis;
  const revenue = basis === "four quarters" ? (four.every((p) => fin(p.revenue)) ? four.reduce((a, p) => a + (p.revenue as number), 0) : null) : basis === "fiscal year" ? years.at(-1)?.revenue ?? null : null;
  const { fromYear, ...rest } = c.data.ttm;
  const kept = fromYear?.filter((k) => k !== "revenue");
  const ttm = ttmWithYear({ quarters, years, ttm: { ...rest, revenue, ...(kept?.length ? { fromYear: kept } : {}) } });
  return {
    ...c,
    data: { ...c.data, quarters, years, ttm, tags: { ...c.data.tags, revenue: by.tags.join(" + ") } },
    ...(c.value ? { value: { ...c.value, years: c.value.years.map((y) => ({ ...y, revenue: by.y[y.end] ?? null })),
      // Two parts of the F-score use revenue: one worked out on another tag is not known.
      quality: { ...c.value.quality, fscore: by.tags.join() === c.data.tags?.revenue ? c.value.quality.fscore : null } } } : {}),
  };
}

/** A copy as every reader may see it: as filed (or by the rule once it is on), and its revenue set aside when it cannot be right. */
export function settled<C extends Copy>(c: C, other: readonly OtherQuarter[] | null | undefined, ruleOn: boolean = RULE_ON): C {
  const filed = putBack(c);
  const read = ruleOn ? readByRule(filed) : filed;
  const why = whyNotKnown(read.data, other);
  return why ? setAside(read, why, other) : quartersAside(read);
}
