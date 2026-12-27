// Each company's figures as known on every day it filed (buys2, 2026-12-27; register
// 2026-12-27-buys2-history-source-addendum; table filing_history, migration 0365). Pure: no I/O.
//
// A day's row uses only values filed on or before that day (xbrl.ts View), each period at its latest value filed by then.
// The keys and their order are version fh1: a changed key is a new version, never an edit.
import { levelsAt, measuresAt, type Compact } from "./xbrl.ts";

export const HISTORY_VERSION = "fh1";
export const HISTORY_FROM = "2009-06-01";
export const HISTORY_KEYS = ["share_chg_12m", "accruals", "gross_prof", "asset_growth", "sue_xbrl", "fscore", "interest_cover", "debt_assets", "shares_out", "ttm_ni", "ttm_cfo", "ttm_rev", "equity"] as const;
/** [filed day, period end, shares_at or null, values in HISTORY_KEYS order (null where the filings do not give one)]. */
export type HistoryRow = [string, string, string | null, Array<number | null>];

const sig = (x: number | null): number | null => (x == null || !Number.isFinite(x) ? null : Number(x.toPrecision(7)));

/** Every day the company filed a figure on or after HISTORY_FROM, with what was known then. */
export function historyRows(c: Compact): HistoryRow[] {
  const days = new Set<string>();
  for (const byTag of Object.values(c)) for (const pts of Object.values(byTag)) for (const p of pts) if (p[4] >= HISTORY_FROM) days.add(p[4]);
  const out: HistoryRow[] = [];
  for (const day of [...days].sort()) {
    const m = measuresAt(c, day);
    if (!m.end) continue;
    const l = levelsAt(c, day, m.end);
    const vals = HISTORY_KEYS.map((k) => sig(k in l ? l[k as keyof typeof l] : (m[k as keyof typeof m] as number | null)));
    if (vals.every((v) => v == null)) continue;
    out.push([day, m.end, m.shares_at, vals]);
  }
  return out;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Rows as the store keeps them, or null when they are not history rows (nothing is guessed). */
export function cleanHistory(raw: unknown): HistoryRow[] | null {
  if (!Array.isArray(raw) || raw.length > 400) return null;
  const out: HistoryRow[] = [];
  let last = "";
  for (const r of raw) {
    if (!Array.isArray(r) || r.length !== 4 || !DAY.test(String(r[0])) || r[0] < HISTORY_FROM || r[0] <= last || !DAY.test(String(r[1])) || !(r[2] === null || DAY.test(String(r[2]))) || !Array.isArray(r[3]) || r[3].length !== HISTORY_KEYS.length) return null;
    if (!r[3].every((v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v)))) return null;
    last = r[0];
    out.push(r as HistoryRow);
  }
  return out;
}

/** A row as named figures (what the study scripts read). */
export const historyFigures = (r: HistoryRow): Record<string, number | string | null> => ({ ...Object.fromEntries(HISTORY_KEYS.map((k, i) => [k, r[3][i]])), shares_at: r[2], xbrl_end: r[1] });
