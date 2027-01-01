// cause5 (2026-12-30-cause5-what-the-results-said): what a company's results said, as far as we held it by the first open after
// them, and which side of a line each feature falls on. Pure: papers with their acceptance times in, values and sides out.
//
// The clock. The figures come from the quarterly or yearly report itself, and only when the SEC took it in after the close
// before the session and before that session's open. A report filed days later may repeat what the release said, but that
// cannot be shown here, so it is not used. The release's own words count until the session's close: the release IS the news.
// Papers of the held-back years are read by nobody, also not as the past of a 2025 day (`lo`).
import { salesOf } from "../rise/accounts.ts";
import type { HistoryRow } from "../filings/history.ts";

export const CONTENT = {
  salesUp: 0.2, salesDown: 0, pace: 0.05, margin: 0.01, cash: 0.01, debt: 0.02, sharesLess: -0.01, sharesMore: 0.02, tone: 0.15, last: 0.1,
  /** The paper before: accepted this many days earlier at least and at most; the results session before, in sessions. */
  paperFrom: 60, paperTo: 200, resultsTo: 130, move: 0.15, lastDay: "2026-12-01",
} as const;
export const FEATURES = [
  { id: "sales", good: "Sales up 20% or more on the year", bad: "Sales down on the year" },
  { id: "pace", good: "Sales growth 5 points faster than a quarter before", bad: "Sales growth 5 points slower than a quarter before" },
  { id: "profit", good: "Profit per share above the same quarter a year before", bad: "Profit per share below the same quarter a year before" },
  { id: "margin", good: "Profit margin up 1 point or more since the last report", bad: "Profit margin down 1 point or more since the last report" },
  { id: "raised", good: "The release speaks of a raised forecast", bad: "The release speaks of no raise or cut" },
  { id: "cash", good: "More of the profit backed by cash than in the last report", bad: "Less of the profit backed by cash than in the last report" },
  { id: "debt", good: "Long-term debt down 2 points of assets or more", bad: "Long-term debt up 2 points of assets or more" },
  { id: "shares", good: "1% fewer shares or less than in the last report", bad: "2% more shares or more than in the last report" },
  { id: "tone", good: "Kinder words than in the last release", bad: "Harsher words than in the last release" },
  { id: "last", good: "Rose 10% or more on its last results", bad: "Fell 10% or more on its last results" },
] as const;
export type Feature = (typeof FEATURES)[number]["id"];
export const IDS: readonly Feature[] = FEATURES.map((f) => f.id);

/** A quarterly or yearly report as first filed. `up`: the sign of profit per share against the same quarter a year before. */
export type Paper = { at: number; filed: string; end: string; up: number | null; accruals: number | null; debt: number | null; shares: number | null; sharesOn: string | null };
export type Release = { at: number; guidance: string; tone: number | null };
/** Sales from the SEC's quarterly data sets: growth on the year (only where the base is a real one), and that growth and the one a quarter before as logs. */
export type Sales = { at: number; grow: number | null; now: number | null; before: number | null };
export type Known = { papers: readonly Paper[]; releases: readonly Release[]; sales: readonly Sales[]; figures: readonly HistoryRow[]; /** New shares for each old one between two days. */ split: (from: string, to: string) => number };
export type Window = { /** Close of the session before, open and close of the session. */ before: number; open: number; close: number; /** The first moment that may be read. */ lo: number };

const DAY = 86_400_000;
const inside = <T extends { at: number }>(x: readonly T[], from: number, to: number): T | null => { let z: T | null = null; for (const q of x) if (q.at >= from && q.at < to && (!z || q.at > z.at)) z = q; return z; };
/** The newest one 60 to 200 days before `at`, never from before `lo`. */
const earlier = <T extends { at: number }>(x: readonly T[], at: number, lo: number): T | null => inside(x, Math.max(lo, at - CONTENT.paperTo * DAY), at - CONTENT.paperFrom * DAY + 1);
const less = (a: number | null | undefined, b: number | null | undefined): number => (a == null || b == null ? Number.NaN : a - b);
const marginOf = (k: Known, p: Paper): number | null => { const r = k.figures.find((q) => q[0] === p.filed && q[1] === p.end), s = r ? salesOf(r) : null, n = r?.[3][9]; return s != null && n != null ? n / s : null; };

/** The ten values, NaN where not held by the clock, and the sales growth known before the news (the opponent "past growth alone"). `last`: the move over SPY on the last results session. */
export function valuesAt(k: Known, w: Window, last: number): { v: number[]; pastGrowth: number } {
  const p = inside(k.papers, w.before, w.open), s = inside(k.sales, w.before, w.open), r = inside(k.releases, w.before, w.close);
  const p0 = p ? earlier(k.papers, p.at, w.lo) : null, s0 = earlier(k.sales, w.open, w.lo), r0 = r ? earlier(k.releases, r.at, w.lo) : null;
  const margin = p && p0 ? less(marginOf(k, p), marginOf(k, p0)) : Number.NaN;
  const shares = p?.shares && p0?.shares && p.sharesOn && p0.sharesOn && p.end > p0.end ? p.shares / p0.shares / k.split(p0.sharesOn, p.sharesOn) - 1 : Number.NaN;
  return {
    v: [
      s?.grow ?? Number.NaN, /* cause10: growths in logarithms, not points as the entry says; the page uses round10.json */ s && s0 ? less(s.now, s.before) : Number.NaN, p?.up ?? Number.NaN, margin,
      r ? (r.guidance === "RAISED" ? 1 : r.guidance === "CUT" ? 0 : -1) : Number.NaN,
      p && p0 ? -less(p.accruals, p0.accruals) : Number.NaN, p && p0 ? less(p.debt, p0.debt) : Number.NaN, shares, r && r0 ? less(r.tone, r0.tone) : Number.NaN, last,
    ],
    pastGrowth: s0?.grow ?? Number.NaN,
  };
}
/** 1 the better side, -1 the worse, 0 between, NaN not known. The lines were set on how many days fall on each side, before any price was read beside them. */
export function sidesOf(v: ArrayLike<number>): number[] {
  const C = CONTENT, side = (x: number, good: boolean, bad: boolean) => (Number.isFinite(x) ? (good ? 1 : bad ? -1 : 0) : Number.NaN);
  return [
    side(v[0], v[0] >= C.salesUp, v[0] < C.salesDown), side(v[1], v[1] >= C.pace, v[1] <= -C.pace), side(v[2], v[2] > 0, v[2] < 0), side(v[3], v[3] >= C.margin, v[3] <= -C.margin), side(v[4], v[4] > 0, v[4] < 0),
    side(v[5], v[5] >= C.cash, v[5] <= -C.cash), side(v[6], v[6] <= -C.debt, v[6] >= C.debt), side(v[7], v[7] <= C.sharesLess, v[7] >= C.sharesMore), side(v[8], v[8] >= C.tone, v[8] <= -C.tone), side(v[9], v[9] >= C.last, v[9] <= -C.last),
  ];
}
/** Two features together: both good, both bad, or neither; not known when one is not. */
export const pairOf = (a: number, b: number): number => (Number.isNaN(a) || Number.isNaN(b) ? Number.NaN : a === b ? a : 0);
