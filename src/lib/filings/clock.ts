// When the SEC took a paper in, read right (earn2, 2026-12-30; research/earn/round2.md section 1). Pure.
//
// The SEC's per-company list writes "2026-12-29T21:05:12.000Z". The store reads those digits as New York time
// (history/digest.ts acceptedAt), as the site's first readers believed. They are true UTC: of 160,000 stored papers none
// falls between 4:00 and 9:59 on that reading, though the SEC takes papers in from 6:00 to 22:00 New York time, and a
// third fall after 20:00. So a stored time is 4 hours late in summer and 5 in winter. It is never early.
//
// The stored column stays as it is: tests written down before this read it, and their owners must decide. Everything that
// shows a time, or measures how late the site is, reads it through here.
import { newYorkNow } from "../nyse-calendar.ts";

/** The true moment of a stored accepted_at, as SQL over a timestamptz column (a fixed column name, never input). */
export const trueAcceptedSql = (column: string): string => `((${column} at time zone 'America/New_York') at time zone 'UTC')`;

/** The SEC's own opening hours, with a quarter of an hour's slack: a paper outside them means the clock is read wrong. */
export const EDGAR_OPEN_MIN = 6 * 60 - 15, EDGAR_CLOSE_MIN = 22 * 60 + 15;
export function insideEdgarHours(ms: number): boolean {
  const { minute } = newYorkNow(ms);
  return minute >= EDGAR_OPEN_MIN && minute <= EDGAR_CLOSE_MIN;
}
/** The same as SQL: true where a stored time, read right, falls outside those hours. */
export const outsideHoursSql = (column: string): string => `((${trueAcceptedSql(column)} at time zone 'America/New_York')::time not between '05:45' and '22:15')`;
