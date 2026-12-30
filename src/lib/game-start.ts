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
import { gameStartOf, TICKER_MONTHS, tickerGameDay } from "./game-day.ts";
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

/** The first and last minute of a New York day. Kept, since one day is asked about for thousands of bets. */
const days = new Map<string, { lo: number; hi: number }>();
function dayEnds(day: string): { lo: number; hi: number } {
  let d = days.get(day);
  if (!d) {
    const midnight = ms(nyToUtc(nextDay(day), "00:00:00"));
    d = { lo: ms(nyToUtc(day, "00:00:00")) ?? -Infinity, hi: midnight == null ? Infinity : midnight - 60_000 };
    if (days.size > 2000) days.clear();
    days.set(day, d);
  }
  return d;
}

export function startBounds(f: StartFacts): StartBounds {
  const clash: StartBounds = { lo: -Infinity, hi: Infinity, known: "clash" };
  const kalshi = f.venue === "kalshi";
  const times = [...(f.stated ?? []).map(ms), ms(kalshi ? gameStartOf(f.id) : null)].filter((x): x is number => x != null);
  const line = ms(f.line);
  const after = line == null ? -Infinity : line + LINE_SHOWS_MS;
  const day = kalshi ? tickerGameDay(f.id) : null;
  const { lo: dayLo, hi: dayHi } = day ? dayEnds(day) : { lo: -Infinity, hi: Infinity };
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
export const startState = (f: StartFacts, at: number): StartState => stateIn(startBounds(f), at);
/** The same for bounds already worked out, when one bet has many moments. */
export function stateIn(b: StartBounds, at: number): StartState {
  if (b.known === "clash" || !Number.isFinite(at)) return "unknown";
  if (at + START_LIMIT_MS < b.lo) return "ahead";
  if (at >= b.hi) return "started";
  return b.known === "time" ? "inside" : "unknown";
}

/**
 * Where a row's games stood when it was written, for the second readings of register 2026-12-30-algo27-prices-during-games
 * (rule 6): null when none of its bets is a game (a game's Kalshi ticker, or a bet a bookmaker's line was stored for);
 * "ahead" only when each one that is, is shown to have been over an hour before its start. `lines`: newestLines().
 */
export function rowStart(bets: ReadonlyArray<{ venue: string; id: string }>, at: number, lines: ReadonlyMap<string, string>): StartState | null {
  const states = bets.flatMap((b) => {
    const line = lines.get(`${b.venue}|${b.id}`) ?? null;
    return line != null || (b.venue === "kalshi" && tickerGameDay(b.id)) ? [startState({ venue: b.venue, id: b.id, line }, at)] : [];
  });
  return states.find((s) => s !== "ahead") ?? states[0] ?? null;
}
/** True for a row the second reading leaves out. */
export const isLateRow = (start: StartState | null | undefined): boolean => start != null && start !== "ahead";

/** The start as an ISO time where one is known to the minute; null otherwise. */
export function startOf(f: StartFacts): string | null {
  const b = startBounds(f);
  return b.known === "time" ? new Date(b.lo).toISOString() : null;
}

/** True where a line on this game may still be set beside a price: more than an hour before a known start. */
export const beforeStart = (f: StartFacts, now: number): boolean => startState(f, now) === "ahead";

/** What an opened question shows of its game's start: its first outcome's ticker and the start its rules state. */
export const questionStart = (q: { venue: string; outcomes: ReadonlyArray<{ id: string }>; terms?: { starts?: string } | null }): StartFacts | undefined => (q.outcomes[0]?.id ? { venue: q.venue, id: String(q.outcomes[0].id), stated: [q.terms?.starts] } : undefined);

/** False where a game a bookmaker prices cannot be the bet's own: its start does not fit what the bet itself shows (the other of two games on one day). */
export const startFits = (f: StartFacts, commence: string): boolean => startBounds({ ...f, stated: [...(f.stated ?? []), commence] }).known !== "clash";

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

// ---------------------------------------------------------------- the start book (algo27)
// Most Kalshi tickers carry only the day, so on the day of a game its start is not known from the bet alone. The site often
// holds it elsewhere: with another question on the same game, in the listing's rules, or in a schedule it already keeps. The
// book puts those together by game. It never works a start out from a close or a due time, and two starts that disagree are not
// known. By register 2026-12-30-algo27-prices-during-games it is for counting and for saying when a stored price was taken;
// which rows a test counts is still settled by the bet's own facts (register 2026-12-30-algo26-rows-after-the-start, rule 3).

/** Kalshi writes one game under many series (KXNBAGAME, KXNBASPREAD, KXNBAPTS). Only these leagues, with these endings, are read as one game. */
const LEAGUE_SERIES = /^KX(NCAAMB|NCAAWB|NCAAF|WNBA|NBA|NHL|NFL|MLB|MLS|EPL|UCL|LALIGA|SERIEA|BUNDESLIGA|LIGUE1)(?:GAME|SPREAD|TOTAL|TEAMTOTAL|BTTS|[12]H|[1-4]Q|FIRST|ANYTD|FTTS|PTS|REB|AST|STL|BLK|3PT|GOAL|SAVES|MENTION|OT|RFI|HR|KS|HIT|TB|F5|PASS|REC|RSH|RUSH)/;
const TICKER_GAME = new RegExp(`^([A-Z0-9]+)-(\\d{2}(?:${TICKER_MONTHS.join("|")})\\d{2})(\\d{4})?([A-Z0-9]{4,})(?:-|$)`);

/** The keys of the game a bet is on: its own, and for a ticker with a time also the same game without one. Null when it is no game's ticker. */
export function gameKeys(venue: string, id: string): { own: string; untimed: string } | null {
  if (venue !== "kalshi") return { own: `${venue}|${id}`, untimed: `${venue}|${id}` };
  const m = tickerGameDay(id) ? TICKER_GAME.exec(id) : null;
  if (!m) return null;
  const league = LEAGUE_SERIES.exec(m[1])?.[1] ?? m[1];
  return { own: `${league}|${m[2]}${m[3] ?? ""}${m[4]}`, untimed: `${league}|${m[2]}${m[4]}` };
}

/** "26DEC30" for a day in New York. */
export const tickerDate = (day: string): string => `${day.slice(2, 4)}${TICKER_MONTHS[Number(day.slice(5, 7)) - 1]}${day.slice(8, 10)}`;

export type StartFact = { game: string; source: string; startsAt: string };
export type StartBook = { times: Map<string, Set<string>>; lines: Map<string, string> };
export const emptyBook = (): StartBook => ({ times: new Map(), lines: new Map() });

/** One stated start of one game. A time that cannot be read is not written. */
export function addStart(book: StartBook, game: string, startsAt: string | number | null | undefined): void {
  const t = typeof startsAt === "number" ? startsAt : ms(startsAt);
  if (t == null || !Number.isFinite(t)) return;
  const set = book.times.get(game) ?? new Set<string>();
  set.add(new Date(t).toISOString());
  book.times.set(game, set);
}
/** A bookmaker's line stored at a moment; the newest is kept. */
export function addLine(book: StartBook, game: string, at: string | null | undefined): void {
  const t = ms(at);
  const had = ms(book.lines.get(game));
  if (t != null && (had == null || t > had)) book.lines.set(game, new Date(t).toISOString());
}

/** What the site knows of the start of the game this bet is on, from every place it keeps one. */
export function bookFacts(book: StartBook, venue: string, id: string): StartFacts {
  const k = gameKeys(venue, id);
  return k ? { venue, id, stated: [...(book.times.get(k.own) ?? [])], line: book.lines.get(k.own) ?? null } : { venue, id };
}

/** Where a stored price stood against the game, for a page: null where the bet is on no game the site can place, or the start is not known. */
export function priceMoment(f: StartFacts, at: string | null): "before" | "during or after" | null {
  const t = ms(at);
  if (t == null) return null;
  const b = startBounds(f);
  if (b.known === "clash") return null;
  return t < b.lo ? "before" : t >= b.hi ? "during or after" : null;
}
