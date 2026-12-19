// tabs8 (2026-12-19): the "Recently viewed and starred" strip on Today and the asset lists, so a market you looked at
// or starred is one tap away with its BUY / NOT A BUY. Kept in the browser only (the desk's existing lists:
// "pulse-desk-recent-markets" and the watchlist). Pure; tested in recent-strip.test.ts.

export type StripMarket = { id: string; symbol: string; name: string; kind: "equity" | "crypto" | "fx" | "futures" };
export type StripItem = StripMarket & { starred: boolean; recent: boolean };

/** The tabs that show the strip: Today and every list of markets. */
export const STRIP_TABS: ReadonlySet<string> = new Set(["today", "equity", "crypto", "futures", "fx", "commodities", "cheap"]);

/**
 * The strip's markets: the ones viewed most recently first (newest first), then starred ones not among them, each
 * once (by id), at most `cap`. A market both starred and recent is marked as both.
 */
export function stripItems(recent: readonly StripMarket[], starred: readonly StripMarket[], cap = 12): StripItem[] {
  const star = new Set(starred.map((m) => m.id));
  const seen = new Set<string>();
  const out: StripItem[] = [];
  for (const m of recent) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    out.push({ ...m, starred: star.has(m.id), recent: true });
  }
  for (const m of starred) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    out.push({ ...m, starred: true, recent: false });
  }
  return out.slice(0, Math.max(0, cap));
}
