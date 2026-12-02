// ESPN's public site and core APIs (no key, unofficial): for a question about who wins one upcoming game, ESPN's
// own model's win chance for each team and the sportsbook moneyline ESPN shows, turned into chances with the
// bookmaker's cut taken out. Both are for the same game the question is about, so a chance is set for the
// outcome that names a team.
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

export type League = {
  key: string;
  /** Path under site.api.espn.com/apis/site/v2/sports/. */
  site: string;
  /** Path under sports.core.api.espn.com/v2/sports/. */
  core: string;
  /** Path on www.espn.com for the game page. */
  web: string;
  /** ESPN's name for its model in this sport. */
  model: string;
};

export const LEAGUES: Record<string, League> = {
  nfl: { key: "nfl", site: "football/nfl", core: "football/leagues/nfl", web: "nfl", model: "Football Power Index" },
  cfb: { key: "cfb", site: "football/college-football", core: "football/leagues/college-football", web: "college-football", model: "Football Power Index" },
  nba: { key: "nba", site: "basketball/nba", core: "basketball/leagues/nba", web: "nba", model: "Basketball Power Index" },
  wnba: { key: "wnba", site: "basketball/wnba", core: "basketball/leagues/wnba", web: "wnba", model: "Basketball Power Index" },
  mlb: { key: "mlb", site: "baseball/mlb", core: "baseball/leagues/mlb", web: "mlb", model: "game model" },
  nhl: { key: "nhl", site: "hockey/nhl", core: "hockey/leagues/nhl", web: "nhl", model: "game model" },
};

/** The one league a sports question is about, from words in its title, rules and category; null when not exactly one. */
export function leagueOf(q: OutsideQuestion): League | null {
  const text = `${q.title ?? ""}\n${q.rules ?? ""}\n${q.category ?? ""}`;
  if (/college basketball|ncaa (men'?s |women'?s )?basketball|march madness/i.test(text)) return null;
  const found = new Set<string>();
  if (/\bWNBA\b|women'?s (pro(fessional)? )?basketball/i.test(text)) found.add("wnba");
  else if (/\bNBA\b|\bpro(fessional)? basketball\b/i.test(text)) found.add("nba");
  if (/college football|\bNCAAF\b|\bCFB\b|ncaa football|\bFBS\b/i.test(text)) found.add("cfb");
  else if (/\bNFL\b|\bpro(fessional)? football\b/i.test(text)) found.add("nfl");
  if (/\bMLB\b|\bbaseball\b/i.test(text)) found.add("mlb");
  if (/\bNHL\b|\bice hockey\b|\bpro(fessional)? hockey\b/i.test(text)) found.add("nhl");
  return found.size === 1 ? LEAGUES[[...found][0]] : null;
}

/** Titles about something other than who wins one game: spreads, totals, props, seasons, titles. */
// Polymarket names its part-game markets "1H Moneyline", "1Q Moneyline", "2H Moneyline" and "Race to 10" beside the
// full-game result, and a period result is not the game result, so those shorthands are refused here too.
const NOT_A_GAME_WINNER = /spread|\btotal\b|over\/under|\bo\/u\b|\bpoints\b|\bruns\b|\bgoals\b|margin|\bby \d|\bby more than\b|first half|1st half|2nd half|second half|\bhalf\b|\b[1-4][hqp]\b|\bf5\b|first (?:five|5)|quarter|period|inning|regulation|race to|puck ?line|run ?line|handicap|odd\/even|\bmvp\b|series|champion|super bowl|finals|playoff|conference|division|season|draft|award|trophy|rookie|of the year|\bcup\b|score first|touchdown|\btds?\b|yards|passing|rushing|receiving|sacks?\b|rebounds|assists|strikeouts|home run|\bhits\b|\bsaves\b|\bshots\b|overtime|\bot\b|extra innings|postpone|cancel|shutout|\bcover\b|first to|\blead\b|halftime|\btie\b|\bdraw\b|player|\bscores?\b/i;

/**
 * Rules that settle on something other than the full-game winner: a winning margin, a combined score, the score at
 * halftime or after one period, regulation time only, or who scores first. A title can leave these out (a spread
 * question titled only "Detroit at Atlanta"), so the rules are read too. No full-game result's rules in the
 * 2026-12-01 Polymarket sample (52 games) use any of these phrases.
 */
const RULES_NOT_GAME_WINNER = /\bwins? (?:the game )?by (?:more than |over |at least )?\d|\bby \d+(?:\.\d+)? or more points|\bby (?:more than|over) \d|winning by \d|combine[sd]? (?:to score|for)|points combined|combined (?:score|total|points)|at halftime|\bhalftime\b|after regulation|in regulation|regulation time|first (?:half|quarter|period|inning)|first to score|first team to score|\bmore than \d+(?:\.\d+)? (?:points|goals|runs)/i;

/** Whether a question's rules settle on the full-game winner, as far as can be told from their wording. */
export function rulesAreGameWinner(rules: string): boolean {
  return !RULES_NOT_GAME_WINNER.test(rules ?? "");
}

/** Whether a title has the shape of a single game: "A vs B", "A at B", "A @ B", "Will A beat B", or "... winner". */
export function looksLikeGame(title: string): boolean {
  if (NOT_A_GAME_WINNER.test(title)) return false;
  return /\bvs\.?\b|\bv\.?\s|\s@\s|\bat\b|\bbeat\b|\bdefeat\b|\bwinner\b|\bwin\b/i.test(title);
}

export type Team = { id: string; displayName: string; location: string; name: string; abbreviation: string; shortDisplayName: string };
export type Game = { id: string; date: string; state: string; link: string | null; home: Team; away: Team; ml: { home: string | null; away: string | null; homeOpen: string | null; awayOpen: string | null; provider: string | null } };

const norm = (s: string) => ` ${(s ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9&]+/g, " ").trim()} `;

/** True when the text names the team in full: "Detroit Lions", or its city and nickname together. */
export function namesTeam(text: string, team: Team): boolean {
  const t = norm(text);
  const full = [team.displayName, `${team.location} ${team.name}`].map((s) => norm(s).trim()).filter((s) => s.split(" ").length >= 2);
  return full.some((s) => t.includes(` ${s} `));
}

/** The one team of a game an outcome label stands for, or null when it names neither or could be either. */
export function teamForLabel(label: string, game: Game): Team | null {
  const l = norm(label).trim();
  if (!l) return null;
  const hits = [game.home, game.away].filter((team) => {
    const forms = [team.displayName, `${team.location} ${team.name}`, team.location, team.name, team.abbreviation, team.shortDisplayName, `${team.location} ${team.name.slice(0, 1)}`]
      .map((s) => norm(s).trim()).filter(Boolean);
    return forms.includes(l) || (norm(label).includes(` ${norm(team.displayName).trim()} `));
  });
  return hits.length === 1 ? hits[0] : null;
}

function team(raw: unknown): Team | null {
  const t = (raw as { team?: Record<string, unknown> } | null)?.team;
  if (!t || typeof t.id !== "string" || typeof t.displayName !== "string") return null;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return { id: t.id, displayName: t.displayName, location: str(t.location), name: str(t.name), abbreviation: str(t.abbreviation), shortDisplayName: str(t.shortDisplayName) };
}

/** The games in a site-API scoreboard body. */
export function parseScoreboard(body: unknown): Game[] {
  const events = (body as { events?: unknown[] } | null)?.events;
  if (!Array.isArray(events)) return [];
  const out: Game[] = [];
  for (const e of events as Array<Record<string, any>>) {
    try {
      const comp = e?.competitions?.[0];
      const sides = comp?.competitors;
      if (!Array.isArray(sides)) continue;
      const home = team(sides.find((c: any) => c?.homeAway === "home"));
      const away = team(sides.find((c: any) => c?.homeAway === "away"));
      if (!home || !away || typeof e.id !== "string" || typeof e.date !== "string") continue;
      const odds = comp?.odds?.[0];
      const ml = odds?.moneyline;
      const s = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : null);
      const link = (Array.isArray(e.links) ? e.links : []).find((l: any) => typeof l?.href === "string" && /^https:\/\/www\.espn\.com\//.test(l.href))?.href ?? null;
      out.push({
        id: e.id, date: e.date, state: String(e?.status?.type?.state ?? ""), link, home, away,
        ml: { home: s(ml?.home?.close?.odds), away: s(ml?.away?.close?.odds), homeOpen: s(ml?.home?.open?.odds), awayOpen: s(ml?.away?.open?.odds), provider: s(odds?.provider?.name) },
      });
    } catch { /* skip a malformed event */ }
  }
  return out;
}

/** The single game whose two teams the text names in full; null when none or more than one. */
export function findGame(games: Game[], text: string): Game | null {
  const hits = games.filter((g) => namesTeam(text, g.home) && namesTeam(text, g.away));
  return hits.length === 1 ? hits[0] : null;
}

/** A title split into its two sides: "Detroit at Atlanta", "Lions vs. Falcons", "Lions @ Falcons". */
export function titleSides(title: string): [string, string] | null {
  // Kalshi adds its sub-title in brackets: "Detroit at Atlanta (DET at ATL (Dec 6))". The brackets are dropped.
  const core = (title ?? "")
    .replace(/\s*\((?:[^()]|\([^()]*\))*\)\s*$/, "")
    .replace(/\?+\s*$/, "")
    .replace(/\s*(winner|who wins|game)\s*:?\s*$/i, "")
    .replace(/^\s*(winner|who wins|game)\s*:?\s*/i, "");
  const parts = core.split(/\s+(?:vs\.?|v\.?|at|@)\s+/i);
  if (parts.length !== 2) return null;
  const a = parts[0].trim();
  const b = parts[1].trim();
  return a && b ? [a, b] : null;
}

/**
 * The game a title's two sides stand for when the sides use a city or nickname alone ("Detroit at Atlanta", as
 * Kalshi writes them). Strict: each side must equal one name form of exactly one team on the whole scoreboard, and
 * the two teams must meet in exactly one game. A side such as "Los Angeles", which two teams share, matches nothing.
 */
export function findGameByTitle(games: Game[], title: string): Game | null {
  const sides = titleSides(title);
  if (!sides) return null;
  const teams = new Map<string, Team>();
  for (const g of games) for (const t of [g.home, g.away]) teams.set(t.id, t);
  const lookup = (side: string): Team | null => {
    const s = norm(side).trim();
    const hits = [...teams.values()].filter((t) => [t.displayName, `${t.location} ${t.name}`, t.location, t.name].map((f) => norm(f).trim()).includes(s));
    return hits.length === 1 ? hits[0] : null;
  };
  const a = lookup(sides[0]);
  const b = lookup(sides[1]);
  if (!a || !b || a.id === b.id) return null;
  const hits = games.filter((g) => (g.home.id === a.id && g.away.id === b.id) || (g.home.id === b.id && g.away.id === a.id));
  return hits.length === 1 ? hits[0] : null;
}

/** American odds ("+150", "-180", "EVEN") as the chance they imply, bookmaker's cut still in. */
export function americanToChance(odds: string | number | null | undefined): number | null {
  const raw = String(odds ?? "").trim().toUpperCase();
  if (raw === "EVEN" || raw === "EV") return 0.5;
  const n = Number(raw.replace("+", ""));
  if (!Number.isFinite(n) || Math.abs(n) < 100) return null;
  return n > 0 ? 100 / (n + 100) : -n / (-n + 100);
}

/** Both sides' chances scaled to add up to 1, which takes the bookmaker's cut out. */
export function fairPair(a: string | number | null | undefined, b: string | number | null | undefined): [number, number] | null {
  const x = americanToChance(a);
  const y = americanToChance(b);
  if (x == null || y == null || x + y <= 0) return null;
  return [x / (x + y), y / (x + y)];
}

/** Win chances (0 to 1) for home and away from a core-API predictor body, after checking which team is which. */
export function parsePredictor(body: unknown, game: Game): { home: number; away: number; tie: number | null; asOf: string | null } | null {
  const b = body as Record<string, any> | null;
  const stat = (side: any, name: string) => {
    const row = (Array.isArray(side?.statistics) ? side.statistics : []).find((s: any) => s?.name === name);
    return typeof row?.value === "number" && Number.isFinite(row.value) ? row.value / 100 : null;
  };
  const idOf = (side: any) => String(side?.team?.$ref ?? "").match(/\/teams\/(\d+)/)?.[1] ?? null;
  const h = b?.homeTeam;
  const a = b?.awayTeam;
  if (idOf(h) !== game.home.id || idOf(a) !== game.away.id) return null;
  const home = stat(h, "gameProjection");
  const away = stat(a, "gameProjection");
  if (home == null || away == null || home < 0 || away < 0 || home + away > 1.01) return null;
  const tie = stat(h, "teamChanceTie");
  const asOf = typeof b?.lastModified === "string" && Number.isFinite(Date.parse(b.lastModified)) ? new Date(b.lastModified).toISOString() : null;
  return { home, away, tie: tie && tie > 0 ? tie : null, asOf };
}

/** The current and opening moneylines from a core-API odds body, from the provider ESPN ranks first. */
export function parseCoreOdds(body: unknown): { home: string; away: string; homeOpen: string | null; awayOpen: string | null; provider: string | null } | null {
  const items = (body as { items?: unknown[] } | null)?.items;
  if (!Array.isArray(items) || !items.length) return null;
  const ranked = [...(items as Array<Record<string, any>>)].sort((x, y) => (Number(x?.provider?.priority) || 99) - (Number(y?.provider?.priority) || 99));
  for (const it of ranked) {
    const am = (side: any, when: string) => {
      const v = side?.[when]?.moneyLine?.american;
      return typeof v === "string" || typeof v === "number" ? String(v) : null;
    };
    const flat = (v: unknown) => (typeof v === "number" ? (v > 0 ? `+${v}` : String(v)) : null);
    const home = am(it?.homeTeamOdds, "current") ?? flat(it?.homeTeamOdds?.moneyLine);
    const away = am(it?.awayTeamOdds, "current") ?? flat(it?.awayTeamOdds?.moneyLine);
    if (home && away && americanToChance(home) != null && americanToChance(away) != null) {
      return { home, away, homeOpen: am(it?.homeTeamOdds, "open"), awayOpen: am(it?.awayTeamOdds, "open"), provider: typeof it?.provider?.name === "string" ? it.provider.name : null };
    }
  }
  return null;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const pad = (n: number) => String(n).padStart(2, "0");

/** YYYY-MM-DD in US Eastern time, the calendar ESPN's scoreboards use. */
export function easternDate(at: number | string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(typeof at === "number" ? at : Date.parse(at)));
}

/** The game date written in a question ("scheduled for Dec 6, 2026", "2026-12-06"), with the year nearest `ref` when none is given. */
export function gameDateInText(text: string, ref: string): string | null {
  const iso = text.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const m = text.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\b\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(20\d\d))?/i);
  if (!m) return null;
  const month = MONTHS.findIndex((name) => name.startsWith(m[1].toLowerCase().slice(0, 3))) + 1;
  const day = Number(m[2]);
  if (month < 1 || day < 1 || day > 31) return null;
  if (m[3]) return `${m[3]}-${pad(month)}-${pad(day)}`;
  const refYear = Number(ref.slice(0, 4));
  const refMs = Date.parse(`${ref}T00:00:00Z`);
  return [refYear - 1, refYear, refYear + 1]
    .map((y) => `${y}-${pad(month)}-${pad(day)}`)
    .sort((x, y) => Math.abs(Date.parse(`${x}T00:00:00Z`) - refMs) - Math.abs(Date.parse(`${y}T00:00:00Z`) - refMs))[0];
}

/** YYYY-MM-DD shifted by whole days, as YYYYMMDD for the scoreboard. */
export function compact(date: string, days: number): string {
  const d = new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400_000);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };

async function get(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  if (res.status !== 200) throw new Error(`status ${res.status}`);
  return res.json();
}

const pct = (x: number) => `${(x * 100).toFixed(x >= 0.995 || x <= 0.005 ? 1 : 0)}%`;

/** Which of the question's outcomes to give a chance for: the first, in the question's order, that names one team. */
export function outcomeTeam(outcomes: Array<{ label: string }>, game: Game): { label: string; side: "home" | "away" } | null {
  for (const o of outcomes) {
    const t = teamForLabel(o.label, game);
    if (t) return { label: o.label, side: t.id === game.home.id ? "home" : "away" };
  }
  return null;
}

/**
 * When a question states no game date, the day it closes is all there is to go on, and two teams can meet twice in
 * a week. Polymarket closes a game question at the start time, so the game is accepted only when it starts within
 * twelve hours of the close; a question that closes days later (as Kalshi's do) must state its date.
 */
export function startsNearClose(game: Game, closesAt: string | null): boolean {
  const start = Date.parse(game.date);
  const close = closesAt ? Date.parse(closesAt) : NaN;
  return Number.isFinite(start) && Number.isFinite(close) && Math.abs(start - close) <= 12 * 3600_000;
}

export const espnReader: OutsideReader = async (question, now) => {
  try {
    if (!/sport/i.test(question.category ?? "")) return [];
    if (!looksLikeGame(question.title ?? "")) return [];
    const league = leagueOf(question);
    if (!league) return [];
    const text = `${question.title ?? ""}\n${question.rules ?? ""}`;
    const ref = question.closesAt ? easternDate(question.closesAt) : easternDate(now);
    const stated = gameDateInText(text, ref);
    // The scoreboard is read for one US Eastern day (it refuses date ranges): the game date the question states,
    // or else the day it closes. Kalshi game questions often close days after the game, so they rely on the stated date.
    const day = compact(stated ?? ref, 0);
    const groups = league.key === "cfb" ? "&groups=80" : "";
    const games = parseScoreboard(await get(`https://site.api.espn.com/apis/site/v2/sports/${league.site}/scoreboard?dates=${day}&limit=300${groups}`));
    const game = findGame(games, text) ?? (league.key === "cfb" ? null : findGameByTitle(games, question.title ?? ""));
    if (!game || game.state !== "pre") return [];
    if (!stated && !startsNearClose(game, question.closesAt)) return [];
    // A question whose rules settle on a margin, a total or part of the game gets the game's figures as context only.
    const pick = rulesAreGameWinner(question.rules ?? "") ? outcomeTeam(question.outcomes ?? [], game) : null;
    const url = game.link ?? `https://www.espn.com/${league.web}/game/_/gameId/${game.id}`;
    const matchup = `${game.away.displayName} at ${game.home.displayName}`;
    const base = `https://sports.core.api.espn.com/v2/sports/${league.core}/events/${game.id}/competitions/${game.id}`;
    const [predictor, odds] = await Promise.all([get(`${base}/predictor`).catch(() => null), get(`${base}/odds`).catch(() => null)]);
    const reads: OutsideRead[] = [];

    const model = predictor ? parsePredictor(predictor, game) : null;
    if (model) {
      const read: OutsideRead = {
        id: "espn-predictor",
        source: `ESPN ${league.model}`,
        url,
        label: `ESPN's computer model: chance each side wins ${matchup}`,
        value: `${game.home.displayName} ${pct(model.home)}, ${game.away.displayName} ${pct(model.away)}${model.tie ? `, tie ${pct(model.tie)}` : ""}`,
        detail: `ESPN's ${league.model} is a rating model built from past results and schedule; it is not a market and does not see late news the way bettors do. Updated by ESPN ahead of the game.`,
        asOf: model.asOf ?? new Date(now).toISOString(),
      };
      if (pick) {
        read.chance = pick.side === "home" ? model.home : model.away;
        read.chanceFor = pick.label;
      }
      reads.push(read);
    }

    const core = odds ? parseCoreOdds(odds) : null;
    const line = core ?? (game.ml.home && game.ml.away ? { home: game.ml.home, away: game.ml.away, homeOpen: game.ml.homeOpen, awayOpen: game.ml.awayOpen, provider: game.ml.provider } : null);
    const fair = line ? fairPair(line.home, line.away) : null;
    if (line && fair) {
      const opened = fairPair(line.homeOpen, line.awayOpen);
      const read: OutsideRead = {
        id: "espn-moneyline",
        source: `${line.provider ?? "Sportsbook"} odds via ESPN`,
        url,
        label: `Sportsbook win chances for ${matchup}`,
        value: `${game.home.displayName} ${pct(fair[0])} (${line.home}), ${game.away.displayName} ${pct(fair[1])} (${line.away})`,
        detail: `The moneyline is the price a sportsbook pays on each side; with its built-in cut removed it reads as a chance.${opened ? ` When betting opened it was ${game.home.displayName} ${pct(opened[0])}.` : ""} One bookmaker's line, which moves until the game starts.`,
        asOf: new Date(now).toISOString(),
      };
      if (pick) {
        read.chance = pick.side === "home" ? fair[0] : fair[1];
        read.chanceFor = pick.label;
        read.method = "Each side's American odds were turned into the chance they imply, then both were scaled to add up to 100% to remove the bookmaker's margin.";
      }
      reads.push(read);
    }
    return reads;
  } catch {
    return [];
  }
};

export default espnReader;
