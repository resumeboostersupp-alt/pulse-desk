// sig4 (register 2026-12-24-sig4-value-list-in-force): the Undervalued list a session's Opportunities and Best buys
// records may read. Pure, so the tests can pin it without a database.
//   VALUE_BUYS_KIND   estimates kind of the kept lists: one row per list session, the BUY names of its builds.
//   keepAllowed       a build for session X may (re)write X's kept list only before the close of the next session.
//   valueListInForce  the list for session D: the newest kept list for a session before D, built by D's close.
import { nextSession, sessionCloseMs, sessionsBetween } from "../nyse-calendar.ts";

export const VALUE_BUYS_KIND = "sig4-value-buys";
/** A list more than this many sessions before the session is stale (its closes stopped moving): none is in force. */
export const MAX_AGE_SESSIONS = 5;
export type KeptValueList = { day: string; builtAt: string; buys: string[] };

/** Whether a build at `nowMs` for the list of session `day` may write that session's kept list. */
export function keepAllowed(day: string, nowMs: number): boolean {
  const next = sessionCloseMs(nextSession(day));
  return next != null && nowMs < next;
}

/**
 * The list in force for session `session`: the newest list for one of the MAX_AGE_SESSIONS sessions before it whose build
 * time is at or before the session's close. Null when none qualifies (then the value part is empty for that session).
 */
export function valueListInForce<T extends { day: string; builtAt: string }>(lists: readonly T[], session: string): T | null {
  const close = sessionCloseMs(session);
  if (close == null) return null;
  const ok = lists.filter((l) => l.day < session && sessionsBetween(l.day, session) <= MAX_AGE_SESSIONS && Number.isFinite(Date.parse(l.builtAt)) && Date.parse(l.builtAt) <= close);
  ok.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : Date.parse(b.builtAt) - Date.parse(a.builtAt)));
  return ok[0] ?? null;
}
