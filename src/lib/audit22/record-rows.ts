// audit22 (owner yes 2026-12-25, items C and D): what the regular gap check writes to gap_log (copied to arb_sightings
// for the gap sightings record) for a cross pair, a ladder and a one-winner field. Pure; bets.server.ts recordGaps calls
// these.
//
// C (register 2026-12-25-audit22-gap-record-at-100). Since audit21 the gaps list, the board, ladders and fields show one
// figure, one order a side of at most LIST_CONTRACTS (100) contracts. The record did not follow: a cross pair was logged
// at its whole walk down both books and a ladder at its whole size on offer (lockedAll), so a logged row could be
// several times the page's figure for the same check. Now a cross pair is logged by the same walk stopped at 100 pairs
// (gap-math.ts walkPair's maxPairs; the check keeps it as live.record) and a ladder by what at most 100 of its pairs lock
// in (live.locked, the page's figure). Anything at 100 or fewer logs exactly as before.
//
// D (register 2026-12-25-audit22-gap-fields-at-sets). A field was logged only when ONE set paid after fees, at that
// one-set figure times its sets, so a field eaten on one set by Kalshi's round-up but paying when each leg is one order
// of its sets was never logged, the understatement audit20 removed for ladders. Now a field whose sets are known (two or
// more) is logged by fieldAtSets on its sets, at most 100 (live.atSets, the page's figure since audit17); one set or no
// known size (Polymarket's listing gives none) logs the one-set figure as before.
import { LIST_CONTRACTS } from "../bets-strategy.ts";
import type { LadderLive } from "../audit20/gap-rows.ts";

export type CrossLive = {
  walk: { pairs: number; outlay: number; profit: number } | null;
  cash: number | null;
  record?: { pairs: number; outlay: number; profit: number; cash: number | null } | null;
};

export type LogRow = { profit: number; outlay: number };

/** A cross pair's logged dollars and outlay: the walk stopped at 100 pairs (a check kept before audit22: its whole walk, as logged then). null when it locks in nothing. */
export function crossLogRow(live: CrossLive | null | undefined): (LogRow & { beats: boolean }) | null {
  if (!live) return null;
  const walk = live.record !== undefined ? live.record : live.walk;
  const cash = live.record !== undefined ? (live.record?.cash ?? null) : live.cash;
  if (!walk || !(walk.pairs > 0)) return null;
  return { profit: walk.profit, outlay: walk.outlay, beats: cash != null && walk.profit > cash };
}

/** The ladder figures the record logs: at most 100 pairs (the page's `locked`). A check without `locked` (kept before audit21) is logged as it was. */
export function recordLadder(live: LadderLive | null): LadderLive | null {
  if (!live || live.locked === undefined) return live;
  const { lockedAll: _all, ...rest } = live;
  return { ...rest, shares: live.shares != null ? Math.min(Math.floor(live.shares), LIST_CONTRACTS) : null };
}

export type FieldLive = {
  legs: number;
  bids: number;
  net: number;
  outlay: number;
  net1?: number;
  outlay1?: number;
  sets: number | null;
  atSets?: { sets: number; fees: number; net: number; total: number } | null;
};

/** A field's logged dollars and outlay: at its sets (at most 100), each leg one order, when they are known; else one set as before. null when it locks in nothing. */
export function fieldLogRow(live: FieldLive | null | undefined): LogRow | null {
  if (!live) return null;
  const at = live.atSets;
  if (at && at.sets >= 2) {
    const n = Math.min(Math.floor(at.sets), LIST_CONTRACTS);
    // atSets is costed at min(sets, 100) by checkFields; a figure on more sets (a check kept before audit21) is taken per set at 100.
    if (!(at.net > 0)) return null;
    return { profit: at.net * n, outlay: n * (live.legs - live.bids + at.fees) };
  }
  const net1 = live.net1 ?? live.net;
  if (net1 == null || !(net1 > 0)) return null;
  const sets = Math.max(1, live.sets ?? 1);
  return { profit: sets * net1, outlay: sets * (live.outlay1 ?? live.outlay) };
}
