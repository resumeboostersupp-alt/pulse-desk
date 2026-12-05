// Pure readers for the free rates and Treasury-cash feeds shown on the Macro tab as context:
//   - New York Fed Markets API (markets.newyorkfed.org, no key): SOFR, BGCR and TGCR (secured overnight rates), the
//     Fed's overnight reverse repo take-up, and the weekly System Open Market Account (SOMA) holdings summary. The
//     site already reads EFFR from this host for the Fed-futures reader (fed-futures.ts); these are other endpoints.
//   - Treasury Fiscal Data (api.fiscaldata.treasury.gov, no key): the Treasury General Account balance (Daily Treasury
//     Statement), total public debt (Debt to the Penny) and the monthly deficit (Monthly Treasury Statement table 1).
//     The site already reads this host for auction results (treasury-auctions.ts); these are other datasets.
//   - TreasuryDirect securities API (www.treasurydirect.gov/TA_WS, no key): announced upcoming auctions and results of
//     recent ones, often posted minutes after an auction closes.
// No requests here.

import { num } from "./feed-parse.ts";

// ---------------------------------------------------------------- New York Fed

export const NYFED_PAGE = "https://www.newyorkfed.org/markets/reference-rates/sofr";
export const NYFED_TERMS = "Source: Federal Reserve Bank of New York, used under its terms of use. The New York Fed does not endorse this site or its use of the data.";
export const NYFED_DTCC_NOTE = "SOFR, BGCR and TGCR are calculated in part from transaction data provided by DTCC Solutions LLC, as the New York Fed notes.";
export const SECURED_RATES = ["sofr", "bgcr", "tgcr"] as const;
export type SecuredRate = (typeof SECURED_RATES)[number];
export const securedUrl = (rate: SecuredRate, n = 10) => `https://markets.newyorkfed.org/api/rates/secured/${rate}/last/${n}.json`;
export const rrpUrl = (startDate: string) => `https://markets.newyorkfed.org/api/rp/reverserepo/propositions/search.json?startDate=${startDate}`;
export const SOMA_URL = "https://markets.newyorkfed.org/api/soma/summary.json";

export type RatePoint = { date: string; rate: number; p1: number | null; p99: number | null; volumeBn: number | null };

/** One secured rate's recent days, newest first. */
export function parseSecured(json: unknown): RatePoint[] | null {
  const rows = (json as { refRates?: unknown } | null)?.refRates;
  if (!Array.isArray(rows)) return null;
  const out: RatePoint[] = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    const rate = num(r?.percentRate);
    if (typeof r?.effectiveDate !== "string" || rate == null) continue;
    out.push({ date: r.effectiveDate, rate, p1: num(r.percentPercentile1), p99: num(r.percentPercentile99), volumeBn: num(r.volumeInBillions) });
  }
  out.sort((a, b) => (a.date < b.date ? 1 : -1));
  return out.length ? out : null;
}

export type RrpDay = { date: string; acceptedBn: number };

/** Overnight reverse repo take-up per day, newest first, in billions of dollars. */
export function parseRrp(json: unknown): RrpDay[] | null {
  const ops = (json as { repo?: { operations?: unknown } } | null)?.repo?.operations;
  if (!Array.isArray(ops)) return null;
  const by = new Map<string, number>();
  for (const o of ops as Array<Record<string, unknown>>) {
    const amt = num(o?.totalAmtAccepted);
    if (typeof o?.operationDate !== "string" || amt == null || (typeof o.operationType === "string" && !/reverse/i.test(o.operationType))) continue;
    by.set(o.operationDate, (by.get(o.operationDate) ?? 0) + amt / 1e9);
  }
  return [...by].map(([date, acceptedBn]) => ({ date, acceptedBn })).sort((a, b) => (a.date < b.date ? 1 : -1));
}

export type SomaWeek = { date: string; totalBn: number; billsBn: number | null; notesBondsBn: number | null; tipsBn: number | null; mbsBn: number | null };
export type SomaView = { latest: SomaWeek; fourWeeksAgo: SomaWeek | null; yearAgo: SomaWeek | null; weeks: SomaWeek[] };

/** The weekly SOMA summary: the latest week, four weeks and a year earlier. Amounts in billions. */
export function parseSoma(json: unknown): SomaView | null {
  const rows = (json as { soma?: { summary?: unknown } } | null)?.soma?.summary;
  if (!Array.isArray(rows)) return null;
  const bn = (x: unknown) => {
    const n = num(x);
    return n == null ? null : n / 1e9;
  };
  const weeks: SomaWeek[] = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    const total = bn(r?.total);
    if (typeof r?.asOfDate !== "string" || total == null) continue;
    weeks.push({ date: r.asOfDate, totalBn: total, billsBn: bn(r.bills), notesBondsBn: bn(r.notesbonds), tipsBn: bn(r.tips), mbsBn: bn(r.mbs) });
  }
  weeks.sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!weeks.length) return null;
  const latest = weeks[0];
  const near = (days: number) => {
    const target = Date.parse(latest.date) - days * 86400_000;
    return weeks.find((w) => Math.abs(Date.parse(w.date) - target) <= 4 * 86400_000) ?? null;
  };
  return { latest, fourWeeksAgo: near(28), yearAgo: near(364), weeks: weeks.slice(0, 14) };
}

// ---------------------------------------------------------------- Treasury Fiscal Data

const FISCAL = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service";
export const TGA_URL = `${FISCAL}/v1/accounting/dts/operating_cash_balance?sort=-record_date&page%5Bsize%5D=200`;
export const DEBT_URL = `${FISCAL}/v2/accounting/od/debt_to_penny?sort=-record_date&page%5Bsize%5D=40`;
export const MTS_URL = `${FISCAL}/v1/accounting/mts/mts_table_1?sort=-record_date&page%5Bsize%5D=60`;
export const FISCAL_PAGE = "https://fiscaldata.treasury.gov/datasets/daily-treasury-statement/";

export type DatedValue = { date: string; value: number };
export type Trail = { latest: DatedValue; weekAgo: DatedValue | null; monthAgo: DatedValue | null };

const fiscalRows = (json: unknown): Array<Record<string, unknown>> | null => {
  const d = (json as { data?: unknown } | null)?.data;
  return Array.isArray(d) ? (d as Array<Record<string, unknown>>) : null;
};

/** The latest value and the ones about 7 and 30 days before it, from rows newest first. */
export function trail(rows: DatedValue[]): Trail | null {
  if (!rows.length) return null;
  const latest = rows[0];
  const back = (days: number) => rows.find((r) => Date.parse(r.date) <= Date.parse(latest.date) - days * 86400_000) ?? null;
  return { latest, weekAgo: back(7), monthAgo: back(30) };
}

/**
 * The Treasury General Account's closing balance by day, in billions. Since late 2021 the statement's row is named
 * "Treasury General Account (TGA) Closing Balance" and its amount sits in the open_today_bal column; close_today_bal
 * is read first in case that changes back. Amounts arrive in millions.
 */
export function parseTga(json: unknown): Trail | null {
  const rows = fiscalRows(json);
  if (!rows) return null;
  const out: DatedValue[] = [];
  for (const r of rows) {
    if (typeof r.account_type !== "string" || !/TGA\)? Closing Balance/i.test(r.account_type) || typeof r.record_date !== "string") continue;
    const v = num(r.close_today_bal) ?? num(r.open_today_bal);
    if (v != null && !out.some((o) => o.date === r.record_date)) out.push({ date: r.record_date, value: v / 1000 });
  }
  out.sort((a, b) => (a.date < b.date ? 1 : -1));
  return trail(out);
}

export type DebtView = Trail & { heldByPublicBn: number | null; intragovBn: number | null };

/** Total public debt outstanding by day, in billions, with the split on the latest day. */
export function parseDebt(json: unknown): DebtView | null {
  const rows = fiscalRows(json);
  if (!rows) return null;
  const out: DatedValue[] = [];
  let first: Record<string, unknown> | null = null;
  for (const r of rows) {
    const v = num(r.tot_pub_debt_out_amt);
    if (typeof r.record_date !== "string" || v == null) continue;
    out.push({ date: r.record_date, value: v / 1e9 });
    if (!first || r.record_date > (first.record_date as string)) first = r;
  }
  out.sort((a, b) => (a.date < b.date ? 1 : -1));
  const t = trail(out);
  if (!t) return null;
  const n = (x: unknown) => {
    const v = num(x);
    return v == null ? null : v / 1e9;
  };
  return { ...t, heldByPublicBn: n(first?.debt_held_public_amt), intragovBn: n(first?.intragov_hold_amt) };
}

export type MonthBudget = { month: string; receiptsBn: number; outlaysBn: number; deficitBn: number };
export type MtsView = { asOf: string; fiscalYear: string; month: MonthBudget | null; sameMonthLastYear: MonthBudget | null; yearToDate: MonthBudget | null; priorFiscalYear: MonthBudget | null };

/**
 * The Monthly Treasury Statement's table 1 for its newest month. The table lists the prior fiscal year month by
 * month, then a "FY yyyy" heading and the current year's months; rows are placed by their line number. Deficit is
 * outlays minus receipts, so a surplus shows as a negative deficit. Amounts in billions.
 */
export function parseMts(json: unknown): MtsView | null {
  const rows = fiscalRows(json);
  if (!rows) return null;
  const dates = rows.map((r) => r.record_date).filter((d): d is string => typeof d === "string").sort();
  const asOf = dates[dates.length - 1];
  if (!asOf) return null;
  const mine = rows.filter((r) => r.record_date === asOf).sort((a, b) => (num(a.src_line_nbr) ?? 0) - (num(b.src_line_nbr) ?? 0));
  const headings = mine.map((r, i) => ({ i, d: String(r.classification_desc ?? "") })).filter((x) => /^FY \d{4}$/.test(x.d));
  if (!headings.length) return null;
  const cur = headings[headings.length - 1];
  const prev = headings.length > 1 ? headings[headings.length - 2] : null;
  const budget = (r: Record<string, unknown> | undefined): MonthBudget | null => {
    if (!r) return null;
    const rc = num(r.current_month_gross_rcpt_amt);
    const out = num(r.current_month_gross_outly_amt);
    if (rc == null || out == null) return null;
    return { month: String(r.classification_desc), receiptsBn: rc / 1e9, outlaysBn: out / 1e9, deficitBn: (out - rc) / 1e9 };
  };
  const monthName = new Date(`${asOf}T12:00:00Z`).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  const current = mine.slice(cur.i + 1);
  const prior = mine.slice(prev ? prev.i + 1 : 0, cur.i);
  return {
    asOf,
    fiscalYear: cur.d,
    month: budget(current.find((r) => r.classification_desc === monthName)),
    sameMonthLastYear: budget(prior.find((r) => r.classification_desc === monthName)),
    yearToDate: budget(current.find((r) => r.classification_desc === "Year-to-Date")),
    priorFiscalYear: budget(prior.find((r) => r.classification_desc === "Year-to-Date")),
  };
}

// ---------------------------------------------------------------- TreasuryDirect

export const TD_UPCOMING = "https://www.treasurydirect.gov/TA_WS/securities/upcoming?format=json";
export const TD_AUCTIONED = "https://www.treasurydirect.gov/TA_WS/securities/auctioned?format=json&days=14";
export const TD_PAGE = "https://www.treasurydirect.gov/auctions/upcoming/";

export type TdAuction = {
  cusip: string;
  security: string;
  type: string;
  auctionDate: string | null;
  issueDate: string | null;
  maturityDate: string | null;
  offeringBn: number | null;
  /** High yield (notes, bonds, TIPS), high discount rate (bills) or high discount margin (FRNs), in percent. */
  high: number | null;
  highLabel: "yield" | "rate" | "margin" | null;
  /** Bills only: the bond-equivalent investment rate. */
  investmentRate: number | null;
  bidToCover: number | null;
  /** Share of competitive awards that went to indirect bidders (often foreign and fund buyers), when published. */
  indirectShare: number | null;
  reopening: boolean;
};

const dateOnly = (x: unknown) => (typeof x === "string" && /^\d{4}-\d\d-\d\d/.test(x) ? x.slice(0, 10) : null);

/** TreasuryDirect's securities list: one line per auction, soonest or newest first as `order` says. */
export function parseTd(json: unknown, order: "soonest" | "newest"): TdAuction[] | null {
  if (!Array.isArray(json)) return null;
  const out: TdAuction[] = [];
  for (const r of json as Array<Record<string, unknown>>) {
    if (typeof r?.cusip !== "string") continue;
    const yieldv = num(r.highYield);
    const rate = num(r.highRate) ?? num(r.highDiscountRate);
    const margin = num(r.highDiscountMargin);
    const high = yieldv ?? rate ?? margin;
    const ind = num(r.indirectBiddersCompetitiveParAwarded);
    const dir = num(r.directBiddersCompetitiveParAwarded);
    const pd = num(r.primaryDealersCompetitiveParAwarded);
    const comp = ind != null && dir != null && pd != null ? ind + dir + pd : null;
    const term = typeof r.securityTerm === "string" ? r.securityTerm : "";
    const type = typeof r.securityType === "string" ? r.securityType : typeof r.type === "string" ? r.type : "";
    const cmb = r.cashManagementBill === "Yes" ? " (cash management)" : "";
    const tips = r.inflationProtected === "Yes" || r.type === "TIPS" ? " TIPS" : "";
    const frn = r.floatingRate === "Yes" || r.type === "FRN" ? " FRN" : "";
    out.push({
      cusip: r.cusip,
      security: `${term} ${type}${tips}${frn}${cmb}`.replace(/\s+/g, " ").trim(),
      type,
      auctionDate: dateOnly(r.auctionDate) ?? dateOnly(r.competitiveAuctionCloseDate),
      issueDate: dateOnly(r.issueDate),
      maturityDate: dateOnly(r.maturityDate),
      offeringBn: (() => {
        const v = num(r.offeringAmount);
        return v == null ? null : v / 1e9;
      })(),
      high,
      highLabel: high == null ? null : yieldv != null ? "yield" : rate != null ? "rate" : "margin",
      investmentRate: num(r.investmentRate),
      bidToCover: num(r.bidToCoverRatio),
      indirectShare: comp && comp > 0 && ind != null ? ind / comp : null,
      reopening: r.reopening === "Yes",
    });
  }
  const key = (a: TdAuction) => a.auctionDate ?? a.issueDate ?? "";
  out.sort((a, b) => (order === "soonest" ? key(a).localeCompare(key(b)) : key(b).localeCompare(key(a))) || a.security.localeCompare(b.security));
  return out;
}
