// The SEC's clock, read in ONE place (earn2 found it, earn3 mended it, 2026-12-30; research/earn/round3.md). Pure.
//
// The SEC's per-company lists write "2026-12-29T21:05:12.000Z". That is true UTC: 16:05 in New York. Until earn3 the
// store read those digits as New York time, so a stored accepted_at was 4 hours late in summer and 5 in winter, never
// early. Of 165,000 papers none fell from 4:00 to 9:59 on that reading, though the SEC takes papers in from 6:00 to 22:00.
//
//   acceptedAt        the SEC's text -> the moment. Every reader of a list goes through it (history/digest.ts, define.ts,
//                     rise/early.ts, catalyst-id/filing-history.ts).
//   trueAcceptedSql   the right moment of a stored row, whether or not its column is mended yet: from the SEC's own text
//                     kept beside it (accepted_raw), so nothing is ever corrected twice. A row without the text was never
//                     mended (clock.server.ts leaves it out), so its digits are turned back.
//   lateAcceptedSql   the moment as it was read before. ONLY for records registered while it was read that way and still
//                     running: their rule must not change under them. Listed in research/earn/round3.md section 4.
// The SEC's quarterly data sets (revgrowth-fsds.ts) are another file with another clock: New York time, read as such.
import { nyToUtc } from "../halts.ts";
import { newYorkNow } from "../nyse-calendar.ts";

const TEXT = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.\d+)?Z$/;
/** The SEC's text as an ISO instant, to the second. Null for any text that does not say it is UTC: never guessed. */
export function acceptedAt(v: unknown): string | null {
  const m = typeof v === "string" ? TEXT.exec(v.trim()) : null;
  const ms = m ? Date.parse(`${m[1]}T${m[2]}Z`) : Number.NaN;
  // A day that does not exist (February 30) rolls over in some engines: the text must come back as it went in.
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(`${m![1]}T${m![2]}`) ? new Date(ms).toISOString() : null;
}

const isoOf = (v: unknown): string | null => { const ms = v instanceof Date ? v.getTime() : v ? Date.parse(String(v)) : Number.NaN; return Number.isFinite(ms) ? new Date(ms).toISOString() : null; };
/** The late reading of a true moment: its UTC digits taken for New York time, as the store did before earn3. */
export const lateReading = (v: unknown): string | null => { const iso = isoOf(v); return iso ? nyToUtc(iso.slice(0, 10), iso.slice(11, 19)) : null; };
/** The late reading undone: a moment's New York digits taken for UTC. */
export function turnedBack(v: unknown): string | null {
  const iso = isoOf(v);
  if (!iso) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}.000Z`;
}
/** A stored row's right moment (trueAcceptedSql, for a row already read). */
export const trueAccepted = (r: { accepted_at: unknown; accepted_raw?: unknown }): string | null => acceptedAt(r.accepted_raw) ?? turnedBack(r.accepted_at);

// ---------------------------------------------------------------- the same in SQL. `t` is a table's name in the query, never input.
/** Whether the SEC's text is held and says UTC. */
export const hasRawSql = (t: string): string => `coalesce(${t}.accepted_raw ~ '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$', false)`;
/** The moment the SEC's text gives, or null. */
export const rawMomentSql = (t: string): string => `(case when ${hasRawSql(t)} then (left(${t}.accepted_raw, 19) || 'Z')::timestamptz end)`;
/** The moment the text gave on the old reading, or null. */
export const rawLateSql = (t: string): string => `(case when ${hasRawSql(t)} then left(${t}.accepted_raw, 19)::timestamp at time zone 'America/New_York' end)`;
export const trueAcceptedSql = (t: string): string => `(case when ${hasRawSql(t)} then (left(${t}.accepted_raw, 19) || 'Z')::timestamptz else (${t}.accepted_at at time zone 'America/New_York') at time zone 'UTC' end)`;
export const lateAcceptedSql = (t: string): string => `(case when ${hasRawSql(t)} then left(${t}.accepted_raw, 19)::timestamp at time zone 'America/New_York' else ${t}.accepted_at end)`;

/** The SEC's own opening hours, with a quarter of an hour's slack: a paper outside them means the clock is read wrong. */
export const EDGAR_OPEN_MIN = 6 * 60 - 15, EDGAR_CLOSE_MIN = 22 * 60 + 15;
export function insideEdgarHours(ms: number): boolean {
  const { minute } = newYorkNow(ms);
  return minute >= EDGAR_OPEN_MIN && minute <= EDGAR_CLOSE_MIN;
}
/** The same as SQL: true where a stored row's right moment falls outside those hours. */
export const outsideHoursSql = (t: string): string => `((${trueAcceptedSql(t)} at time zone 'America/New_York')::time not between '05:45' and '22:15')`;
