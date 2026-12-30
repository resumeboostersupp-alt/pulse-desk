// algo28 (register 2026-12-30-algo28-starts-still-not-known, rules 2 and 3): the starts of every game in a list the site has
// read anyway. Until this round only the start of the one question a list was read for was kept, and the rest thrown away.
//
// A listed game gives a start only where each of its two teams is exactly one team on the exchange's own bets of that league,
// the two meet once in the list on that New York day, and the ticker's team letters split in one way only. Anything else gives
// nothing. No start is worked out: a time at exactly midnight in New York, or one marked as not set, is no start. Pure.
import { gameKeys, tickerDate, type StartFact } from "../game-start.ts";
import { leagueTeam, NBA_TEAMS, normName, pageTeam } from "../outside/basketball-model.ts";
import { schoolOf } from "../outside/college-hoops.ts";
import { fdForms, FD_ALIASES, normTeam, sameTeam } from "../outside/soccer-odds.ts";
import { schoolsNamed } from "../bp15/names.ts";
import { easternDay } from "../sports-slate.ts";

/** How a list writes its teams: whole NBA names, a school alone, a school with its nickname, a Football-Data short name, a club in full. */
export type Names = "nba" | "school" | "school and nickname" | "football-data" | "club";
export type ListGame = { start: string | null; a: string; b: string; notSet?: boolean };
export type GameList = { source: string; league: string; names: Names; /** When the list was read. */ at: string; games: readonly ListGame[] };

/** The Odds API's sport, as Kalshi names the league. Leagues whose tickers carry the time, or whose schedule is kept, are left out. */
export const ODDS_LEAGUES: Record<string, { league: string; names: Names }> = {
  basketball_nba: { league: "NBA", names: "nba" },
  basketball_ncaab: { league: "NCAAMB", names: "school and nickname" },
  americanfootball_ncaaf: { league: "NCAAF", names: "school and nickname" },
  soccer_epl: { league: "EPL", names: "club" },
  soccer_spain_la_liga: { league: "LALIGA", names: "club" },
  soccer_germany_bundesliga: { league: "BUNDESLIGA", names: "club" },
  soccer_italy_serie_a: { league: "SERIEA", names: "club" },
  soccer_france_ligue_one: { league: "LIGUE1", names: "club" },
  soccer_uefa_champs_league: { league: "UCL", names: "club" },
  soccer_usa_mls: { league: "MLS", names: "club" },
};
/** Football-Data's division, as Kalshi names the league. Only leagues seen in stored ids. */
export const FD_LEAGUES: Record<string, string> = {
  E0: "EPL", E1: "EFLCHAMPIONSHIP", E2: "EFLL1", E3: "EFLL2", EC: "ENGNL", SC0: "SCOTTISHPREM", D1: "BUNDESLIGA", D2: "BUNDESLIGA2", I1: "SERIEA", I2: "SERIEB",
  SP1: "LALIGA", SP2: "LALIGA2", F1: "LIGUE1", F2: "LIGUE2", N1: "EREDIVISIE", B1: "BELGIANPL", P1: "LIGAPORTUGAL", T1: "SUPERLIG", G1: "SLGREECE",
};

export type SideRow = { id: string; outcome: string };
/** A league's team codes, each with the one name the exchange gives it. */
export type Codes = Map<string, string>;
const DRAW = /^\s*(?:draw|tie)\b/i;

/** The codes on stored sides ("KXNCAAMBGAME-26DEC30RIDCONN-CONN" is "Connecticut"). A code that stood for two names is left out. */
export function codesOf(rows: readonly SideRow[]): Map<string, Codes> {
  const seen = new Map<string, Map<string, Map<string, string>>>();
  for (const r of rows) {
    const [series, , code] = r.id.split("-");
    const k = /GAME$/.test(series ?? "") ? gameKeys("kalshi", r.id) : null;
    const name = (r.outcome ?? "").trim();
    if (!k || !code || !name || DRAW.test(name) || code === "TIE") continue;
    const cut = k.untimed.indexOf("|");
    const teams = k.untimed.slice(cut + 8);
    if (teams.length <= code.length || !(teams.startsWith(code) || teams.endsWith(code))) continue;
    const league = k.untimed.slice(0, cut);
    const codes = seen.get(league) ?? seen.set(league, new Map()).get(league)!;
    const names = codes.get(code) ?? codes.set(code, new Map()).get(code)!;
    names.set(normName(name), name);
  }
  return new Map([...seen].map(([league, codes]) => [league, new Map([...codes].flatMap(([code, names]) => (names.size === 1 ? [[code, [...names.values()][0]] as [string, string]] : [])))]));
}

/** Every way a club may be written, from a list that writes it in full. */
const clubForms = (name: string): string[] => {
  const n = normTeam(name);
  const all = Object.entries(FD_ALIASES).find(([k, v]) => [k, ...v].some((x) => normTeam(x) === n));
  return [...new Set([n, ...(all ? [all[0], ...all[1]].map(normTeam) : [])])].filter(Boolean);
};

/** For each team of a list, the one name on the exchange that is that team. A name two teams answer to is nobody's. */
export function namesFor(kind: Names, teams: readonly string[], labels: readonly string[]): Map<string, string> {
  const list = [...new Set(teams)];
  const nba = kind === "nba" ? new Map(labels.map((l) => [l, leagueTeam(l, NBA_TEAMS)?.abbr ?? null])) : null;
  const school = kind === "school" ? schoolsNamed(labels, list) : null;
  const kept = new Map<string, string[]>();
  const forms = (n: string) => kept.get(n) ?? kept.set(n, (kind === "football-data" ? fdForms : clubForms)(n)).get(n)!;
  const oneOf = (hits: string[]) => (hits.length === 1 ? hits[0] : null);
  const find = (team: string): string | null => {
    if (nba) {
      const abbr = pageTeam(team, NBA_TEAMS)?.abbr;
      return abbr ? oneOf(labels.filter((l) => nba.get(l) === abbr)) : null;
    }
    if (school) return oneOf(labels.filter((l) => school.get(l) === team));
    if (kind === "school and nickname") return schoolOf(team, [...labels]);
    return oneOf(labels.filter((l) => sameTeam(l, team, list, forms)));
  };
  const got = list.map((t) => [t, find(t)] as const).filter((x): x is readonly [string, string] => x[1] != null);
  const times = new Map<string, number>();
  for (const [, l] of got) times.set(l, (times.get(l) ?? 0) + 1);
  return new Map(got.filter(([, l]) => times.get(l) === 1));
}

const NY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** A listed start that is a start: readable, not marked as not set, and not New York's midnight, which lists use for "no time yet". */
export function realStart(g: ListGame): number | null {
  const t = g.start && !g.notSet ? Date.parse(g.start) : NaN;
  return Number.isFinite(t) && NY.format(t) !== "00:00" ? t : null;
}

/** The starts one list gives, under the keys the exchange's tickers would have. */
export function listFacts(list: GameList, all: ReadonlyMap<string, Codes>): StartFact[] {
  const codes = all.get(list.league);
  if (!codes?.size) return [];
  const name = namesFor(list.names, list.games.flatMap((g) => [g.a, g.b]), [...new Set(codes.values())]);
  const codesBy = new Map<string, string[]>();
  for (const [code, label] of codes) codesBy.set(label, [...(codesBy.get(label) ?? []), code]);
  const splits = (teams: string) => {
    let n = 0;
    for (let i = 1; i < teams.length; i += 1) if (codes.has(teams.slice(0, i)) && codes.has(teams.slice(i))) n += 1;
    return n;
  };
  const games = new Map<string, { at: number; keys: string[] } | null>();
  for (const g of list.games) {
    const a = name.get(g.a), b = name.get(g.b);
    const t = g.start ? Date.parse(g.start) : NaN;
    if (!a || !b || a === b || !Number.isFinite(t)) continue;
    const date = tickerDate(easternDay(t));
    // The same two teams twice on one day: which one a ticker means is not known, whether or not either has a time.
    const pair = `${date}~${[a, b].sort().join("~")}`;
    if (games.has(pair)) {
      games.set(pair, null);
      continue;
    }
    const at = realStart(g);
    const keys = (codesBy.get(a) ?? []).flatMap((x) => (codesBy.get(b) ?? []).flatMap((y) => [x + y, y + x])).filter((teams) => splits(teams) === 1);
    games.set(pair, { at: at ?? NaN, keys: keys.map((teams) => `${list.league}|${date}${teams}`) });
  }
  return [...games.values()].flatMap((g) => (g && Number.isFinite(g.at) ? g.keys.map((game) => ({ game, source: list.source, startsAt: new Date(g.at).toISOString(), saidOf: game, first: list.at, last: list.at })) : []));
}
