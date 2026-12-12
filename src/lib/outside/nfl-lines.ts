// nflverse's public games file (github.com/nflverse/nfldata, no key): every NFL game since 1999 with the betting
// line nflverse records for it (the point spread, the total and both moneylines) and, once played, the score. One
// request per question, kept for six hours.
//
// For a question about who wins one upcoming NFL game it shows the line on file and an empirical base rate taken
// from the same file: how often teams favoured by that many points have won since 1999. A base rate is not a
// forecast for this game (it knows nothing about injuries, weather or the two teams), so no chance is set: the
// read is context only. ESPN's reader (espn.ts) already shows ESPN's model and a sportsbook's live moneyline.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { easternDate, fairPair, powerBeside, gameDateInText, leagueOf, looksLikeGame, rulesAreGameWinner, titleSides } from "./espn.ts";
import { easternWallToUtc } from "./tennis-elo.ts";

export const GAMES_URL = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv";
/** The page a person can open: the same file, shown by GitHub. */
export const PAGE_URL = "https://github.com/nflverse/nfldata/blob/master/data/games.csv";

export type NflTeam = { abbr: string; place: string; nick: string };

/** The 32 current teams under nflverse's abbreviations. Older abbreviations (STL, SD, OAK) appear only in past seasons. */
export const NFL_TEAMS: NflTeam[] = [
  ["ARI", "Arizona", "Cardinals"], ["ATL", "Atlanta", "Falcons"], ["BAL", "Baltimore", "Ravens"], ["BUF", "Buffalo", "Bills"],
  ["CAR", "Carolina", "Panthers"], ["CHI", "Chicago", "Bears"], ["CIN", "Cincinnati", "Bengals"], ["CLE", "Cleveland", "Browns"],
  ["DAL", "Dallas", "Cowboys"], ["DEN", "Denver", "Broncos"], ["DET", "Detroit", "Lions"], ["GB", "Green Bay", "Packers"],
  ["HOU", "Houston", "Texans"], ["IND", "Indianapolis", "Colts"], ["JAX", "Jacksonville", "Jaguars"], ["KC", "Kansas City", "Chiefs"],
  ["LA", "Los Angeles", "Rams"], ["LAC", "Los Angeles", "Chargers"], ["LV", "Las Vegas", "Raiders"], ["MIA", "Miami", "Dolphins"],
  ["MIN", "Minnesota", "Vikings"], ["NE", "New England", "Patriots"], ["NO", "New Orleans", "Saints"], ["NYG", "New York", "Giants"],
  ["NYJ", "New York", "Jets"], ["PHI", "Philadelphia", "Eagles"], ["PIT", "Pittsburgh", "Steelers"], ["SEA", "Seattle", "Seahawks"],
  ["SF", "San Francisco", "49ers"], ["TB", "Tampa Bay", "Buccaneers"], ["TEN", "Tennessee", "Titans"], ["WAS", "Washington", "Commanders"],
].map(([abbr, place, nick]) => ({ abbr, place, nick }));

export type NflGame = {
  id: string;
  season: number;
  type: string;
  /** The US Eastern day of the game, YYYY-MM-DD. */
  day: string;
  /** Kickoff as epoch ms, or NaN when the file gives no time. */
  kickoff: number;
  away: string;
  home: string;
  /** Home score minus away score once played, else null. */
  result: number | null;
  /** Points the home team is favoured by (negative: the away team is favoured), else null. */
  spread: number | null;
  total: number | null;
  awayMl: number | null;
  homeMl: number | null;
};

/** Splits one CSV line; the games file quotes no fields with commas in them, but quoted fields are handled anyway. */
function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** The games in the nflverse games.csv text; rows without teams, a day or a season are skipped. */
export function parseGames(text: string): NflGame[] {
  if (typeof text !== "string") return [];
  const lines = text.split(/\r?\n/);
  const head = splitCsv(lines[0] ?? "").map((s) => s.trim());
  const col = (name: string) => head.indexOf(name);
  const need = ["game_id", "season", "game_type", "gameday", "away_team", "home_team", "result", "spread_line"];
  if (need.some((n) => col(n) < 0)) return [];
  const idx = Object.fromEntries(["game_id", "season", "game_type", "gameday", "gametime", "away_team", "home_team", "result", "spread_line", "total_line", "away_moneyline", "home_moneyline"].map((n) => [n, col(n)]));
  const num = (v: string | undefined) => (v == null || v.trim() === "" || v === "NA" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
  const out: NflGame[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const r = splitCsv(lines[i]);
    const at = (n: string) => (idx[n] >= 0 ? r[idx[n]] : undefined);
    const day = at("gameday") ?? "";
    const season = Number(at("season"));
    const away = at("away_team") ?? "";
    const home = at("home_team") ?? "";
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(season) || !away || !home) continue;
    const tm = (at("gametime") ?? "").match(/^(\d{1,2}):(\d\d)$/);
    out.push({
      id: at("game_id") ?? "",
      season,
      type: at("game_type") ?? "",
      day,
      kickoff: tm ? easternWallToUtc(day, Number(tm[1]), Number(tm[2])) : NaN,
      away,
      home,
      result: num(at("result")),
      spread: num(at("spread_line")),
      total: num(at("total_line")),
      awayMl: num(at("away_moneyline")),
      homeMl: num(at("home_moneyline")),
    });
  }
  return out;
}

const norm = (s: string) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’'.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** The ways a question can name a team: "Detroit Lions", "Lions", "Detroit", "DET", and Kalshi's "New York G". */
export function nflTeamForms(t: NflTeam): string[] {
  // nflverse's "LA" is the Rams, but "LA" in a title could as well be the Chargers, so it is not taken as a name.
  return [`${t.place} ${t.nick}`, t.nick, t.place, t.abbr === "LA" ? "" : t.abbr, `${t.place} ${t.nick.slice(0, 1)}`].map(norm).filter(Boolean);
}

/** The one team a name stands for, or null when none or more than one ("New York", "Los Angeles"). */
export function nflTeamByName(name: string, teams: NflTeam[] = NFL_TEAMS): NflTeam | null {
  const n = norm(name);
  if (!n) return null;
  const hits = teams.filter((t) => nflTeamForms(t).includes(n));
  return hits.length === 1 ? hits[0] : null;
}

const OTHER_LEAGUES = /\b(college|NCAA|CFB|NCAAF|CFL|UFL|XFL|USFL|arena football|flag football|fantasy|preseason|pro bowl)\b/i;

/**
 * The one upcoming game in the file a question is about, or null. Strict: the NFL must be named, the title must be a
 * plain game (no spread, total, half or prop), the rules must settle on the full-game winner, both sides must name
 * exactly one team each, and the day must be the one the question states (or, with none, kickoff within twelve hours
 * of the close). A game already started or played is refused: a live price already knows the score.
 */
export function findNflGame(q: OutsideQuestion, games: NflGame[], now: number): NflGame | null {
  const title = q.title ?? "";
  if (leagueOf(q)?.key !== "nfl" || OTHER_LEAGUES.test(`${title}\n${q.rules ?? ""}`)) return null;
  if (!looksLikeGame(title) || !rulesAreGameWinner(q.rules ?? "")) return null;
  const sides = titleSides(title);
  if (!sides) return null;
  const a = nflTeamByName(sides[0]);
  const b = nflTeamByName(sides[1]);
  if (!a || !b || a.abbr === b.abbr) return null;
  const ref = q.closesAt ? easternDate(q.closesAt) : easternDate(now);
  const stated = gameDateInText(q.rules ?? "", ref) ?? gameDateInText(title, ref);
  const close = q.closesAt ? Date.parse(q.closesAt) : NaN;
  const hits = games.filter((g) => {
    const pair = (g.home === a.abbr && g.away === b.abbr) || (g.home === b.abbr && g.away === a.abbr);
    if (!pair) return false;
    if (stated) return g.day === stated;
    return Number.isFinite(close) && Number.isFinite(g.kickoff) && Math.abs(g.kickoff - close) <= 12 * 3600_000;
  });
  if (hits.length !== 1) return null;
  const g = hits[0];
  if (g.result != null || !(Number.isFinite(g.kickoff) && g.kickoff > now)) return null;
  return g;
}

export type BaseRate = { lo: number; hi: number; games: number; won: number; tied: number; from: number; to: number };

/**
 * How often the favourite won among finished games (regular season and playoffs) whose spread was within `width` of
 * `points`. A tie counts as half a win, the way Polymarket settles a tied game (50-50). The band starts at the exact
 * spread and widens by half a point at a time, up to three points, until it holds at least `min` games; null when it
 * never does or the spread is zero (no favourite).
 */
export function favouriteRate(games: NflGame[], points: number, min = 40): BaseRate | null {
  const s = Math.abs(points);
  if (!(s > 0)) return null;
  const done = games.filter((g) => g.result != null && g.spread != null && g.spread !== 0);
  for (let width = 0; width <= 3; width += 0.5) {
    const lo = Math.max(0.5, s - width);
    const hi = s + width;
    let n = 0;
    let won = 0;
    let tied = 0;
    let from = Infinity;
    let to = -Infinity;
    for (const g of done) {
      const fav = Math.abs(g.spread as number);
      if (fav < lo - 1e-9 || fav > hi + 1e-9) continue;
      n++;
      const homeFav = (g.spread as number) > 0;
      const margin = homeFav ? (g.result as number) : -(g.result as number);
      if (margin > 0) won++;
      else if (margin === 0) tied++;
      from = Math.min(from, g.season);
      to = Math.max(to, g.season);
    }
    if (n >= min) return { lo, hi, games: n, won, tied, from, to };
  }
  return null;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const fmtPts = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
const ml = (x: number) => (x > 0 ? `+${x}` : String(x));
const venueName = (v: string) => (/kalshi/i.test(v) ? "Kalshi" : /polymarket/i.test(v) ? "Polymarket" : v || "the exchange");
const teamOf = (abbr: string) => NFL_TEAMS.find((t) => t.abbr === abbr) ?? null;
const fullName = (abbr: string) => {
  const t = teamOf(abbr);
  return t ? `${t.place} ${t.nick}` : abbr;
};

/** The read for a matched game. Pure. Null when the file has no line for the game yet. */
export function buildNflRead(q: OutsideQuestion, g: NflGame, games: NflGame[], now: number): OutsideRead | null {
  if (g.spread == null) return null;
  const home = fullName(g.home);
  const away = fullName(g.away);
  const matchup = `${away} at ${home}`;
  const venue = venueName(q.venue);
  const fair = g.homeMl != null && g.awayMl != null ? fairPair(g.homeMl, g.awayMl) : null;
  // Said for the favourite (the home team in a pick'em), so the two lines read the same way round.
  const homeSide = !(g.spread < 0);
  const mlLine = fair ? ` The moneylines on file (${away} ${ml(g.awayMl as number)}, ${home} ${ml(g.homeMl as number)}) work out to ${homeSide ? home : away} ${pct(homeSide ? fair[0] : fair[1])} once the bookmaker's cut is taken out.${homeSide ? powerBeside(g.homeMl, g.awayMl, home, 0, pct) : powerBeside(g.homeMl, g.awayMl, away, 1, pct)}` : "";
  const totalLine = g.total != null ? ` The total on file is ${fmtPts(g.total)} points.` : "";
  const limits = " nflverse updates the line through the week, so the figure on file can lag the live line; it is a bookmakers' figure, not this site's.";
  if (g.spread === 0) {
    return {
      id: "nflverse-line",
      source: "nflverse (NFL betting lines and results)",
      url: PAGE_URL,
      label: `Betting line on file for ${matchup}`,
      value: "a pick'em: neither team favoured",
      detail: `The point spread is the number of points bookmakers expect the favourite to win by; here it is zero.${mlLine}${totalLine}${limits}`,
      asOf: new Date(now).toISOString(),
    };
  }
  const favHome = g.spread > 0;
  const fav = favHome ? home : away;
  const dog = favHome ? away : home;
  const s = Math.abs(g.spread);
  const rate = favouriteRate(games, s);
  const band = rate ? (rate.lo === rate.hi ? `by ${fmtPts(rate.lo)} points` : `by ${fmtPts(rate.lo)} to ${fmtPts(rate.hi)} points`) : "";
  const share = rate ? (rate.won + rate.tied / 2) / rate.games : null;
  const priced = (q.outcomes ?? [])
    .map((o) => ({ o, t: nflTeamByName(o.label ?? "", [teamOf(g.home), teamOf(g.away)].filter((t): t is NflTeam => !!t)) }))
    .filter((x) => x.t && typeof x.o.price === "number" && Number.isFinite(x.o.price))
    .map(({ o, t }) => {
      const isFav = (t as NflTeam).abbr === (favHome ? g.home : g.away);
      return ` ${venue} prices ${o.label} at ${Math.round((o.price as number) * 1000) / 10}¢${share != null ? `; the base rate for ${isFav ? "the favourite" : "the underdog"} is ${pct(isFav ? share : 1 - share)}` : ""}.`;
    })
    .join("");
  return {
    id: "nflverse-line",
    source: "nflverse (NFL betting lines and results)",
    url: PAGE_URL,
    label: `Betting line on file for ${matchup}, and how often favourites like this have won`,
    value: rate && share != null
      ? `${fav} favoured by ${fmtPts(s)} points; teams favoured ${band} won ${pct(share)} of ${rate.games} games (${rate.from}–${rate.to})`
      : `${fav} favoured by ${fmtPts(s)} points over ${dog}`,
    detail:
      `The point spread is the number of points bookmakers expect the favourite to win by.` +
      (rate && share != null
        ? ` In nflverse's own file, teams favoured ${band} won ${rate.won} and tied ${rate.tied} of ${rate.games} finished games since ${rate.from} (a tie counted as half, as Polymarket settles one). That is a base rate across many different teams and seasons, not a forecast for this game: it knows nothing about injuries, weather or these two teams.`
        : " The file holds too few finished games with a spread like this to give a base rate.") +
      `${priced}${mlLine}${totalLine}${limits}`,
    asOf: new Date(now).toISOString(),
  };
}

let kept: { at: number; games: NflGame[] } | null = null;
/** Set when GitHub refuses (403, 429): the file is then left alone for twelve hours, never retried sooner. */
let refusedUntil = 0;

/** The whole file, parsed, kept for six hours. Never throws; an empty list when the file cannot be read. */
export async function loadGames(now: number): Promise<NflGame[]> {
  if (kept && now - kept.at < 6 * 3600_000) return kept.games;
  if (now < refusedUntil) return [];
  try {
    const res = await politeFetch(GAMES_URL, { headers: { "User-Agent": "PulseDesk/1.0", Accept: "text/csv,text/plain" }, signal: AbortSignal.timeout(8000) });
    if (res.status === 403 || res.status === 429) refusedUntil = now + 12 * 3600_000;
    if (res.status !== 200) return [];
    const games = parseGames(await res.text());
    if (games.length > 1000) kept = { at: now, games };
    return games;
  } catch {
    return [];
  }
}

export const nflLinesReader: OutsideReader = async (question, now) => {
  try {
    if (!/sport|football|nfl/i.test(question.category ?? "")) return [];
    if (leagueOf(question)?.key !== "nfl" || !looksLikeGame(question.title ?? "") || !titleSides(question.title ?? "") || !rulesAreGameWinner(question.rules ?? "")) return [];
    const games = await loadGames(now);
    const game = findNflGame(question, games, now);
    if (!game) return [];
    // An outcome must name one of the two teams (a yes/no prop filed under the game's title is not this).
    const pair = [teamOf(game.home), teamOf(game.away)].filter((t): t is NflTeam => !!t);
    if (!(question.outcomes ?? []).some((o) => nflTeamByName(o.label ?? "", pair))) return [];
    const read = buildNflRead(question, game, games, now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default nflLinesReader;
