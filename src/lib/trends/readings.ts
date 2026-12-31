// earn6: the nine readings, worked out from first-filed figures (register 2026-12-30-earn6-company-trends, "readings"). Pure.
// A figure that is not on file is null and stays null: never zero, never carried forward.
import { daysBetween, TURN, type Point } from "./rule.ts";

export const READINGS = ["sales", "margin", "cash", "debt", "shares", "stock", "owed", "due", "capex"] as const;
export type Reading = (typeof READINGS)[number];
/** The least change that counts as a move, in the reading's own unit (shares of one; months for cash). */
export const MOVE: Readonly<Record<Reading, number>> = Object.freeze({ sales: 0.05, margin: 0.02, cash: 3, debt: 0.03, shares: 0.02, stock: 0.1, owed: 0.1, due: 0.25, capex: 0.2 });
/** Held nowhere as first filed until the store of earn6 fills. */
export const NOT_HELD_YET: readonly Reading[] = ["stock", "owed", "due", "capex"];

/** A figure and the day it was first filed. */
export type Fig = readonly [value: number, day: string];
export type Quarter = {
  end: string;
  /** Twelve-month sales under each heading the company files. */
  sales?: Readonly<Record<string, Fig>>;
  ni?: Fig; capex?: Fig; inventory?: Fig; receivables?: Fig; dueSoon?: Fig; cashHeld?: Fig;
  /** Kept ready made: months of cash (only when it burns cash), long-term debt over assets, the log of the share count over that of a year before (as filings/xbrl.ts keeps it). */
  cash?: Fig; debt?: Fig; shares?: Fig;
};
export const LEAST_SALES = 10_000_000;

type Got = { x: number; day: string } | null;
const later = (...ds: string[]) => ds.reduce((a, b) => (a > b ? a : b));
const cap = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const got = (x: number, ...figs: Fig[]): Got => (Number.isFinite(x) ? { x, day: later(...figs.map((f) => f[1])) } : null);

/** The same quarter a year before: a period end 355 to 375 days back. */
export function yearBefore(qs: readonly Quarter[], q: Quarter): Quarter | null {
  return qs.find((p) => { const d = daysBetween(p.end, q.end); return d >= TURN.yearApart[0] && d <= TURN.yearApart[1]; }) ?? null;
}
const largest = (sales: Quarter["sales"], also?: Quarter["sales"]): string | null => {
  let best: string | null = null;
  for (const tag of Object.keys(sales ?? {}).sort()) if ((!also || also[tag]) && (best == null || sales![tag][0] > sales![best][0])) best = tag;
  return best;
};
function salesPair(q: Quarter, y: Quarter | null): [Fig, Fig] | null {
  const tag = y ? largest(q.sales, y.sales ?? {}) : null;
  return tag && y!.sales![tag][0] >= LEAST_SALES ? [q.sales![tag], y!.sales![tag]] : null;
}
function growthLessSales(q: Quarter, y: Quarter | null, key: "inventory" | "receivables"): Got {
  const s = salesPair(q, y), a = q[key], b = y?.[key];
  if (!s || !a || !b || b[0] < 0.02 * s[1][0] || a[0] < 0) return null;
  return got(cap(a[0] / b[0] - s[0][0] / s[1][0], -1, 1), a, b, ...s);
}
export function readingAt(key: Reading, qs: readonly Quarter[], q: Quarter): Got {
  if (key === "cash") return q.cash && q.cash[0] >= 0 ? got(Math.min(60, q.cash[0]), q.cash) : null;
  if (key === "debt") return q.debt && q.debt[0] >= 0 ? got(q.debt[0], q.debt) : null;
  if (key === "shares") { const r = q.shares ? Math.exp(q.shares[0]) : Number.NaN; return r >= 0.6 && r <= 1.9 && Math.abs(r - 1.5) >= 0.02 ? got(r - 1, q.shares!) : null; }
  if (key === "due") return q.dueSoon && q.cashHeld && q.cashHeld[0] > 0 && q.dueSoon[0] >= 0 ? got(Math.min(5, q.dueSoon[0] / q.cashHeld[0]), q.dueSoon, q.cashHeld) : null;
  if (key === "margin") { const tag = largest(q.sales), s = tag ? q.sales![tag] : null; return s && s[0] >= LEAST_SALES && q.ni ? got(cap(q.ni[0] / s[0], -1, 1), s, q.ni) : null; }
  const y = yearBefore(qs, q);
  if (key === "stock") return growthLessSales(q, y, "inventory");
  if (key === "owed") return growthLessSales(q, y, "receivables");
  const s = salesPair(q, y);
  if (!s) return null;
  if (key === "sales") return got(Math.min(1, s[0][0] / s[1][0] - 1), ...s);
  const a = q.capex, b = y!.capex;
  return a && b && a[0] >= 0 && b[0] >= 0.01 * s[1][0] ? got(Math.min(2, a[0] / b[0] - 1), a, b, s[1]) : null;
}
export const seriesOf = (key: Reading, qs: readonly Quarter[]): Point[] => qs.map((q) => { const r = readingAt(key, qs, q); return { end: q.end, x: r?.x ?? null, day: r?.day ?? null }; });

// ---------------------------------------------------------------- the two stores as quarters
type HistoryLike = readonly [filed: string, end: string, sharesAt: string | null, values: ReadonlyArray<number | null>, sales?: Readonly<Record<string, number>>];
/** The history of filed figures (filing_history): each quarter's first value on file for it, with its day. `niAt` is ttm_ni's place in the values. */
export function quartersFromHistory(rows: readonly HistoryLike[], niAt: number): Quarter[] {
  const by = new Map<string, { end: string; sales: Record<string, Fig>; ni?: Fig }>();
  for (const [filed, end, , values, sales] of [...rows].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const q = by.get(end) ?? { end, sales: {} };
    by.set(end, q);
    const ni = values[niAt];
    if (!q.ni && ni != null) q.ni = [ni, filed];
    for (const [tag, v] of Object.entries(sales ?? {})) q.sales[tag] ??= [v, filed];
  }
  return [...by.values()].sort((a, b) => (a.end < b.end ? -1 : 1));
}
export type Measure = { filed: string; end: string | null; runway_months?: number | null; debt_assets?: number | null; share_chg_12m?: number | null };
/** The measures stored with each report (filing_features). */
export function quartersFromMeasures(rows: readonly Measure[]): Quarter[] {
  const by = new Map<string, Quarter>();
  for (const r of [...rows].sort((a, b) => (a.filed < b.filed ? -1 : 1))) {
    if (!r.end) continue;
    const q = by.get(r.end) ?? { end: r.end };
    by.set(r.end, q);
    if (!q.cash && r.runway_months != null) q.cash = [r.runway_months, r.filed];
    if (!q.debt && r.debt_assets != null) q.debt = [r.debt_assets, r.filed];
    if (!q.shares && r.share_chg_12m != null) q.shares = [r.share_chg_12m, r.filed];
  }
  return [...by.values()].sort((a, b) => (a.end < b.end ? -1 : 1));
}
