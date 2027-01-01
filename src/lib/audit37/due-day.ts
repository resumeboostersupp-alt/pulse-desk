// audit37 (register 2026-12-31-audit37-due-on-an-unplanned-closed-day, written before this file): the day a row is
// graded on when the exchange was shut without warning on its planned day. Used by the weekly stock ranges and the
// strict BUY record only. Pure: no clock, no database.
import { nextSession, SPECIAL_CLOSURES } from "../nyse-calendar.ts";

export const DUE_DAY_ID = "2026-12-31-audit37-due-on-an-unplanned-closed-day";

/** The planned day itself, unless it is on the typed list of closed days; then the first day after it the exchange traded. */
export function dueDay(planned: string, closed: ReadonlySet<string> = SPECIAL_CLOSURES): string {
  let d = planned;
  while (closed.has(d)) d = nextSession(d);
  return d;
}

/** What a job says when later days have prices and the day to grade on has none. Moves nothing: a person looks. */
export const noPricesNote = (day: string): string =>
  `no prices for ${day} though later days have them; if the exchange was shut that day, add it to SPECIAL_CLOSURES in nyse-calendar.ts`;
