// tabs22 item 4: the freshness of a figure built from a session's close (Best buys, Undervalued, Dividends, Heavy-volume
// days, Signals today, Under $10). A clock cadence ("1 day") calls a Friday close late all weekend; these figures are
// due once per trading session, a few hours after its close, when the collector has written it. Fresh while the figure's
// session is the newest one due, amber one session behind, red three or more behind (freshness.ts RED_CYCLES). Pure.

import { RED_CYCLES, type FreshLevel } from "./freshness.ts";
import { lastClosedSession, sessionsBetween } from "./nyse-calendar.ts";

/** How long after a session's close its stored lists are expected to be written (the collector's evening steps). */
export const SESSION_WRITE_MINUTES = 6 * 60;

export type SessionFresh = { level: FreshLevel; due: string; behind: number; text: string; title: string };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;

/** `day` (YYYY-MM-DD, the session the figure was built on) against the newest session due at `now`. Null for no day. */
export function sessionFresh(day: string | null | undefined, now: number): SessionFresh | null {
  if (!day || !/^\d{4}-\d{2}-\d{2}/.test(day)) return null;
  const d = day.slice(0, 10);
  const due = lastClosedSession(now, SESSION_WRITE_MINUTES);
  const behind = sessionsBetween(d, due);
  const level: FreshLevel = behind >= RED_CYCLES ? "red" : behind >= 1 ? "amber" : "fresh";
  const text = level === "fresh" ? `as of the ${short(d)} close` : `${level === "red" ? "stale" : "late"}: ${short(d)} close, ${behind} session${behind === 1 ? "" : "s"} behind`;
  const title = `Built on the ${d} close. The newest session expected here now is ${due} (written about ${SESSION_WRITE_MINUTES / 60} hours after each close); amber one session behind, red ${RED_CYCLES} or more.`;
  return { level, due, behind, text, title };
}
