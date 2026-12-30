import { nyToUtc } from "./halts.ts";

/**
 * The day a Kalshi game is played, read from its ticker (betsread, owner 2026-12-14: "make sure all of our data is
 * being displayed correctly"). A Kalshi game market stays open about three days after the game, so its close time
 * said "closes in 2 days" on a game being played that night, and a game played yesterday was listed among the open
 * questions as if nothing were decided (debug2 B3). The ticker carries the game's own day (KXNFLGAME-26DEC13BUFGB:
 * 13 December 2026); a deadline question carries its deadline there too (KXTRUMPADMINLEAVE-28JAN01), so a ticker day
 * counts as a game day only where the market closes at least a day after it.
 *
 * kpm5 (2026-12-30): that let in every other dated question that settles later: of 2,927 stored listings read as games,
 * 640 were canal traffic, monthly sales, state elections and the like ("Game on Jan 3; settles after the result"), and
 * 270 of them, dated day first (KXCOCACOLAPOS-03JAN27B, read as 27 January 2003), stood as already played and sank to
 * the end of their list. A game's ticker runs straight on from the date into the teams (26DEC13BUFGB, 26DEC300505ANHNAG)
 * and its market closes within three weeks; where the caller holds the title, it names two sides.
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

const GAME_SHAPE = new RegExp(`-\\d{2}(?:${TICKER_MONTHS.join("|")})\\d{2}(\\d{4})?[A-Z0-9]{4}`);
/** The longest a game's market stays open after its day (e-sports: two weeks). */
export const GAME_CLOSE_DAYS = 21;
/** A title that names two sides ("Rangers FC vs. Dundee FC"). */
export const TWO_SIDES = /\s(?:vs?\.?|@)\s/i;

/** The game's day for a Kalshi market: its ticker runs from the date into the teams, and it closes two days to three weeks after that day; null otherwise. */
export function gameDayOf(venue: string, id: string | null | undefined, closesAt: string | null | undefined, title?: string | null): string | null {
  if (venue !== "kalshi" || !closesAt) return null;
  const day = tickerDay(id);
  const close = Date.parse(closesAt);
  if (!day || !Number.isFinite(close) || !GAME_SHAPE.test(id ?? "") || (title && !TWO_SIDES.test(title) && !/ at /i.test(title))) return null;
  const after = close - Date.parse(`${day}T00:00:00Z`);
  return after >= 2 * DAY_MS && after < (GAME_CLOSE_DAYS + 1) * DAY_MS ? day : null;
}

/** The day a Kalshi ticker shaped like a game's carries (the date runs on into the teams), whatever its close; null otherwise. */
export const tickerGameDay = (id: string | null | undefined): string | null => (GAME_SHAPE.test(id ?? "") ? tickerDay(id) : null);

/** The New York start time some game tickers carry after the day (26DEC300505ANHNAG: 5:05 AM), as an ISO time; null without one. */
export function gameStartOf(id: string | null | undefined): string | null {
  const day = tickerDay(id);
  const m = day ? GAME_SHAPE.exec(id ?? "") : null;
  if (!day || !m?.[1]) return null;
  const [h, min] = [Number(m[1].slice(0, 2)), Number(m[1].slice(2))];
  return h < 24 && min < 60 ? nyToUtc(day, `${m[1].slice(0, 2)}:${m[1].slice(2)}:00`) : null;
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
  // No group may capture: substring(... from pattern) returns the first captured group, and a capturing month handed
  // to_date "EC" of "-26DEC13" (green1, 2026-12-19: the outside marks step failed on every run since 2026-12-13). The
  // day is built from the month's first day plus the day number, so a ticker like 26FEB30 is no day (as in tickerDay)
  // instead of an error; the year is 20YY, as in tickerDay.
  //
  // tabs28 (2026-12-21): the token is read once a row. Written out in line, a game's row ran the pattern more than
  // twenty times, and the Kalshi question list took 1.05 s where Polymarket's took 0.05 s for the same page. A plain
  // "two digits, three letters, two digits" is looked for first; the twelve months by name only when what it found is
  // no month. "offset 0" keeps the planner from writing the token out again.
  const months = TICKER_MONTHS.join("|");
  // kpm5: with the four characters after the date, so that only a ticker that runs on into the teams is a game.
  const teams = "[A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9]";
  const plain = `(select substring(${keyCol} from '-[0-9][0-9][A-Z][A-Z][A-Z][0-9][0-9]${teams}') as p offset 0) pl`;
  const tok = `(select substr(case when p is null or substr(p, 4, 3) = any('{${TICKER_MONTHS.join(",")}}'::text[]) then p else substring(${keyCol} from '-[0-9]{2}(?:${months})[0-9]{2}${teams}') end, 2, 7) as tok from ${plain} offset 0) tk`;
  const day = `(select to_date('20' || left(tok, 5) || '01', 'YYYYMONDD') + (right(tok, 2)::int - 1) as day, right(tok, 2)::int as dd from ${tok} where tok is not null offset 0) dy`;
  return `coalesce(${venueCol} = 'kalshi' and (select extract(day from dy.day) = dy.dd and dy.day < (select (now() at time zone 'America/New_York')::date) and ${closesCol} >= dy.day + interval '2 days' and ${closesCol} < dy.day + interval '${GAME_CLOSE_DAYS + 1} days' from ${day}), false)`;
}
