// audit37 (register 2026-12-31-audit37-due-on-an-unplanned-closed-day, written before this file): the day a row is
// graded on when the exchange was shut without warning. dueDay: the strict BUY record and, since kpm185, its twin with
// stopped companies left in. realSessionAfter (register 2026-12-31-kpm185-real-sessions-around-a-closed-day): the
// weekly stock ranges. Nothing else. Pure: no clock, no database.
import { nextSession, SPECIAL_CLOSURES } from "../nyse-calendar.ts";

export const DUE_DAY_ID = "2026-12-31-audit37-due-on-an-unplanned-closed-day";

/** The planned day itself, unless it is on the typed list of closed days; then the first day after it the exchange traded. */
export function dueDay(planned: string, closed: ReadonlySet<string> = SPECIAL_CLOSURES): string {
  let d = planned;
  while (closed.has(d)) d = nextSession(d);
  return d;
}

/** The nth day after `from` on which the exchange really traded. Where only the last planned day was shut, the same day as dueDay's. */
export function realSessionAfter(from: string, n: number, closed: ReadonlySet<string> = SPECIAL_CLOSURES): string {
  let d = from;
  for (let i = 0; i < n; i++) d = dueDay(nextSession(d), closed);
  return d;
}
/** How many sessions past its last day a weekly row waits for a person to add a day with no prices to the list. */
export const LIST_WAIT = 10;

/** What a job says when later days have prices and the day to grade on has none. Moves nothing: a person looks. */
export const noPricesNote = (day: string): string =>
  `no prices for ${day} though later days have them; if the exchange was shut that day, add it to SPECIAL_CLOSURES in nyse-calendar.ts`;
