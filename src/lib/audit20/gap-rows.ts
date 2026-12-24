// audit20 (register 2026-12-24-audit20-gap-sightings-at-size): what the regular gap check writes for a ladder (gap_log
// kind "ladder", copied to arb_sightings for the gap sightings record). Pure; bets.server.ts recordGaps calls it.
//
// Before: a ladder was logged only when ONE contract a leg paid after Kalshi's round-up, with the size on offer times
// that one-contract figure as its dollars and the pairs' price (no fees) as its outlay. The size on offer is bought as
// one order a leg, and Kalshi rounds once on the whole order (audit19 ladder-lock.ts; the page has shown that figure
// since audit19), so a ladder eaten on one contract could pay at its size and was never logged, and the dollars were
// understated. Now a ladder with a size on offer is logged by what its pairs lock in as one order a leg, with the
// pairs less those dollars (price and both fees) as the outlay; one without a size (Polymarket's listing gives none)
// is logged as before.

export type LadderLive = { gap: number | null; net: number | null; shares: number | null; locked?: number | null };

/** The dollars and outlay to log for a ladder's live check, or null when it is not logged. */
export function ladderLogRow(live: LadderLive | null): { profit: number; outlay: number } | null {
  if (!live) return null;
  if (live.locked != null && live.shares != null && live.shares >= 1) {
    if (!(live.locked > 0)) return null;
    return { profit: live.locked, outlay: Math.floor(live.shares) - live.locked };
  }
  if (!(live.net != null && live.net > 0)) return null;
  const pairs = Math.max(1, live.shares ?? 1);
  return { profit: pairs * live.net, outlay: pairs * (1 - (live.gap ?? 0)) };
}
