// FINRA OTC Transparency weekly summary, read keyless (owner 2026-12-07: "Add the finra one as well").
//
// The public dataset answers with no credential: POST https://api.finra.org/data/group/otcMarket/name/weeklySummary,
// JSON body, JSON answer. Checked from this machine on 2026-12-08:
//   - at most 5,000 rows per request (answer header record-max-limit: 5000; payload cap 3 MB); page with "offset";
//   - sorting is refused unless every partition key (weekStartDate) is fixed with an EQUAL filter, so the newest week
//     is found by asking for one row of each candidate Monday, newest first, until one answers (204 = not out yet);
//   - summaryTypeCode ATS_W_SMBL is one row per stock: the shares traded on all ATSs (dark pools) that week. It is
//     FINRA's own sum of the per-ATS rows (ATS_W_SMBL_FIRM): for AAPL, week of 2026-11-16, the 31 per-ATS rows add to
//     30,992,310 shares, exactly the ATS_W_SMBL row. OTC_W_SMBL is the same for off-exchange trading outside ATSs
//     (wholesalers and other OTC firms);
//   - FINRA publishes NMS Tier 1 stocks two weeks after the week ends and NMS Tier 2 stocks four weeks after, so the
//     two tiers have different newest weeks (on 2026-12-08: Tier 1 week of 2026-11-16, published 2026-12-07; Tier 2
//     week of 2026-11-02). Each stock is shown with its own tier's week and publication date.
// Terms: FINRA must be named as the source, no fee may be charged for the data and it may not be redistributed
// onward, so the site shows figures and never offers a bulk download (FINRA_NOTICE).
//
// The share. FINRA counts shares in the week (Monday to Friday). The denominator is the stock's total volume over the
// SAME sessions, summed from the daily volume the site already reads (Yahoo daily bars: all US venues). A FINRA week is
// never divided by any other week's volume; a week whose sessions are not all present gives no figure, and nor does a
// week with a split on or after its Monday (the daily volumes are split-adjusted, FINRA's shares are as traded).
// Context only: no lean, no score, nothing tested.
import { addDays, isSession } from "../nyse-calendar.ts";

export const FINRA_WEEKLY_URL = "https://api.finra.org/data/group/otcMarket/name/weeklySummary";
export const FINRA_SITE = "https://otctransparency.finra.org";
export const FINRA_NOTICE = "Source: FINRA OTC Transparency data. Shown free of charge; FINRA does not allow it to be redistributed onward.";
/** FINRA's cap on rows per request (answer header record-max-limit, 2026-12-08). */
export const FINRA_PAGE_LIMIT = 5000;
/** Pages read at most for one week, tier and kind (Tier 2's non-ATS OTC was 10,248 rows: three pages). */
export const FINRA_MAX_PAGES = 4;
/** Candidate Mondays tried at most per tier when looking for the newest published week. */
export const FINRA_PROBES = 6;
/** Weeks of ATS volume read per tier, for the 4-week share. */
export const AVG_WEEKS = 4;
export const TIERS = ["T1", "T2"] as const;
export type Tier = (typeof TIERS)[number];
export const TIER_WORDS: Record<Tier, string> = { T1: "NMS Tier 1", T2: "NMS Tier 2" };
export type Kind = "ATS_W_SMBL" | "OTC_W_SMBL";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const s = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : null);
const n = (x: unknown): number | null => {
  const v = typeof x === "string" && x.trim() ? Number(x) : x;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
};
const day = (x: unknown): string | null => {
  const v = s(x);
  return v && DAY_RE.test(v) ? v : null;
};

/** The Monday of the week holding `d` (YYYY-MM-DD). */
export function mondayOf(d: string): string {
  const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
  return addDays(d, -((dow + 6) % 7));
}

/** Candidate weeks for one tier, newest first: `count` Mondays from `start` back. */
export const candidateWeeks = (start: string, count = FINRA_PROBES): string[] => Array.from({ length: count }, (_, i) => addDays(mondayOf(start), -7 * i));
/** Where Tier 1's search starts: two weeks before this week (the soonest FINRA publishes it). */
export const tier1Start = (today: string) => addDays(mondayOf(today), -14);

const filters = (week: string, kind: Kind, tier: Tier) => [
  { compareType: "EQUAL", fieldName: "weekStartDate", fieldValue: week },
  { compareType: "EQUAL", fieldName: "summaryTypeCode", fieldValue: kind },
  { compareType: "EQUAL", fieldName: "tierIdentifier", fieldValue: tier },
];
/** One row of a week, to see whether FINRA has published it, and when. */
export const probeBody = (week: string, tier: Tier) =>
  JSON.stringify({ limit: 1, fields: ["weekStartDate", "initialPublishedDate", "lastReportedDate"], compareFilters: filters(week, "ATS_W_SMBL", tier) });
/** One page of a week's per-stock rows. */
export const pageBody = (week: string, kind: Kind, tier: Tier, offset: number) =>
  JSON.stringify({ limit: FINRA_PAGE_LIMIT, offset, fields: ["issueSymbolIdentifier", "issueName", "totalWeeklyShareQuantity", "totalWeeklyTradeCount"], compareFilters: filters(week, kind, tier) });

export type WeekInfo = { week: string; published: string | null; lastReported: string | null };
/** A probe's answer: the week and its publication date, or null when the week is not out (204, read as null). */
export function parseProbe(json: unknown, week: string): WeekInfo | null {
  const r = Array.isArray(json) ? (json[0] as Record<string, unknown> | undefined) : undefined;
  if (!r || day(r.weekStartDate) !== week) return null;
  return { week, published: day(r.initialPublishedDate), lastReported: day(r.lastReportedDate) };
}

export type FinraRaw = { symbol: string; name: string | null; shares: number; trades: number | null };
/** One page's rows: symbol, name, shares, trades. Rows without a symbol or a share count are dropped. Pure. */
export function parsePage(json: unknown): FinraRaw[] {
  if (!Array.isArray(json)) return [];
  const out: FinraRaw[] = [];
  for (const r of json as Array<Record<string, unknown>>) {
    const symbol = s(r?.issueSymbolIdentifier)?.toUpperCase() ?? null;
    const shares = n(r?.totalWeeklyShareQuantity);
    if (!symbol || shares == null) continue;
    out.push({ symbol, name: s(r?.issueName), shares, trades: n(r?.totalWeeklyTradeCount) });
  }
  return out;
}

/** Shares per stock, summed over every row for that stock (one per ATS when the rows are per ATS). Whole shares. */
export function sumBySymbol(rows: readonly FinraRaw[], into: Map<string, number> = new Map()): Map<string, number> {
  for (const r of rows) into.set(r.symbol, (into.get(r.symbol) ?? 0) + r.shares);
  for (const [k, v] of into) into.set(k, Math.round(v));
  return into;
}

/** A week of one tier as stored. `complete` is false when a page could not be read; such a week is never used. */
export type StoredWeek = WeekInfo & { complete: boolean };
export type TierStore = {
  /** Weeks of ATS shares read, newest first; weeks[0] is the newest published. */
  weeks: StoredWeek[];
  /** Whether the newest week's non-ATS OTC rows were all read. */
  otcComplete: boolean;
  /** symbol -> [non-ATS OTC shares in weeks[0], ATS shares in weeks[0], weeks[1], ...]; null where not read or absent. */
  rows: Record<string, Array<number | null>>;
};
export type FinraRow = { symbol: string; name: string | null; shares: number; trades: number | null };
export type FinraAtsStore = { tiers: Partial<Record<Tier, TierStore>>; top: FinraRow[] };

/** The stored tier from what was read: ATS maps per week (newest first) and the newest week's OTC map. Pure. */
export function buildTier(weeks: StoredWeek[], ats: Array<Map<string, number> | null>, otc: Map<string, number> | null, otcComplete: boolean): TierStore {
  const rows: Record<string, Array<number | null>> = {};
  const symbols = new Set<string>([...(ats[0]?.keys() ?? []), ...(otc?.keys() ?? [])]);
  for (const sym of symbols) rows[sym] = [otcComplete ? (otc?.get(sym) ?? null) : null, ...weeks.map((w, i) => (w.complete ? (ats[i]?.get(sym) ?? null) : null))];
  return { weeks, otcComplete, rows };
}

/** One stock's weeks, as a page needs them (small: sent to the browser). Newest first. */
export type SymbolWeeks = {
  symbol: string;
  tier: Tier;
  tierWords: string;
  weeks: Array<WeekInfo & { ats: number | null }>;
  /** Non-ATS OTC shares in weeks[0]; null when not read. */
  otc: number | null;
};

/** The stock's rows from the store: Tier 1 first (its weeks are newer), else Tier 2. Null when FINRA has no row. */
export function symbolWeeks(store: FinraAtsStore | null | undefined, symbol: string): SymbolWeeks | null {
  const sym = symbol.toUpperCase();
  for (const tier of TIERS) {
    const t = store?.tiers?.[tier];
    const r = t?.rows?.[sym];
    if (!t || !r || !t.weeks.length) continue;
    return {
      symbol: sym,
      tier,
      tierWords: TIER_WORDS[tier],
      weeks: t.weeks.map((w, i) => ({ week: w.week, published: w.published, lastReported: w.lastReported, ats: w.complete ? (r[i + 1] ?? null) : null })),
      otc: r[0] ?? null,
    };
  }
  return null;
}

/** The newest week's most-traded stocks on ATSs, for the Stocks tab's list (Tier 1, the larger stocks). */
export function topRows(rows: readonly FinraRaw[], limit = 25): FinraRow[] {
  return [...rows].sort((a, b) => b.shares - a.shares).slice(0, limit).map((r) => ({ symbol: r.symbol, name: r.name, shares: Math.round(r.shares), trades: r.trades }));
}

// ------------------------------------------------------------------ the week-matched share

export type DayVolume = readonly [day: string, volume: number];
export type WeekVolume = { volume: number; sessions: number; expected: number };

/** The stock's total volume over the sessions of the week starting `week` (Monday to Friday, NYSE sessions only). Null unless every session is present. */
export function weekVolume(days: readonly DayVolume[], week: string): WeekVolume | null {
  const end = addDays(week, 4);
  let expected = 0;
  for (let i = 0; i < 5; i++) if (isSession(addDays(week, i))) expected += 1;
  const seen = new Map<string, number>();
  for (const [d, v] of days) if (d >= week && d <= end && Number.isFinite(v) && v >= 0) seen.set(d, v);
  let volume = 0;
  let sessions = 0;
  for (let i = 0; i < 5; i++) {
    const d = addDays(week, i);
    if (!isSession(d)) continue;
    const v = seen.get(d);
    if (v == null) continue;
    volume += v;
    sessions += 1;
  }
  return expected > 0 && sessions === expected && volume > 0 ? { volume, sessions, expected } : null;
}

export type AtsShare = {
  symbol: string;
  tierWords: string;
  week: string;
  published: string | null;
  /** ATS shares ÷ the same week's total volume. */
  ats: number | null;
  /** (ATS + other OTC) ÷ the same week's total volume: everything traded away from the exchanges. */
  offExchange: number | null;
  /** Sum of ATS shares ÷ sum of volume over the newest AVG_WEEKS weeks (a ratio of sums, not an average of weekly shares); null unless all are known. */
  avg4: number | null;
  sessions: number | null;
  /** Why a figure is missing, in plain words. */
  why: string | null;
};

/** Above this, FINRA's shares and the volume read do not describe the same trading (a bad print or a split): no figure. */
export const MAX_SHARE = 1;

/**
 * The stock's ATS (dark pool) share for FINRA's newest published week of its tier, each week divided only by its own
 * sessions' volume. `splitDays` are split dates (YYYY-MM-DD) from the same chart. Pure.
 */
export function atsShare(sw: SymbolWeeks | null, days: readonly DayVolume[] | null | undefined, splitDays: readonly string[] = []): AtsShare | null {
  if (!sw || !sw.weeks.length) return null;
  const newest = sw.weeks[0];
  const base: AtsShare = { symbol: sw.symbol, tierWords: sw.tierWords, week: newest.week, published: newest.published, ats: null, offExchange: null, avg4: null, sessions: null, why: null };
  if (!days || !days.length) return { ...base, why: "no daily volume read for this stock" };
  const splitSince = (week: string) => splitDays.some((d) => d >= week);
  const one = (w: SymbolWeeks["weeks"][number]) => {
    if (w.ats == null || splitSince(w.week)) return null;
    const v = weekVolume(days, w.week);
    if (!v) return null;
    const share = w.ats / v.volume;
    return share >= 0 && share <= MAX_SHARE ? { ats: w.ats, volume: v.volume, sessions: v.sessions, share } : null;
  };
  const first = one(newest);
  let why: string | null = null;
  if (!first) {
    if (newest.ats == null) why = "not in FINRA's ATS rows for that week";
    else if (splitSince(newest.week)) why = "a split since that week makes the volumes not comparable";
    else if (!weekVolume(days, newest.week)) why = "the daily volume for that week is not all read";
    else why = "FINRA's shares and the volume read do not match";
  }
  let offExchange: number | null = null;
  if (first && sw.otc != null) {
    const o = (first.ats + sw.otc) / first.volume;
    offExchange = o <= MAX_SHARE ? o : null;
  }
  let avg4: number | null = null;
  if (sw.weeks.length >= AVG_WEEKS) {
    const parts = sw.weeks.slice(0, AVG_WEEKS).map(one);
    if (parts.every((p) => p != null)) {
      const a = parts.reduce((x, p) => x + p!.ats, 0);
      const v = parts.reduce((x, p) => x + p!.volume, 0);
      avg4 = v > 0 ? a / v : null;
    }
  }
  return { ...base, ats: first?.share ?? null, offExchange, avg4, sessions: first?.sessions ?? null, why };
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

/** The one line a page shows. */
export function atsSentence(a: AtsShare): string {
  const head = `ATS (dark pool) share of volume, week of ${a.week}${a.published ? ` (published ${a.published})` : ""}: `;
  if (a.ats == null) return `${head}– (${a.why ?? "not read"}).`;
  const avg = a.avg4 != null ? `; ${AVG_WEEKS}-week share ${pct(a.avg4)}` : "";
  const off = a.offExchange != null ? `. All off-exchange trading (ATS plus other OTC firms): ${pct(a.offExchange)}` : "";
  return `${head}${pct(a.ats)}${avg}${off}.`;
}

/** The basis, said once where the line shows. */
export const ATS_BASIS = `FINRA's weekly ATS shares for the stock divided by its total volume over the same Monday-to-Friday sessions (daily volume from the chart, all US venues). The ${AVG_WEEKS}-week share is total ATS shares over total volume for FINRA's ${AVG_WEEKS} newest weeks. FINRA publishes NMS Tier 1 stocks two weeks after the week and Tier 2 stocks four weeks after. Trading context only, not tested as a sign of where the price goes.`;
