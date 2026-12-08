// The collector's calendar rules, pure, so collector-rules.test.ts can pin them down without a database or a feed.
// ledger.server.ts uses every one of these (audit 2026-12, markets H1, H2, L16, M7, M15; plumbing H4, M3).
import { closeMinuteOf, lastClosedSession, lastSessionOfMonth, newYorkNow } from "./nyse-calendar.ts";

/** Minutes after the New York close before the day's bars are read as final (the closing auction prints by then). */
export const SETTLE_MINUTES = 20;

/** A scan counts as done for a session only when it stored at least this share of the universe (audit H1). */
export const SCAN_DONE_SHARE = 0.8;

/**
 * True from 20 minutes after the New York close (1 pm on a half day) until 9:00 the next morning, and all day on
 * weekends and holidays. New York time, so it does not shift with daylight saving (audit H2).
 */
export function afterClose(ms: number): boolean {
  const { day, minute } = newYorkNow(ms);
  const close = closeMinuteOf(day);
  return close == null || minute < 9 * 60 || minute >= close + SETTLE_MINUTES;
}

/** The session a run belongs to: the newest one that has closed and settled. On a Saturday this is Friday. */
export const sessionDay = (ms: number): string => lastClosedSession(ms, SETTLE_MINUTES);

/** The UTC day before this moment's: a coin's newest finished daily bar. */
export const finishedUtcDay = (ms: number): string => new Date(ms - 86_400_000).toISOString().slice(0, 10);

/**
 * Which coins the entries step still owes levels for the finished UTC day. `today` holds the coins already written
 * for it, `before` those written for the day before. Nothing written yet: every coin (`only` null). Some written: only
 * the coins that had levels the day before and have none today, so a coin the price source left without a close on
 * the first pass is written once its close appears (it used to wait a whole day: one written coin closed the day).
 * Feeds round 3: `before` is the union of the last COIN_RETRY_DAYS days' coins, so a coin missed two days running is
 * still retried (with only yesterday's, a coin skipped twice dropped out of the retry set for good).
 */
export function coinsToWrite(today: readonly string[], before: readonly string[]): { want: boolean; only: Set<string> | null } {
  if (!today.length) return { want: true, only: null };
  const have = new Set(today);
  const only = new Set(before.filter((s) => !have.has(s)));
  return only.size ? { want: true, only } : { want: false, only: null };
}

/** Whether a stored scan of `stored` rows for the wanted session covers enough of a universe of `universe` (audit H1, H4). */
export const scanDone = (stored: number, universe: number): boolean => universe > 0 && stored >= Math.floor(universe * SCAN_DONE_SHARE);

/**
 * The bars a set of levels is written from: everything up to and including `day`, and for coins only when the newest
 * kept bar IS `day` (the finished UTC day the rows are keyed to; audit L16). Returns the index of the last bar to use,
 * or -1 when the series cannot be used for that day. Bars with no date are kept (they cannot be judged).
 */
export function lastUsableBar(days: readonly string[], day: string, coin: boolean): number {
  let end = days.length - 1;
  while (end >= 0 && days[end] && days[end] > day) end--;
  if (coin && (end < 0 || days[end] !== day)) return -1;
  return end;
}

/**
 * Why a coin's series gave no levels for its finished UTC day (lastUsableBar -1): "no close" when the source has a
 * later day but left this one blank (Yahoo, 2026-12-05), "not yet" when the source's newest bar is still before the
 * day (right after 00:00 UTC Yahoo can carry the finished day's bar with no close and no bar for the new day yet).
 * Either way the coin waits for a later run; neither is a failed load.
 */
export function coinGap(days: readonly string[], day: string, now?: number): "no close" | "not yet" {
  // Feeds round 3 (2026-12-08): within COIN_CLOSE_GRACE_MS of the day's end the source may still be filling the close
  // in (Yahoo carried a 2026-12-08 bar with 2026-12-07's close blank at 00:07 UTC): that is "not yet", and the coin is
  // retried on the next run, not counted as skipped.
  if (now != null && now - (Date.parse(`${day}T00:00:00Z`) + 86_400_000) < COIN_CLOSE_GRACE_MS) return "not yet";
  return days.some((d) => d > day) ? "no close" : "not yet";
}

/** A coin's finished UTC day is not read before this long after midnight UTC: the price source publishes the close then. */
export const COIN_CLOSE_WAIT_MS = 30 * 60_000;
/** Within this long after midnight UTC a blank close is "not yet" (retried), not "skipped". */
export const COIN_CLOSE_GRACE_MS = 6 * 3_600_000;
/** Whether the coins' finished-day closes may be read at `now` (after COIN_CLOSE_WAIT_MS past midnight UTC). */
export const coinClosesReady = (now: number): boolean => now % 86_400_000 >= COIN_CLOSE_WAIT_MS;
/** How many earlier UTC days' written coins the entries step retries a missing coin from (coinsToWrite's `before`). */
export const COIN_RETRY_DAYS = 3;

/**
 * The entries step's note (math audit 2026-12-08). Ten of the week's failed collector runs said only "entries 0":
 * coins read right after 00:00 UTC whose source had no close for the finished day yet (coinGap "not yet") were
 * counted nowhere, so a run that only had to wait read as a failed load. A run that wrote nothing is now:
 *   - failed, with the reason, when no price history loaded at all ("did not load");
 *   - degraded when the source skipped the day's close ("skipped", as since 2026-12-05);
 *   - waiting (routine) when the coins' finished-day close is not at the source yet, or a retry finds none yet;
 *   - a bare "entries 0" (failed, as before) only when none of these explains it.
 * What is written, and when, is unchanged: this is the note only.
 */
export function entriesNote(n: { rows: number; asked: number; loaded: number; noClose: number; notYet: number; wantOthers: boolean; retry: number | null; coinDay: string }): string {
  const s = (k: number) => (k === 1 ? "" : "s");
  const gap = n.noClose ? `; ${n.noClose} coin${s(n.noClose)} skipped, the price source has no close for ${n.coinDay}` : "";
  const wait = n.notYet ? `; ${n.notYet} coin${s(n.notYet)} wait for the price source's ${n.coinDay} close` : "";
  if (n.rows > 0) return `entries ${n.rows}${gap}${wait}`;
  if (n.asked > 0 && n.loaded === 0) return `entries 0: price history did not load for any of ${n.asked} market${s(n.asked)}`;
  if (gap) return `entries 0${gap}${wait}`;
  if (wait) return `entries 0${wait}`;
  if (!n.wantOthers && n.retry) return `entries 0; ${n.retry} coin${s(n.retry)} still wait for a usable ${n.coinDay} close`;
  return "entries 0";
}

/** The stretch a ranking list is graded over: the ranking month's last session to the next month's last session (audit M7). */
export function playsSpan(asOfMonth: string): { from: string; to: string } {
  const month = asOfMonth.slice(0, 7);
  const from = lastSessionOfMonth(`${month}-01`);
  const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10);
  return { from, to: lastSessionOfMonth(next) };
}

/** Indexes of the closes on (or the last before) `from` and `to`; null when the series does not span both. */
export function spanIndexes(days: readonly string[], from: string, to: string): { i0: number; i1: number } | null {
  let i0 = -1;
  let i1 = -1;
  days.forEach((day, k) => {
    if (day <= from) i0 = k;
    if (day <= to) i1 = k;
  });
  return i0 < 0 || i1 <= i0 ? null : { i0, i1 };
}

/** Whether the spikes list for a session is finished: every big mover was read, or it has been tried three times (audit M15). */
export function spikesDone(have: { checked: number | null; moved: number | null; tries: number | null } | null | undefined): boolean {
  if (!have) return false;
  if (have.moved == null) return true;
  return Number(have.checked ?? 0) >= Number(have.moved) || Number(have.tries ?? 1) >= 3;
}
