// Each company's figures as known on every day it filed (buys2, 2026-12-27; register
// 2026-12-27-buys2-history-source-addendum; table filing_history, migration 0365). Pure: no I/O.
//
// A day's row uses only values filed on or before that day (xbrl.ts View), each period at its latest value filed by then.
// The keys and their order are version fh1: a changed key is a new version, never an edit.
//
// buys10 (2026-12-28): a row may carry a fifth value, the twelve-month sum under every heading the company files its sales
// under (sig19's list). ttm_rev takes one fixed heading first and can hold a part of the sales; the sums let a later study
// put that right without asking the SEC for 4,319 files again. The first four values, all any study reads, do not change,
// so the version of the keys does not either.
import { REVENUE_EVIDENCE_TAGS } from "../sig19/revenue.ts";
import { levelsAt, measuresAt, ttmByTag, type Compact, type Pt } from "./xbrl.ts";

export const HISTORY_VERSION = "fh1";
/** The store's version word for a company whose rows carry the sums by heading, and for one read again without gaining them. */
export const HISTORY_WITH_SALES = "fh1+sales", HISTORY_ASKED_TWICE = "fh1, asked twice";
export const HISTORY_FROM = "2009-06-01";
export const HISTORY_KEYS = ["share_chg_12m", "accruals", "gross_prof", "asset_growth", "sue_xbrl", "fscore", "interest_cover", "debt_assets", "shares_out", "ttm_ni", "ttm_cfo", "ttm_rev", "equity"] as const;
/** Tag -> its twelve-month sum. Empty: read, and no heading has twelve months. */
export type SalesByTag = Record<string, number>;
/** [filed day, period end, shares_at or null, values in HISTORY_KEYS order (null where the filings do not give one), sales by heading where it was read]. */
export type HistoryRow = [string, string, string | null, Array<number | null>, SalesByTag?];

const sig = (x: number | null): number | null => (x == null || !Number.isFinite(x) ? null : Number(x.toPrecision(7)));

/**
 * Every day the company filed a figure on or after HISTORY_FROM, with what was known then. `other` (xbrl.ts compactTags):
 * the sales headings `c` does not hold; with it each row carries its fifth value. It adds no row and changes no other value.
 */
export function historyRows(c: Compact, other?: Record<string, Pt[]> | null): HistoryRow[] {
  const sales = other ? Object.fromEntries(Object.entries({ ...c.revenue, ...other }).filter(([tag]) => REVENUE_EVIDENCE_TAGS.includes(tag))) : null;
  const days = new Set<string>();
  for (const byTag of Object.values(c)) for (const pts of Object.values(byTag)) for (const p of pts) if (p[4] >= HISTORY_FROM) days.add(p[4]);
  const out: HistoryRow[] = [];
  for (const day of [...days].sort()) {
    const m = measuresAt(c, day);
    if (!m.end) continue;
    const l = levelsAt(c, day, m.end);
    const vals = HISTORY_KEYS.map((k) => sig(k in l ? l[k as keyof typeof l] : (m[k as keyof typeof m] as number | null)));
    if (vals.every((v) => v == null)) continue;
    const row: HistoryRow = [day, m.end, m.shares_at, vals];
    if (sales) row.push(Object.fromEntries(Object.entries(ttmByTag(sales, day, m.end)).map(([tag, x]) => [tag, sig(x)!])));
    out.push(row);
  }
  return out;
}

const isSales = (x: unknown): x is SalesByTag => !!x && typeof x === "object" && !Array.isArray(x) && Object.entries(x).every(([tag, v]) => REVENUE_EVIDENCE_TAGS.includes(tag) && typeof v === "number" && Number.isFinite(v));
/** The version word a company's rows are stored under: old rows, or old and new mixed, are asked for once more. */
export const storedVersion = (rows: readonly HistoryRow[]): string => (rows.every((r) => r.length === 5) ? HISTORY_WITH_SALES : HISTORY_VERSION);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Rows as the store keeps them, or null when they are not history rows (nothing is guessed). */
export function cleanHistory(raw: unknown): HistoryRow[] | null {
  if (!Array.isArray(raw) || raw.length > 400) return null;
  const out: HistoryRow[] = [];
  let last = "";
  for (const r of raw) {
    if (!Array.isArray(r) || (r.length !== 4 && r.length !== 5) || !DAY.test(String(r[0])) || r[0] < HISTORY_FROM || r[0] <= last || !DAY.test(String(r[1])) || !(r[2] === null || DAY.test(String(r[2]))) || !Array.isArray(r[3]) || r[3].length !== HISTORY_KEYS.length) return null;
    if (!r[3].every((v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v)))) return null;
    if (r.length === 5 && !isSales(r[4])) return null;
    last = r[0];
    out.push(r as HistoryRow);
  }
  return out;
}

/** A row as named figures (what the study scripts read). The sums by heading are not among them: no registered study reads them. */
export const historyFigures = (r: HistoryRow): Record<string, number | string | null> => ({ ...Object.fromEntries(HISTORY_KEYS.map((k, i) => [k, r[3][i]])), shares_at: r[2], xbrl_end: r[1] });
