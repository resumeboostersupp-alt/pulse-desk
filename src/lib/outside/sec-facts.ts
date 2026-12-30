// A company's own figures from its filings with the SEC (EDGAR). No key: the SEC asks only that an automated reader
// name a contact in its User-Agent (see sec-contact.ts). Without SEC_CONTACT nothing here makes a request.
// Hosts: www.sec.gov (the ticker list, once a week) and data.sec.gov (one company's facts per request). The SEC allows
// 10 requests a second; this reads a handful of companies a pass. A 403 or 429 throws SecRefused and reads pause.
//
// The shapes below are from the SEC's documentation and the site's existing reader of the same file
// (market.functions.ts loadGrowth); sec.gov refuses the machine this was written on, so no live answer was seen here.
import { REVENUE_TAGS, daysBetween, quarterlyRevenue, type Fact } from "../feed-math.ts";
import { secHeaders } from "./sec-contact.ts";
import { countDoubt, type ListedCount } from "../audit31/share-count.ts";
import { classSafeShares, usableShares, type ShareCount, type Split } from "../value/score.ts";
import { shareSpan, unknownText } from "../pipeline12/share-change.ts";
import { ttmWithYear } from "../e2e4/ttm-year.ts";
import { REVENUE_EVIDENCE_TAGS, type Held, type Off, type RevTags } from "../sig19/revenue.ts";
import type { Wrong } from "../sig20/figures.ts";

export class SecRefused extends Error {
  status: number;
  /** The address refused and the first words of the answer, so a missing file (answered 403 there) can be told from a limit. */
  url: string | null;
  said: string | null;
  constructor(status: number, url: string | null = null, said: string | null = null) {
    super(`The SEC turned the request down (${status})`);
    this.status = status;
    this.url = url;
    this.said = said;
  }
}

/** www.sec.gov/files/company_tickers.json: { "0": { cik_str, ticker, title }, ... } -> ticker -> ten-digit CIK. */
export function parseTickers(json: unknown, only?: ReadonlySet<string>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!json || typeof json !== "object") return out;
  for (const row of Object.values(json as Record<string, unknown>)) {
    const r = row as { cik_str?: unknown; ticker?: unknown } | null;
    const ticker = typeof r?.ticker === "string" ? r.ticker.toUpperCase() : null;
    const cik = typeof r?.cik_str === "number" ? r.cik_str : Number(r?.cik_str);
    if (!ticker || !Number.isInteger(cik) || cik <= 0) continue;
    if (only && !only.has(ticker)) continue;
    if (!out[ticker]) out[ticker] = String(cik).padStart(10, "0");
  }
  return out;
}

export type SecQuarter = { end: string; val: number; form: string };
export type SecFacts = {
  /** Three-month revenue figures, oldest first, at most the last eight. */
  quarters: SecQuarter[];
  /** The day the filing holding the newest quarter reached the SEC. */
  filed: string | null;
  tag: string | null;
};

/** data.sec.gov/api/xbrl/companyfacts/CIK##########.json -> quarterly revenue from 10-Q and 10-K filings. */
export function parseCompanyFacts(json: unknown): SecFacts {
  const gaap = (json as { facts?: { "us-gaap"?: Record<string, { units?: { USD?: Fact[] } }> } } | null)?.facts?.["us-gaap"] ?? {};
  let best: { tag: string; facts: Fact[]; quarters: SecQuarter[] } | null = null;
  // A company can leave an old tag behind when it changes how it reports, so the tag with the newest quarter wins.
  for (const tag of REVENUE_TAGS) {
    const facts = gaap[tag]?.units?.USD ?? [];
    const quarters = quarterlyRevenue(facts);
    if (quarters.length && (!best || quarters[quarters.length - 1].end > best.quarters[best.quarters.length - 1].end)) best = { tag, facts, quarters };
  }
  if (!best) return { quarters: [], filed: null, tag: null };
  const last = best.quarters[best.quarters.length - 1];
  let filed: string | null = null;
  for (const f of best.facts) if (f.end === last.end && f.filed && (f.form === "10-Q" || f.form === "10-K") && (!filed || f.filed < filed)) filed = f.filed;
  return { quarters: best.quarters.slice(-8), filed, tag: best.tag };
}

type Fetch = typeof fetch;

/**
 * One sec.gov request with the declared contact. Null without a contact (nothing is requested) or on any answer
 * other than 200; a 403 or 429 throws SecRefused so the caller can stop asking.
 * `range` (fund1, 2026-12-30: "0-65535", or "-65536" for the end) asks for a part of a file, unpacked; then a 206 is an
 * answer too. Without it nothing about a request changes.
 */
export async function secRequest(url: string, fetchImpl: Fetch = fetch, ms = 15_000, accept?: string, seen?: { status?: number }, range?: string): Promise<Response | null> {
  const own = secHeaders(accept);
  if (!own) return null;
  const headers = range ? { ...own, Range: `bytes=${range}`, "Accept-Encoding": "identity" } : own;
  const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(ms) });
  // A caller that must tell "not published" (404) from "did not answer" reads the status here.
  if (seen) seen.status = res.status;
  if (res.status === 403 || res.status === 429) {
    const said = await res.text().then((t) => t.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) || null, () => null);
    throw new SecRefused(res.status, url, said);
  }
  if (res.status !== 200 && !(range && res.status === 206)) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  return res;
}

async function get(url: string, fetchImpl: Fetch, ms: number): Promise<unknown | null> {
  const res = await secRequest(url, fetchImpl, ms);
  return res ? res.json() : null;
}

export const fetchTickers = async (only?: ReadonlySet<string>, fetchImpl: Fetch = fetch): Promise<Record<string, string> | null> => {
  const json = await get("https://www.sec.gov/files/company_tickers.json", fetchImpl, 15_000);
  return json ? parseTickers(json, only) : null;
};

/** Null when the SEC has no facts file for the company (404) or the read failed. */
export const fetchCompanyFacts = async (cik: string, fetchImpl: Fetch = fetch): Promise<SecFacts | null> => {
  const json = await get(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, fetchImpl, 15_000);
  return json ? parseCompanyFacts(json) : null;
};

/** The whole facts file as the SEC sends it, for a caller that reads more than revenue from the one request. */
export const fetchCompanyFactsJson = async (cik: string, fetchImpl: Fetch = fetch, ms = 20_000): Promise<unknown | null> =>
  get(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, fetchImpl, ms);

export type SecView = { end: string; revenue: number; yearAgo: number | null; yoy: number | null; filed: string | null; ageDays: number };

/** The newest filed quarter as of `day`, with the same quarter a year earlier when it is on file. */
export function secView(facts: SecFacts, day: string): SecView | null {
  const qs = facts.quarters.filter((q) => q.end <= day);
  const last = qs[qs.length - 1];
  if (!last) return null;
  const ya = qs.find((q) => {
    const gap = daysBetween(q.end, last.end);
    return gap >= 345 && gap <= 385;
  });
  return { end: last.end, revenue: last.val, yearAgo: ya ? ya.val : null, yoy: ya && ya.val > 0 ? last.val / ya.val - 1 : null, filed: facts.filed, ageDays: daysBetween(last.end, day) };
}

// ---------------------------------------------------------------------------------------------------------------
// A company's main figures from the same facts file: the last eight quarters and the last four fiscal years.
//
// Like the reader above, this is built from the SEC's documented shape of companyfacts
// (facts -> taxonomy -> tag -> units -> unit -> [{ start?, end, val, form, fp, fy, filed }]); no live answer was seen
// on the machine it was written on. Assumptions that need a look at a live file are listed in FUNDAMENTALS_ASSUMPTIONS.
//
// The traps handled:
//   - a filing repeats a period that an earlier filing reported (comparatives, restatements): newest `filed` wins;
//   - a 10-Q reports three months AND the year to date for the same end date: a period is sorted by its length;
//   - cash-flow items are filed year to date only: a quarter is the year to date minus the year to date a quarter
//     earlier, and the fourth quarter is the year minus nine months;
//   - a company moves to a new tag and leaves the old one behind: the tag with the newest period is read first, and
//     an older tag only fills periods the newer one does not cover;
//   - balance-sheet items are a moment, not a period (no `start`): they are matched to a period by its last day.
// Averages (weighted share counts) cannot be subtracted, so only their three-month and full-year figures are used.
// ---------------------------------------------------------------------------------------------------------------

export const FUNDAMENTALS_ASSUMPTIONS = [
  "dei:EntityCommonStockSharesOutstanding is filed under units.shares with `end` set to the cover-page date, a few weeks after the period ends",
  "per-share profit is filed under the unit key \"USD/shares\"",
  "us-gaap:LongTermDebt includes the part due within a year; us-gaap:LongTermDebtNoncurrent does not",
  "companies with more than one share class may have no cover-page share count in this file (facts split by class are left out of it)",
];

type XFact = Fact;
type TagBook = Record<string, { units?: Record<string, XFact[] | undefined> } | undefined>;
/** `mixed`: worked out from two versions of one year (sig20): the part taken off was restated after the whole was filed. */
type Cell = { val: number; form: string; filed: string; derived: boolean; mixed?: boolean };
type Series = { tag: string; q: Map<string, Cell>; y: Map<string, Cell>; newest: string };

const FILING_FORMS = new Set(["10-Q", "10-K", "10-Q/A", "10-K/A"]);
const okNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const between = (x: number, lo: number, hi: number) => x >= lo && x <= hi;
const later = (a: string, b: string) => (a > b ? a : b);

/** sig20 (register 2026-12-28-sig20-worked-out-figures-not-known-when-wrong): how far the part taken off may have been restated. */
const MIXED_OVER = 0.05;
/** The entry's one switch: off when the rule sets sales aside in over one copy in ten. */
const MIXED_ON = true;

/** One tag's facts as three-month and full-year figures keyed by the period's last day. */
function durationSeries(tag: string, facts: XFact[], additive: boolean): Series {
  const newest = new Map<string, XFact>();
  for (const row of facts) {
    if (!row || !row.start || !row.end || !okNum(row.val) || !row.form || !FILING_FORMS.has(row.form)) continue;
    const key = `${row.start}|${row.end}`;
    const seen = newest.get(key);
    if (!seen || (row.filed ?? "") > (seen.filed ?? "")) newest.set(key, row);
  }
  const rows = [...newest.values()].map((r) => ({ start: r.start!, end: r.end!, val: r.val!, form: r.form!, filed: r.filed ?? "", span: daysBetween(r.start!, r.end!) }));
  const q = new Map<string, Cell>();
  const y = new Map<string, Cell>();
  // When two periods share an end day (a shifted calendar), the one filed last is kept.
  const put = (m: Map<string, Cell>, end: string, c: Cell) => {
    const had = m.get(end);
    if (!had || c.filed >= had.filed) m.set(end, c);
  };
  for (const r of rows) {
    if (between(r.span, 80, 100)) put(q, r.end, { val: r.val, form: r.form, filed: r.filed, derived: false });
    else if (between(r.span, 350, 380)) put(y, r.end, { val: r.val, form: r.form, filed: r.filed, derived: false });
  }
  if (additive) {
    const filings = (p: { start: string; end: string }) => facts.filter((f) => f?.start === p.start && f.end === p.end && okNum(f.val) && f.form && FILING_FORMS.has(f.form)).sort((a, b) => ((a.filed ?? "") < (b.filed ?? "") ? -1 : 1));
    for (const r of rows) {
      if (r.span < 170 || r.span > 380 || q.has(r.end)) continue;
      const prev = rows.find((p) => p.start === r.start && between(r.span - p.span, 80, 100));
      if (!prev) continue;
      // The part as it stood when the whole was filed; or, for a whole filed again since, the whole as first filed beside the part.
      const [now, then] = prev.filed > r.filed ? [prev.val, filings(prev).filter((f) => (f.filed ?? "") <= r.filed).at(-1)?.val] : [r.val, filings(r).find((f) => (f.filed ?? "") >= prev.filed)?.val];
      const mixed = then != null && Math.abs(now - then) > MIXED_OVER * Math.max(Math.abs(r.val), Math.abs(prev.val), Math.abs(then));
      q.set(r.end, { val: r.val - prev.val, form: r.form, filed: later(r.filed, prev.filed), derived: true, ...(mixed && MIXED_ON ? { mixed } : {}) });
    }
  }
  let last = "";
  for (const end of q.keys()) last = later(last, end);
  for (const end of y.keys()) last = later(last, end);
  return { tag, q, y, newest: last };
}

/** One tag's balance-sheet facts keyed by their day. */
function instantSeries(facts: XFact[] | undefined, anyForm = false): Map<string, Cell> {
  const out = new Map<string, Cell>();
  for (const row of facts ?? []) {
    if (!row || row.start || !row.end || !okNum(row.val) || !row.form) continue;
    if (!anyForm && !FILING_FORMS.has(row.form)) continue;
    const seen = out.get(row.end);
    if (!seen || (row.filed ?? "") > seen.filed) out.set(row.end, { val: row.val, form: row.form, filed: row.filed ?? "", derived: false });
  }
  return out;
}

/**
 * Cover-page share counts (dei:EntityCommonStockSharesOutstanding) by date, positive only (tabs13). A company with more
 * than one share class files one count per class on the same cover page; when companyfacts keeps several values for one
 * date from one filing (accession), they are the classes and are added up. Between filings for the same date the latest
 * filed wins, as instantSeries does. Rows without an accession keep instantSeries' rule (the first of the latest filing).
 */
export function coverShareCounts(facts: Array<XFact & { accn?: string }> | undefined): Map<string, Cell> {
  const byEnd = new Map<string, Map<string, { filed: string; form: string; vals: number[] }>>();
  for (const row of facts ?? []) {
    if (!row || row.start || !row.end || !okNum(row.val) || !(row.val > 0) || !row.form) continue;
    const accn = String(row.accn ?? "") || `filed:${row.filed ?? ""}`;
    const m = byEnd.get(row.end) ?? byEnd.set(row.end, new Map()).get(row.end)!;
    const g = m.get(accn) ?? m.set(accn, { filed: row.filed ?? "", form: row.form, vals: [] }).get(accn)!;
    g.vals.push(row.val);
  }
  const out = new Map<string, Cell>();
  for (const [end, groups] of byEnd) {
    let best: { filed: string; form: string; vals: number[]; key: string } | null = null;
    for (const [key, g] of groups) if (!best || g.filed > best.filed) best = { ...g, key };
    if (!best) continue;
    const vals = best.key.startsWith("filed:") ? best.vals.slice(0, 1) : [...new Set(best.vals)];
    out.set(end, { val: vals.reduce((a, b) => a + b, 0), form: best.form, filed: best.filed, derived: vals.length > 1 });
  }
  return out;
}

const N = null as number | null;
export type FundPeriod = {
  /** The period's last day, and the form its income figures came from. */
  end: string;
  form: string | null;
  revenue: number | null;
  grossProfit: number | null;
  operatingIncome: number | null;
  netIncome: number | null;
  epsDiluted: number | null;
  operatingCashFlow: number | null;
  /** Spending on property and equipment, as a positive number. */
  capex: number | null;
  freeCashFlow: number | null;
  cash: number | null;
  totalDebt: number | null;
  netDebt: number | null;
  totalAssets: number | null;
  equity: number | null;
  sharesOutstanding: number | null;
  dilutedShares: number | null;
  grossMargin: number | null;
  operatingMargin: number | null;
  netMargin: number | null;
  /** Figures worked out by subtraction (a fourth quarter, or a quarter of a year-to-date item) rather than filed on their own. */
  derived: string[];
};
export type FundTtm = {
  /** The last day the twelve months run to; null when twelve months could not be put together. */
  end: string | null;
  basis: "four quarters" | "fiscal year" | null;
  revenue: number | null;
  netIncome: number | null;
  eps: number | null;
  operatingCashFlow: number | null;
  freeCashFlow: number | null;
  /** e2e4 (2026-12-25-e2e4-sec-ttm-same-twelve-months): figures one of the four quarters lacked, taken from the fiscal year those four quarters make up. Absent when none was. */
  fromYear?: string[];
};
export type Fundamentals = {
  entity: string | null;
  /** Oldest first: at most eight quarters and four fiscal years. */
  quarters: FundPeriod[];
  years: FundPeriod[];
  ttm: FundTtm;
  /** The newest share count on file, and where it came from. */
  shares: { value: number; asOf: string; basis: "cover page" | "balance sheet" | "diluted average" } | null;
  /** The newest balance-sheet figures (from the newest quarter or year, whichever ends later). */
  latest: { end: string; cash: number | null; totalDebt: number | null; netDebt: number | null; equity: number | null; totalAssets: number | null } | null;
  /** The day the filing holding the newest period reached the SEC. */
  filed: string | null;
  /** Which tag each figure was read from first. */
  tags: Record<string, string | null>;
  /**
   * Cash handed to shareholders (dividends round, 2026-12-12): per fiscal year, oldest first, at most the last six, and
   * the newest four quarters added up where four in a row are on file. Absent on a copy parsed before that day (the
   * next weekly read of the company's file fills it); present with empty `years` for a company that reports none.
   */
  payouts?: Payouts;
  /** sig19: what the company filed under each tag its total revenue could sit in, for the periods above (six fiscal years). */
  revTags?: RevTags;
  /** sig19: revenue that cannot be the company's whole revenue is set aside here, with the reason, and reads as null above. */
  held?: Held;
  /** audit30: the quarters of a fiscal year they do not add up to: their sales are set aside here and read as null above. */
  off?: Off;
  /** sig20: worked-out figures the company's own filings speak against, set aside here with the reason, and read as null (or mended) above. */
  wrong?: Wrong;
  /** sig20: the quarters whose figure mixes two versions of one year, by figure; and the balances where only the debt due within a year is on file although more was filed within the year before. */
  mixed?: Record<string, string[]>;
  partDebt?: string[];
};
/** One period's cash to shareholders. Money figures are positive dollars as filed; per-share as filed (not adjusted for a later split). */
export type PayoutPeriod = {
  end: string;
  /** Dividends declared per common share (falls back to cash paid per share where only that is filed). */
  dividendsPerShare: number | null;
  /** Cash paid as dividends (cash-flow statement). */
  dividendsPaid: number | null;
  /** Cash paid to buy back the company's own shares (cash-flow statement). */
  buybacks: number | null;
};
export type Payouts = { years: PayoutPeriod[]; ttm: (PayoutPeriod & { basis: "four quarters" | "fiscal year" }) | null };
export const PAYOUT_TAGS = {
  dividendsPerShare: ["CommonStockDividendsPerShareDeclared", "CommonStockDividendsPerShareCashPaid"],
  dividendsPaid: ["PaymentsOfDividendsCommonStock", "PaymentsOfDividends", "PaymentsOfOrdinaryDividends"],
  buybacks: ["PaymentsForRepurchaseOfCommonStock", "PaymentsForRepurchaseOfEquity"],
} as const;

const DURATION_TAGS = {
  revenue: REVENUE_TAGS,
  grossProfit: ["GrossProfit"],
  costOfRevenue: ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"],
  operatingIncome: ["OperatingIncomeLoss"],
  netIncome: ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"],
  operatingCashFlow: ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
} as const;
const EPS_TAGS = ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted"];
const DILUTED_SHARE_TAGS = ["WeightedAverageNumberOfDilutedSharesOutstanding"];

/** a / b, or null when either is missing or b is zero or negative (a ratio on such a base means nothing). */
export function safeDiv(a: number | null | undefined, b: number | null | undefined): number | null {
  if (!okNum(a) || !okNum(b) || !(b > 0)) return null;
  const r = a / b;
  return Number.isFinite(r) ? r : null;
}

/** data.sec.gov/api/xbrl/companyfacts/CIK##########.json -> the company's main figures. Pure; never throws. */
export function parseFundamentals(json: unknown): Fundamentals {
  const root = (json && typeof json === "object" ? json : {}) as { entityName?: unknown; facts?: { "us-gaap"?: TagBook; dei?: TagBook } };
  const gaap: TagBook = root.facts?.["us-gaap"] ?? {};
  const dei: TagBook = root.facts?.dei ?? {};
  const tags: Record<string, string | null> = {};

  // Each figure's tags, the one with the newest period first; ties keep the order of the list.
  const ranked = (name: string, list: readonly string[], unit: string, additive: boolean): Series[] => {
    const all = list.map((tag) => durationSeries(tag, gaap[tag]?.units?.[unit] ?? [], additive)).filter((s) => s.newest);
    all.sort((a, b) => (a.newest === b.newest ? 0 : a.newest > b.newest ? -1 : 1));
    tags[name] = all[0]?.tag ?? null;
    return all;
  };
  const at = (series: Series[], kind: "q" | "y", end: string): Cell | null => {
    for (const s of series) {
      const c = s[kind].get(end);
      if (c) return c;
    }
    return null;
  };
  const d = {
    revenue: ranked("revenue", DURATION_TAGS.revenue, "USD", true),
    grossProfit: ranked("grossProfit", DURATION_TAGS.grossProfit, "USD", true),
    costOfRevenue: ranked("costOfRevenue", DURATION_TAGS.costOfRevenue, "USD", true),
    operatingIncome: ranked("operatingIncome", DURATION_TAGS.operatingIncome, "USD", true),
    netIncome: ranked("netIncome", DURATION_TAGS.netIncome, "USD", true),
    operatingCashFlow: ranked("operatingCashFlow", DURATION_TAGS.operatingCashFlow, "USD", true),
    capex: ranked("capex", DURATION_TAGS.capex, "USD", true),
    // A fourth quarter's profit a share is the year minus nine months: the usual approximation, marked as derived.
    eps: ranked("epsDiluted", EPS_TAGS, "USD/shares", true),
    dilutedShares: ranked("dilutedShares", DILUTED_SHARE_TAGS, "shares", false),
  };

  const inst = (tag: string) => instantSeries(gaap[tag]?.units?.USD);
  const bs = {
    cash: [inst("CashAndCashEquivalentsAtCarryingValue"), inst("CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents")],
    assets: [inst("Assets")],
    equity: [inst("StockholdersEquity"), inst("StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest")],
    debtAll: [inst("DebtLongtermAndShorttermCombinedAmount")],
    debtLongOnly: [inst("LongTermDebtNoncurrent"), inst("LongTermDebtAndCapitalLeaseObligations")],
    debtLongWithCurrent: [inst("LongTermDebt"), inst("LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities")],
    debtCurrentAll: [inst("DebtCurrent")],
    debtLongCurrent: [inst("LongTermDebtCurrent"), inst("LongTermDebtAndCapitalLeaseObligationsCurrent")],
    debtShort: [inst("ShortTermBorrowings"), inst("CommercialPaper")],
  };
  const on = (maps: Array<Map<string, Cell>>, end: string): number | null => {
    for (const m of maps) {
      const c = m.get(end);
      if (c) return c.val;
    }
    return null;
  };
  /** Long-term debt plus the debt due within a year, from whichever tags the company uses on that day. */
  const debtOn = (end: string): number | null => {
    const all = on(bs.debtAll, end);
    if (all != null) return all;
    const longOnly = on(bs.debtLongOnly, end);
    const withCurrent = on(bs.debtLongWithCurrent, end);
    const currentAll = on(bs.debtCurrentAll, end);
    const longCurrent = on(bs.debtLongCurrent, end);
    const short = on(bs.debtShort, end);
    if (longOnly != null) return longOnly + (currentAll ?? (longCurrent ?? 0) + (short ?? 0));
    if (withCurrent != null) return withCurrent + (short ?? 0);
    if (currentAll != null) return currentAll;
    if (longCurrent != null || short != null) return (longCurrent ?? 0) + (short ?? 0);
    return null;
  };

  const cover = [...coverShareCounts(dei.EntityCommonStockSharesOutstanding?.units?.shares).entries()].filter(([, c]) => c.val > 0).sort((a, b) => a[0].localeCompare(b[0]));
  const sheetShares = instantSeries(gaap.CommonStockSharesOutstanding?.units?.shares);
  const sharesFor = (end: string): number | null => {
    const c = cover.find(([day]) => day >= end && daysBetween(end, day) <= 100);
    if (c) return c[1].val;
    const s = sheetShares.get(end);
    return s && s.val > 0 ? s.val : null;
  };

  const mixed: Record<string, string[]> = {};
  const note = (name: string, end: string) => { if (!mixed[name]?.includes(end)) (mixed[name] ??= []).push(end); };
  const period = (kind: "q" | "y", end: string): FundPeriod => {
    const derived: string[] = [];
    const take = (name: string, series: Series[]): number | null => {
      const c = at(series, kind, end);
      if (c?.derived) derived.push(name);
      if (c?.mixed && kind === "q") note(name, end);
      return c ? c.val : null;
    };
    const revenue = take("revenue", d.revenue);
    let grossProfit = take("grossProfit", d.grossProfit);
    if (grossProfit == null && revenue != null) {
      const cost = at(d.costOfRevenue, kind, end);
      if (cost) {
        grossProfit = revenue - cost.val;
        if (cost.derived && !derived.includes("grossProfit")) derived.push("grossProfit");
        if (kind === "q" && (cost.mixed || mixed.revenue?.includes(end))) note("grossProfit", end);
      }
    }
    const operatingIncome = take("operatingIncome", d.operatingIncome);
    const netIncome = take("netIncome", d.netIncome);
    const epsDiluted = take("epsDiluted", d.eps);
    const operatingCashFlow = take("operatingCashFlow", d.operatingCashFlow);
    const capexRaw = take("capex", d.capex);
    const capex = capexRaw == null ? null : Math.abs(capexRaw);
    const cash = on(bs.cash, end);
    const totalDebt = debtOn(end);
    const head = at(d.revenue, kind, end) ?? at(d.netIncome, kind, end) ?? at(d.operatingCashFlow, kind, end);
    return {
      end, form: head?.form ?? null, revenue, grossProfit, operatingIncome, netIncome, epsDiluted, operatingCashFlow, capex,
      freeCashFlow: operatingCashFlow != null && capex != null ? operatingCashFlow - capex : null,
      cash, totalDebt, netDebt: totalDebt != null && cash != null ? totalDebt - cash : null,
      totalAssets: on(bs.assets, end), equity: on(bs.equity, end),
      sharesOutstanding: sharesFor(end), dilutedShares: take("dilutedShares", d.dilutedShares),
      grossMargin: safeDiv(grossProfit, revenue), operatingMargin: safeDiv(operatingIncome, revenue), netMargin: safeDiv(netIncome, revenue),
      derived,
    };
  };

  // The periods shown are those the income statement or the cash-flow statement reports.
  const axis = (kind: "q" | "y", keep: number): string[] => {
    const ends = new Set<string>();
    for (const list of [d.revenue, d.netIncome, d.operatingIncome, d.operatingCashFlow]) for (const s of list) for (const end of s[kind].keys()) ends.add(end);
    return [...ends].sort().slice(-keep);
  };
  const quarters = axis("q", 8).map((end) => period("q", end));
  const years = axis("y", 4).map((end) => period("y", end));

  const lastQ = quarters[quarters.length - 1];
  const lastY = years[years.length - 1];
  const four = quarters.slice(-4);
  const fourInARow = four.length === 4 && four.every((p, i) => i === 0 || between(daysBetween(four[i - 1].end, p.end), 80, 100));
  const sum = (key: "revenue" | "netIncome" | "epsDiluted" | "operatingCashFlow" | "freeCashFlow"): number | null => {
    let total = 0;
    for (const p of four) {
      const v = p[key];
      if (v == null) return null;
      total += v;
    }
    return total;
  };
  let ttm: FundTtm = { end: null, basis: null, revenue: N, netIncome: N, eps: N, operatingCashFlow: N, freeCashFlow: N };
  if (fourInARow) ttm = { end: lastQ.end, basis: "four quarters", revenue: sum("revenue"), netIncome: sum("netIncome"), eps: sum("epsDiluted"), operatingCashFlow: sum("operatingCashFlow"), freeCashFlow: sum("freeCashFlow") };
  else if (lastY && (!lastQ || lastY.end >= lastQ.end)) ttm = { end: lastY.end, basis: "fiscal year", revenue: lastY.revenue, netIncome: lastY.netIncome, eps: lastY.epsDiluted, operatingCashFlow: lastY.operatingCashFlow, freeCashFlow: lastY.freeCashFlow };
  // e2e4 (2026-12-25-e2e4-sec-ttm-same-twelve-months): a figure one quarter lacks, from the year the four quarters are.
  ttm = ttmWithYear({ quarters, years, ttm });

  const newest = lastQ && lastY ? (lastQ.end >= lastY.end ? lastQ : lastY) : lastQ ?? lastY ?? null;
  let shares: Fundamentals["shares"] = null;
  const lastCover = cover[cover.length - 1];
  const lastSheet = [...sheetShares.entries()].filter(([, c]) => c.val > 0).sort((a, b) => a[0].localeCompare(b[0])).pop();
  const lastDiluted = [...quarters, ...years].filter((p) => p.dilutedShares != null && p.dilutedShares > 0).sort((a, b) => a.end.localeCompare(b.end)).pop();
  if (lastCover) shares = { value: lastCover[1].val, asOf: lastCover[0], basis: "cover page" };
  else if (lastSheet) shares = { value: lastSheet[1].val, asOf: lastSheet[0], basis: "balance sheet" };
  else if (lastDiluted) shares = { value: lastDiluted.dilutedShares as number, asOf: lastDiluted.end, basis: "diluted average" };

  let filed: string | null = null;
  if (newest) {
    const kind = newest === lastQ ? "q" : "y";
    for (const list of [d.revenue, d.netIncome, d.operatingCashFlow]) {
      const c = at(list, kind, newest.end);
      if (c?.filed && (!filed || c.filed < filed)) filed = c.filed;
    }
  }
  // Cash to shareholders (dividends round): three figures per fiscal year, and the newest four quarters added up when
  // the four are in a row (cash-flow items are filed year to date, so a quarter is a subtraction, as above).
  const pay = {
    dividendsPerShare: ranked("dividendsPerShare", PAYOUT_TAGS.dividendsPerShare, "USD/shares", true),
    dividendsPaid: ranked("dividendsPaid", PAYOUT_TAGS.dividendsPaid, "USD", true),
    buybacks: ranked("buybacks", PAYOUT_TAGS.buybacks, "USD", true),
  };
  const payAt = (kind: "q" | "y", end: string): PayoutPeriod => {
    const v = (series: Series[]) => { const c = at(series, kind, end); return c ? Math.abs(c.val) : null; };
    return { end, dividendsPerShare: v(pay.dividendsPerShare), dividendsPaid: v(pay.dividendsPaid), buybacks: v(pay.buybacks) };
  };
  const payEnds = (kind: "q" | "y", keep: number): string[] => {
    const ends = new Set<string>();
    for (const list of Object.values(pay)) for (const s of list) for (const end of s[kind].keys()) ends.add(end);
    return [...ends].sort().slice(-keep);
  };
  const payYears = payEnds("y", 6).map((end) => payAt("y", end));
  const payQ = payEnds("q", 4).map((end) => payAt("q", end));
  const payRow = payQ.length === 4 && payQ.every((p, i) => i === 0 || between(daysBetween(payQ[i - 1].end, p.end), 80, 100));
  const lastPayY = payYears[payYears.length - 1];
  let payTtm: Payouts["ttm"] = null;
  if (payRow && (!lastPayY || payQ[3].end > lastPayY.end)) {
    // A figure missing in any of the four quarters is "not known" for the twelve months, never a partial sum.
    const add = (key: "dividendsPerShare" | "dividendsPaid" | "buybacks"): number | null => (payQ.every((p) => p[key] != null) ? payQ.reduce((t, p) => t + (p[key] as number), 0) : null);
    payTtm = { end: payQ[3].end, basis: "four quarters", dividendsPerShare: add("dividendsPerShare"), dividendsPaid: add("dividendsPaid"), buybacks: add("buybacks") };
  } else if (lastPayY) payTtm = { ...lastPayY, basis: "fiscal year" };

  // sig20: balances whose only debt figure is the part due within a year, less than half of a whole one filed in the 400 days before.
  const whole = [...new Set([...bs.debtAll, ...bs.debtLongOnly, ...bs.debtLongWithCurrent].flatMap((m) => [...m.keys()]))].sort();
  const partDebt = [...new Set([...quarters, ...years].map((p) => p.end))].sort().filter((end) => {
    const v = debtOn(end);
    return v != null && !whole.includes(end) && whole.some((w) => w < end && daysBetween(w, end) <= 400 && (debtOn(w) ?? 0) > 2 * v);
  });

  const revTags: RevTags = {};
  const pick = (m: Map<string, Cell>, ends: readonly string[]) => Object.fromEntries(ends.flatMap((e) => (m.has(e) ? [[e, m.get(e)!.val]] : [])));
  const [qEnds, yEnds] = [axis("q", 8), axis("y", 6)];
  for (const tag of REVENUE_EVIDENCE_TAGS) {
    const t = durationSeries(tag, gaap[tag]?.units?.USD ?? [], true);
    const q = pick(t.q, qEnds), y = pick(t.y, yEnds);
    if (Object.keys(q).length || Object.keys(y).length) revTags[tag] = { ...(Object.keys(q).length ? { q } : {}), ...(Object.keys(y).length ? { y } : {}) };
  }

  return {
    entity: typeof root.entityName === "string" ? root.entityName.slice(0, 120) : null,
    quarters, years, ttm, shares,
    latest: newest ? { end: newest.end, cash: newest.cash, totalDebt: newest.totalDebt, netDebt: newest.netDebt, equity: newest.equity, totalAssets: newest.totalAssets } : null,
    filed, tags,
    payouts: { years: payYears, ttm: payTtm }, revTags,
    ...(Object.keys(mixed).length ? { mixed } : {}), ...(partDebt.length ? { partDebt } : {}),
  };
}

/** A ratio, or why there is none: a figure is missing, or the base is zero or negative so the ratio means nothing. */
export type Ratio = { value: number | null; why: null | "missing" | "not meaningful" };
export type Valuation = {
  price: number | null;
  marketValue: number | null;
  /** The share count the market value is on (classSafeShares: a one-class cover count is replaced by the diluted average). */
  shares?: ShareCount | null;
  /** pipeline12: why the market value or the P/E is empty when a listed share change of unknown kind is in the way. */
  basisNote?: string | null;
  /** audit31: why the filed count cannot be put on this price; the market value and the ratios on it then read "not clear". */
  unclear?: string | null;
  /** Price over the last twelve months' profit a share; over sales; over stockholders' equity; free cash flow over market value. */
  priceToEarnings: Ratio;
  priceToSales: Ratio;
  priceToBook: Ratio;
  fcfYield: Ratio;
};

const ratio = (a: number | null | undefined, b: number | null | undefined): Ratio => {
  if (!okNum(a) || !okNum(b)) return { value: null, why: "missing" };
  const v = safeDiv(a, b);
  return v == null ? { value: null, why: "not meaningful" } : { value: v, why: null };
};

/**
 * Arithmetic on the filed figures and a share price. Pure. dataaudit11 V1: the share count and the profit a share are put
 * on the price's share basis through the splits the site holds (`splits`, ratio = new shares per old) dated after the
 * count's date and after the newest report's filing day, through `today`: after a 10-for-1 the price is a tenth while the
 * filed count and profit a share stay on the old basis until the next report, and the market value and P/E read a tenth.
 */
export function valuation(f: Fundamentals | null | undefined, price: number | null | undefined, splits: readonly Split[] = [], today: string = new Date().toISOString().slice(0, 10), listed: ListedCount | null = null): Valuation {
  const p = okNum(price) && price > 0 ? price : null;
  const counted = usableShares(classSafeShares(f, splits));
  // pipeline12 (amendment 2026-12-22-pipeline12-same-day-shares): the count and the profit a share are brought to the
  // price's day through the listed splits only. A listed change of unknown kind (a spin-off or a stock dividend: CMCSA
  // 1.067) after the count's date leaves no market value, and one after the filing leaves no P/E; `basisNote` says why.
  const span = counted ? shareSpan(splits, counted.asOf, today) : null;
  // audit31: a count of something else than what is priced (depositary shares, one class of two) leaves no market value.
  const doubt = countDoubt(counted, listed, splits);
  const shares = counted && span && !span.unknown.length && !doubt ? counted.value * span.multiple : null;
  const marketValue = p != null && shares != null ? p * shares : null;
  const epsSpan = f?.filed ? shareSpan(splits, f.filed, today) : null;
  const eps = epsSpan?.unknown.length ? null : okNum(f?.ttm.eps) ? (f!.ttm.eps as number) / (epsSpan?.multiple ?? 1) : f?.ttm.eps;
  const notes = [doubt ? `Market value not clear: ${doubt}.` : counted && span?.unknown.length ? `No market value: ${unknownText(span.unknown, `the share count's date (${counted.asOf})`)}.` : null, f?.filed && epsSpan?.unknown.length ? `No P/E: ${unknownText(epsSpan.unknown, `the newest filing (${f.filed})`)}.` : null].filter((x): x is string => !!x);
  return {
    price: p, marketValue, shares: counted, unclear: doubt, basisNote: notes.length ? notes.join(" ") : null,
    priceToEarnings: ratio(p, eps),
    priceToSales: ratio(marketValue, f?.ttm.revenue),
    priceToBook: ratio(marketValue, f?.latest?.equity),
    fcfYield: ratio(f?.ttm.freeCashFlow, marketValue),
  };
}
