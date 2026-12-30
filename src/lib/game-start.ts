// algo26 (register 2026-12-30-algo26-rows-after-the-start): one answer to "has this game started?", used by everything that
// sets a bookmaker's line beside an exchange's price. Kalshi keeps a game's question open past the start, so its close
// says nothing about it; Polymarket's stated end is the start for some games and days later for others. So the close is
// never read here. What shows a start:
//   stated   a time somebody gave: the bookmaker's own start for the game it priced, or the listing's rules;
//   ticker   the New York time in a Kalshi ticker (26DEC300505ANHNAG);
//   day      only the day in a Kalshi ticker: the start is between its first and last minute in New York;
//   line     a stored bookmaker chance: the readers give one only an hour or more before the start.
// Stated times up to three hours apart: the earlier. Further apart, or two facts that cannot both be true (a game put
// off, or another day's game): not known. Pure.
import { gameStartOf, tickerGameDay } from "./game-day.ts";
import { nyToUtc } from "./halts.ts";

const HOUR_MS = 3600_000;
/** Nothing is written, flagged or called fair value this close to a start. */
export const START_LIMIT_MS = HOUR_MS;
/** A line stored at a moment shows the start was at least this much later: the readers' own hour, less two minutes for the store. */
export const LINE_SHOWS_MS = 58 * 60_000;
/** Two stated times this close are one game. */
export const SAME_START_MS = 3 * HOUR_MS;

/** Sources that are bookmakers' lines on one game (bet-models/families.ts, family sports). */
export const BOOK_SOURCES: readonly string[] = ["the-odds-api", "football-data-pinnacle", "football-data-average", "bovada-moneyline"];
export const isBookSource = (source: string): boolean => BOOK_SOURCES.includes(source);

export type StartFacts = {
  venue: string;
  id: string;
  /** Starts somebody stated: stored with the row, the bookmaker's, the rules'. */
  stated?: ReadonlyArray<string | null | undefined>;
  /** When the newest bookmaker chance on this bet was stored. Only for rows already written. */
  line?: string | null;
};
export type StartState = "ahead" | "inside" | "started" | "unknown";
/** The start lies between `lo` and `hi`; `known` says what showed it. */
export type StartBounds = { lo: number; hi: number; known: "time" | "day" | "line" | "none" | "clash" };

const ms = (x: string | null | undefined): number | null => {
  const t = x ? Date.parse(x) : NaN;
  return Number.isFinite(t) ? t : null;
};
const nextDay = (day: string): string => new Date(Date.parse(`${day}T12:00:00Z`) + 24 * HOUR_MS).toISOString().slice(0, 10);

export function startBounds(f: StartFacts): StartBounds {
  const clash: StartBounds = { lo: -Infinity, hi: Infinity, known: "clash" };
  const kalshi = f.venue === "kalshi";
  const times = [...(f.stated ?? []).map(ms), ms(kalshi ? gameStartOf(f.id) : null)].filter((x): x is number => x != null);
  const line = ms(f.line);
  const after = line == null ? -Infinity : line + LINE_SHOWS_MS;
  const day = kalshi ? tickerGameDay(f.id) : null;
  const dayLo = ms(day ? nyToUtc(day, "00:00:00") : null) ?? -Infinity;
  const midnight = ms(day ? nyToUtc(nextDay(day), "00:00:00") : null);
  const dayHi = midnight == null ? Infinity : midnight - 60_000;
  if (times.length) {
    const t = Math.min(...times);
    if (Math.max(...times) - t > SAME_START_MS || t < dayLo || t > dayHi || t < after) return clash;
    return { lo: t, hi: t, known: "time" };
  }
  const lo = Math.max(dayLo, after);
  if (lo > dayHi) return clash;
  return { lo, hi: dayHi, known: day ? "day" : line != null ? "line" : "none" };
}

/** Where a moment stands against the start: more than an hour before it, inside the hour, after it, or not shown. */
export function startState(f: StartFacts, at: number): StartState {
  const b = startBounds(f);
  if (b.known === "clash" || !Number.isFinite(at)) return "unknown";
  if (at + START_LIMIT_MS < b.lo) return "ahead";
  if (at >= b.hi) return "started";
  return b.known === "time" ? "inside" : "unknown";
}

/** The start as an ISO time where one is known to the minute; null otherwise. */
export function startOf(f: StartFacts): string | null {
  const b = startBounds(f);
  return b.known === "time" ? new Date(b.lo).toISOString() : null;
}

/** True where a line on this game may still be set beside a price: more than an hour before a known start. */
export const beforeStart = (f: StartFacts, now: number): boolean => startState(f, now) === "ahead";

/** The same for a kept reference: only a game's line ("sports") depends on a start. */
export const refStands = (l: { family: string; venue: string; id: string; startsAt?: string | null }, now: number): boolean => l.family !== "sports" || beforeStart({ venue: l.venue, id: l.id, stated: [l.startsAt] }, now);

/**
 * A live read of a bookmaker's line is kept for an hour or more, and a page can stay open longer: once its game is within
 * the hour of the start it is no longer set beside the price. True only where the read states a start (it does with every chance).
 */
export const lineIsPast = (r: { startsAt?: string }, now: number): boolean => r.startsAt != null && startState({ venue: "", id: "", stated: [r.startsAt] }, now) !== "ahead";

/** Why a line is not set beside today's price, in one sentence; null when it may be. */
export function lineWords(f: StartFacts, now: number): string | null {
  const s = startState(f, now);
  if (s === "ahead") return null;
  if (s === "started") return "The game was due to have started. The bookmakers' line is from before the start, so it is not compared with a price from during the game.";
  if (s === "inside") return "The game is due to start within the hour. The bookmakers' line was read earlier, so it is no longer compared with the price.";
  return "The site does not know when this game starts, so the bookmakers' line is not compared with the price.";
}
