// ratings4 (coordinator, 2026-12-22 15:30Z bar-spikes read: 44 newest bars more than 3x from the close before, e.g.
// CDT 0.019 -> 1.35, RETO 0.1275 -> 6.66, none with a second store for the day): a stock whose newest close is more than
// 3x above or below the one before is not rated, and its moves are not shown, until a later close is stored. Such a bar
// is a reverse split no split list holds yet or a bad bar far more often than a real move; repairing the copies and the
// split verdicts is pipeline13's. Pure: asset-signal.ts factsOf/verdictOf and screener-every use it.
// ratings5 (brief item 2): ONE jump rule. The threshold is pipeline13's (price-checks.ts JUMP), so the ratings, the
// price checks and ratings5's test bed (ratings5/edge.ts jumpFree) can never disagree on what an unconfirmed jump is.
import { JUMP } from "../pipeline13/price-checks.ts";
export const JUMP_TIMES = JUMP;

/** The newest close over the one before when it is more than JUMP_TIMES either way; null otherwise. */
export function newestJump(closes: readonly number[]): number | null {
  const n = closes.length;
  if (n < 2) return null;
  const a = closes[n - 2], b = closes[n - 1];
  if (!(a > 0) || !(b > 0)) return null;
  const r = b / a;
  return r > JUMP_TIMES || r < 1 / JUMP_TIMES ? r : null;
}

const times = (r: number) => (r >= 1 ? `${r >= 10 ? Math.round(r) : r.toFixed(1)}x the close before` : `1/${Math.round(1 / r)} of the close before`);

/** The verdict's reason and the row's why, in one sentence. */
export const jumpReason = (r: number) =>
  `not rated: the newest close is ${times(r)} and no second store confirms it (likely a reverse split no split list holds yet, or a bad bar); rated again once a later close is stored`;
export const jumpWhy = (r: number) => `Not rated and no moves shown: the newest close is ${times(r)}, unconfirmed (likely a reverse split no split list holds yet, or a bad bar). Rated again once a later close is stored.`;
