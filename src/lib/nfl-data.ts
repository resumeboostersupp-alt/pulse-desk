// The NFL desk's live figures, built from free files: nflverse's games file, its team statistics by week, its
// injury report and depth charts (github.com release files), Open-Meteo's forecast for outdoor stadiums, and the
// Kalshi and Polymarket game prices the site already stores. Pure: the loaders in nfl-data.server.ts fetch and keep;
// everything that turns text into figures is here, so it can be tested on fixtures.
//
// The game model is the frozen one of register entry 2026-12-05-nfl-game-model-history (nfl-game-results.ts). It did
// not beat the market there, so every page shows it as "being tested" beside the market's price, never as an edge.
import { csvStream } from "./outside/nflverse-usage.ts";
import {
  eloChance, franchise, marketChance, played, predict, walk, weightedEpa, type Epa, type Features, type Fit, type Game, type QbRef, type TeamGame,
} from "./nfl-game-model.ts";
import { STADIUMS } from "./nfl-stadiums.ts";
import type { ClvSummary } from "./nfl-clv.ts";
import { signedMinus } from "./signed-text.ts";

// ---------------------------------------------------------------- teams

export type NflTeamName = { abbr: string; place: string; nick: string };
export const TEAMS: NflTeamName[] = [
  ["ARI", "Arizona", "Cardinals"], ["ATL", "Atlanta", "Falcons"], ["BAL", "Baltimore", "Ravens"], ["BUF", "Buffalo", "Bills"],
  ["CAR", "Carolina", "Panthers"], ["CHI", "Chicago", "Bears"], ["CIN", "Cincinnati", "Bengals"], ["CLE", "Cleveland", "Browns"],
  ["DAL", "Dallas", "Cowboys"], ["DEN", "Denver", "Broncos"], ["DET", "Detroit", "Lions"], ["GB", "Green Bay", "Packers"],
  ["HOU", "Houston", "Texans"], ["IND", "Indianapolis", "Colts"], ["JAX", "Jacksonville", "Jaguars"], ["KC", "Kansas City", "Chiefs"],
  ["LA", "Los Angeles", "Rams"], ["LAC", "Los Angeles", "Chargers"], ["LV", "Las Vegas", "Raiders"], ["MIA", "Miami", "Dolphins"],
  ["MIN", "Minnesota", "Vikings"], ["NE", "New England", "Patriots"], ["NO", "New Orleans", "Saints"], ["NYG", "New York", "Giants"],
  ["NYJ", "New York", "Jets"], ["PHI", "Philadelphia", "Eagles"], ["PIT", "Pittsburgh", "Steelers"], ["SEA", "Seattle", "Seahawks"],
  ["SF", "San Francisco", "49ers"], ["TB", "Tampa Bay", "Buccaneers"], ["TEN", "Tennessee", "Titans"], ["WAS", "Washington", "Commanders"],
].map(([abbr, place, nick]) => ({ abbr, place, nick }));
export const teamName = (abbr: string) => {
  const t = TEAMS.find((x) => x.abbr === abbr);
  return t ? `${t.place} ${t.nick}` : abbr;
};

// ---------------------------------------------------------------- streaming CSV

/** A row handler built from the header. Returning "stop" from the row handler ends the read early. */
export type RowSink = (col: (name: string) => number) => (row: string[]) => void | "stop";

/** Feeds text chunks to a sink; returns true once the sink asked to stop. */
export function csvSink(sink: RowSink): { push: (chunk: string) => boolean; end: () => void } {
  let handler: ((row: string[]) => void | "stop") | null = null;
  let stopped = false;
  const parser = csvStream((row) => {
    if (stopped) return;
    if (!handler) {
      const index = new Map(row.map((name, i) => [name.trim(), i]));
      handler = sink((name) => index.get(name) ?? -1);
    } else if (handler(row) === "stop") stopped = true;
  });
  return {
    push(chunk) {
      if (!stopped) parser.push(chunk);
      return stopped;
    },
    end() {
      if (!stopped) parser.end();
    },
  };
}

export function rowsOfText(text: string, sink: RowSink): void {
  const s = csvSink(sink);
  s.push(text);
  s.end();
}

// ---------------------------------------------------------------- injuries and depth charts

export type Injury = { id: string; name: string; team: string; pos: string; week: number; status: string; practice: string; injury: string };

/** The injury report rows (nflverse injuries file). Kept: every row of each team's latest reported week. */
export function injurySink(into: Injury[]): RowSink {
  return (col) => {
    const c = { team: col("team"), week: col("week"), id: col("gsis_id"), pos: col("position"), name: col("full_name"), status: col("report_status"), practice: col("practice_status"), injury: col("report_primary_injury"), injury2: col("practice_primary_injury") };
    return (r) => {
      const week = Number(r[c.week]);
      const team = r[c.team] ?? "";
      if (!team || !Number.isInteger(week)) return;
      into.push({ id: r[c.id] ?? "", name: r[c.name] ?? "", team, pos: r[c.pos] ?? "", week, status: (r[c.status] ?? "").trim(), practice: (r[c.practice] ?? "").trim(), injury: (r[c.injury] || r[c.injury2] || "").trim() });
    };
  };
}

/** Each team's latest week of the report only. */
export function latestInjuries(rows: Injury[]): Injury[] {
  const latest = new Map<string, number>();
  for (const r of rows) latest.set(r.team, Math.max(latest.get(r.team) ?? 0, r.week));
  return rows.filter((r) => r.week === latest.get(r.team));
}

export const OUT_STATUS = /^(out|doubtful)/i;

export type DepthRow = { team: string; name: string; id: string; pos: string; rank: number; slot: number };
export type DepthChart = { at: string; rows: DepthRow[] };

/**
 * nflverse's depth chart file holds one snapshot per day, newest first. Only the first (newest) snapshot is kept, and
 * the read stops as soon as an older one begins, so the multi-megabyte file is never read whole.
 */
export function depthSink(into: DepthChart): RowSink {
  const keep = new Set(["QB", "RB", "WR", "TE"]);
  return (col) => {
    const c = { dt: col("dt"), team: col("team"), name: col("player_name"), id: col("gsis_id"), pos: col("pos_abb"), rank: col("pos_rank"), slot: col("pos_slot") };
    return (r) => {
      const dt = r[c.dt] ?? "";
      if (!into.at) into.at = dt;
      else if (dt !== into.at) return "stop";
      const pos = (r[c.pos] ?? "").toUpperCase();
      if (!keep.has(pos)) return;
      into.rows.push({ team: r[c.team] ?? "", name: r[c.name] ?? "", id: r[c.id] ?? "", pos, rank: Number(r[c.rank]) || 99, slot: Number(r[c.slot]) || 99 });
    };
  };
}

/** A team's players at one position in depth order, each once. */
export function depthOrder(chart: DepthChart | null, team: string, pos: string): Array<{ id: string; name: string }> {
  if (!chart) return [];
  const seen = new Set<string>();
  const out: Array<{ id: string; name: string }> = [];
  for (const r of chart.rows.filter((x) => x.team === team && x.pos === pos).sort((a, b) => a.rank - b.rank || a.slot - b.slot)) {
    const key = r.id || r.name;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: r.id, name: r.name });
  }
  return out;
}

export type QbSource = "games file" | "depth chart" | "unknown";
export type QbStatus = { qb: QbRef | null; source: QbSource; injury: string | null; note: string | null };

/**
 * The starting quarterback for a game not yet played, by the registered rule: the games file's named starter when
 * present; else the depth chart's first quarterback, or the next one when the first is listed Out or Doubtful.
 */
export function qbFor(named: QbRef | null, team: string, chart: DepthChart | null, injuries: Injury[]): QbStatus {
  const flag = (id: string, name: string) => injuries.find((i) => i.team === team && (i.id ? i.id === id : i.name === name) && i.status) ?? null;
  if (named) {
    const hurt = flag(named.id, named.name);
    return { qb: named, source: "games file", injury: hurt?.status ?? null, note: hurt && OUT_STATUS.test(hurt.status) ? `${named.name}, named as the starter in the games file, is listed as ${hurt.status.toLowerCase()} on the injury report.` : null };
  }
  const order = depthOrder(chart, team, "QB");
  for (const p of order) {
    const hurt = flag(p.id, p.name);
    if (hurt && OUT_STATUS.test(hurt.status)) continue;
    return { qb: { id: p.id, name: p.name }, source: "depth chart", injury: hurt?.status ?? null, note: p !== order[0] ? `${order[0].name}, first on the depth chart, is listed as ${(flag(order[0].id, order[0].name)?.status ?? "out").toLowerCase()}.` : null };
  }
  return { qb: null, source: "unknown", injury: null, note: "No starter is named and the depth chart could not be read." };
}

// ---------------------------------------------------------------- the board

export type Ranks = { off: number | null; def: number | null; net: number | null; passOff: number | null; rushOff: number | null; passDef: number | null; rushDef: number | null };

export type TeamGameLine = { gameId: string; week: number; type: string; opp: string; home: boolean; pts: number | null; oppPts: number | null; spread: number | null; eloAfter: number | null };

export type TeamView = {
  team: string;
  name: string;
  elo: number;
  eloRank: number;
  /** Elo before the team's latest played game. */
  eloBefore: number | null;
  epa: Epa | null;
  ranks: Ranks;
  /** Net EPA rank before the latest played week. */
  netRankBefore: number | null;
  record: { w: number; l: number; t: number };
  games: TeamGameLine[];
  lastQb: QbRef | null;
  injuries: Injury[];
  depth: Record<"QB" | "RB" | "WR" | "TE", string[]>;
};

export type Side = {
  team: string;
  rest: number | null;
  miles: number | null;
  elo: number;
  netRank: number | null;
  passOffRank: number | null;
  rushOffRank: number | null;
  passDefRank: number | null;
  rushDefRank: number | null;
  qb: QbStatus;
  qbChange: boolean;
  prevQb: QbRef | null;
  /** QB, RB, WR and TE listed Out or Doubtful, and any player listed Out. */
  out: Injury[];
  questionable: Injury[];
  /**
   * The side's starting RB, two top WRs and top TE (newest depth chart) listed Out or Doubtful, as "Name (POS)". Null
   * when no depth chart was read. Used by the market-anchored figure (2026-12-06-nfl-game-anchored-forward).
   */
  startersOut?: string[] | null;
};

export type Matchup = {
  id: string;
  season: number;
  week: number;
  type: string;
  day: string;
  kickoff: number | null;
  home: Side;
  away: Side;
  neutral: boolean;
  div: boolean;
  stadiumId: string;
  stadium: string;
  roof: string;
  played: boolean;
  homeScore: number | null;
  awayScore: number | null;
  /** The frozen model's home chance and margin; being tested (it did not beat the market in its history test). */
  model: { home: number; margin: number } | null;
  eloHome: number;
  /** The betting market from the games file: moneylines with the margin removed, and the spread (home favoured by). */
  market: { home: number | null; spread: number | null; total: number | null; homeMl: number | null; awayMl: number | null };
  /** The spread when the site first saw this game this week, for the moved panel. */
  firstSpread: number | null;
  notes: string[];
};

export type Mover = { team: string; text: string; size: number };

export type Moved = {
  week: number | null;
  elo: Mover[];
  epa: Mover[];
  lines: Array<{ id: string; text: string; size: number }>;
  qb: Array<{ team: string; text: string }>;
  injuries: Array<{ team: string; text: string }>;
};

export type NflCore = {
  season: number;
  week: number;
  /** Latest week with a final score. */
  lastPlayedWeek: number | null;
  matchups: Matchup[];
  teams: TeamView[];
  moved: Moved;
  /**
   * The season's played games, for grading the forward record: id, week, scores. accuracy2: `close`, the home chance from
   * the games file's two moneylines as read after the game (the closing line, margin removed proportionally), for the
   * closing-line value of 2026-12-21-accuracy2-nfl-closing-line-value; absent from figures stored before it.
   */
  results: Array<{ id: string; week: number; home: string; away: string; homeScore: number; awayScore: number; close?: number | null; /** card8: set only for a game on a neutral floor */ neutral?: true }>;
  depthAt: string | null;
  injuryWeek: number | null;
  leftOut: string[];
  /** First spread seen per game id this season (kept across reads). */
  firstSpread: Record<string, number>;
  /**
   * Every row of each team's latest injury-report week, all positions, practice-only rows included (the injury
   * section, nfl-injury.ts). Absent from figures stored before 2026-12-08.
   */
  report?: Injury[];
  /** The newest depth chart's QB, RB, WR and TE order per team (up to 6 names each, with the league id), for the injury section. */
  chart?: Record<string, Partial<Record<"QB" | "RB" | "WR" | "TE", Array<{ id: string; name: string }>>>>;
};

const rankOf = (values: Array<{ team: string; v: number | null }>, higherBetter: boolean): Map<string, number> => {
  const list = values.filter((x): x is { team: string; v: number } => x.v != null && Number.isFinite(x.v)).sort((a, b) => (higherBetter ? b.v - a.v : a.v - b.v));
  return new Map(list.map((x, i) => [x.team, i + 1]));
};

function ranksFor(epas: Map<string, Epa | null>): Map<string, Ranks> {
  const teams = [...epas.keys()];
  const by = (pick: (e: Epa) => number | null, higher: boolean) => rankOf(teams.map((t) => ({ team: t, v: epas.get(t) ? pick(epas.get(t)!) : null })), higher);
  const off = by((e) => e.off, true), def = by((e) => e.def, false), net = by((e) => e.net, true);
  const passOff = by((e) => e.passOff, true), rushOff = by((e) => e.rushOff, true), passDef = by((e) => e.passDef, false), rushDef = by((e) => e.rushDef, false);
  return new Map(teams.map((t) => [t, { off: off.get(t) ?? null, def: def.get(t) ?? null, net: net.get(t) ?? null, passOff: passOff.get(t) ?? null, rushOff: rushOff.get(t) ?? null, passDef: passDef.get(t) ?? null, rushDef: rushDef.get(t) ?? null }]));
}

const signed = (x: number, d = 1) => `${signedMinus(x, d)}`;

/**
 * The desk's figures as of `now`: the current week (the first week of the latest season with a game not yet final),
 * every team's ratings and ranks, the moved panel. `fit` is the frozen model; `firstSpread` carries the first spread
 * seen for each game from earlier reads.
 */
/**
 * Each finished game's quarterbacks from the season record (nflverse play-by-play: the side's main passer; register
 * 2026-12-20-nfl2-qb-starter-from-play-by-play), keyed by nflverse game id, as QbRef with the gsis id the schedule uses.
 * Sides the record has no gsis id for are left out, so the schedule's named starter stands for them.
 */
export function startersOf(season: { games: Array<{ gameId?: string; qb?: { home?: { name: string; gsis?: string }; away?: { name: string; gsis?: string } } }> } | null | undefined): Map<string, { home?: QbRef; away?: QbRef }> {
  const out = new Map<string, { home?: QbRef; away?: QbRef }>();
  for (const g of season?.games ?? []) {
    if (!g.gameId) continue;
    const ref = (q?: { name: string; gsis?: string }) => (q?.gsis ? { id: q.gsis, name: q.name } : undefined);
    const home = ref(g.qb?.home);
    const away = ref(g.qb?.away);
    if (home || away) out.set(g.gameId, { ...(home ? { home } : {}), ...(away ? { away } : {}) });
  }
  return out;
}

export function buildCore(args: { games: Game[]; stats: TeamGame[]; injuries: Injury[]; depth: DepthChart | null; fit: Pick<Fit, "coef" | "s">; now: number; firstSpread?: Record<string, number>; leftOut?: string[]; starters?: Map<string, { home?: QbRef; away?: QbRef }> }): NflCore | null {
  const { games, stats, depth, fit } = args;
  if (!games.length) return null;
  const injuries = latestInjuries(args.injuries);
  const season = Math.max(...games.map((g) => g.season));
  const seasonGames = games.filter((g) => g.season === season);
  const pending = seasonGames.filter((g) => !played(g));
  const week = pending.length ? Math.min(...pending.map((g) => g.week)) : Math.max(...seasonGames.map((g) => g.week));
  const playedWeeks = seasonGames.filter(played).map((g) => g.week);
  const lastPlayedWeek = playedWeeks.length ? Math.max(...playedWeeks) : null;

  // The quarterback for this week's games not yet played: games file, else depth chart (registered rule).
  const qbStatus = new Map<string, { home: QbStatus; away: QbStatus }>();
  const override = new Map<string, { home?: QbRef | null; away?: QbRef | null }>();
  for (const g of seasonGames.filter((x) => x.week === week && !played(x))) {
    const home = qbFor(g.homeQb, g.home, depth, injuries);
    const away = qbFor(g.awayQb, g.away, depth, injuries);
    qbStatus.set(g.id, { home, away });
    override.set(g.id, { home: home.qb, away: away.qb });
  }
  const { rows, state } = walk(games, stats, override, args.starters);

  // Ratings now and ranks now / before the latest played week.
  const teamsNow = TEAMS.map((t) => t.abbr);
  const epaNow = new Map(teamsNow.map((t) => [t, weightedEpa(state.epa.get(t) ?? [], season)]));
  const epaBefore = new Map(teamsNow.map((t) => [t, weightedEpa((state.epa.get(t) ?? []).filter((e) => !(e.season === season && e.week === lastPlayedWeek)), season)]));
  const ranksNow = ranksFor(epaNow);
  const ranksBefore = ranksFor(epaBefore);
  const eloRanks = rankOf(teamsNow.map((t) => ({ team: t, v: state.elo.get(t) ?? 1500 })), true);

  const teams: TeamView[] = teamsNow.map((t) => {
    const trail = (state.eloTrail.get(t) ?? []).filter((x) => x.season === season);
    const allTrail = state.eloTrail.get(t) ?? [];
    const mine = seasonGames.filter((g) => franchise(g.home) === t || franchise(g.away) === t).sort((a, b) => a.week - b.week);
    const record = { w: 0, l: 0, t: 0 };
    const lines: TeamGameLine[] = mine.map((g) => {
      const home = franchise(g.home) === t;
      const pts = home ? g.homeScore : g.awayScore;
      const oppPts = home ? g.awayScore : g.homeScore;
      if (pts != null && oppPts != null) {
        if (pts > oppPts) record.w++;
        else if (pts < oppPts) record.l++;
        else record.t++;
      }
      return { gameId: g.id, week: g.week, type: g.type, opp: home ? g.away : g.home, home, pts, oppPts, spread: g.spread == null ? null : home ? g.spread : -g.spread, eloAfter: trail.find((x) => x.gameId === g.id)?.elo ?? null };
    });
    const latest = depth ? (pos: "QB" | "RB" | "WR" | "TE") => depthOrder(depth, t, pos).slice(0, pos === "WR" ? 4 : 3).map((p) => p.name) : () => [];
    return {
      team: t,
      name: teamName(t),
      elo: state.elo.get(t) ?? 1500,
      eloRank: eloRanks.get(t) ?? 0,
      eloBefore: allTrail.length >= 2 ? allTrail[allTrail.length - 2].elo : null,
      epa: epaNow.get(t) ?? null,
      ranks: ranksNow.get(t)!,
      netRankBefore: ranksBefore.get(t)?.net ?? null,
      record,
      games: lines,
      lastQb: state.lastQb.get(t) ?? null,
      injuries: injuries.filter((i) => i.team === t && i.status),
      depth: { QB: latest("QB"), RB: latest("RB"), WR: latest("WR"), TE: latest("TE") },
    };
  });
  const teamOf = new Map(teams.map((t) => [t.team, t]));

  const firstSpread: Record<string, number> = { ...(args.firstSpread ?? {}) };
  for (const key of Object.keys(firstSpread)) if (!key.startsWith(`${season}_`)) delete firstSpread[key];
  const matchups: Matchup[] = [];
  for (const { game: g, f } of rows) {
    if (g.season !== season || g.week !== week) continue;
    if (g.spread != null && firstSpread[g.id] == null && !played(g)) firstSpread[g.id] = g.spread;
    const qs = qbStatus.get(g.id);
    const startersOut = (team: string): string[] | null => {
      if (!depth) return null;
      const starters = [...depthOrder(depth, team, "RB").slice(0, 1).map((p) => ({ ...p, pos: "RB" })), ...depthOrder(depth, team, "WR").slice(0, 2).map((p) => ({ ...p, pos: "WR" })), ...depthOrder(depth, team, "TE").slice(0, 1).map((p) => ({ ...p, pos: "TE" }))];
      return starters.filter((p) => injuries.some((i) => i.team === team && (i.id && p.id ? i.id === p.id : i.name === p.name) && OUT_STATUS.test(i.status))).map((p) => `${p.name} (${p.pos})`);
    };
    const side = (team: string, isHome: boolean): Side => {
      const t = teamOf.get(franchise(team));
      const out = injuries.filter((i) => i.team === team && OUT_STATUS.test(i.status) && (["QB", "RB", "WR", "TE"].includes(i.pos) || /^out/i.test(i.status)));
      const questionable = injuries.filter((i) => i.team === team && /^questionable/i.test(i.status) && ["QB", "RB", "WR", "TE"].includes(i.pos));
      const named = isHome ? g.homeQb : g.awayQb;
      return {
        team,
        rest: isHome ? g.homeRest : g.awayRest,
        miles: isHome ? f.homeMiles : f.awayMiles,
        elo: isHome ? f.eloHome : f.eloAway,
        netRank: t?.ranks.net ?? null,
        passOffRank: t?.ranks.passOff ?? null,
        rushOffRank: t?.ranks.rushOff ?? null,
        passDefRank: t?.ranks.passDef ?? null,
        rushDefRank: t?.ranks.rushDef ?? null,
        qb: (isHome ? qs?.home : qs?.away) ?? { qb: named, source: named ? "games file" : "unknown", injury: null, note: null },
        qbChange: (isHome ? f.qbChangeHome : f.qbChangeAway) === 1,
        prevQb: isHome ? f.prevQbHome : f.prevQbAway,
        out,
        questionable,
        startersOut: startersOut(team),
      };
    };
    const home = side(g.home, true);
    const away = side(g.away, false);
    const notes: string[] = [];
    for (const s of [home, away]) {
      if (s.qbChange && s.qb.qb) notes.push(`${s.team} start${s.qb.source === "games file" ? "s" : "s, by the depth chart,"} ${s.qb.qb.name} at quarterback after ${s.prevQb?.name ?? "a different starter"} started its last game.`);
      if (s.qb.note) notes.push(s.qb.note);
    }
    if (f.missingStadium) notes.push("The stadium is not in the site's table, so travel is counted as zero.");
    const pred = predict(fit, f);
    matchups.push({
      id: g.id,
      season: g.season,
      week: g.week,
      type: g.type,
      day: g.day,
      kickoff: Number.isFinite(g.kickoff) ? g.kickoff : null,
      home,
      away,
      neutral: g.neutral,
      div: g.div,
      stadiumId: g.stadiumId,
      stadium: g.stadium,
      roof: g.roof,
      played: played(g),
      homeScore: g.homeScore,
      awayScore: g.awayScore,
      model: { home: pred.home, margin: pred.margin },
      eloHome: eloChance(f),
      market: { home: marketChance(g.homeMl, g.awayMl), spread: g.spread, total: g.total, homeMl: g.homeMl, awayMl: g.awayMl },
      firstSpread: firstSpread[g.id] ?? null,
      notes,
    });
  }
  matchups.sort((a, b) => (a.kickoff ?? 0) - (b.kickoff ?? 0) || a.id.localeCompare(b.id));

  // What moved.
  const elo: Mover[] = teams
    .filter((t) => t.eloBefore != null && t.games.some((x) => x.week === lastPlayedWeek && x.pts != null))
    .map((t) => ({ team: t.team, size: t.elo - (t.eloBefore ?? t.elo), text: `${t.team} Elo ${signed(t.elo - (t.eloBefore ?? t.elo), 0)} to ${Math.round(t.elo)} after week ${lastPlayedWeek}` }))
    .sort((a, b) => Math.abs(b.size) - Math.abs(a.size))
    .slice(0, 6);
  const epa: Mover[] = teams
    .filter((t) => t.ranks.net != null && t.netRankBefore != null && t.ranks.net !== t.netRankBefore)
    .map((t) => ({ team: t.team, size: (t.netRankBefore ?? 0) - (t.ranks.net ?? 0), text: `${t.team} net EPA rank ${t.netRankBefore} → ${t.ranks.net}` }))
    .sort((a, b) => Math.abs(b.size) - Math.abs(a.size))
    .slice(0, 6);
  const lines = matchups
    .filter((m) => m.market.spread != null && m.firstSpread != null && m.market.spread !== m.firstSpread)
    .map((m) => {
      const fav = (s: number) => (s > 0 ? `${m.home.team} by ${Math.abs(s)}` : s < 0 ? `${m.away.team} by ${Math.abs(s)}` : "even");
      return { id: m.id, size: Math.abs((m.market.spread ?? 0) - (m.firstSpread ?? 0)), text: `${m.away.team} at ${m.home.team}: spread ${fav(m.firstSpread!)} → ${fav(m.market.spread!)}` };
    })
    .sort((a, b) => b.size - a.size);
  const qb = matchups.flatMap((m) => [m.home, m.away].filter((s) => s.qbChange || (s.qb.injury && OUT_STATUS.test(s.qb.injury))).map((s) => ({ team: s.team, text: s.qbChange ? `${s.team}: ${s.qb.qb?.name ?? "unknown"} starts after ${s.prevQb?.name ?? "a different starter"}` : `${s.team}: ${s.qb.qb?.name} listed ${s.qb.injury?.toLowerCase()}` })));
  const inj = matchups.flatMap((m) => [m.home, m.away].flatMap((s) => s.out.filter((i) => ["QB", "RB", "WR", "TE"].includes(i.pos)).map((i) => ({ team: s.team, text: `${i.name} (${s.team} ${i.pos}) ${i.status.toLowerCase()}${i.injury ? `, ${i.injury.toLowerCase()}` : ""}` }))));

  const injuryWeeks = injuries.map((i) => i.week);
  return {
    season,
    week,
    lastPlayedWeek,
    matchups,
    teams,
    moved: { week: lastPlayedWeek, elo, epa, lines, qb, injuries: inj },
    results: seasonGames.filter(played).map((g) => ({ id: g.id, week: g.week, home: g.home, away: g.away, homeScore: g.homeScore!, awayScore: g.awayScore!, close: marketChance(g.homeMl, g.awayMl), ...(g.neutral ? { neutral: true as const } : {}) })),
    depthAt: depth?.at || null,
    injuryWeek: injuryWeeks.length ? Math.max(...injuryWeeks) : null,
    leftOut: args.leftOut ?? [],
    firstSpread,
    report: injuries,
    chart: depth ? Object.fromEntries(teamsNow.map((t) => [t, Object.fromEntries((["QB", "RB", "WR", "TE"] as const).map((pos) => [pos, depthOrder(depth, t, pos).slice(0, 6)]))])) : undefined,
  };
}

// ---------------------------------------------------------------- weather (Open-Meteo)

export type Weather = { tempF: number | null; windMph: number | null; gustMph: number | null; precipChance: number | null; precipIn: number | null; hour: string };

/** Outdoor games (or a retractable roof) with a known stadium, not yet played and kicking off within `days`. */
export function weatherTargets(matchups: Matchup[], now: number, days = 7): Matchup[] {
  return matchups.filter((m) => !m.played && m.kickoff != null && m.kickoff > now - 3 * 3600_000 && m.kickoff - now < days * 86400_000 && STADIUMS[m.stadiumId] && !/^(dome|closed)$/i.test(m.roof));
}

export function weatherUrl(targets: Matchup[]): string | null {
  if (!targets.length) return null;
  const at = targets.map((m) => STADIUMS[m.stadiumId]);
  const days = targets.map((m) => new Date(m.kickoff!).toISOString().slice(0, 10)).sort();
  const last = new Date(Date.parse(days[days.length - 1]) + 86400_000).toISOString().slice(0, 10);
  return `https://api.open-meteo.com/v1/forecast?latitude=${at.map((s) => s.lat).join(",")}&longitude=${at.map((s) => s.lon).join(",")}&hourly=temperature_2m,precipitation_probability,precipitation,wind_speed_10m,wind_gusts_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=GMT&start_date=${days[0]}&end_date=${last}`;
}

type Hourly = { time?: string[]; temperature_2m?: Array<number | null>; precipitation_probability?: Array<number | null>; precipitation?: Array<number | null>; wind_speed_10m?: Array<number | null>; wind_gusts_10m?: Array<number | null> };

/** The forecast at kickoff for each target (the hour that contains kickoff), keyed by game id. */
export function parseWeather(body: unknown, targets: Matchup[]): Record<string, Weather> {
  const list = (Array.isArray(body) ? body : body && typeof body === "object" ? [body] : []) as Array<{ hourly?: Hourly }>;
  const out: Record<string, Weather> = {};
  targets.forEach((m, i) => {
    const h = list[i]?.hourly;
    if (!h?.time?.length || m.kickoff == null) return;
    const hour = new Date(Math.floor(m.kickoff / 3600_000) * 3600_000).toISOString().slice(0, 13);
    const k = h.time.findIndex((t) => t.slice(0, 13) === hour);
    if (k < 0) return;
    const v = (a: Array<number | null> | undefined) => (a && typeof a[k] === "number" && Number.isFinite(a[k]) ? (a[k] as number) : null);
    out[m.id] = { tempF: v(h.temperature_2m), windMph: v(h.wind_speed_10m), gustMph: v(h.wind_gusts_10m), precipChance: v(h.precipitation_probability), precipIn: v(h.precipitation), hour: `${hour}:00Z` };
  });
  return out;
}

// ---------------------------------------------------------------- Kalshi and Polymarket (stored by the site)

export type BetRow = { venue: string; id: string; event: string; outcome: string; other: string; price: number | null; bid: number | null; ask: number | null; change_day: number | null; closes_at: string | null; seen_at: string | null; url: string };
export type ExchangePrice = { /** bets11: the market's own id (the exchange closing line, nfl-exchange-close.ts). */ id?: string; home: number; price: number; side: string; bid: number | null; ask: number | null; changeDay: number | null; homeChangeDay: number | null; seenAt: string | null; url: string };

/** Kalshi's codes where they differ from nflverse's. */
const KALSHI_ALIAS: Record<string, string> = { JAC: "JAX", WSH: "WAS", LAR: "LA", LVR: "LV", KCC: "KC", GBP: "GB", NOS: "NO", NEP: "NE", SFO: "SF", TBB: "TB" };
/** Every code Kalshi may write for a team in a ticker (algo27, game-start.server.ts), from any of them: the season file writes WSH and LAR where the schedule writes WAS and LA (algo28). */
export const kalshiCodes = (team: string): string[] => {
  const own = KALSHI_ALIAS[team] ?? team;
  return [own, ...Object.entries(KALSHI_ALIAS).flatMap(([theirs, ours]) => (ours === own ? [theirs] : []))];
};
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** A Kalshi NFL game market id (KXNFLGAME-26DEC06DETATL-DET): the Eastern day, the pair code and the team the market is on. */
export function parseKalshiGameId(id: string): { day: string; pair: string; team: string } | null {
  const m = /^KXNFLGAME-(\d{2})([A-Z]{3})(\d{2})([A-Z]+)-([A-Z]+)$/.exec(id);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2]);
  if (month < 0) return null;
  return { day: `20${m[1]}-${String(month + 1).padStart(2, "0")}-${m[3]}`, pair: m[4], team: KALSHI_ALIAS[m[5]] ?? m[5] };
}

const nickOf = (abbr: string) => TEAMS.find((t) => t.abbr === abbr)?.nick ?? "";

/** The stored Kalshi and Polymarket prices for each matchup, as the home side's chance to win. */
export function exchangePrices(rows: BetRow[], matchups: Matchup[]): Record<string, { kalshi: ExchangePrice | null; polymarket: ExchangePrice | null }> {
  const out: Record<string, { kalshi: ExchangePrice | null; polymarket: ExchangePrice | null }> = {};
  for (const m of matchups) {
    const H = m.home.team;
    const A = m.away.team;
    let kalshi: ExchangePrice | null = null;
    let polymarket: ExchangePrice | null = null;
    for (const r of rows) {
      if (r.price == null || !(r.price > 0 && r.price < 1)) continue;
      if (r.venue === "kalshi") {
        const k = parseKalshiGameId(r.id);
        if (!k || k.day !== m.day) continue;
        const team = k.team;
        if (team !== H && team !== A) continue;
        const pair = k.pair.replace(/JAC/g, "JAX").replace(/WSH/g, "WAS");
        if (!(pair.includes(H) && pair.includes(A))) continue;
        const cand: ExchangePrice = { id: r.id, home: team === H ? r.price : 1 - r.price, price: r.price, side: team, bid: r.bid, ask: r.ask, changeDay: r.change_day, homeChangeDay: r.change_day == null ? null : team === H ? r.change_day : -r.change_day, seenAt: r.seen_at, url: r.url };
        // Prefer the home side's own market when both are stored.
        if (!kalshi || team === H) kalshi = cand;
      } else if (r.venue === "polymarket") {
        const hn = nickOf(H);
        const an = nickOf(A);
        if (!hn || !an || r.event.includes(":")) continue;
        const sides = new Set([r.outcome, r.other]);
        if (!sides.has(hn) || !sides.has(an)) continue;
        const closes = r.closes_at ? Date.parse(r.closes_at) : NaN;
        if (m.kickoff != null && Number.isFinite(closes) && (closes < m.kickoff - 86400_000 || closes > m.kickoff + 4 * 86400_000)) continue;
        polymarket = { id: r.id, home: r.outcome === hn ? r.price : 1 - r.price, price: r.price, side: r.outcome === hn ? H : A, bid: r.bid, ask: r.ask, changeDay: r.change_day, homeChangeDay: r.change_day == null ? null : r.outcome === hn ? r.change_day : -r.change_day, seenAt: r.seen_at, url: r.url };
      }
    }
    out[m.id] = { kalshi, polymarket };
  }
  return out;
}

// ---------------------------------------------------------------- the forward record (2026-12-05-nfl-game-model-forward)

export const FORWARD_FROM = { season: 2026, week: 14 } as const;
export const FORWARD_LOCK_MS = 3600_000;
export const FORWARD_AHEAD_MS = 7 * 86400_000;
export const FORWARD_DECIDE_AT = 400;

export type ForwardRow = {
  id: string;
  season: number;
  week: number;
  kickoff: number;
  home: string;
  away: string;
  writtenAt: number;
  model: { home: number; margin: number };
  market: { home: number | null; spread: number | null };
  kalshi: number | null;
  polymarket: number | null;
  qbSource: { home: QbSource; away: QbSource };
};

/** Writes or rewrites rows for games in the window; a row is locked from an hour before kickoff. Returns the rows changed. */
export function forwardWrite(rows: Record<string, ForwardRow>, matchups: Matchup[], prices: Record<string, { kalshi: ExchangePrice | null; polymarket: ExchangePrice | null }>, now: number): number {
  let changed = 0;
  for (const m of matchups) {
    if (m.played || m.kickoff == null || !m.model) continue;
    if (m.season < FORWARD_FROM.season || (m.season === FORWARD_FROM.season && m.week < FORWARD_FROM.week)) continue;
    if (now >= m.kickoff - FORWARD_LOCK_MS || m.kickoff - now > FORWARD_AHEAD_MS) continue;
    rows[m.id] = {
      id: m.id, season: m.season, week: m.week, kickoff: m.kickoff, home: m.home.team, away: m.away.team, writtenAt: now,
      model: { home: m.model.home, margin: m.model.margin },
      market: { home: m.market.home, spread: m.market.spread },
      kalshi: prices[m.id]?.kalshi?.home ?? null,
      polymarket: prices[m.id]?.polymarket?.home ?? null,
      qbSource: { home: m.home.qb.source, away: m.away.qb.source },
    };
    changed++;
  }
  return changed;
}

export type ForwardTally = { written: number; graded: number; withMarket: number; ties: number; modelLogLoss: number | null; marketLogLoss: number | null; modelBrier: number | null; marketBrier: number | null; status: "filling in"; need: number; /** accuracy2: closing-line value, described only (nfl-clv.ts). */ clv?: ClvSummary };

const ll = (p: number, y: number) => {
  const q = Math.min(1 - 1e-6, Math.max(1e-6, p));
  return -(y * Math.log(q) + (1 - y) * Math.log(1 - q));
};

/** Grades locked rows against final scores. Decides nothing until the registered count is reached. */
export function forwardTally(rows: Record<string, ForwardRow>, results: NflCore["results"]): ForwardTally {
  const final = new Map(results.map((r) => [r.id, r]));
  let graded = 0, withMarket = 0, ties = 0;
  let mLL = 0, kLL = 0, mB = 0, kB = 0, mLLAll = 0, mBAll = 0;
  for (const row of Object.values(rows)) {
    const r = final.get(row.id);
    if (!r) continue;
    if (r.homeScore === r.awayScore) {
      ties++;
      continue;
    }
    const y = r.homeScore > r.awayScore ? 1 : 0;
    graded++;
    mLLAll += ll(row.model.home, y);
    mBAll += (row.model.home - y) ** 2;
    if (row.market.home != null) {
      withMarket++;
      mLL += ll(row.model.home, y);
      kLL += ll(row.market.home, y);
      mB += (row.model.home - y) ** 2;
      kB += (row.market.home - y) ** 2;
    }
  }
  return {
    written: Object.keys(rows).length,
    graded,
    withMarket,
    ties,
    modelLogLoss: withMarket ? mLL / withMarket : graded ? mLLAll / graded : null,
    marketLogLoss: withMarket ? kLL / withMarket : null,
    modelBrier: withMarket ? mB / withMarket : graded ? mBAll / graded : null,
    marketBrier: withMarket ? kB / withMarket : null,
    status: "filling in",
    need: FORWARD_DECIDE_AT,
  };
}

export type { Features };
