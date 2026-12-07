// NFL standings, the playoff picture "if the season ended today", the week laid out by day, and the plain answer each
// game card leads with ("who is likely to win, and how far to trust that"). Pure: every figure comes from the desk's
// own read of nflverse's games file (NflCore) and from the generated results of the registered game-model test, so
// it can be tested on fixtures. Nothing here is a forecast of its own: the standings are counted from final scores,
// and the plain answer names the betting market's favourite with the market's own tested record at that price.
import type { Matchup, NflCore, TeamView } from "./nfl-data.ts";

// ---------------------------------------------------------------- divisions

export type Conference = "AFC" | "NFC";
export const DIVISIONS: Record<string, string[]> = {
  "AFC East": ["BUF", "MIA", "NE", "NYJ"],
  "AFC North": ["BAL", "CIN", "CLE", "PIT"],
  "AFC South": ["HOU", "IND", "JAX", "TEN"],
  "AFC West": ["DEN", "KC", "LAC", "LV"],
  "NFC East": ["DAL", "NYG", "PHI", "WAS"],
  "NFC North": ["CHI", "DET", "GB", "MIN"],
  "NFC South": ["ATL", "CAR", "NO", "TB"],
  "NFC West": ["ARI", "LA", "SF", "SEA"],
};
const DIVISION_OF = new Map(Object.entries(DIVISIONS).flatMap(([d, teams]) => teams.map((t) => [t, d] as const)));
export const divisionOf = (team: string): string | null => DIVISION_OF.get(team) ?? null;
export const conferenceOf = (team: string): Conference | null => (divisionOf(team)?.slice(0, 3) as Conference | undefined) ?? null;

// ---------------------------------------------------------------- standings

export type Rec = { w: number; l: number; t: number };
export type StandingRow = {
  team: string;
  name: string;
  division: string;
  conference: Conference;
  overall: Rec;
  div: Rec;
  conf: Rec;
  pct: number;
  pointsFor: number;
  pointsAgainst: number;
  /** "W3", "L1", or "–" before any game. */
  streak: string;
  /** Up to five latest results, oldest first: "W", "L" or "T". */
  last5: string[];
  /** Against the market's spread (the line in the games file): covered, failed, pushed. */
  ats: Rec;
  /** Regular-season games still to play. */
  left: number;
};

const pctOf = (r: Rec): number => (r.w + r.l + r.t ? (r.w + r.t / 2) / (r.w + r.l + r.t) : 0);
export const recText = (r: Rec): string => `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`;

/** Every team's regular-season record, counted from the final scores in the desk's read. */
export function standings(teams: TeamView[]): StandingRow[] {
  const out: StandingRow[] = [];
  for (const t of teams) {
    const division = divisionOf(t.team);
    const conference = conferenceOf(t.team);
    if (!division || !conference) continue;
    const reg = t.games.filter((g) => g.type === "REG");
    const overall: Rec = { w: 0, l: 0, t: 0 }, div: Rec = { w: 0, l: 0, t: 0 }, conf: Rec = { w: 0, l: 0, t: 0 }, ats: Rec = { w: 0, l: 0, t: 0 };
    let pointsFor = 0, pointsAgainst = 0, left = 0;
    const results: string[] = [];
    for (const g of reg) {
      if (g.pts == null || g.oppPts == null) {
        left++;
        continue;
      }
      const r = g.pts > g.oppPts ? "W" : g.pts < g.oppPts ? "L" : "T";
      results.push(r);
      const add = (x: Rec) => (r === "W" ? x.w++ : r === "L" ? x.l++ : x.t++);
      add(overall);
      if (divisionOf(g.opp) === division) add(div);
      if (conferenceOf(g.opp) === conference) add(conf);
      pointsFor += g.pts;
      pointsAgainst += g.oppPts;
      if (g.spread != null) {
        // spread = points this team was favoured by: it covers when it wins by more than that.
        const edge = g.pts - g.oppPts - g.spread;
        if (edge > 0) ats.w++;
        else if (edge < 0) ats.l++;
        else ats.t++;
      }
    }
    let streak = "–";
    if (results.length) {
      const last = results[results.length - 1];
      let n = 0;
      for (let i = results.length - 1; i >= 0 && results[i] === last; i--) n++;
      streak = `${last}${n}`;
    }
    out.push({ team: t.team, name: t.name, division, conference, overall, div, conf, pct: pctOf(overall), pointsFor, pointsAgainst, streak, last5: results.slice(-5), ats, left });
  }
  return out;
}

/** Head-to-head record of `team` against the teams in `others`, from the regular season's final scores. */
function headToHead(team: string, others: Set<string>, teams: TeamView[]): Rec {
  const r: Rec = { w: 0, l: 0, t: 0 };
  for (const g of teams.find((x) => x.team === team)?.games ?? []) {
    if (g.type !== "REG" || !others.has(g.opp) || g.pts == null || g.oppPts == null) continue;
    if (g.pts > g.oppPts) r.w++;
    else if (g.pts < g.oppPts) r.l++;
    else r.t++;
  }
  return r;
}

/**
 * Orders teams by win percentage, then a SHORTENED version of the NFL's tie-breakers: head-to-head among the tied
 * teams (used only when each tied team has played at least one of the others), division record when they share a
 * division, conference record, then point differential, then name. The full NFL
 * list (common games, strength of victory and schedule, and more) is longer, so a tie settled here is marked.
 */
export function orderTeams(rows: StandingRow[], teams: TeamView[]): Array<StandingRow & { tieNote: boolean }> {
  const groups = new Map<number, StandingRow[]>();
  for (const r of rows) groups.set(r.pct, [...(groups.get(r.pct) ?? []), r]);
  const out: Array<StandingRow & { tieNote: boolean }> = [];
  for (const pct of [...groups.keys()].sort((a, b) => b - a)) {
    const tied = groups.get(pct)!;
    const played = tied.some((r) => r.overall.w + r.overall.l + r.overall.t > 0);
    if (tied.length === 1 || !played) {
      out.push(...tied.sort((a, b) => a.team.localeCompare(b.team)).map((r) => ({ ...r, tieNote: false })));
      continue;
    }
    const names = new Set(tied.map((r) => r.team));
    const h2h = new Map(tied.map((r) => [r.team, headToHead(r.team, new Set([...names].filter((n) => n !== r.team)), teams)]));
    const allMet = tied.every((r) => { const x = h2h.get(r.team)!; return x.w + x.l + x.t > 0; });
    const sameDivision = new Set(tied.map((r) => r.division)).size === 1;
    const keyed = tied.map((r) => ({
      r,
      key: [allMet ? pctOf(h2h.get(r.team)!) : 0, sameDivision ? pctOf(r.div) : 0, pctOf(r.conf), r.pointsFor - r.pointsAgainst],
    }));
    keyed.sort((a, b) => {
      for (let i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return b.key[i] - a.key[i];
      return a.r.team.localeCompare(b.r.team);
    });
    out.push(...keyed.map((k) => ({ ...k.r, tieNote: true })));
  }
  return out;
}

export type Seed = StandingRow & { seed: number; how: "division leader" | "wild card"; tieNote: boolean };
export type Hunt = StandingRow & { gamesBack: number; tieNote: boolean };
export type PlayoffPicture = { conference: Conference; seeds: Seed[]; hunt: Hunt[] };

/**
 * The seven seeds per conference if the season ended today: the four division leaders by record (seeds 1-4), then the
 * three best other teams (5-7), each ordered by the shortened tie-breakers above; plus the next teams with how many
 * games behind the 7th seed they are. A fact about the standings, not a forecast.
 */
export function playoffPicture(teams: TeamView[]): PlayoffPicture[] {
  const rows = standings(teams);
  return (["AFC", "NFC"] as const).map((conference) => {
    const mine = rows.filter((r) => r.conference === conference);
    const leaders = Object.keys(DIVISIONS)
      .filter((d) => d.startsWith(conference))
      .map((d) => orderTeams(mine.filter((r) => r.division === d), teams)[0])
      .filter(Boolean);
    const leaderSet = new Set(leaders.map((r) => r.team));
    const top = orderTeams(leaders, teams).map((r, i) => ({ ...r, seed: i + 1, how: "division leader" as const }));
    const rest = orderTeams(mine.filter((r) => !leaderSet.has(r.team)), teams);
    const wild = rest.slice(0, 3).map((r, i) => ({ ...r, seed: i + 5, how: "wild card" as const }));
    const last = wild[wild.length - 1];
    const gb = (r: StandingRow) => (last ? ((last.overall.w - r.overall.w) + (r.overall.l - last.overall.l)) / 2 : 0);
    const hunt = rest.slice(3, 7).map((r) => ({ ...r, gamesBack: gb(r) }));
    return { conference, seeds: [...top, ...wild], hunt };
  });
}

/** Teams with no game in the desk's current week (a bye), in the regular season only. */
export function byeTeams(core: Pick<NflCore, "matchups" | "teams">): string[] {
  if (!core.matchups.length || core.matchups.some((m) => m.type !== "REG")) return [];
  const playing = new Set(core.matchups.flatMap((m) => [m.home.team, m.away.team]));
  return core.teams.map((t) => t.team).filter((t) => !playing.has(t)).sort();
}

// ---------------------------------------------------------------- the plain answer

export type MarketBand = { from: number; to: number; n: number; said: number | null; happened: number | null };

export type PlainAnswer = {
  /** The side the betting market favours, or null when there is no market price or it is a coin flip. */
  favourite: string | null;
  underdog: string | null;
  /** The favourite's chance from the market (0.5 to 1), or null. */
  chance: number | null;
  /** Plain words: "ATL is likely to win", "Too close to call", or "No betting line yet". */
  headline: string;
  /** How sure: "Strong favourite" (75%+), "Favourite" (60-75%), "Slight favourite" (52-60%), "Toss-up". */
  strength: "strong" | "favourite" | "slight" | "toss-up" | null;
  /** The market's own record at this price in the registered history test, from the favourite's side. */
  track: { from: number; to: number; games: number; favouriteWon: number | null } | null;
};

/** The band of the tested market record that holds a home chance, read from the favourite's side. */
export function marketTrack(home: number, bands: MarketBand[]): PlainAnswer["track"] {
  const b = bands.find((x) => home >= x.from && (home < x.to || (x.to >= 1 && home <= 1)));
  if (!b || !b.n || b.happened == null) return null;
  const homeFav = home >= 0.5;
  return { from: homeFav ? b.from : 1 - b.to, to: homeFav ? b.to : 1 - b.from, games: b.n, favouriteWon: homeFav ? b.happened : 1 - b.happened };
}

/** The lead of a game card: who the market favours and how strongly, with the market's tested record at that price. */
export function plainAnswer(m: Pick<Matchup, "home" | "away" | "market" | "played" | "homeScore" | "awayScore">, bands: MarketBand[]): PlainAnswer {
  const H = m.home.team, A = m.away.team;
  const home = m.market.home;
  if (home == null || !Number.isFinite(home)) {
    return { favourite: null, underdog: null, chance: null, headline: "No betting line yet", strength: null, track: null };
  }
  const homeFav = home >= 0.5;
  const chance = homeFav ? home : 1 - home;
  const favourite = chance < 0.52 ? null : homeFav ? H : A;
  const underdog = favourite ? (homeFav ? A : H) : null;
  const strength = chance >= 0.75 ? "strong" : chance >= 0.6 ? "favourite" : chance >= 0.52 ? "slight" : "toss-up";
  const headline = favourite == null ? "Too close to call" : strength === "strong" ? `${favourite} is very likely to win` : strength === "favourite" ? `${favourite} is likely to win` : `${favourite} is slightly more likely to win`;
  return { favourite, underdog, chance, headline, strength, track: marketTrack(home, bands) };
}

/**
 * This week so far (tabs upgrade 2026-12-07): of the finished games where the market had a favourite (52% or more),
 * how many the favourite won, and the upsets by name. A count of what happened, not a test.
 */
export function weekFavourites(games: Array<Pick<Matchup, "home" | "away" | "market" | "played" | "homeScore" | "awayScore">>, bands: MarketBand[]): { games: number; won: number; upsets: Array<{ winner: string; favourite: string; chance: number }>; toPlay: number } {
  let n = 0, won = 0, toPlay = 0;
  const upsets: Array<{ winner: string; favourite: string; chance: number }> = [];
  for (const m of games) {
    const final = m.played && Number.isFinite(m.homeScore) && Number.isFinite(m.awayScore) && m.homeScore != null && m.awayScore != null;
    if (!final) {
      toPlay += 1;
      continue;
    }
    const a = plainAnswer(m, bands);
    if (!a.favourite || a.chance == null || m.homeScore === m.awayScore) continue;
    const winner = (m.homeScore as number) > (m.awayScore as number) ? m.home.team : m.away.team;
    n += 1;
    if (winner === a.favourite) won += 1;
    else upsets.push({ winner, favourite: a.favourite, chance: a.chance });
  }
  return { games: n, won, upsets: upsets.sort((x, y) => y.chance - x.chance), toPlay };
}

/** How often the market's favourite won across the whole tested history (bands are home-side chances split at 0.5). */
export function favouriteRecord(bands: MarketBand[]): { games: number; won: number } {
  let games = 0, won = 0;
  for (const b of bands) {
    if (!b.n || b.happened == null) continue;
    games += b.n;
    won += b.n * (b.from >= 0.5 ? b.happened : 1 - b.happened);
  }
  return { games, won: Math.round(won) };
}

// ---------------------------------------------------------------- the week, by day in the viewer's time zone

/** Groups games by the viewer's calendar day (the caller passes a formatter for its own time zone). */
export function byDay<T extends { kickoff: number | null }>(games: T[], dayOf: (ms: number) => string): Array<{ day: string; games: T[] }> {
  const out: Array<{ day: string; games: T[] }> = [];
  for (const g of [...games].sort((a, b) => (a.kickoff ?? Infinity) - (b.kickoff ?? Infinity))) {
    const day = g.kickoff == null ? "Time not set" : dayOf(g.kickoff);
    const last = out[out.length - 1];
    if (last && last.day === day) last.games.push(g);
    else out.push({ day, games: [g] });
  }
  return out;
}
