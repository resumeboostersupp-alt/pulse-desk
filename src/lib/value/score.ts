// value1 (2026-12-14): the Undervalued tab's figures and its one value score. Pure: no server, bundler or network
// imports, so the page, the collector step and the node tests run the same arithmetic.
//
// The rule is registered (research/register.json 2026-12-14-value1-value-score-forward) and fixed by VALUE_RULE below:
// never re-tune a constant here; a change is a new register entry. In plain words (the page shows METHOD_WORDS):
//   1. Five yields, higher = cheaper: earnings / market value, EBIT / enterprise value, sales / enterprise value,
//      book / market value, free cash flow / market value (the two enterprise-value yields are not used for banks and
//      insurers, the Finance sector).
//   2. Each yield as a percentile against the other stocks in the same sector (100 = cheapest), and, where at least
//      three past year ends are on file, against the stock's own last five fiscal year ends.
//   3. Valuation V = mean of the sector percentiles (two thirds) and the own-history percentiles (one third, when
//      there are at least three). At least three yields are needed to be ranked at all.
//   4. Momentum tilt: +5 when the signals1 indicator rule reads Buy, -5 when it reads Sell.
//   5. Quality gate: an F-score of 3 or less, or an Altman Z under 1.81 (not for Finance), is "value trap risk" and
//      ranked below everything else; F 5+ and Z of 1.81 or more is "quality passes"; the rest is "quality unclear".
//
// Words: "ranked cheap on these measures", never a promise. No orders, no position sizes.
import type { Fundamentals } from "../outside/sec-facts.ts";
import type { ValueFacts, ValueYear } from "./facts.ts";
import { oneEach } from "../pipeline11/same-split.ts";
import { shareSpan, unknownText } from "../pipeline12/share-change.ts";
import { countDoubt, type ListedCount } from "../audit31/share-count.ts";
import { WHY_WORDS } from "../sig19/revenue.ts";
import { notKnown, type Figure } from "../sig20/figures.ts";
import { operatingIncomeFromYear, withYearFill } from "../e2e4/ttm-year.ts";

export const VALUE_ID = "2026-12-14-value1-value-score-forward";

/** The registered rule's constants (2026-12-14-value1-value-score-forward). Never re-tune. */
export const VALUE_RULE = {
  maxFigureAgeDays: 200,
  minYields: 3,
  minSectorPeers: 10,
  ownYears: 5,
  minOwnPoints: 3,
  ownWeight: 1 / 3,
  tilt: 5,
  fTrap: 3,
  fPass: 5,
  zDistress: 1.81,
  financeSector: "Finance",
} as const;

export const YIELD_KEYS = ["earnings", "ebit", "sales", "book", "fcf"] as const;
export type YieldKey = (typeof YIELD_KEYS)[number];
export const YIELD_WORDS: Readonly<Record<YieldKey, { label: string; ratio: string }>> = {
  earnings: { label: "Earnings yield", ratio: "P/E" },
  ebit: { label: "EBIT yield", ratio: "EV/EBIT" },
  sales: { label: "Sales yield", ratio: "EV/sales" },
  book: { label: "Book yield", ratio: "Price/book" },
  fcf: { label: "Free-cash-flow yield", ratio: "FCF yield" },
};

export const METHOD_WORDS: readonly string[] = [
  "Five yields, where higher means cheaper: profit, operating profit (EBIT) and sales against what the company is worth, book value against its market value, and free cash flow against its market value. Enterprise value is market value plus debt less cash from the newest balance sheet (a company that files no debt figure is counted as having none, and the row says so). Banks and insurers (the Finance sector) are not judged on EBIT or sales against enterprise value.",
  "Each yield becomes a percentile against the other stocks in the same sector (100 = the cheapest), and against the stock's own last five fiscal year ends where at least three are on file.",
  "Valuation = the average of the sector percentiles, with the own-history percentiles counted for one third when there are at least three. A stock needs at least three of the five yields to be ranked.",
  "Momentum tilt: plus 5 when the indicator rule reads Buy signal, minus 5 when it reads Sell signal. Value score = valuation + tilt, from 0 to 100.",
  "Quality gate: a Piotroski F-score of 3 or less, or an Altman Z under 1.81 (not used for Finance), is labelled value trap risk and ranked below every other stock. F-score 5 or more with Z of 1.81 or more (Altman's grey zone included) is quality passes; the rest is quality unclear.",
  "Ranked cheap on these measures, not a forecast: the score has a forward record being built and reads not tested yet until it is judged.",
];

// ------------------------------------------------------------------------------------------------ small helpers

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / DAY);

/** A figure, or why there is none. */
export type Fig = { value: number | null; why: string | null };
const fig = (value: number): Fig => ({ value, why: null });
const none = (why: string): Fig => ({ value: null, why });

/** A share-count change: on `day`, each old share became `ratio` new shares (2-for-1 = 2; 1-for-10 = 0.1). */
export type Split = { day: string; ratio: number };

/**
 * How many of today's shares one share counted on `after` became, through `through`: the product of the ratios of the
 * splits after `after` and on or before `through`. Splits within 3 days of each other with the same ratio are one split
 * (two stores can date the same split a day apart).
 */
export function splitMultiple(splits: readonly Split[], after: string, through: string): number {
  let m = 1;
  // pipeline11 (amendment 2026-12-21-pipeline11-share-basis rule 4): the same split includes Marketstack's three-decimal
  // rounding of Yahoo's ratio (0.013 and 0.0133333 are 2.5% apart), and the fuller ratio is used.
  for (const s of oneEach(splits.filter((x) => x && ok(x.ratio) && x.ratio > 0 && typeof x.day === "string"), (x) => x.ratio, (x, ratio) => ({ ...x, ratio }), 3)) if (s.day > after && s.day <= through) m *= s.ratio;
  return m;
}

/** Market value: the close times the filed share count on the close's share basis (splits after the count's date). */
export function marketValue(close: number | null, shares: number | null, sharesAt: string | null, splits: readonly Split[], day: string): number | null {
  if (!ok(close) || close <= 0 || !ok(shares) || shares <= 0 || !sharesAt) return null;
  return close * shares * splitMultiple(splits, sharesAt, day);
}

/**
 * pipeline12 (amendment 2026-12-22-pipeline12-same-day-shares): the market value on the close's own day. The filed
 * count is brought to that day through the listed SPLITS after its date only (pipeline12/share-change.ts). A spin-off
 * or distribution listed as a split (CMCSA 1.067) adds no share; a stock dividend (CBSH 1.05) does, and by its ratio the
 * two cannot be told apart, so a listed change of that kind after the count's date leaves no market value, and says so.
 * `marketValue` above (every listed ratio) stays as the registered graders read it, and for month closes that Yahoo
 * adjusted by the same list.
 */
export function marketValueOnDay(close: number | null, shares: number | null, sharesAt: string | null, splits: readonly Split[], day: string): { value: number | null; why: string | null } {
  if (!ok(close) || close <= 0 || !ok(shares) || shares <= 0 || !sharesAt) return { value: null, why: null };
  const span = shareSpan(splits, sharesAt, day);
  if (span.unknown.length) return { value: null, why: unknownText(span.unknown, `the share count's date (${sharesAt})`) };
  return { value: close * shares * span.multiple, why: null };
}

/** A cover-page or balance-sheet count below this share of the diluted average (same share basis) is read as one share class. */
export const ONE_CLASS_SHARE = 0.25;
/** A count dated more than this many days before the copy's newest period end is stale; within it, counts are compared. */
export const STALE_COUNT_DAYS = 200;
/** A diluted average is trusted when it is within this factor of the period's profit over its profit a share. */
export const DILUTED_AGREES = 2;
export type ShareCount = { value: number; asOf: string; basis: "cover page" | "balance sheet" | "diluted average"; note?: string };
/** No count the company can be valued on, and why. */
export type NoShareCount = { value: null; why: string };

/**
 * The share count to value the company on (tabs13, 2026-12-20). The parsed copy keeps the newest cover-page count when
 * there is one, however old. A company with more than one share class files its counts split by class, which the SEC's
 * companyfacts file leaves out, so its newest undivided count can be years old (the pre-listing 100 shares) or one class
 * only. On the live list of 2026-12-18: Chewy 100 shares (2019), Fox 1 (2019), CME 67 million (2010), Houlihan Lokey
 * 0.6 million (2015), Hovnanian one class; their market values read $0 to $75 million, P/E 0.0, and 22 of the top fifth
 * were such rows. Rules:
 *  1. the newest diluted average (all classes, income statement) is trusted when the period's profit over its diluted
 *     profit a share agrees with it within DILUTED_AGREES (or either is not filed);
 *  2. a cover-page or balance-sheet count dated more than STALE_COUNT_DAYS before the copy's newest period end is stale:
 *     the trusted diluted average is used, else there is no count;
 *  3. a count within STALE_COUNT_DAYS of the diluted average's period, below ONE_CLASS_SHARE of it on the same share
 *     basis (through the splits the site holds), is one class: the diluted average is used;
 *  4. a stored diluted average that rule 1 does not trust is no count.
 * The count says which; no count says why. Pure.
 */
export function classSafeShares(f: Pick<Fundamentals, "shares" | "quarters" | "years"> | null | undefined, splits: readonly Split[] = []): ShareCount | NoShareCount | null {
  const s = f?.shares;
  if (!s || !ok(s.value) || s.value <= 0 || typeof s.asOf !== "string") return null;
  const all = [...(f.quarters ?? []), ...(f.years ?? [])].filter((p) => p && typeof p.end === "string");
  const newestEnd = all.reduce<string | null>((m, p) => (m == null || p.end > m ? p.end : m), null);
  const withDil = all.filter((p) => ok(p.dilutedShares) && (p.dilutedShares as number) > 0).sort((a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : 0));
  const last = withDil[withDil.length - 1] ?? null;
  const trusted = (p: (typeof all)[number]) => {
    if (!ok(p.netIncome) || !ok(p.epsDiluted) || Math.abs(p.epsDiluted) < 0.01 || Math.abs(p.netIncome) < 1e5) return true;
    const implied = p.netIncome / p.epsDiluted;
    const r = (p.dilutedShares as number) / implied;
    return implied > 0 && r <= DILUTED_AGREES && r >= 1 / DILUTED_AGREES;
  };
  const dil = last && trusted(last) ? last : null;
  const dilutedWhy = last ? `the diluted average filed for ${last.end} (${Math.round(last.dilutedShares as number).toLocaleString("en-US")}) does not agree with the period's profit over its profit a share` : "no diluted average on file";
  if (s.basis === "diluted average") return !last || dil ? s : { value: null, why: dilutedWhy };
  const count = `the ${s.basis === "cover page" ? "cover page's" : "balance sheet's"} ${Math.round(s.value).toLocaleString("en-US")} shares (${s.asOf})`;
  const use = (why: string): ShareCount => ({ value: dil!.dilutedShares as number, asOf: dil!.end, basis: "diluted average", note: why });
  if (newestEnd && daysBetween(s.asOf, newestEnd) > STALE_COUNT_DAYS) {
    return dil ? use(`${count} are the newest undivided count on file and older than the figures, so the diluted average is used`) : { value: null, why: `the newest share count on file is from ${s.asOf} and ${dilutedWhy}` };
  }
  if (!dil || Math.abs(daysBetween(s.asOf, dil.end)) > STALE_COUNT_DAYS) return s;
  const d = dil.dilutedShares as number;
  // The diluted average on the count's share basis.
  const onBasis = dil.end <= s.asOf ? d * splitMultiple(splits, dil.end, s.asOf) : d / splitMultiple(splits, s.asOf, dil.end);
  if (s.value >= ONE_CLASS_SHARE * onBasis) return s;
  return use(`${count} look like one share class of several, so the diluted average is used`);
}
/** The usable count, or null. */
export const usableShares = (c: ShareCount | NoShareCount | null): ShareCount | null => (c && c.value != null ? c : null);

/** Twelve months' operating income from the parsed copy: the newest four quarters when they are its twelve months, else the fiscal year. */
export function ttmOperatingIncome(f: Fundamentals | null | undefined): number | null {
  if (!f?.ttm?.end) return null;
  if (f.ttm.basis === "four quarters") {
    const four = f.quarters.slice(-4);
    if (four.length === 4 && four[3].end === f.ttm.end && four.every((q) => ok(q.operatingIncome))) return four.reduce((s, q) => s + (q.operatingIncome as number), 0);
    // e2e4 (2026-12-25-e2e4-sec-ttm-same-twelve-months): the fiscal year's own, when the four quarters are that year.
    return four.length === 4 && four[3].end === f.ttm.end ? operatingIncomeFromYear(f) : null;
  }
  const y = f.years.find((p) => p.end === f.ttm.end);
  return ok(y?.operatingIncome) ? (y!.operatingIncome as number) : null;
}

// ------------------------------------------------------------------------------------------------ one stock's figures

export type ValueInput = {
  s: string;
  n: string;
  sector: string;
  /** The session's stored close and its day. */
  close: number | null;
  day: string;
  fund: Fundamentals | null;
  /** When the SEC copy was read (ISO), and its extra figures (null on a copy read before they were kept). */
  secReadAt: string | null;
  facts: ValueFacts | null;
  splits: readonly Split[];
  /** audit31: the exchange list's own share count, the check on the filed one (audit31/share-count.ts). */
  listed?: ListedCount | null;
  /** Month-end closes, split-adjusted as of `monthsReadDay` (the Dividends reader's twelve years of month bars). */
  months: ReadonlyArray<{ m: string; close: number }> | null;
  monthsReadDay: string | null;
  /** Trailing dividend yield from the Dividends table (fraction), with its day; null when the listing is not a payer there. */
  dividend: { yield: number | null; day: string; payer: boolean; /** audit1: why no yield is shown (dividend-yield.ts). */ why?: string | null } | null;
  /** Analysts' fiscal-year profit-a-share forecast (stored Nasdaq consensus) and the day it was read. */
  forecast: { eps: number; period: string | null; day: string } | null;
  /** The signals1 indicator rule's reading on the session, or null when it did not read the stock. */
  signal: "buy" | "watch" | "none" | "sell" | null;
};

export type Ratios = {
  pe: Fig; forwardPe: Fig; evEbit: Fig; evSales: Fig; pb: Fig; fcfYield: Fig; peg: Fig; dividendYield: Fig;
};
export type Quality = {
  fscore: Fig; altmanZ: Fig; interestCover: Fig; accruals: Fig; dilution3y: Fig;
  tier: "passes" | "unclear" | "trap";
  /** Plain reasons for the tier. */
  why: string[];
};
export type OwnPoint = { end: string; yields: Partial<Record<YieldKey, number>> };
export type ValueRow = {
  s: string;
  n: string;
  sector: string;
  close: number;
  day: string;
  marketValue: number;
  ev: number | null;
  /** The figures' twelve-month end, basis and SEC read day; the balance-sheet day. */
  asOf: { ttmEnd: string | null; basis: string | null; balanceEnd: string | null; filed: string | null; secRead: string | null; forecastDay: string | null; dividendDay: string | null; debtNotFiled: boolean; sharesNote?: string | null };
  ratios: Ratios;
  yields: Record<YieldKey, Fig>;
  sectorPct: Partial<Record<YieldKey, number>>;
  /** "sector" or "all" (fewer than 10 sector peers had the yield). */
  peers: Partial<Record<YieldKey, "sector" | "all">>;
  ownPct: Partial<Record<YieldKey, number>>;
  /** The own-history medians, as yields. */
  ownMedian: Partial<Record<YieldKey, number>>;
  ownPoints: number;
  ownWhy: string | null;
  valuation: number;
  tilt: number;
  score: number;
  signal: ValueInput["signal"];
  quality: Quality;
};
export type NotRanked = { s: string; why: string };

/** The yields and the display ratios of one stock, or why it cannot be ranked. Percentiles are added by rankValue. */
export function figuresOf(x: ValueInput): { row: Omit<ValueRow, "sectorPct" | "peers" | "ownPct" | "ownMedian" | "ownPoints" | "ownWhy" | "valuation" | "tilt" | "score"> & { own: OwnPoint[]; ownWhy: string | null } } | NotRanked {
  // e2e4 (2026-12-25-e2e4-sec-ttm-same-twelve-months): a kept copy parsed before the rule is read by it too.
  const f = x.fund ? withYearFill(x.fund) : x.fund;
  if (!ok(x.close) || x.close <= 0) return { s: x.s, why: "no stored close for the session" };
  if (!f) return { s: x.s, why: "no SEC figures kept for this company" };
  if (!f.ttm?.end) return { s: x.s, why: "no twelve months of figures in its filings" };
  if (daysBetween(f.ttm.end, x.day) > VALUE_RULE.maxFigureAgeDays) return { s: x.s, why: `its newest figures end ${f.ttm.end}, over ${VALUE_RULE.maxFigureAgeDays} days old` };
  // sig19 (register 2026-12-28-sig19-revenue-not-known-when-wrong): no Finance yield uses revenue, so those stay ranked.
  if (f.held && x.sector !== VALUE_RULE.financeSector) return { s: x.s, why: `revenue not known: ${WHY_WORDS[f.held.why]}` };
  // sig20 (register 2026-12-28-sig20-worked-out-figures-not-known-when-wrong): a figure set aside is said to be so, and a debt set aside is not "no debt".
  const aside = (k: Figure, words: string) => ((w) => (w ? `not known: ${w}` : words))(notKnown(f, k));
  const salesAside = ok(f.ttm.revenue) ? null : notKnown(f, "revenue");
  if (salesAside && x.sector !== VALUE_RULE.financeSector) return { s: x.s, why: `revenue not known: ${salesAside}` };
  if (!f.held && !salesAside && (!ok(f.ttm.revenue) || f.ttm.revenue <= 0)) return { s: x.s, why: "no revenue in the last twelve months" };
  const counted = classSafeShares(f, x.splits);
  const shares = usableShares(counted);
  const onDay = marketValueOnDay(x.close, shares?.value ?? null, shares?.asOf ?? null, x.splits, x.day);
  // audit31 (register 2026-12-29-audit31-debt-share-count-two-versions): a count of something else than what is priced leaves no market value.
  const doubt = countDoubt(shares, x.listed, x.splits);
  if (doubt) return { s: x.s, why: `market value not clear: ${doubt}` };
  const mv = onDay.value;
  if (mv == null) return { s: x.s, why: onDay.why ? `no market value: ${onDay.why}` : counted && counted.value == null ? `no share count to value it on: ${counted.why}` : "no filed share count, so no market value" };
  const finance = x.sector === VALUE_RULE.financeSector;
  const bal = f.latest;
  // Enterprise value from the newest balance sheet. A company that files no debt figure is read as having none (the
  // filings test's own convention for long-term debt); the row says so. No cash figure: no enterprise value.
  const debtAside = !!bal && !ok(bal.totalDebt) ? notKnown(f, "debt") : null;
  const debtNotFiled = !!bal && !ok(bal.totalDebt) && !debtAside;
  const noEv = debtAside ? `debt not known: ${debtAside}` : "no cash figure filed";
  const ev = bal && ok(bal.cash) && !debtAside ? mv + (ok(bal.totalDebt) ? bal.totalDebt : 0) - bal.cash : null;
  const opinc = ttmOperatingIncome(f);
  const ni = f.ttm.netIncome;
  const fcf = f.ttm.freeCashFlow;
  const equity = bal?.equity ?? null;

  const yields: Record<YieldKey, Fig> = {
    earnings: ok(ni) ? fig(ni / mv) : none(aside("netIncome", "no net income filed for the twelve months")),
    ebit: finance ? none("not used for banks and insurers") : ev == null ? none(`${noEv}${debtAside ? "" : ", so no enterprise value"}`) : ev <= 0 ? none("enterprise value is zero or below (more cash than debt and market value)") : ok(opinc) ? fig(opinc / ev) : none(aside("operatingIncome", "no operating income filed for the twelve months")),
    sales: finance ? none("not used for banks and insurers") : ev == null ? none(`${noEv}${debtAside ? "" : ", so no enterprise value"}`) : ev <= 0 ? none("enterprise value is zero or below (more cash than debt and market value)") : ok(f.ttm.revenue) ? fig(f.ttm.revenue / ev) : none("no revenue filed"),
    book: ok(equity) ? fig(equity / mv) : none(aside("equity", "no stockholders' equity filed")),
    fcf: ok(fcf) ? fig(fcf / mv) : none(aside("freeCashFlow", "no operating cash flow or capital spending filed for the twelve months")),
  };

  // Display ratios. A loss is "loss", never a negative P/E.
  const pe: Fig = !ok(ni) ? none(aside("netIncome", "no net income filed")) : ni <= 0 ? none("loss") : fig(mv / ni);
  let forwardPe: Fig = none("no analysts' forecast stored");
  if (x.forecast) {
    const splitSince = splitMultiple(x.splits, x.forecast.day, x.day) !== 1;
    forwardPe = splitSince ? none("a split since the forecast was read") : x.forecast.eps <= 0 ? none("forecast loss") : fig(x.close / x.forecast.eps);
  }
  const evEbit: Fig = finance ? none("not used for banks and insurers") : ev == null ? none(noEv) : ev <= 0 ? none("enterprise value zero or below") : !ok(opinc) ? none(aside("operatingIncome", "no operating income filed")) : opinc <= 0 ? none("operating loss") : fig(ev / opinc);
  const evSales: Fig = finance ? none("not used for banks and insurers") : ev == null ? none(noEv) : ev <= 0 ? none("enterprise value zero or below") : ok(f.ttm.revenue) ? fig(ev / f.ttm.revenue) : none("no revenue filed");
  const pb: Fig = !ok(equity) ? none(aside("equity", "no equity filed")) : equity <= 0 ? none("negative book value") : fig(mv / equity);
  const fcfYield: Fig = yields.fcf;
  const growth = profitGrowth(x.facts?.years ?? []);
  const peg: Fig = pe.value == null ? none(pe.why === "loss" ? "loss" : "no P/E") : growth.value == null ? none(growth.why ?? "no growth figure") : growth.value <= 0 ? none("profit shrank over three years") : fig(pe.value / (growth.value * 100));
  const dividendYield: Fig = !x.dividend ? none("dividends not read for this listing yet") : !x.dividend.payer ? fig(0) : ok(x.dividend.yield) ? fig(x.dividend.yield) : none(x.dividend.why ?? "no trailing yield worked out");

  const own = ownHistory(x, finance);
  const quality = qualityOf(x, f, mv, opinc, finance);
  return {
    row: {
      s: x.s, n: x.n, sector: x.sector || "Unclassified", close: x.close, day: x.day, marketValue: mv, ev,
      asOf: { ttmEnd: f.ttm.end, basis: f.ttm.basis, balanceEnd: bal?.end ?? null, filed: f.filed, secRead: x.secReadAt, forecastDay: x.forecast?.day ?? null, dividendDay: x.dividend?.day ?? null, debtNotFiled, sharesNote: shares?.note ?? null },
      ratios: { pe, forwardPe, evEbit, evSales, pb, fcfYield, peg, dividendYield },
      yields, signal: x.signal, quality, own: own.points, ownWhy: own.why,
    },
  };
}

/** Net income's growth a year over the last three fiscal years (both ends above zero), from the kept years. */
export function profitGrowth(years: readonly ValueYear[]): Fig {
  const ys = years.filter((y) => ok(y.netIncome));
  if (ys.length < 4) return none("fewer than four fiscal years of profit on file");
  const last = ys[ys.length - 1];
  const first = ys[ys.length - 4];
  const gap = daysBetween(first.end, last.end);
  if (gap < 1000 || gap > 1200) return none("the fiscal years on file are not three years apart");
  if (!((first.netIncome as number) > 0) || !((last.netIncome as number) > 0)) return none("a loss at one end of the three years");
  return fig(((last.netIncome as number) / (first.netIncome as number)) ** (1 / 3) - 1);
}

/** The month-end close of the year-end month, from the stored month bars. */
function monthClose(months: ReadonlyArray<{ m: string; close: number }>, end: string): number | null {
  const m = months.find((b) => b.m === end.slice(0, 7));
  return m && ok(m.close) && m.close > 0 ? m.close : null;
}

/** The stock's yields at each of its last VALUE_RULE.ownYears fiscal year ends. */
export function ownHistory(x: ValueInput, finance: boolean): { points: OwnPoint[]; why: string | null } {
  const years = (x.facts?.years ?? []).slice(-VALUE_RULE.ownYears);
  if (!x.facts) return { points: [], why: "past year-end figures not kept yet (kept from the company's next SEC read)" };
  if (!x.months?.length || !x.monthsReadDay) return { points: [], why: "no month-end price history stored for this listing yet" };
  const points: OwnPoint[] = [];
  for (const y of years) {
    const price = monthClose(x.months, y.end);
    // Month bars are on the share basis of the day they were read; the year's count is brought to that basis.
    const mv = price == null || !y.sharesAt ? null : marketValue(price, y.shares, y.sharesAt, x.splits, x.monthsReadDay);
    if (mv == null) continue;
    const ev = ok(y.totalDebt) && ok(y.cash) ? mv + y.totalDebt - y.cash : null;
    const fcf = ok(y.operatingCashFlow) && ok(y.capex) ? y.operatingCashFlow - y.capex : null;
    const p: OwnPoint = { end: y.end, yields: {} };
    if (ok(y.netIncome)) p.yields.earnings = y.netIncome / mv;
    if (!finance && ev != null && ev > 0 && ok(y.operatingIncome)) p.yields.ebit = y.operatingIncome / ev;
    if (!finance && ev != null && ev > 0 && ok(y.revenue) && y.revenue > 0) p.yields.sales = y.revenue / ev;
    if (ok(y.equity)) p.yields.book = y.equity / mv;
    if (fcf != null) p.yields.fcf = fcf / mv;
    points.push(p);
  }
  return { points, why: points.length >= VALUE_RULE.minOwnPoints ? null : `only ${points.length} past year end${points.length === 1 ? "" : "s"} with a price and figures (3 needed)` };
}

/** Altman Z (1968) from the kept balance sheet, the twelve months' figures and the market value. */
export function altmanZ(b: ValueFacts["balance"], ebit: number | null, sales: number | null, mv: number): Fig {
  if (!b) return none("balance-sheet figures not kept yet");
  const { currentAssets: ca, currentLiabilities: cl, retainedEarnings: re, totalLiabilities: tl, totalAssets: ta } = b;
  if (!ok(ta) || ta <= 0) return none("no total assets filed");
  if (!ok(ca) || !ok(cl)) return none("no current assets or liabilities filed (an unclassified balance sheet)");
  if (!ok(re)) return none("no retained earnings filed");
  if (!ok(tl) || tl <= 0) return none("no total liabilities filed");
  if (!ok(ebit)) return none("no operating income filed");
  if (!ok(sales)) return none("no revenue filed");
  return fig(1.2 * ((ca - cl) / ta) + 1.4 * (re / ta) + 3.3 * (ebit / ta) + 0.6 * (mv / tl) + 1.0 * (sales / ta));
}

export function qualityOf(x: ValueInput, f: Fundamentals, mv: number, opinc: number | null, finance: boolean): Quality {
  const q = x.facts?.quality;
  const notKept = "kept from the company's next SEC read";
  const setAside = (k: string) => (f.wrong?.cells.some((c) => c[0] === "quality" && c[1] === k) ? "not known: a figure it is worked out from is set aside" : null);
  const fscore: Fig = !x.facts ? none(notKept) : ok(q?.fscore) ? fig(q!.fscore as number) : none(setAside("fscore") ?? "not all nine parts are on file for the last two years");
  const altman: Fig = finance ? none("not used for banks and insurers") : !x.facts ? none(notKept) : ((z) => { const w = z.value == null && !ok(opinc) ? notKnown(f, "operatingIncome") : null; return w ? none(`operating income not known: ${w}`) : z; })(altmanZ(x.facts.balance, opinc, f.ttm.revenue, mv));
  const interestCover: Fig = !x.facts ? none(notKept) : ok(q?.interestCover) ? fig(q!.interestCover as number) : none(setAside("interestCover") ?? "no interest expense filed");
  const accruals: Fig = !x.facts ? none(notKept) : ok(q?.accruals) ? fig(q!.accruals as number) : none(setAside("accruals") ?? "needs a year of income, cash flow and assets");
  const dilution3y: Fig = !x.facts ? none(notKept) : x.facts.dilution3y ? fig(x.facts.dilution3y.change) : none("no cover-page share count about three years back");
  const why: string[] = [];
  let tier: Quality["tier"];
  const fv = fscore.value;
  const zv = altman.value;
  const fTrap = fv != null && fv <= VALUE_RULE.fTrap;
  const zTrap = !finance && zv != null && zv < VALUE_RULE.zDistress;
  if (fTrap) why.push(`F-score ${fv} of 9 (3 or less)`);
  if (zTrap) why.push(`Altman Z ${zv!.toFixed(2)} (under 1.81, the distress zone)`);
  if (fTrap || zTrap) tier = "trap";
  else if (fv != null && fv >= VALUE_RULE.fPass && (finance || zv != null)) {
    tier = "passes";
    why.push(`F-score ${fv} of 9${finance ? "" : `, Altman Z ${zv!.toFixed(2)}`}`);
  } else {
    tier = "unclear";
    if (fv == null) why.push(`F-score: ${fscore.why}`);
    else if (fv < VALUE_RULE.fPass) why.push(`F-score ${fv} of 9 (5 needed to pass)`);
    if (!finance && zv == null) why.push(`Altman Z: ${altman.why}`);
  }
  return { fscore, altmanZ: altman, interestCover, accruals, dilution3y, tier, why };
}

// ------------------------------------------------------------------------------------------------ percentiles and the score

/** Share of `others` below `v` (ties count half), x 100. Null when there are no others. */
export function percentileOf(v: number, others: readonly number[]): number | null {
  if (!others.length) return null;
  let below = 0;
  let tie = 0;
  for (const o of others) {
    if (o < v) below++;
    else if (o === v) tie++;
  }
  return ((below + tie / 2) / others.length) * 100;
}

/** Median of a non-empty list. */
export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const TIER_ORDER: Record<Quality["tier"], number> = { passes: 0, unclear: 1, trap: 2 };

/** Ranks every stock: sector and own percentiles, valuation, tilt, score, and the list's order. */
export function rankValue(inputs: readonly ValueInput[]): { rows: ValueRow[]; notRanked: NotRanked[] } {
  const notRanked: NotRanked[] = [];
  type Pre = Extract<ReturnType<typeof figuresOf>, { row: unknown }>["row"];
  const pre: Pre[] = [];
  for (const x of inputs) {
    const r = figuresOf(x);
    if ("why" in r) notRanked.push(r);
    else {
      const have = YIELD_KEYS.filter((k) => r.row.yields[k].value != null).length;
      if (have < VALUE_RULE.minYields) notRanked.push({ s: x.s, why: `only ${have} of the five yields can be worked out (${VALUE_RULE.minYields} needed)` });
      else pre.push(r.row);
    }
  }
  // Peer lists per yield: by sector, and all.
  const bySector = new Map<string, Map<YieldKey, Array<[string, number]>>>();
  const all = new Map<YieldKey, Array<[string, number]>>(YIELD_KEYS.map((k) => [k, []]));
  for (const r of pre) {
    const m = bySector.get(r.sector) ?? new Map(YIELD_KEYS.map((k) => [k, [] as Array<[string, number]>]));
    bySector.set(r.sector, m);
    for (const k of YIELD_KEYS) {
      const v = r.yields[k].value;
      if (v == null) continue;
      m.get(k)!.push([r.s, v]);
      all.get(k)!.push([r.s, v]);
    }
  }
  const rows: ValueRow[] = pre.map((r) => {
    const sectorPct: ValueRow["sectorPct"] = {};
    const peers: ValueRow["peers"] = {};
    const ownPct: ValueRow["ownPct"] = {};
    const ownMedian: ValueRow["ownMedian"] = {};
    for (const k of YIELD_KEYS) {
      const v = r.yields[k].value;
      if (v == null) continue;
      const sec = bySector.get(r.sector)!.get(k)!.filter(([s]) => s !== r.s).map(([, y]) => y);
      const use = sec.length >= VALUE_RULE.minSectorPeers ? sec : all.get(k)!.filter(([s]) => s !== r.s).map(([, y]) => y);
      const p = percentileOf(v, use);
      if (p != null) {
        sectorPct[k] = round1(p);
        peers[k] = sec.length >= VALUE_RULE.minSectorPeers ? "sector" : "all";
      }
      const past = r.own.map((o) => o.yields[k]).filter(ok);
      if (past.length >= VALUE_RULE.minOwnPoints) {
        ownPct[k] = round1(percentileOf(v, past) as number);
        ownMedian[k] = median(past) as number;
      }
    }
    const sp = Object.values(sectorPct) as number[];
    const op = Object.values(ownPct) as number[];
    const sMean = sp.reduce((a, b) => a + b, 0) / Math.max(1, sp.length);
    const valuation = op.length >= VALUE_RULE.minOwnPoints ? (1 - VALUE_RULE.ownWeight) * sMean + VALUE_RULE.ownWeight * (op.reduce((a, b) => a + b, 0) / op.length) : sMean;
    const tilt = r.signal === "buy" ? VALUE_RULE.tilt : r.signal === "sell" ? -VALUE_RULE.tilt : 0;
    const score = round1(Math.max(0, Math.min(100, valuation + tilt)));
    const ownPoints = r.own.length;
    const { own: _own, ...rest } = r;
    void _own;
    return { ...rest, sectorPct, peers, ownPct, ownMedian, ownPoints, ownWhy: op.length >= VALUE_RULE.minOwnPoints ? null : r.ownWhy ?? "fewer than three yields with three past year ends", valuation: round1(valuation), tilt, score };
  });
  rows.sort((a, b) => TIER_ORDER[a.quality.tier] - TIER_ORDER[b.quality.tier] || b.score - a.score || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0));
  return { rows, notRanked };
}

/** The record's top fifth and the gate cell's cheapest fifth by valuation alone (register: ceil(n / 5) each). */
export function fifths(rows: readonly ValueRow[]): { top: string[]; cheapestByValuation: string[] } {
  const k = Math.ceil(rows.length / 5);
  const byV = [...rows].sort((a, b) => b.valuation - a.valuation || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0));
  return { top: rows.slice(0, k).map((r) => r.s), cheapestByValuation: byV.slice(0, k).map((r) => r.s) };
}
