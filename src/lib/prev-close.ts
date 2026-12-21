// pipeline9 (owner 2026-12-21: "make sure there are no errors to make sure we're achieving maximum accuracy"): the
// close a day change is measured from. Pure; the store reads are in prev-close.server.ts. Amendment
// 2026-12-21-pipeline9-previous-session-close came first.
//
// Yahoo's daily answer can lack one session's close. The readers took "the last bar with a close" as the previous close,
// so a two-session move was shown as the day change (session 2026-12-18: TK from 12.55 of 12-16, where 12-17 closed
// 12.96: +6.5% shown, +3.2% true). The previous close now counts only when its bar is the NYSE session just before;
// otherwise the site's own stored close of that session is used and named; otherwise there is none, and the row says why.
import { isSession, previousSession } from "./nyse-calendar.ts";

/** A bar with a close: its session and the close. */
export type DayClose = { day: string; close: number };

/** The stores asked for a missing session's close, in this order. */
export const PREV_STORES = ["closes_daily", "universe_bars"] as const;
export type PrevStore = (typeof PREV_STORES)[number];

/**
 * How a row's previous close came to be, when it is not simply the source's own bar of the session before:
 *   "<store>:<session>"             that store's close of the session
 *   "none:<session>"                no store holds one
 *   "basis:<session>"               a store holds one, but its closes and the answer's differ on the day before it
 *   "unread:<session>"              the stores could not be read
 *   "outside:<day>"                 a listing outside the US whose answer lists a day in between with no close
 *   "gap:<session>:<day>:<close>"   not settled yet: the session missing, and the newest older bar in the answer
 */
export type PrevNote = string;

/** The stored close and the answer agree on a day when they are within this of each other (pipeline7's SAME_BASIS). */
export const PREV_AGREE = 0.002;

/** The previous close from the newest bar older than `day` that has a close: itself when it is the session before, else a gap. */
export function prevFrom(day: string, before: DayClose | null): { prev: number | null; note: PrevNote | null } {
  if (!before) return { prev: null, note: null };
  const want = previousSession(day);
  return before.day === want ? { prev: before.close, note: null } : { prev: null, note: `gap:${want}:${before.day}:${before.close}` };
}

/** Weekdays the exchange stayed shut outside its own holiday rules (nyse-calendar.ts holds the rules only). */
export const SPECIAL_CLOSURES: ReadonlySet<string> = new Set(["2001-09-11", "2001-09-12", "2001-09-13", "2001-09-14", "2004-06-11", "2007-01-02", "2012-10-29", "2012-10-30", "2018-12-05", "2025-01-09"]);

/** The session before `day` when a daily bar of `day` follows one of an older session `before`; null when none is missing. */
export function sessionMissing(before: string, day: string): string | null {
  if (!isSession(day)) return null;
  let want = previousSession(day);
  while (SPECIAL_CLOSURES.has(want)) want = previousSession(want);
  return before < want ? want : null;
}

export type Gap = { want: string; had: DayClose };
export function gapOf(note: PrevNote | null | undefined): Gap | null {
  const m = /^gap:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2}):([\d.e+-]+)$/.exec(note ?? "");
  const close = m ? Number(m[3]) : NaN;
  return m && close > 0 ? { want: m[1], had: { day: m[2], close } } : null;
}

/** One store's closes of a stock by day, on today's share basis. */
export type StoreCloses = { store: PrevStore; closes: ReadonlyMap<string, number> };

/**
 * A gap settled from the stores, first store first. A store's close of the missing session is used only when that store
 * also holds the day the answer does have and the two agree on it, so a split, another share basis or another listing
 * never becomes a day change.
 */
export function settleGap(gap: Gap, stores: readonly StoreCloses[]): { prev: number | null; note: PrevNote } {
  let basis = false;
  for (const s of stores) {
    const c = s.closes.get(gap.want);
    if (!(c != null && c > 0)) continue;
    const same = s.closes.get(gap.had.day);
    if (!(same != null && same > 0)) continue;
    if (Math.abs(same / gap.had.close - 1) > PREV_AGREE) {
      basis = true;
      continue;
    }
    return { prev: c, note: `${s.store}:${gap.want}` };
  }
  return { prev: null, note: `${basis ? "basis" : "none"}:${gap.want}` };
}

const STORE_WORDS: Record<PrevStore, string> = { closes_daily: "the site's stored daily closes", universe_bars: "the site's stored price history" };

/** The note in words for a page; null when the previous close is the source's own. */
export function prevNoteText(note: PrevNote | null | undefined): string | null {
  const m = /^([a-z_]+):(\d{4}-\d{2}-\d{2})/.exec(note ?? "");
  if (!m) return null;
  const [, code, day] = m;
  if (code === "closes_daily" || code === "universe_bars") return `Day change measured from the ${day} close in ${STORE_WORDS[code]}: Yahoo's answer had none for that session.`;
  if (code === "basis") return `No day change: Yahoo's answer had no close for ${day}, the session before, and the stored closes are on another share count.`;
  if (code === "outside") return `No day change: Yahoo's answer had no close for ${day}, the trading day before.`;
  if (code === "unread") return `No day change: Yahoo's answer had no close for ${day}, the session before, and the stored closes could not be read.`;
  return `No day change: Yahoo's answer had no close for ${day}, the session before, and no usable one is stored.`;
}
