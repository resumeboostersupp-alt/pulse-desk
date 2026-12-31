import { politeFetch } from "../polite-fetch.ts";
import { ensureEnvAliases } from "./env-alias.ts";
import { startFits } from "../game-start.ts";
// The Odds API (the-odds-api.com, free key): every listed bookmaker's moneyline ("h2h") for one game, read from
// one request per sport. For a question about who wins one upcoming game in a sport listed below, each bookmaker's
// decimal odds are turned into chances with that bookmaker's margin taken out proportionally (1 ÷ odds for each
// side, then scaled so the sides add up to 100%), and the books are averaged into one margin-free consensus.
//
// KEY: read only from process.env.THE_ODDS_API_KEY on the server and sent only in the x-api-key header, which the
// v4 guide offers "for extra privacy" beside the apiKey query parameter. With no key set the reader returns [] and
// makes no request. Sign up (free, no card) at https://the-odds-api.com/#get-access.
//
// FREE TIER ("Starter"): 500 credits a month, reset on the 1st. A call to /v4/sports/{sport}/odds costs
// [markets] x [regions] credits, and an empty answer costs nothing; this reader always asks for one market (h2h) in
// one region, so each call costs 1. To stay inside 500 a month it keeps each sport's answer for six hours, makes
// at most 15 paid calls in a UTC day (15 x 31 = 465), stops for the rest of the month when the x-requests-remaining
// header falls under 10, and stops for good (until the server restarts) on a 401, 403 or 429.
// TERMS (https://the-odds-api.com/terms-and-conditions.html): showing the data and values derived from it in a
// website is allowed, attribution is not required (it is given anyway), and the data may not be resold or served
// on as a raw feed. Nothing here re-serves the raw prices.
//
// Response shape relied on, from https://the-odds-api.com/liveapi/guides/v4/ ("GET odds", oddsFormat=decimal):
//   [ { "id": "bda33adca828c09dc3cac3a856aef176", "sport_key": "americanfootball_nfl",
//       "commence_time": "2021-09-10T00:20:00Z", "home_team": "Tampa Bay Buccaneers", "away_team": "Dallas Cowboys",
//       "bookmakers": [ { "key": "fanduel", "title": "FanDuel", "last_update": "2021-06-10T10:46:09Z",
//         "markets": [ { "key": "h2h", "last_update": "2021-06-10T10:46:09Z",
//           "outcomes": [ { "name": "Dallas Cowboys", "price": 3.4 }, { "name": "Tampa Bay Buccaneers", "price": 1.33 } ] } ] } ] } ]
// The h2h market "includes the draw for soccer" (https://the-odds-api.com/sports-odds-data/betting-markets.html),
// as an outcome named "Draw". Sport keys are from https://the-odds-api.com/sports-odds-data/sports-apis.html.
//
// REVIEW (2026-12-02, checked against the v4 guide): the x-api-key header is documented ("or in the x-api-key request
// header for extra privacy"); oddsFormat=decimal and dateFormat=iso are valid; the bookmaker-level last_update is
// deprecated and the market-level one ("the last time our system saw odds for that market") is preferred below,
// with the bookmaker one only as a fallback. "All usage plans give access to all available sports" (sports page).
// h2h is two-way for every sport but soccer; the guide has a separate h2h_3_way market, so two-way NFL lines leave
// out a tie (well under 1% of games) and the two sides' chances are slightly high by that much.
// Not confirmed from the documentation: whether NHL h2h prices include overtime and shootouts (bookmakers' NHL
// moneylines usually do, as Kalshi's and Polymarket's game questions do), and which status code an exhausted quota
// gives (the reader stops on 401, 403 and 429 alike, and also watches x-requests-remaining).
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { easternDate, gameDateInText, leagueOf, looksLikeGame, rulesAreGameWinner, titleSides } from "./espn.ts";
import { FD_ALIASES, matchSoccerQuestion, normTeam } from "./soccer-odds.ts";

export const ENV_NAME = "THE_ODDS_API_KEY";
const HOST = "https://api.the-odds-api.com";
/** The page a person can open: the provider's own site (it has no page per game). */
export const PAGE_URL = "https://the-odds-api.com/";
export const KEEP_MS = 6 * 3600_000;
export const DAILY_CALLS = 15;
export const RESERVE = 10;
/** Fewer books than this give context only: a consensus of one or two books is one or two books. */
export const MIN_BOOKS = 3;
/** A book whose h2h price has not moved for this long before the fetch is left out as stale. */
export const STALE_MS = 12 * 3600_000;
/** No chance this close to the start: the line can jump on late news and the question may be about to shut. */
export const START_GUARD_MS = 3600_000;

export type Route = { sport: string; name: string; region: "us" | "eu"; kind: "two" | "three" };

const US: Record<string, Route> = {
  nfl: { sport: "americanfootball_nfl", name: "NFL", region: "us", kind: "two" },
  cfb: { sport: "americanfootball_ncaaf", name: "college football", region: "us", kind: "two" },
  nba: { sport: "basketball_nba", name: "NBA", region: "us", kind: "two" },
  wnba: { sport: "basketball_wnba", name: "WNBA", region: "us", kind: "two" },
  mlb: { sport: "baseball_mlb", name: "MLB", region: "us", kind: "two" },
  nhl: { sport: "icehockey_nhl", name: "NHL", region: "us", kind: "two" },
};
export const NCAAB: Route = { sport: "basketball_ncaab", name: "men's college basketball", region: "us", kind: "two" };

const SOCCER: Array<[RegExp, Route]> = [
  [/\bla ?liga\b/i, { sport: "soccer_spain_la_liga", name: "La Liga", region: "eu", kind: "three" }],
  [/\bbundesliga\b/i, { sport: "soccer_germany_bundesliga", name: "Bundesliga", region: "eu", kind: "three" }],
  [/\bserie a\b/i, { sport: "soccer_italy_serie_a", name: "Serie A", region: "eu", kind: "three" }],
  [/\bligue 1\b|\bligue un\b/i, { sport: "soccer_france_ligue_one", name: "Ligue 1", region: "eu", kind: "three" }],
  [/\bchampions league\b/i, { sport: "soccer_uefa_champs_league", name: "UEFA Champions League", region: "eu", kind: "three" }],
  [/\bMLS\b|major league soccer/i, { sport: "soccer_usa_mls", name: "MLS", region: "us", kind: "three" }],
];
const EPL: Route = { sport: "soccer_epl", name: "English Premier League", region: "eu", kind: "three" };
/** Leagues of the same name elsewhere, which the keys above are not. */
const OTHER_LEAGUES = /\b2\.? bundesliga|2nd bundesliga|austrian bundesliga|frauen|segunda|la liga 2|laliga2|hypermotion|serie a (?:women|femminile)|brasil|brazil|ecuador|serie b\b|ligue 2|afc champions|caf champions|concacaf champions|ofc champions|women|\bU-?\d\d\b/i;

/** True when "Premier League" in the text is England's: no country or other word before it but "the", "English" or "Barclays". */
export function namesEpl(text: string): boolean {
  if (/\bEPL\b|english premier league/i.test(text)) return true;
  // The word before it on the same line ("Egyptian Premier League"); a line break before it is no word.
  const hits = [...text.matchAll(/(\b[\w']+[ \t]+)?premier league/gi)];
  return hits.length > 0 && hits.every((m) => !m[1] || /^(the|barclays|english)[ \t]+$/i.test(m[1]));
}

/** Which one sport list a question's game is in, from its own words; null when none or more than one. */
export function routeOf(q: OutsideQuestion): Route | null {
  const text = `${q.title ?? ""}\n${q.rules ?? ""}\n${q.category ?? ""}`;
  if (/women'?s college basketball|ncaa women|\bNCAAW\b/i.test(text)) return null;
  if (/college basketball|ncaa (?:men'?s )?basketball|\bNCAAB\b|\bNCAAM\b|march madness/i.test(text)) return NCAAB;
  const us = leagueOf(q);
  if (us) return US[us.key] ?? null;
  if (OTHER_LEAGUES.test(text)) return null;
  const found = SOCCER.filter(([re]) => re.test(text)).map(([, r]) => r);
  if (namesEpl(text)) found.push(EPL);
  return found.length === 1 ? found[0] : null;
}

// ---- Parsing ----

export type Book = { key: string; title: string; lastUpdate: string | null; prices: Record<string, number> };
export type OddsEvent = { id: string; sport: string; commence: string; home: string; away: string; books: Book[] };

/**
 * The events in one /v4/sports/{sport}/odds answer (decimal odds), each with the bookmakers whose h2h market
 * names exactly the event's sides (home and away, plus "Draw" for a three-way sport). Anything unrecognised is left
 * out; an answer that is not a list gives an empty list.
 */
export function parseOdds(body: unknown, kind: "two" | "three"): OddsEvent[] {
  if (!Array.isArray(body)) return [];
  const out: OddsEvent[] = [];
  for (const e of body as Array<Record<string, unknown>>) {
    try {
      if (!e || typeof e !== "object") continue;
      const { id, sport_key: sport, commence_time: commence, home_team: home, away_team: away } = e as Record<string, unknown>;
      if (typeof id !== "string" || typeof commence !== "string" || !Number.isFinite(Date.parse(commence))) continue;
      if (typeof home !== "string" || typeof away !== "string" || !home || !away || home === away) continue;
      const want = kind === "two" ? [home, away] : [home, away, "Draw"];
      const books: Book[] = [];
      for (const b of Array.isArray(e.bookmakers) ? (e.bookmakers as Array<Record<string, unknown>>) : []) {
        if (!b || typeof b.key !== "string") continue;
        const market = (Array.isArray(b.markets) ? (b.markets as Array<Record<string, unknown>>) : []).find((m) => m?.key === "h2h");
        if (!market || !Array.isArray(market.outcomes)) continue;
        const prices: Record<string, number> = {};
        for (const o of market.outcomes as Array<Record<string, unknown>>) {
          const price = Number(o?.price);
          if (typeof o?.name !== "string" || !Number.isFinite(price) || price <= 1) continue;
          prices[o.name] = price;
        }
        const names = Object.keys(prices);
        if (names.length !== want.length || !want.every((w) => w in prices)) continue;
        const stamp = typeof market.last_update === "string" ? market.last_update : typeof b.last_update === "string" ? b.last_update : null;
        books.push({ key: b.key, title: typeof b.title === "string" ? b.title : b.key, lastUpdate: stamp && Number.isFinite(Date.parse(stamp)) ? new Date(stamp).toISOString() : null, prices });
      }
      out.push({ id, sport: typeof sport === "string" ? sport : "", commence: new Date(commence).toISOString(), home, away, books });
    } catch {
      /* a malformed event is skipped */
    }
  }
  return out;
}

/** One book's decimal odds as margin-free chances: 1 ÷ odds each, scaled to add up to 1. Null for an odd book. */
export function proportional(decimals: number[]): number[] | null {
  const inv = decimals.map((d) => 1 / d);
  const sum = inv.reduce((a, b) => a + b, 0);
  // An exchange's back prices can add up to a shade under 100%; above 120% is not a real two- or three-way book.
  if (!inv.every((x) => Number.isFinite(x) && x > 0) || sum < 0.98 || sum > 1.2) return null;
  return inv.map((x) => x / sum);
}

export type Consensus = { sides: string[]; chances: number[]; low: number[]; high: number[]; books: Book[]; asOf: string | null };

/** The average of each book's margin-free chances, over the books not stale at `fetchedAt`. Null when no book is usable. */
export function consensus(e: OddsEvent, kind: "two" | "three", fetchedAt: number): Consensus | null {
  const sides = kind === "two" ? [e.home, e.away] : [e.home, "Draw", e.away];
  const used: Book[] = [];
  const rows: number[][] = [];
  for (const b of e.books) {
    if (b.lastUpdate && fetchedAt - Date.parse(b.lastUpdate) > STALE_MS) continue;
    const fair = proportional(sides.map((s) => b.prices[s]));
    if (!fair) continue;
    used.push(b);
    rows.push(fair);
  }
  if (!rows.length) return null;
  const chances = sides.map((_, i) => rows.reduce((a, r) => a + r[i], 0) / rows.length);
  const low = sides.map((_, i) => Math.min(...rows.map((r) => r[i])));
  const high = sides.map((_, i) => Math.max(...rows.map((r) => r[i])));
  const stamps = used.map((b) => b.lastUpdate).filter((s): s is string => !!s).sort();
  return { sides, chances, low, high, books: used, asOf: stamps.length ? stamps[stamps.length - 1] : null };
}

// ---- Matching ----

const words = (s: string) => (s ?? "").toLowerCase().replace(/[’']/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);

/** Whether a name on the exchange is this team: the full name, or its leading words (place) or trailing words (nickname). */
export function nameFits(side: string, team: string): boolean {
  const s = words(side);
  const t = words(team);
  if (!s.length || !t.length || s.length > t.length) return false;
  if (s.join(" ") === t.join(" ")) return true;
  if (s.join("").length < 3) return false;
  const lead = s.every((w, i) => t[i] === w);
  const tail = s.every((w, i) => t[t.length - s.length + i] === w);
  return lead || tail;
}

/** The one team among `teams` a name stands for, or null when it fits none or more than one ("Los Angeles"). */
export function uniqueTeam(side: string, teams: string[]): string | null {
  const hits = [...new Set(teams)].filter((t) => nameFits(side, t));
  return hits.length === 1 ? hits[0] : null;
}

export type Pick = { label: string; side: string; price: number | null };
export type TwoWayHit = { event: OddsEvent; picks: Pick[] };

/**
 * The one game a two-sided question is about, and which outcome is which team. Strict: each side of the title must
 * stand for exactly one team in the whole sport list, the two must meet in exactly one game on the date the
 * question states (US Eastern), or else starting within twelve hours of its close, and the game must not have
 * started. Outcomes that name neither team (or both) get no pick.
 */
export function matchTwoWay(q: OutsideQuestion, events: OddsEvent[], now: number): TwoWayHit | null {
  const title = q.title ?? "";
  if (!looksLikeGame(title)) return null;
  const sides = titleSides(title);
  if (!sides) return null;
  const teams = events.flatMap((e) => [e.home, e.away]);
  const a = uniqueTeam(sides[0], teams);
  const b = uniqueTeam(sides[1], teams);
  if (!a || !b || a === b) return null;
  const ref = q.closesAt ? easternDate(q.closesAt) : easternDate(now);
  const stated = gameDateInText(`${title}\n${q.rules ?? ""}`, ref);
  const close = q.closesAt ? Date.parse(q.closesAt) : NaN;
  const hits = events.filter((e) => {
    if (!((e.home === a && e.away === b) || (e.home === b && e.away === a))) return false;
    if (q.start && !startFits(q.start, e.commence)) return false;
    if (stated) return easternDate(e.commence) === stated;
    return Number.isFinite(close) && Math.abs(Date.parse(e.commence) - close) <= 12 * 3600_000;
  });
  if (hits.length !== 1) return null;
  const event = hits[0];
  if (!(Date.parse(event.commence) > now)) return null;
  const picks: Pick[] = [];
  for (const o of q.outcomes ?? []) {
    const side = uniqueTeam(o.label ?? "", [event.home, event.away]);
    if (!side || picks.some((p) => p.side === side)) continue;
    picks.push({ label: o.label, side, price: typeof o.price === "number" && Number.isFinite(o.price) ? o.price : null });
  }
  return { event, picks };
}

/** Every comparable form of an Odds API club name: the name, and Football-Data's short form and aliases when one of them is it. */
export function clubForms(name: string): string[] {
  const n = normTeam(name);
  const forms = new Set([n]);
  for (const [short, longs] of Object.entries(FD_ALIASES)) {
    const all = [short, ...longs];
    if (all.some((x) => normTeam(x) === n)) for (const x of all) forms.add(normTeam(x));
  }
  return [...forms].filter(Boolean);
}

// ---- The reads ----

const pct = (x: number) => `${(x * 100).toFixed(1).replace(/\.0$/, "")}%`;
const venueName = (v: string) => (/kalshi/i.test(v) ? "Kalshi" : /polymarket/i.test(v) ? "Polymarket" : v || "the exchange");
export const METHOD =
  "Each bookmaker's decimal odds (from The Odds API) were turned into chances (1 ÷ odds) and scaled to add up to 100%, which removes that bookmaker's margin in proportion to each side's price; the books' margin-free chances were then averaged.";

export function buildReads(args: { q: OutsideQuestion; route: Route; event: OddsEvent; picks: Pick[]; fetchedAt: number; now: number; allowChance: boolean }): OutsideRead[] {
  const { q, route, event, picks, fetchedAt, now } = args;
  const c = consensus(event, route.kind, fetchedAt);
  if (!c) return [];
  const enough = c.books.length >= MIN_BOOKS;
  const early = Date.parse(event.commence) - now >= START_GUARD_MS;
  const chanceOk = args.allowChance && enough && early;
  const matchup = `${event.away} at ${event.home}`;
  const value = c.sides.map((s, i) => `${s} ${pct(c.chances[i])}`).join(", ") + ` (average of ${c.books.length} bookmaker${c.books.length === 1 ? "" : "s"})`;
  const range = c.sides.map((s, i) => `${s} ${pct(c.low[i])} to ${pct(c.high[i])}`).join("; ");
  const gaps = picks
    .map((p) => {
      const i = c.sides.indexOf(p.side);
      if (i < 0 || p.price == null) return null;
      const diff = Math.round((p.price - c.chances[i]) * 1000) / 10;
      return `${p.label}: books ${pct(c.chances[i])}, ${venueName(q.venue)} ${Math.round(p.price * 1000) / 10}¢${Math.abs(diff) < 0.5 ? " (about the same)" : ` (${Math.abs(diff)} points ${diff > 0 ? "higher" : "lower"})`}`;
    })
    .filter(Boolean)
    .join("; ");
  const why = !args.allowChance
    ? " No chance is set: the question's rules settle on something other than the full-game winner."
    : !enough
      ? ` No chance is set: fewer than ${MIN_BOOKS} bookmakers priced it.`
      : !early
        ? " No chance is set: the start is under an hour away."
        : "";
  const detail =
    `${route.name} moneylines from ${c.books.length} bookmaker${c.books.length === 1 ? "" : "s"} (${c.books.slice(0, 6).map((b) => b.title).join(", ")}${c.books.length > 6 ? " and others" : ""}) for ${matchup}, starting ${event.commence.slice(0, 16).replace("T", " ")} UTC, via The Odds API. ` +
    `Each book's built-in margin is taken out before averaging; across books the margin-free chances ran ${range}.` +
    (route.kind === "three" ? " The soccer line is the result after 90 minutes plus stoppage time." : "") +
    (gaps ? ` Against the exchange: ${gaps}.` : "") +
    ` Lines move until the start; this is read at most every six hours.${why}`;
  const base = {
    id: "the-odds-api",
    source: "The Odds API (bookmakers' consensus)",
    url: PAGE_URL,
    value,
    detail,
    asOf: c.asOf ?? new Date(fetchedAt).toISOString(),
  };
  if (!picks.length) return [{ ...base, label: `Bookmakers' consensus win chances for ${matchup}` }];
  return picks.map((p) => {
    const read: OutsideRead = { ...base, label: `Bookmakers' consensus: ${p.side === "Draw" ? "a draw" : `${p.side} wins`} (${matchup})` };
    const i = c.sides.indexOf(p.side);
    if (chanceOk && i >= 0) {
      read.chance = c.chances[i];
      read.chanceFor = p.label;
      read.method = METHOD;
      read.startsAt = event.commence;
    }
    return read;
  });
}

// ---- Fetching, within the free tier ----

type Kept = { at: number; events: OddsEvent[] };
const cache = new Map<string, Kept>();
const inFlight = new Map<string, Promise<Kept | null>>();
const state = { day: "", calls: 0, outUntilMonth: "", stopped: false };

/** algo28: the lists this process holds, by sport. Asks nothing. */
export const heldEvents = (): Array<{ sport: string; at: number; events: OddsEvent[] }> => [...cache].map(([id, k]) => ({ sport: id.split("|")[0], ...k }));

/** Forgets every kept answer and allowance count (for tests). */
export function resetOddsApiState(): void {
  cache.clear();
  inFlight.clear();
  state.day = "";
  state.calls = 0;
  state.outUntilMonth = "";
  state.stopped = false;
}

/** The key, from the server's environment only; null when it is not set. */
export function oddsApiKey(): string | null {
  ensureEnvAliases();
  const k = typeof process !== "undefined" ? process.env?.[ENV_NAME] : undefined;
  return typeof k === "string" && k.trim() ? k.trim() : null;
}

/**
 * The shared quota in the database (feeds round 3, ingest/quota.server.ts; owner D5/D7: kept in the DB, stop at 80%).
 * The in-process caps above stay as the floor; the database adds the count across every instance and lane, and the
 * provider's own report of its use. Without a database URL (tests, local runs) only the in-process caps apply.
 */
export type OddsQuotaGate = { take: (now: number) => Promise<boolean>; note: (used: number | null, remaining: number | null) => Promise<void> };
const DB_GATE: OddsQuotaGate = {
  take: async (now) => {
    if (typeof process === "undefined" || !process.env?.DATABASE_URL) return true;
    const [{ getSql }, { takeQuota }] = await Promise.all([import("../db.ts"), import("../ingest/quota.server.ts")]);
    return (await takeQuota(await getSql(), "the-odds-api", now)).ok;
  },
  note: async (used, remaining) => {
    if (typeof process === "undefined" || !process.env?.DATABASE_URL) return;
    const [{ getSql }, { noteProviderQuota }] = await Promise.all([import("../db.ts"), import("../ingest/quota.server.ts")]);
    await noteProviderQuota(await getSql(), "the-odds-api", { used, remaining });
  },
};
let quotaGate: OddsQuotaGate = DB_GATE;
/** For tests: replace the database gate (null restores it). */
export function setOddsQuotaGate(g: OddsQuotaGate | null): void {
  quotaGate = g ?? DB_GATE;
}

/**
 * kpm166: a list just paid for is kept whole (the line of every game on it), whoever asked for it: the outside pass or a page.
 * No request; nothing while its switch is off, and nothing without a database. A failure never costs the reader its answer.
 */
export type ListKeeper = () => Promise<unknown>;
const DB_KEEPER: ListKeeper = async () => {
  if (typeof process === "undefined" || !process.env?.DATABASE_URL) return;
  const [{ getSql }, { keepLines }] = await Promise.all([import("../db.ts"), import("../kpm166/lines.server.ts")]);
  await keepLines(await getSql());
};
let listKeeper: ListKeeper = DB_KEEPER;
/** For tests: replace the keeper (null restores it). */
export function setListKeeper(k: ListKeeper | null): void {
  listKeeper = k ?? DB_KEEPER;
}

/** Whether one more request may leave this process now: no refusal so far, the month not out, the day's calls not used up. */
function mayAsk(now: number): boolean {
  if (state.stopped) return false;
  if (state.outUntilMonth && state.outUntilMonth === new Date(now).toISOString().slice(0, 7)) return false;
  const day = new Date(now).toISOString().slice(0, 10);
  if (state.day !== day) {
    state.day = day;
    state.calls = 0;
  }
  return state.calls < DAILY_CALLS;
}
type Asked = { events: OddsEvent[] | null; refused: boolean; asked: boolean };
/** The one request of this host's lines: from the shared count, paced, and stopped for good by a refusal. It keeps nothing. */
async function ask(route: Route, key: string, now: number): Promise<Asked> {
  const none = { events: null, refused: false, asked: false };
  if (!(await quotaGate.take(now).catch(() => true))) return none;
  state.calls += 1;
  // The key goes in the header only; this address is never returned or logged.
  const url = `${HOST}/v4/sports/${route.sport}/odds?regions=${route.region}&markets=h2h&oddsFormat=decimal&dateFormat=iso`;
  const res = await politeFetch(url, { headers: { "x-api-key": key, Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(8000) });
  if (res.status === 401 || res.status === 403 || res.status === 429) {
    state.stopped = true;
    return { events: null, refused: true, asked: true };
  }
  const remaining = Number(res.headers.get("x-requests-remaining"));
  const usedNow = Number(res.headers.get("x-requests-used"));
  await quotaGate.note(Number.isFinite(usedNow) && res.headers.get("x-requests-used") != null ? usedNow : null, Number.isFinite(remaining) && res.headers.get("x-requests-remaining") != null ? remaining : null).catch(() => undefined);
  if (res.headers.get("x-requests-remaining") != null && Number.isFinite(remaining) && remaining < RESERVE) state.outUntilMonth = new Date(now).toISOString().slice(0, 7);
  if (res.status !== 200) return { ...none, asked: true };
  const body = await res.json();
  return { events: Array.isArray(body) ? parseOdds(body, route.kind) : null, refused: false, asked: true };
}

/** One sport's list, read at most once every six hours and only within the day's and month's allowance. Never throws. */
export async function loadSport(route: Route, key: string, now: number): Promise<Kept | null> {
  const id = `${route.sport}|${route.region}`;
  const kept = cache.get(id);
  if (kept && now - kept.at < KEEP_MS) return kept;
  if (!mayAsk(now)) return kept ?? null;
  const running = inFlight.get(id);
  if (running) return running;
  const job = (async (): Promise<Kept | null> => {
    try {
      const { events } = await ask(route, key, now);
      if (!events) return kept ?? null;
      const fresh = { at: now, events };
      cache.set(id, fresh);
      await listKeeper().catch(() => undefined);
      return fresh;
    } catch {
      return kept ?? null;
    } finally {
      inFlight.delete(id);
    }
  })();
  inFlight.set(id, job);
  return job;
}

/**
 * card2 (2026-12-31-card2-lines-on-time-rule): one list read now, whatever this process still holds, for the caller alone. Same
 * count, pacing and stop as above; it fills no kept list and calls no keeper, so no other reader or record sees it. Never throws.
 */
export async function readOnTime(sport: string, key: string, now: number): Promise<Asked> {
  const route = [NCAAB, ...Object.values(US)].find((r) => r.sport === sport), none = { events: null, refused: false, asked: false };
  if (!route || !mayAsk(now)) return { ...none, refused: state.stopped };
  try { return await ask(route, key, now); } catch { return { ...none, asked: true }; }
}

/** Only sports questions are read at all. */
export const CATEGORY_RE = /sport|soccer|football|basketball|baseball|hockey/i;

export const theOddsApiReader: OutsideReader = async (question, now) => {
  try {
    const key = oddsApiKey();
    if (!key) return [];
    if (!CATEGORY_RE.test(question.category ?? "")) return [];
    const title = question.title ?? "";
    if (!titleSides(title)) return [];
    const route = routeOf(question);
    if (!route) return [];
    if (route.kind === "two" && !looksLikeGame(title)) return [];
    const list = await loadSport(route, key, now);
    if (!list) return [];
    if (route.kind === "three") {
      const fixtures = list.events.map((e) => ({ id: e.id, kickoff: e.commence, home: e.home, away: e.away, e }));
      const hit = matchSoccerQuestion(question, fixtures, now, clubForms);
      if (!hit) return [];
      const ev = hit.fixture.e;
      const picks = hit.picks.map((p) => ({ label: p.label, side: p.side === "home" ? ev.home : p.side === "away" ? ev.away : "Draw", price: p.price }));
      return buildReads({ q: question, route, event: ev, picks, fetchedAt: list.at, now, allowChance: true });
    }
    const hit = matchTwoWay(question, list.events, now);
    if (!hit) return [];
    return buildReads({ q: question, route, event: hit.event, picks: hit.picks, fetchedAt: list.at, now, allowChance: rulesAreGameWinner(question.rules ?? "") });
  } catch {
    return [];
  }
};

export default theOddsApiReader;
