// The frozen readings of register entry 2026-12-07-history-signals-forward: the three market-history cells and the
// pre-holiday session that passed in round 'history-study-2026-12-07', restated on SPY so they can be written down
// going forward. Pure functions of a close series and the NYSE calendar; never refit. A change here is a new entry.
import { nextSession, addDays } from "./nyse-calendar.ts";

/** Previous values considered and the least needed, as in the history entry (ten years, at least five). */
export const HISTORY_WINDOW = 2520;
export const HISTORY_MIN = 1260;

/**
 * The trailing percentile of the k-session return ending at the LAST close of `closes` (oldest first): the share of
 * the previous up to 2520 k-session returns below it, plus half the share equal; null with fewer than 1260.
 */
export function movePercentile(closes: readonly number[], k: number): number | null {
  const n = closes.length;
  const ret = (t: number) => closes[t] / closes[t - k] - 1;
  if (n - 1 - k < 0) return null;
  const now = ret(n - 1);
  let below = 0;
  let equal = 0;
  let count = 0;
  for (let t = n - 2; t >= k && count < HISTORY_WINDOW; t--) {
    const v = ret(t);
    if (!Number.isFinite(v)) continue;
    count++;
    if (v < now) below++;
    else if (v === now) equal++;
  }
  return count >= HISTORY_MIN && Number.isFinite(now) ? (below + equal / 2) / count : null;
}

export type HistoryFlags = {
  /** The last 5 sessions are in the bottom 2 in 100 of the last ten years (history: the next week bounced). */
  worstWeek: boolean | null;
  /** The last 20 sessions are in the top 2 in 100 of the last ten years (history: the next week and month carried on). */
  bestMonth: boolean | null;
};

/** The two price readings at the last close of a daily close series (adjusted closes, oldest first). */
export function historyFlags(closes: readonly number[]): HistoryFlags {
  const w = movePercentile(closes, 5);
  const b = movePercentile(closes, 20);
  return { worstWeek: w == null ? null : w <= 0.02, bestMonth: b == null ? null : b >= 0.98 };
}

/** A session is pre-holiday when a scheduled NYSE weekday closure falls between it and the next session. */
export function isPreHoliday(session: string): boolean {
  const next = nextSession(session);
  for (let d = addDays(session, 1); d < next; d = addDays(d, 1)) {
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (wd >= 1 && wd <= 5) return true;
  }
  return false;
}
