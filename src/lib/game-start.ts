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
/** algo28: what follows the league in a series that is a game of its own. Only endings seen in stored ids (research/algo28/audit.md). */
const ENDINGS = "GAME MATCH FIGHT SPREAD TOTAL TEAMTOTAL BTTS SCORE ADVANCE FTTS GOAL FIRSTGOAL CORNERS TCORNERS SOA 1H 1HSPREAD 1HTOTAL 1HBTTS 1HSCORE 1HTEAMTOTAL 2H 2HSPREAD 2HTOTAL 2HBTTS SETWINNER DOUBLES MAP TOTALMAPS MOV MOF ROUNDS VICROUND DISTANCE".split(" ");
/** The same for the big American leagues only: these are too short to be read off a series nobody has looked at. */
const US_LEAGUES = new Set(["NBA", "NFL", "NHL", "NCAAF", "NCAAMB", "NCAAWB"]);
const US_ENDINGS = "WINMARGIN RACE PRA PRAPROT 2D 2DPROT 3D 3DPROT STOCK STOCKPROT ESCALATORPTS ESCALATOR3PT TD TDPROT TEAMFIRSTTD TEAMRECTD TEAMRECYDS TEAMRSHYDS TEAMYDS TEAMSACK DSTTD FFPTS FFPTSLADDER RRYDS RRYDSPROT FG ESCALATORREC ESCALATORRECYDS ESCALATORRSHYDS LADDERREC LADDERRECYDS LADDERRSHYDS LONGREC LONGRSH LONGESTTD MOSTRECYDS MOSTRSHYDS BOTH SFTY EQBTTS TIE DELAY 1P 1PSPREAD 1PTOTAL 2P 2PSPREAD 2PTOTAL 3P 3PSPREAD 3PTOTAL F10G SAVE".split(" ");
const longest = (list: string[]) => [...list].sort((a, b) => b.length - a.length);
const BY_LENGTH = longest(ENDINGS);
const US_BY_LENGTH = longest(US_ENDINGS);

/**
 * The league a Kalshi series belongs to: what is left when a known ending is taken off, letter for letter. So UCLW (women),
 * LALIGA2 (second division) and an e-sports league stay leagues of their own. A series with no known ending is its own.
 */
export function leagueOfSeries(series: string): string {
  let league = leagues.get(series);
  if (league == null) {
    league = readLeague(series);
    if (leagues.size > 5000) leagues.clear();
    leagues.set(series, league);
  }
  return league;
}
/** Kept, since one series is asked about for thousands of bets. */
const leagues = new Map<string, string>();
function readLeague(series: string): string {
  const known = LEAGUE_SERIES.exec(series)?.[1];
  if (known) return known;
  const name = series.replace(/^KX/, "");
  const cut = (list: string[]) => list.find((e) => name.length > e.length + 1 && name.endsWith(e));
  const us = cut(US_BY_LENGTH);
  if (us && US_LEAGUES.has(name.slice(0, -us.length))) return name.slice(0, -us.length);
  const e = cut(BY_LENGTH);
  return e ? name.slice(0, -e.length) : name;
}
/** A key kept before algo28 stood under its whole series ("KXNFLTD|26DEC13BUFGB"): the same key under its league. */
export function sameGame(game: string): string {
  const cut = game.indexOf("|");
  return game.startsWith("KX") && cut > 0 ? `${leagueOfSeries(game.slice(0, cut))}${game.slice(cut)}` : game;
}

const TICKER_GAME = new RegExp(`^([A-Z0-9]+)-(\\d{2}(?:${TICKER_MONTHS.join("|")})\\d{2})(\\d{4})?([A-Z0-9]{4,})(?:-|$)`);

/** The keys of the game a bet is on: its own, and for a ticker with a time also the same game without one. Null when it is no game's ticker. */
export function gameKeys(venue: string, id: string): { own: string; untimed: string } | null {
  if (venue !== "kalshi") return { own: `${venue}|${id}`, untimed: `${venue}|${id}` };
  const m = tickerGameDay(id) ? TICKER_GAME.exec(id) : null;
  if (!m) return null;
  const league = leagueOfSeries(m[1]);
  return { own: `${league}|${m[2]}${m[3] ?? ""}${m[4]}`, untimed: `${league}|${m[2]}${m[4]}` };
}

/** "26DEC30" for a day in New York. */
export const tickerDate = (day: string): string => `${day.slice(2, 4)}${TICKER_MONTHS[Number(day.slice(5, 7)) - 1]}${day.slice(8, 10)}`;

export type StartFact = {
  game: string;
  source: string;
  startsAt: string;
  /** algo28: the game the source spoke of, under its own key: a ticker with a time, or the game itself. Absent: not known, so it never replaces nor is replaced. */
  saidOf?: string | null;
  /** When the source first said it; absent: when it was first kept. */
  first?: string | null;
  /** When it last said it, for a list that is read anew; absent for a copy that only repeats what was once written down. */
  last?: string | null;
};
export type Stated = { startsAt: string; source?: string; saidOf?: string | null; at?: string | null };
export type StartBook = { times: Map<string, Stated[]>; lines: Map<string, string> };
export const emptyBook = (): StartBook => ({ times: new Map(), lines: new Map() });

/** One stated start of one game, with who said it, of which ticker and when, where that is known. A time that cannot be read is not written. */
export function addStart(book: StartBook, game: string, startsAt: string | number | null | undefined, by: { source?: string; saidOf?: string | null; at?: string | null } = {}): void {
  const t = typeof startsAt === "number" ? startsAt : ms(startsAt);
  if (t == null || !Number.isFinite(t)) return;
  const list = book.times.get(game) ?? [];
  list.push({ startsAt: new Date(t).toISOString(), ...by });
  book.times.set(game, list);
}

/**
 * algo28, rule 4: the starts that still stand. A later statement of the same source about the same ticker or game replaces an
 * earlier one, but only if it was made before the earlier start had come: a game put off is announced ahead of its time, and
 * what is written down afterwards settles nothing. Nothing is replaced between sources, nor where who, of what or when is not known.
 */
export function standing(said: readonly Stated[]): string[] {
  const gone = (a: Stated) =>
    a.source != null && a.saidOf != null && ms(a.at) != null &&
    said.some((b) => b.source === a.source && b.saidOf === a.saidOf && b.startsAt !== a.startsAt && ms(b.at) != null && ms(b.at)! > ms(a.at)! && ms(b.at)! < ms(a.startsAt)!);
  const out = new Set<string>();
  // One source may hold a start twice (kept, and said again now): it is gone only when every saying of it is.
  const key = (x: Stated) => `${x.source ?? ""}~${x.saidOf ?? ""}~${x.startsAt}`;
  const newest = new Map<string, Stated>();
  for (const x of said) {
    const had = newest.get(key(x));
    if (!had || (ms(x.at) ?? -Infinity) > (ms(had.at) ?? -Infinity)) newest.set(key(x), x);
  }
  const list = [...newest.values()];
  for (const x of list) if (!gone(x)) out.add(x.startsAt);
  return [...out].sort();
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
  return k ? { venue, id, stated: standing(book.times.get(k.own) ?? []), line: book.lines.get(k.own) ?? null } : { venue, id };
}

/** Where a stored price stood against the game, for a page: null where the bet is on no game the site can place, or the start is not known. */
export function priceMoment(f: StartFacts, at: string | null): "before" | "during or after" | null {
  const t = ms(at);
  if (t == null) return null;
  const b = startBounds(f);
  if (b.known === "clash") return null;
  return t < b.lo ? "before" : t >= b.hi ? "during or after" : null;
}
