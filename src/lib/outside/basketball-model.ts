// DRatings (dratings.com, no key; robots.txt allows it): an independent sports-rating site that publishes its own
// model's win chance for every upcoming NBA game, with the best moneylines it found at sportsbooks. One page per US
// Eastern day; at most two requests per question (the first upcoming day, then the asked day if it is another).
//
// ESPN's reader (espn.ts) already shows ESPN's Basketball Power Index; this is a second, independent model. It is a
// rating model, not a market, so no chance is set: the figures are context.
//
// The page parser and the team-game matching here are shared with baseball-model.ts (MLB) and mma.ts (UFC), which
// read DRatings' pages for those sports in the same format.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { easternDate, fairPair, powerBeside, gameDateInText, leagueOf, looksLikeGame, rulesAreGameWinner, titleSides } from "./espn.ts";

export const DRATINGS = "https://www.dratings.com";

/** One upcoming game or fight on a DRatings predictions page, its two sides in the page's order. */
export type DrGame = {
  /** Start as an ISO time (the page's own datetime attribute, UTC). */
  start: string;
  /** The game's page on DRatings, a path such as /predictor/nba-basketball-predictions/<id>. */
  path: string;
  a: string;
  b: string;
  /** DRatings' model chance for each side (0 to 1). */
  pA: number;
  pB: number;
  /** The first moneylines shown for each side (DRatings' "vegas" book when it has one, else its "offshore" one). */
  mlA: string | null;
  mlB: string | null;
  /** DRatings' projected score for each side, when the page shows one. */
  scoreA: number | null;
  scoreB: number | null;
};

export type DrPage = {
  /** The US Eastern day the page's upcoming table is for, YYYY-MM-DD, or null when the page names none. */
  day: string | null;
  games: DrGame[];
  /** The other days the page links to, e.g. { day: "2026-12-12", path: "/predictor/ufc-mma-predictions/upcoming/8" }. */
  links: Array<{ day: string; path: string }>;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "December 5, 2026" or "Dec 12, 2026" as YYYY-MM-DD; null otherwise. */
export function monthDayYear(s: string): string | null {
  const m = (s ?? "").match(/\b([A-Z][a-z]{2,8})\.?\s+(\d{1,2}),\s*(20\d\d)\b/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
  const day = Number(m[2]);
  if (month < 1 || day < 1 || day > 31) return null;
  return `${m[3]}-${pad(month)}-${pad(day)}`;
}

/** Tags out, entities decoded, spaces squeezed. */
export function textOf(html: string): string {
  return (html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&frac12;|½/g, ".5")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A DRatings predictions page (any sport): the day its "Upcoming Games/Fights for ..." table is for, the games in
 * that table only (not those in progress or finished), and its links to other days. A row is kept only when it has a
 * start time, two names and two chances that add up to 100% (within one point).
 */
export function parseDRatings(html: string): DrPage {
  const empty: DrPage = { day: null, games: [], links: [] };
  if (typeof html !== "string" || !html) return empty;
  const head = html.match(/<h2[^>]*>\s*Upcoming (?:Games|Fights|Matches) for ([^<]+)<\/h2>/i);
  const links: DrPage["links"] = [];
  for (const m of html.matchAll(/href="(\/predictor\/[a-z-]+\/upcoming\/\d+)(?:#[^"]*)?"[^>]*>\s*<span class="button-content">\s*(?:Games|Fights|Matches) for ([^<]+)<\/span>/gi)) {
    const day = monthDayYear(m[2]);
    if (day) links.push({ day, path: m[1] });
  }
  if (!head) return { ...empty, links };
  const day = monthDayYear(head[1]);
  const start = (head.index ?? 0) + head[0].length;
  const rest = html.slice(start);
  // The upcoming table ends where the next section heading begins.
  const end = rest.search(/<h2[^>]*>/i);
  const section = end >= 0 ? rest.slice(0, end) : rest;
  const body = section.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)?.[1] ?? "";
  const games: DrGame[] = [];
  for (const row of body.split(/<tr[\s>]/i).slice(1)) {
    try {
      const cells = row.split(/<td[\s>]/i).slice(1);
      if (cells.length < 3) continue;
      const when = cells[0].match(/datetime="([^"]+)"/)?.[1] ?? "";
      const path = cells[0].match(/href="(\/predictor\/[^"#]+)"/)?.[1] ?? "";
      if (!Number.isFinite(Date.parse(when)) || !path) continue;
      const names = [...cells[1].matchAll(/<span class="table-cell--mw[^"]*">([\s\S]*?)(?:<span class="t--nowrap|<\/span>)/g)].map((m) => textOf(m[1]));
      if (names.length !== 2 || !names[0] || !names[1]) continue;
      const pcts = [...cells[2].matchAll(/([\d.]+)%/g)].map((m) => Number(m[1]) / 100);
      if (pcts.length !== 2 || pcts.some((p) => !(p >= 0 && p <= 1)) || Math.abs(pcts[0] + pcts[1] - 1) > 0.01) continue;
      const book = (cls: string) => {
        const m = (cells[3] ?? "").match(new RegExp(`<div class="${cls}">([^<]*)<br\\s*/?>([^<]*)</div>`));
        const a = m?.[1]?.trim() ?? "";
        const b = m?.[2]?.trim() ?? "";
        return /^[+-]\d{3,}$|^EVEN$/i.test(a) && /^[+-]\d{3,}$|^EVEN$/i.test(b) ? [a, b] : null;
      };
      const ml = book("vegas-sportsbook") ?? book("offshore-sportsbook");
      // The projected score sits in the second "table-division" cell, as two numbers split by a line break.
      const divisions = row.split(/<td class="table-division">/i).slice(1);
      const sc = (divisions[1] ?? "").match(/^\s*([\d.]+)\s*<br\s*\/?>\s*([\d.]+)\s*<\/td>/);
      games.push({
        start: new Date(Date.parse(when)).toISOString(),
        path,
        a: names[0],
        b: names[1],
        pA: pcts[0],
        pB: pcts[1],
        mlA: ml?.[0] ?? null,
        mlB: ml?.[1] ?? null,
        scoreA: sc ? Number(sc[1]) : null,
        scoreB: sc ? Number(sc[2]) : null,
      });
    } catch { /* skip a malformed row */ }
  }
  return { day, games, links };
}

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "text/html" };
const pages = new Map<string, { at: number; page: DrPage | null }>();

/** Set when DRatings refuses (403, 429): the site is then left alone for twelve hours, never retried sooner. */
let refusedUntil = 0;

/** algo28: one sport's pages this process holds. Asks nothing. */
export const heldPages = (slug: string): Array<{ at: number; page: DrPage }> => [...pages].flatMap(([path, k]) => (path.startsWith(`/predictor/${slug}/`) && k.page ? [{ at: k.at, page: k.page }] : []));

async function getPage(path: string, now: number): Promise<DrPage | null> {
  const kept = pages.get(path);
  if (kept && now - kept.at < 30 * 60_000) return kept.page;
  if (now < refusedUntil) return null;
  let page: DrPage | null = null;
  try {
    const res = await politeFetch(`${DRATINGS}${path}`, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
    if (res.status === 403 || res.status === 429) refusedUntil = now + 12 * 3600_000;
    if (res.status === 200) page = parseDRatings(await res.text());
  } catch {
    page = null;
  }
  if (pages.size > 60) pages.clear();
  pages.set(path, { at: now, page });
  return page;
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400_000);

/**
 * The DRatings page for one sport (its slug, e.g. "nba-basketball-predictions") and one US Eastern day, or null.
 * The first page shows the next day with games; another day is the link the page gives for it or, failing that,
 * /upcoming/<N>, where N counts days from the first page's day (seen 2026-12-01: UFC Dec 5 first, Dec 12 at /upcoming/8).
 * The page fetched must say it is for the day asked. At most two requests. Never throws.
 */
export async function loadDRatingsDay(slug: string, day: string, now: number): Promise<{ page: DrPage; url: string } | null> {
  try {
    const base = `/predictor/${slug}/`;
    const first = await getPage(base, now);
    if (!first) return null;
    if (first.day === day) return { page: first, url: `${DRATINGS}${base}` };
    if (!first.day) return null;
    const gap = daysBetween(first.day, day);
    if (gap < 1 || gap > 45) return null;
    const path = first.links.find((l) => l.day === day)?.path ?? `${base}upcoming/${gap + 1}`;
    const other = await getPage(path, now);
    return other && other.day === day ? { page: other, url: `${DRATINGS}${path}` } : null;
  } catch {
    return null;
  }
}

// ---- Team sports: matching a question's two sides to one game on the page ----

export type LeagueTeam = { abbr: string; place: string; nick: string; /** Other full names a page may use, e.g. "LA Clippers". */ aka?: string[] };

const norm = (s: string) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’'.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export const normName = norm;

/** The ways a question or a page can name a team: full name, nickname, city, abbreviation, Kalshi's "Los Angeles L", and any other full names. */
export function teamForms(t: LeagueTeam): string[] {
  return [`${t.place} ${t.nick}`, t.nick, t.place, t.abbr, `${t.place} ${t.nick.slice(0, 1)}`, ...(t.aka ?? [])].map(norm);
}

/** The one team of a league a name stands for, or null when none or more than one ("Los Angeles", "New York"). */
export function leagueTeam(name: string, teams: LeagueTeam[]): LeagueTeam | null {
  const n = norm(name);
  if (!n) return null;
  const hits = teams.filter((t) => teamForms(t).includes(n));
  return hits.length === 1 ? hits[0] : null;
}

/** The team a page's full name is, matched on the full name (or an "aka") only, never a city or nickname alone. */
export function pageTeam(name: string, teams: LeagueTeam[]): LeagueTeam | null {
  const n = norm(name);
  const hits = teams.filter((t) => [`${t.place} ${t.nick}`, ...(t.aka ?? [])].map(norm).includes(n));
  return hits.length === 1 ? hits[0] : null;
}

export type TeamMatch = { game: DrGame; teamA: LeagueTeam; teamB: LeagueTeam };

/**
 * The one game on a page whose two teams are the two sides of the title, or null. Both of the title's sides must
 * name exactly one team, and that pair must meet exactly once on the page. With no date in the question, the game
 * must also start within twelve hours of its close. A game already begun is refused.
 */
export function findTeamGame(q: OutsideQuestion, page: DrPage, teams: LeagueTeam[], now: number, stated: boolean): TeamMatch | null {
  const sides = titleSides(q.title ?? "");
  if (!sides) return null;
  const x = leagueTeam(sides[0], teams);
  const y = leagueTeam(sides[1], teams);
  if (!x || !y || x.abbr === y.abbr) return null;
  const close = q.closesAt ? Date.parse(q.closesAt) : NaN;
  const hits: TeamMatch[] = [];
  for (const g of page.games) {
    const ta = pageTeam(g.a, teams);
    const tb = pageTeam(g.b, teams);
    if (!ta || !tb) continue;
    const pair = (ta.abbr === x.abbr && tb.abbr === y.abbr) || (ta.abbr === y.abbr && tb.abbr === x.abbr);
    if (!pair) continue;
    if (!stated && !(Number.isFinite(close) && Math.abs(Date.parse(g.start) - close) <= 12 * 3600_000)) continue;
    hits.push({ game: g, teamA: ta, teamB: tb });
  }
  if (hits.length !== 1) return null;
  return Date.parse(hits[0].game.start) > now ? hits[0] : null;
}

const pct = (x: number) => `${(x * 100).toFixed(1).replace(/\.0$/, "")}%`;
const venueName = (v: string) => (/kalshi/i.test(v) ? "Kalshi" : /polymarket/i.test(v) ? "Polymarket" : v || "the exchange");

/**
 * The read for a matched team game. Pure. Null when no outcome of the question names one of the two teams (an
 * over/under or a yes/no on something else is not this). Context only: no chance is set.
 */
export function buildTeamModelRead(args: { q: OutsideQuestion; m: TeamMatch; teams: LeagueTeam[]; id: string; source: string; league: string; now: number }): OutsideRead | null {
  const { q, m, id, source, league, now } = args;
  const full = (t: LeagueTeam) => `${t.place} ${t.nick}`;
  const g = m.game;
  const sides = (q.outcomes ?? [])
    .map((o) => ({ o, t: leagueTeam(o.label ?? "", [m.teamA, m.teamB]) }))
    .filter((x): x is { o: { label: string; price: number | null }; t: LeagueTeam } => !!x.t);
  if (!sides.length) return null;
  const venue = venueName(q.venue);
  const gaps = sides
    .filter((s) => typeof s.o.price === "number" && Number.isFinite(s.o.price))
    .map((s) => {
      const model = s.t.abbr === m.teamA.abbr ? g.pA : g.pB;
      const diff = Math.round(((s.o.price as number) - model) * 1000) / 10;
      return ` ${venue} prices ${s.o.label} at ${Math.round((s.o.price as number) * 1000) / 10}¢, ${Math.abs(diff) < 0.5 ? "about the same as" : `${Math.abs(diff)} points ${diff > 0 ? "above" : "below"}`} DRatings' ${pct(model)}.`;
    })
    .join("");
  const fair = g.mlA && g.mlB ? fairPair(g.mlA, g.mlB) : null;
  const book = fair ? ` The sportsbook moneylines DRatings shows (${full(m.teamA)} ${g.mlA}, ${full(m.teamB)} ${g.mlB}) work out to ${full(m.teamA)} ${pct(fair[0])} with the bookmaker's cut taken out.${powerBeside(g.mlA, g.mlB, full(m.teamA), 0, pct)}` : "";
  const score = g.scoreA != null && g.scoreB != null ? ` Its projected score: ${full(m.teamA)} ${g.scoreA}, ${full(m.teamB)} ${g.scoreB}.` : "";
  const rulesNote = rulesAreGameWinner(q.rules ?? "") ? "" : " This question's rules settle on something other than the plain winner (a margin, a total or part of the game), so the figure does not answer it directly.";
  return {
    id,
    source,
    url: `${DRATINGS}${g.path}`,
    label: `DRatings' ${league} model: chance each side wins ${full(m.teamA)} vs ${full(m.teamB)}`,
    value: `${full(m.teamA)} ${pct(g.pA)}, ${full(m.teamB)} ${pct(g.pB)}`,
    detail:
      `DRatings is an independent ratings site; its model rates teams from past results and projects each game.${score}${gaps}${book}` +
      ` It is a rating model, not a market, and may not know about late injury or rest news.${rulesNote}`,
    asOf: new Date(now).toISOString(),
  };
}

// ---- NBA ----

export const NBA_TEAMS: LeagueTeam[] = [
  ["ATL", "Atlanta", "Hawks"], ["BOS", "Boston", "Celtics"], ["BKN", "Brooklyn", "Nets"], ["CHA", "Charlotte", "Hornets"],
  ["CHI", "Chicago", "Bulls"], ["CLE", "Cleveland", "Cavaliers"], ["DAL", "Dallas", "Mavericks"], ["DEN", "Denver", "Nuggets"],
  ["DET", "Detroit", "Pistons"], ["GSW", "Golden State", "Warriors"], ["HOU", "Houston", "Rockets"], ["IND", "Indiana", "Pacers"],
  ["LAC", "Los Angeles", "Clippers"], ["LAL", "Los Angeles", "Lakers"], ["MEM", "Memphis", "Grizzlies"], ["MIA", "Miami", "Heat"],
  ["MIL", "Milwaukee", "Bucks"], ["MIN", "Minnesota", "Timberwolves"], ["NOP", "New Orleans", "Pelicans"], ["NYK", "New York", "Knicks"],
  ["OKC", "Oklahoma City", "Thunder"], ["ORL", "Orlando", "Magic"], ["PHI", "Philadelphia", "76ers"], ["PHX", "Phoenix", "Suns"],
  ["POR", "Portland", "Trail Blazers"], ["SAC", "Sacramento", "Kings"], ["SAS", "San Antonio", "Spurs"], ["TOR", "Toronto", "Raptors"],
  ["UTA", "Utah", "Jazz"], ["WAS", "Washington", "Wizards"],
].map(([abbr, place, nick]) => ({ abbr, place, nick, aka: abbr === "LAC" ? ["LA Clippers"] : abbr === "LAL" ? ["LA Lakers"] : abbr === "PHI" ? ["Sixers"] : undefined }));

const NOT_NBA = /\b(WNBA|NCAA|college|G League|summer league|euroleague|preseason|all-star|in-season tournament final|NBA cup final)\b/i;

/** The US Eastern day a team-game question is about: the date its rules (or title) state, else the day it closes. */
export function questionDay(q: OutsideQuestion, now: number): { day: string; stated: boolean } {
  const ref = q.closesAt ? easternDate(q.closesAt) : easternDate(now);
  const stated = gameDateInText(q.rules ?? "", ref) ?? gameDateInText(q.title ?? "", ref);
  return { day: stated ?? ref, stated: !!stated };
}

/** Whether a question is, on its words alone, about who wins one NBA game. */
export function isNbaGame(q: OutsideQuestion): boolean {
  const text = `${q.title ?? ""}\n${q.rules ?? ""}`;
  return /sport|basketball|nba/i.test(q.category ?? "") && leagueOf(q)?.key === "nba" && !NOT_NBA.test(text) && looksLikeGame(q.title ?? "") && !!titleSides(q.title ?? "") && rulesAreGameWinner(q.rules ?? "");
}

export const basketballModelReader: OutsideReader = async (question, now) => {
  try {
    if (!isNbaGame(question)) return [];
    const sides = titleSides(question.title ?? "") as [string, string];
    if (!leagueTeam(sides[0], NBA_TEAMS) || !leagueTeam(sides[1], NBA_TEAMS)) return [];
    const { day, stated } = questionDay(question, now);
    const got = await loadDRatingsDay("nba-basketball-predictions", day, now);
    if (!got) return [];
    const m = findTeamGame(question, got.page, NBA_TEAMS, now, stated);
    if (!m) return [];
    const read = buildTeamModelRead({ q: question, m, teams: NBA_TEAMS, id: "dratings-nba", source: "DRatings (NBA model)", league: "NBA", now });
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default basketballModelReader;
