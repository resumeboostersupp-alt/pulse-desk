// sig3 (2026-12-23, signals audit round 3 of 20): the as-of rules this round's amendments add, as pure functions so the
// tests can pin them without a database.
//   boardFiringSession   register 2026-12-23-sig3-tier-a-board-sessions: the BUY session a board list counts for.
//   earningsWindow       the same entry: the earnings-record list's 14-day window and the session it is read for.
//   siDatesKnownBy       in si-known.ts (no import beyond itself, for short-interest.server.ts).
import { addDays, lastClosedSession, newYorkNow, nextSession } from "../nyse-calendar.ts";
import { firingSession } from "../screener-best.ts";

/** OCC's volume file for day D is public after D's close; its history test entered on the next session. */
export const AFTER_ITS_DAY: ReadonlySet<string> = new Set(["options-calls-top-fifth"]);

/**
 * The NYSE session a board list's firings count for in Best buys' tier A: sig2's firingSession, then one session later
 * for a list built from a file published after its day's close (the options top fifth). Null when the asOf is unreadable.
 */
export function boardFiringSession(boardId: string, asOf: string | null | undefined, lastClosed: (ms: number) => string): string | null {
  const day = firingSession(asOf, lastClosed);
  return day && AFTER_ITS_DAY.has(boardId) ? nextSession(day) : day;
}

/**
 * The earnings-record list on Today's board: companies reporting from the New York day of the build through 14 days
 * on, read for the last NYSE session closed (15 minutes' settle) at the build. Before sig3 both were the UTC day.
 */
export function earningsWindow(ms: number): { today: string; end: string; asOf: string } {
  const today = newYorkNow(ms).day;
  return { today, end: addDays(today, 14), asOf: lastClosedSession(ms, 15) };
}
