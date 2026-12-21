// tabs24 (Undervalued): where each row's close sits in its 52-week range. A cheap stock at its 52-week low is a
// different buy from a cheap stock at its high (still falling, or already re-rated); the list showed neither. Read from
// the Screener's stored rows (screener_rows.range52, worked out nightly from the stored daily closes x adj_factor:
// lowest 0%, highest 100%, only once the closes reach back 52 weeks). No new source, no score or verdict changes. Pure.

/** One stock's stored place: 0 at the 52-week low close, 1 at the high; the close day it was measured on. */
export type Range52 = { place: number | null; high: boolean | null; day: string | null };

/** Under this place the close is called near its 52-week low, over HIGH_NEAR near its high (the cell is coloured). */
export const LOW_NEAR = 0.1;
export const HIGH_NEAR = 0.9;

/** The cell's few words and hover: "7% · near low", "100% · at high", "< 52 weeks", "not read". */
export function rangeWords(x: Range52 | null | undefined, rowDay: string | null): { text: string; title: string; tone: "low" | "high" | "mid" | "none" } {
  const what = "Where the close sits between the lowest (0%) and highest (100%) daily close of the last 52 weeks, split-adjusted, from the Screener's stored rows (worked out nightly from the stored closes).";
  if (!x) return { text: "not read", title: `${what} This stock has no stored Screener row.`, tone: "none" };
  if (x.place == null || !Number.isFinite(x.place)) return { text: "< 52 weeks", title: `${what} The stored closes do not reach back 52 weeks yet.`, tone: "none" };
  const p = Math.min(1, Math.max(0, x.place));
  const pct = Math.round(p * 100);
  const other = x.day && rowDay && x.day !== rowDay ? ` Measured on the ${x.day} close; the score above used the ${rowDay} close.` : x.day ? ` Measured on the ${x.day} close.` : "";
  if (x.high || p >= 1) return { text: `${pct}% · at high`, title: `${what}${other}`, tone: "high" };
  if (p >= HIGH_NEAR) return { text: `${pct}% · near high`, title: `${what}${other}`, tone: "high" };
  if (p <= LOW_NEAR) return { text: `${pct}% · near low`, title: `${what}${other}`, tone: "low" };
  return { text: `${pct}%`, title: `${what}${other}`, tone: "mid" };
}
