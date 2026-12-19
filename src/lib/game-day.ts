/**
 * The day a Kalshi game is played, read from its ticker (betsread, owner 2026-12-14: "make sure all of our data is
 * being displayed correctly"). A Kalshi game market stays open about three days after the game, so its close time
 * said "closes in 2 days" on a game being played that night, and a game played yesterday was listed among the open
 * questions as if nothing were decided (debug2 B3). The ticker carries the game's own day (KXNFLGAME-26DEC13BUFGB:
 * 13 December 2026); a deadline question carries its deadline there too (KXTRUMPADMINLEAVE-28JAN01), so a ticker day
 * counts as a game day only where the market closes at least a day after it.
 */
export const TICKER_MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"] as const;
const TICKER_DAY = new RegExp(`-(\\d{2})(${TICKER_MONTHS.join("|")})(\\d{2})`);
const DAY_MS = 86400000;

/** "2026-12-13" from a ticker carrying 26DEC13 after a dash; null when there is none or it is not a real day. */
export function tickerDay(id: string | null | undefined): string | null {
  const m = typeof id === "string" ? TICKER_DAY.exec(id) : null;
  if (!m) return null;
  const month = TICKER_MONTHS.indexOf(m[2] as (typeof TICKER_MONTHS)[number]) + 1;
  const day = Number(m[3]);
  const iso = `20${m[1]}-${String(month).padStart(2, "0")}-${m[3]}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).getUTCDate() === day ? iso : null;
}

/** The game's day for a Kalshi market whose close is at least a day after its ticker's day; null otherwise. */
export function gameDayOf(venue: string, id: string | null | undefined, closesAt: string | null | undefined): string | null {
  if (venue !== "kalshi" || !closesAt) return null;
  const day = tickerDay(id);
  const close = Date.parse(closesAt);
  if (!day || !Number.isFinite(close)) return null;
  return close - Date.parse(`${day}T00:00:00Z`) >= 2 * DAY_MS ? day : null;
}

/** Today's date in New York, where Kalshi dates its games. */
export function nyToday(now: number): string {
  return new Date(now).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

export type GameState = "ahead" | "today" | "played";
export function gameState(day: string, now: number): GameState {
  const today = nyToday(now);
  return day < today ? "played" : day === today ? "today" : "ahead";
}

/** "Dec 13" for a stored day. */
export const dayWords = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

/**
 * The same test in SQL, for a list sorted on the server: true where the key (or id) carries a ticker day before
 * today in New York and the close is at least two days after that day. Kept beside tickerDay so the two read alike.
 */
export function playedSql(venueCol: string, keyCol: string, closesCol: string): string {
  // The month group must not capture: substring(... from pattern) returns the first captured group when there is one,
  // so a capturing group handed to_date "EC" of "-26DEC13" and every list read failed with 'invalid value "EC" for
  // "YY"' (green1, 2026-12-19: the outside marks step failed on every run since 2026-12-13). The day is built from the
  // month's first day plus the day number, so a ticker like 26FEB30 is no day (as in tickerDay) instead of an error; the year is 20YY, as in tickerDay.
  const re = `-[0-9]{2}(?:${TICKER_MONTHS.join("|")})[0-9]{2}`;
  const tok = `substring(substring(${keyCol} from '${re}') from 2)`;
  const dd = `right(${tok}, 2)::int`;
  const day = `(to_date('20' || left(${tok}, 5) || '01', 'YYYYMONDD') + (${dd} - 1))`;
  return `coalesce(${venueCol} = 'kalshi' and ${keyCol} ~ '${re}' and extract(day from ${day}) = ${dd} and ${day} < (now() at time zone 'America/New_York')::date and ${closesCol} >= ${day} + interval '2 days', false)`;
}
