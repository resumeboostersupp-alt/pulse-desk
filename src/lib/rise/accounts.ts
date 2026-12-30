// rise6 (2026-12-30): what a company's accounts said on a day, from the figures first filed by then (table filing_history,
// src/lib/filings/history.ts), and whether a stock then went on a long, slow rise. Pure: stored rows and closes in.
// A filed day is the SEC's own calendar day, not a time turned from another clock; figures count from the session after it.
import { shiftMonths } from "../filings/xbrl.ts";
import { HISTORY_KEYS, type HistoryRow } from "../filings/history.ts";

export const ACC = {
  /** The newest period may be this many days old; the year-earlier one may miss its date by this many. */
  fresh: 200, yearOff: 20,
  /** The four marks: sales up by this much on the year, shares up by no more than this. */
  sales: 0.1, shares: 0.02,
} as const;
/** A long, slow rise: three years of 252 sessions, half as far again as SPY, ahead in each year, no session over a quarter of the lead. */
export const SLOW = { hold: 756, year: 252, lead: Math.log(1.5), day: 0.25, near: 5, present: 0.9 } as const;

const at = Object.fromEntries(HISTORY_KEYS.map((k, i) => [k, i])) as Record<(typeof HISTORY_KEYS)[number], number>;
type Key = (typeof HISTORY_KEYS)[number];
export type Figures = {
  /** The day the newest period was first filed, and the period's last day. */
  filed: string; end: string;
  sales: number | null; salesGrowth: number | null; profit: number | null; profitBefore: number | null; cash: number | null;
  margin: number | null; marginBefore: number | null; shareChange: number | null; debt: number | null; grossOnAssets: number | null; assetGrowth: number | null; interestCover: number | null;
};
const daysApart = (a: string, b: string): number => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** Twelve months of sales: the largest sum under any heading the company files its sales under. Not known at zero or below, or where it is less than the profit or the cash made from it. */
export function salesOf(r: HistoryRow): number | null {
  const all = [r[3][at.ttm_rev], ...Object.values(r[4] ?? {})].filter((x): x is number => x != null), s = all.length ? Math.max(...all) : 0;
  return s > 0 && s >= Math.max(r[3][at.ttm_ni] ?? 0, r[3][at.ttm_cfo] ?? 0) ? s : null;
}
/** What was public before `day` opened: each figure of the newest period at its first filed value, beside the same period a year before. `split`: new shares for each old one between two days. */
export function figuresAt(rows: readonly HistoryRow[], day: string, split: (from: string, to: string) => number): Figures | null {
  const known = rows.filter((r) => r[0] < day);
  let end = "";
  for (const r of known) if (r[1] > end) end = r[1];
  if (!end || end > day || daysApart(end, day) > ACC.fresh) return null;
  const now = known.filter((r) => r[1] === end), want = shiftMonths(end, -12);
  let before = "";
  for (const r of known) if (daysApart(r[1], want) <= ACC.yearOff && (!before || daysApart(r[1], want) < daysApart(before, want))) before = r[1];
  const old = before ? known.filter((r) => r[1] === before) : [];
  const first = <T,>(of: readonly HistoryRow[], f: (r: HistoryRow) => T | null): T | null => { for (const r of of) { const x = f(r); if (x != null) return x; } return null; };
  const get = (of: readonly HistoryRow[], k: Key) => first(of, (r) => r[3][at[k]]);
  const sales = first(now, salesOf), was = first(old, salesOf), profit = get(now, "ttm_ni"), profitBefore = get(old, "ttm_ni");
  const shareChange = first(now, (r) => { const x = r[3][at.share_chg_12m]; return x == null || !r[2] ? null : Math.exp(x) / split(shiftMonths(r[2], -12), r[2]) - 1; });
  return {
    filed: now[0][0], end, sales, salesGrowth: sales != null && was != null ? sales / was - 1 : null, profit, profitBefore, cash: get(now, "ttm_cfo"),
    margin: sales != null && profit != null ? profit / sales : null, marginBefore: was != null && profitBefore != null ? profitBefore / was : null,
    shareChange: shareChange != null && Number.isFinite(shareChange) ? shareChange : null, debt: get(now, "debt_assets"), grossOnAssets: get(now, "gross_prof"), assetGrowth: get(now, "asset_growth"), interestCover: get(now, "interest_cover"),
  };
}

/** New shares for each old one between two days, from the price as traded over the price on today's shares. The prices are kept to the cent, so under 4% is read as none. */
export function splitsOf(d: readonly string[], c: ArrayLike<number>, traded: ArrayLike<number>): (from: string, to: string) => number {
  const later = (day: string): number => {
    let lo = 0, hi = d.length;
    while (lo < hi) { const k = (lo + hi) >> 1; if (d[k] <= day) lo = k + 1; else hi = k; }
    for (let t = Math.max(0, lo - 1); t < d.length; t++) if (c[t] > 0) return traded[t] / c[t];
    return 1;
  };
  return (from, to) => { const x = later(from) / later(to); return Math.abs(Math.log(x)) < 0.04 ? 1 : x; };
}

/** Yes, no, or null where the figure is not held. */
export type Mark = { id: string; what: string; of: (f: Figures) => boolean | null };
const ask = (x: number | null, f: (x: number) => boolean): boolean | null => (x == null ? null : f(x));
export const FOUR: readonly Mark[] = [
  { id: "sales10", what: "Sales up 10% or more on the year", of: (f) => ask(f.salesGrowth, (x) => x >= ACC.sales) },
  { id: "profit", what: "Made a profit over twelve months", of: (f) => ask(f.profit, (x) => x > 0) },
  { id: "cash", what: "Took in cash from its business", of: (f) => ask(f.cash, (x) => x > 0) },
  { id: "shares", what: "Share count up by 2% or less", of: (f) => ask(f.shareChange, (x) => x <= ACC.shares) },
];
/** All four: null unless every one is known, or one is known to be missing. */
export function allFour(f: Figures): boolean | null { const x = FOUR.map((m) => m.of(f)); return x.includes(false) ? false : x.includes(null) ? null : true; }
export const MARKS: readonly Mark[] = [
  ...FOUR,
  { id: "four", what: "All four of these", of: allFour },
  { id: "sales25", what: "Sales up 25% or more", of: (f) => ask(f.salesGrowth, (x) => x >= 0.25) },
  { id: "turned", what: "Turned from a loss to a profit within the year", of: (f) => (f.profit == null || f.profitBefore == null ? null : f.profit > 0 && f.profitBefore <= 0) },
  { id: "margin10", what: "Kept 10% or more of sales as profit", of: (f) => ask(f.margin, (x) => x >= 0.1) },
  { id: "marginUp", what: "Kept more of its sales than a year before", of: (f) => (f.margin == null || f.marginBefore == null ? null : f.margin > f.marginBefore) },
  { id: "debt30", what: "Long-term debt under 30% of what it owns", of: (f) => ask(f.debt, (x) => x < 0.3) },
];

export type Path = { lead: number; growth: number; spy: number; parts: number[]; biggest: number; slow: boolean };
/** The three years after session a, on closes; null where they cannot be read (a price missing at an end, too many missing sessions). */
export function pathOf(c: ArrayLike<number>, spy: ArrayLike<number>, a: number): Path | null {
  const t = a + SLOW.hold;
  if (t >= spy.length || !(c[a] > 0)) return null;
  const near = (x: number): number => { for (let k = x; k > x - SLOW.near; k--) if (c[k] > 0 && spy[k] > 0) return k; return -1; };
  const marks = [a, ...[1, 2, 3].map((k) => near(a + k * SLOW.year))];
  if (marks.includes(-1)) return null;
  const over = (x: number, y: number) => Math.log(c[y] / c[x] / (spy[y] / spy[x]));
  let prev = a, n = 0, biggest = 0;
  for (let k = a + 1; k <= marks[3]; k++) if (c[k] > 0 && spy[k] > 0) { biggest = Math.max(biggest, over(prev, k)); prev = k; n++; }
  if (n < SLOW.present * SLOW.hold) return null;
  const parts = [0, 1, 2].map((k) => over(marks[k], marks[k + 1])), lead = over(a, marks[3]);
  return { lead, growth: c[marks[3]] / c[a] - 1, spy: spy[marks[3]] / spy[a] - 1, parts, biggest, slow: lead >= SLOW.lead && parts.every((x) => x > 0) && biggest <= SLOW.day * lead };
}
