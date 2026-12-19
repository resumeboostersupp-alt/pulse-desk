// How old a figure on screen is against its own expected cadence (fresh1, owner 2026-12-14: "make sure all data is
// being displayed accurately and updating in real time"). Pure: the shared as-of components (ReadAt, the page
// header's Freshness, the card chip), the health per-tab summary and the tests use this one rule.
//
//   fresh  no older than its expected cadence
//   amber  older than its cadence, up to three cadences (late: a read was missed)
//   red    older than three cadences (stale: read it as of then, not as now)
//
// A figure with no known cadence is never coloured: its age is shown, nothing is judged.

export type FreshLevel = "fresh" | "amber" | "red";

/** Past this many cadences a figure is red. */
export const RED_CYCLES = 3;

/** The level of a figure `ageMs` old whose source is expected every `cadenceMs`. Unknown cadence: fresh. */
export function freshLevel(ageMs: number, cadenceMs: number | null | undefined): FreshLevel {
  if (!(cadenceMs != null && cadenceMs > 0) || !Number.isFinite(ageMs)) return "fresh";
  if (ageMs > RED_CYCLES * cadenceMs) return "red";
  if (ageMs > cadenceMs) return "amber";
  return "fresh";
}

/** The worse of two levels (a tab is as stale as its stalest block). */
export function worseLevel(a: FreshLevel, b: FreshLevel): FreshLevel {
  const rank: Record<FreshLevel, number> = { fresh: 0, amber: 1, red: 2 };
  return rank[a] >= rank[b] ? a : b;
}

/** The theme text class for a level ("text-muted" while fresh). */
export const LEVEL_TEXT: Record<FreshLevel, string> = { fresh: "text-muted", amber: "font-medium text-warn", red: "font-medium text-down" };
/** The theme dot class for a level. */
export const LEVEL_DOT: Record<FreshLevel, string> = { fresh: "bg-up", amber: "bg-warn", red: "bg-down" };

/**
 * How often an as-of line repaints so its relative time stays right: every 15 s while under an hour old (the minute
 * count moves), every minute after.
 */
export function repaintMs(ageMs: number): number {
  return ageMs < 3600_000 ? 15_000 : 60_000;
}

/** How long the server keeps a Marketstack intraday answer for every viewer (marketstack.server.ts, ten minutes). */
export const INTRADAY_KEPT_MS = 10 * 60_000;

/**
 * The cadence an intraday price is judged against (owner 2026-12-19: "we need real time data"): while the market is
 * open, the bar's own length plus the server's ten-minute keep, so a 15-minute bar is amber past 25 minutes and red
 * past 75; while it is shut, none (the last bar of the session is the newest there can be, never "late").
 */
export function intradayCadenceMs(interval: "1min" | "15min" | null | undefined, marketOpen: boolean): number | null {
  if (!marketOpen) return null;
  return (interval === "1min" ? 60_000 : 15 * 60_000) + INTRADAY_KEPT_MS;
}
