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

//
// audit21 (owner yes 2026-12-24, item 2): the page now costs a ladder at most 100 contracts a side (locked, net); the
// record is unchanged and still logs the whole size on offer (lockedAll) and, without a size, the one-contract figure
// (net1). A live check kept before audit21 carries neither, and its locked and net are the ones it logged then.

export type LadderLive = { gap: number | null; net: number | null; net1?: number | null; shares: number | null; locked?: number | null; lockedAll?: number | null };

/** The dollars and outlay to log for a ladder's live check, or null when it is not logged. */
export function ladderLogRow(live: LadderLive | null): { profit: number; outlay: number } | null {
  if (!live) return null;
  const locked = live.lockedAll !== undefined ? live.lockedAll : live.locked;
  if (locked != null && live.shares != null && live.shares >= 1) {
    if (!(locked > 0)) return null;
    return { profit: locked, outlay: Math.floor(live.shares) - locked };
  }
  const net = live.net1 !== undefined ? live.net1 : live.net;
  if (!(net != null && net > 0)) return null;
  const pairs = Math.max(1, live.shares ?? 1);
  return { profit: pairs * net, outlay: pairs * (1 - (live.gap ?? 0)) };
}
