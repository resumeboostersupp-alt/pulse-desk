// Context for each NFL player prop on the props page: how the player has been used lately (last game, last three,
// season), what the opponent's defense has given up to his position, the weather at kickoff, injuries, and the
// sportsbook's line where the site has stored one. Pure arithmetic over stored figures, shared by the page, its loader
// and the forward record of register entry 2026-12-07-props-usage-matchup-forward.
//
// Everything here is context about games already played, or a forecast from its named source. Untested: shown as
// context, not used in any score, except the one frozen rule (agreeSide) that the forward record writes down.
import type { DefCell, DefStat, PlayerUse, WeekUse } from "./outside/nflverse-props.ts";
import { unpackWeek } from "./outside/nflverse-props.ts";
import type { Pos } from "./outside/nflverse-usage.ts";

export type PropStatId = "rush" | "recyds" | "rec";

/** The register entry whose frozen rule `agreeSide` is. */
export const AGREE_REGISTER_ID = "2026-12-07-props-usage-matchup-forward";
export const AGREE_VERSION = "agree-v1";

// ---------------------------------------------------------------- names and teams

/** nflverse's team codes; ESPN and the exchange spell four teams differently. */
const CANON: Record<string, string> = { LAR: "LA", WSH: "WAS", JAC: "JAX", LVR: "LV", ARZ: "ARI" };
export const canonTeam = (abbr: string | null | undefined) => {
  const a = String(abbr ?? "").trim().toUpperCase();
  return CANON[a] ?? a;
};

/** "Marvin Mims Jr." and "Marvin Mims" are one player; the same rule as the usage reader. */
export const playerKey = (name: string | null | undefined) =>
  String(name ?? "")
    .toLowerCase()
    .replace(/[.'’`,]/g, "")
    .replace(/-/g, " ")
    .replace(/\s+(jr|sr|ii|iii|iv|v)$/i, "")
    .replace(/\s+/g, " ")
    .trim();

/** "KC at LAR" into its two teams, nflverse spelling. */
export function teamsOfLabel(label: string | null | undefined): { away: string; home: string } | null {
  const m = String(label ?? "").match(/^\s*([A-Z]{2,4})\s+(?:at|@)\s+([A-Z]{2,4})\s*$/);
  return m ? { away: canonTeam(m[1]), home: canonTeam(m[2]) } : null;
}

// ---------------------------------------------------------------- usage trends

export type Dir = "up" | "down" | "flat";

/** Last game, mean of the last three, and the season, with the direction of the last three against the season. */
export type Trend = { last1: number | null; last3: number | null; season: number | null; dir: Dir | null };

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const mean = (xs: Array<number | null>) => {
  const v = xs.filter(ok);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const round = (x: number | null, d = 3) => (ok(x) ? Math.round(x * 10 ** d) / 10 ** d : null);

/**
 * Up when the last three are at least `minGap` above the season and at least 10% above it; down the mirror; flat
 * otherwise; null when either side is missing. The same test the forward record uses (with minGap 0.03 on shares).
 */
export function dirOf(last3: number | null, season: number | null, minGap: number): Dir | null {
  if (!ok(last3) || !ok(season)) return null;
  const gap = last3 - season;
  if (gap >= minGap && last3 >= season * 1.1) return "up";
  if (gap <= -minGap && last3 <= season * 0.9) return "down";
  return "flat";
}

const trend = (weeks: WeekUse[], pick: (w: WeekUse) => number | null, season: number | null, minGap: number, d = 3): Trend => {
  const last1 = weeks.length ? pick(weeks[weeks.length - 1]) : null;
  const last3 = mean(weeks.slice(-3).map(pick));
  return { last1: round(last1, d), last3: round(last3, d), season: round(season, d), dir: dirOf(last3, season, minGap) };
};

/** Red-zone touches (carries plus targets inside the opponent's 20) per game from the site's box scores, oldest first. */
export type RedZone = { weeks: Array<{ w: number; rz: number }>; throughWeek: number };

export type PlayerContext = {
  key: string;
  name: string;
  team: string;
  pos: Pos;
  games: number;
  snap: Trend;
  /** Share of team targets; share of team carries; share of team air yards. */
  tShare: Trend;
  cShare: Trend;
  aShare: Trend;
  /** Average depth of target: air yards per target. */
  adot: Trend;
  /** Quarterbacks: pass attempts per game, and rush attempts per game (nflverse counts scrambles with designed runs). */
  att: Trend;
  qbRush: Trend;
  /** Red-zone touches per game, from this site's box scores (they can trail nflverse by a week). */
  rz: Trend | null;
  rzThrough: number | null;
  /** The last six games, oldest first, for the small chart. */
  spark: Array<{ w: number; opp: string; snap: number | null; tShare: number | null; cShare: number | null }>;
  /** The latest injury report line for him, if any. */
  status: string | null;
  injury: string | null;
};

export type InjuryLine = { name: string; team: string; pos: string; status: string; injury: string };

/** One player's context from his stored usage, his box-score red-zone touches and the injury report. */
export function playerContext(use: PlayerUse, redZone: RedZone | null, injuries: InjuryLine[]): PlayerContext {
  const weeks = use.weeks.map(unpackWeek);
  const s = use.season;
  const g = s.games || null;
  const airPerTgt = (w: WeekUse) => (w.tgt > 0 ? w.air / w.tgt : null);
  const last3Weeks = weeks.slice(-3);
  const l3Tgt = last3Weeks.reduce((a, w) => a + w.tgt, 0);
  const adot: Trend = {
    last1: round(weeks.length ? airPerTgt(weeks[weeks.length - 1]) : null, 1),
    last3: round(l3Tgt > 0 ? last3Weeks.reduce((a, w) => a + w.air, 0) / l3Tgt : null, 1),
    season: round(s.tgt > 0 ? s.air / s.tgt : null, 1),
    dir: null,
  };
  adot.dir = dirOf(adot.last3, adot.season, 1.5);
  let rz: Trend | null = null;
  if (redZone && redZone.weeks.length) {
    const list = redZone.weeks;
    const last1 = list[list.length - 1].rz;
    const last3 = mean(list.slice(-3).map((x) => x.rz));
    const season = mean(list.map((x) => x.rz));
    rz = { last1, last3: round(last3, 2), season: round(season, 2), dir: dirOf(last3, season, 0.75) };
  }
  const key = playerKey(use.name);
  const hurt = injuries.find((i) => canonTeam(i.team) === canonTeam(use.team) && playerKey(i.name) === key && i.status);
  return {
    key,
    name: use.name,
    team: canonTeam(use.team),
    pos: use.pos,
    games: s.games,
    snap: trend(weeks, (w) => w.snap, s.snap, 0.05),
    tShare: trend(weeks, (w) => w.tShare, s.teamTgt > 0 ? s.tgt / s.teamTgt : null, 0.03),
    cShare: trend(weeks, (w) => w.cShare, s.teamCar > 0 ? s.car / s.teamCar : null, 0.03),
    aShare: trend(weeks, (w) => w.aShare, s.teamAir > 0 ? s.air / s.teamAir : null, 0.03),
    adot,
    att: trend(weeks, (w) => w.att, g ? s.att / g : null, 3, 1),
    qbRush: trend(weeks, (w) => (use.pos === "QB" ? w.car : null), use.pos === "QB" && g ? s.car / g : null, 1, 1),
    rz,
    rzThrough: redZone?.throughWeek ?? null,
    spark: weeks.map((w) => ({ w: w.w, opp: w.opp, snap: w.snap, tShare: w.tShare, cShare: w.cShare })),
    status: hurt?.status ?? null,
    injury: hurt?.injury || null,
  };
}

// ---------------------------------------------------------------- defense against the position

/** The defense stat that matches each prop. */
export const STAT_FOR: Record<PropStatId, DefStat> = { rush: "rushYds", recyds: "recYds", rec: "rec" };
export const DEF_WORDS: Record<DefStat, string> = { rushYds: "rushing yds", recYds: "receiving yds", rec: "catches", td: "TDs", passYds: "passing yds", passTd: "passing TDs" };

export type Matchup = { opp: string; pos: Pos; stat: DefStat; perGame: number; last4: number; rank: number | null; ratio: number | null; games: number; teams: number; tdPerGame: number; tdRank: number | null };

export function matchupFor(cells: Record<string, Partial<Record<Pos, DefCell>>> | null | undefined, opp: string, pos: Pos, stat: DefStat, teams: number): Matchup | null {
  const cell = cells?.[canonTeam(opp)]?.[pos];
  if (!cell || !cell.games) return null;
  return { opp: canonTeam(opp), pos, stat, perGame: cell.season[stat], last4: cell.last4[stat], rank: cell.rank[stat] ?? null, ratio: cell.ratio[stat] ?? null, games: cell.games, teams, tdPerGame: cell.season.td, tdRank: cell.rank.td ?? null };
}

/** "Soft" when the defense gives up the most (top third of ranks), "tough" for the bottom third, else "average". */
export function matchupWord(rank: number | null, teams: number): "soft" | "average" | "tough" | null {
  if (rank == null || !(teams > 0)) return null;
  if (rank <= Math.round(teams * (10 / 32))) return "soft";
  if (rank > teams - Math.round(teams * (10 / 32))) return "tough";
  return "average";
}

// ---------------------------------------------------------------- weather and injuries

export type KickoffWeather = { tempF: number | null; windMph: number | null; gustMph: number | null; precipChance: number | null; precipIn: number | null; hour: string };

/** Chips for kickoff weather: "Indoors" under a fixed or closed roof; else wind, rain or snow chance and temperature, with "–" for a missing figure. */
export function weatherChips(roof: string | null | undefined, w: KickoffWeather | null | undefined): string[] {
  if (/^(dome|closed)$/i.test(String(roof ?? "").trim())) return ["Indoors"];
  if (!w) return ["Weather –"];
  const cold = ok(w.tempF) && w.tempF <= 34;
  return [
    `Wind ${ok(w.windMph) ? Math.round(w.windMph) : "–"} mph${ok(w.gustMph) && ok(w.windMph) && w.gustMph - w.windMph >= 8 ? ` (gusts ${Math.round(w.gustMph)})` : ""}`,
    `${cold ? "Snow/rain" : "Rain"} ${ok(w.precipChance) ? `${Math.round(w.precipChance)}%` : "–"}`,
    `${ok(w.tempF) ? Math.round(w.tempF) : "–"}°F`,
  ];
}

/** Whether a kickoff forecast is notable for passing and kicking: wind of 15 mph or more, or a 50% or higher chance of rain or snow. Display only. */
export const roughWeather = (w: KickoffWeather | null | undefined) => !!w && ((ok(w.windMph) && w.windMph >= 15) || (ok(w.precipChance) && w.precipChance >= 50));

/** Teammates who matter to a prop: skill players listed Out or Doubtful on his team, other than him. */
export function teammatesOut(out: InjuryLine[], team: string, self: string): string[] {
  const me = playerKey(self);
  return out
    .filter((i) => canonTeam(i.team) === canonTeam(team) && ["QB", "RB", "WR", "TE"].includes(i.pos) && playerKey(i.name) !== me && /^(out|doubtful)/i.test(i.status))
    .map((i) => `${i.name} (${i.pos}, ${i.status.toLowerCase()})`);
}

// ---------------------------------------------------------------- the frozen forward rule

/** The share that drives each prop: carries for rushing yards, targets for receiving yards and catches. */
export const SHARE_FOR: Record<PropStatId, "cShare" | "tShare"> = { rush: "cShare", recyds: "tShare", rec: "tShare" };

export type AgreeInputs = {
  stat: PropStatId;
  pos: Pos | null;
  /** The player's games this season, and his share over the last three and the season. */
  games: number;
  last3: number | null;
  season: number | null;
  /** The opponent's rank for the prop's stat against his position (1 = gave up the most), its games and the number of teams ranked. */
  rank: number | null;
  defGames: number;
  teams: number;
};

/**
 * Register entry 2026-12-07-props-usage-matchup-forward, version agree-v1. "up" when the player's share for the
 * prop (carries for rushing yards, targets for receiving yards and catches) over his last three games is at least 3
 * points and 10% above his season share AND the opponent ranks 1-10 of 32 in that stat given up to his position;
 * "down" for the mirror (3 points and 10% below, rank 23-32). Needs RB, WR or TE, 4 games for him and 4 for the
 * defense, and all 32 defenses ranked (with fewer, the top and bottom thirds are scaled). Else null.
 */
export function agreeSide(x: AgreeInputs): "up" | "down" | null {
  if (!x.pos || x.pos === "QB" || x.games < 4 || x.defGames < 4 || x.rank == null || !(x.teams >= 30)) return null;
  const dir = dirOf(x.last3, x.season, 0.03);
  const word = matchupWord(x.rank, x.teams);
  if (dir === "up" && word === "soft") return "up";
  if (dir === "down" && word === "tough") return "down";
  return null;
}

/** The fixed nudge the forward record scores: the exchange's mid moved 0.15 on the log-odds scale toward the agreed side. */
export const NUDGE = 0.15;
export function nudged(mid: number, side: "up" | "down"): number {
  const p = Math.min(0.999, Math.max(0.001, mid));
  const x = Math.log(p / (1 - p)) + (side === "up" ? NUDGE : -NUDGE);
  return 1 / (1 + Math.exp(-x));
}

// ---------------------------------------------------------------- the model's label

export type ModelLabel = { short: string; long: string };

/**
 * How the page must label the site's own projection, from the registered verdicts: never as a pick. The season-history
 * model lost to the exchange head to head; the fuller model (2026-12-02-props-model-gate) is not built or judged.
 */
export function modelLabel(headToHead: { crowd: number | null; ours: number | null }, gateVerdict: string): ModelLabel {
  const lost = ok(headToHead.crowd) && ok(headToHead.ours) && headToHead.ours >= headToHead.crowd;
  const gate = gateVerdict === "passed" ? "passed" : gateVerdict === "did not pass" ? "did not pass" : "still untested";
  if (lost) return { short: "Did not beat the market", long: `The site's season-history model scored worse than the exchange head to head (${headToHead.ours!.toFixed(3)} against ${headToHead.crowd!.toFixed(3)}, lower is better); the fuller model gate is ${gate}. Shown as context, never as a pick.` };
  return { short: "Untested", long: `Untested — shown as context, not used in any score. The fuller model gate is ${gate}.` };
}

/**
 * How old a stored sportsbook line is, in words, once it is older than the collector's refresh (nfl2, 2026-12-20): the
 * props-book step re-reads a game's lines on every collector run while kickoff is 2 to 36 hours away and stops 2 hours
 * before kickoff, so a line read over an hour ago is not the book's line now. Null while it is fresh; "time not
 * stored" when the reading has no time.
 */
export const BOOK_REFRESH_MS = 60 * 60_000;
export function bookAge(at: string | null | undefined, now: number): string | null {
  const t = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(t)) return "time not stored";
  const age = now - t;
  if (age <= BOOK_REFRESH_MS) return null;
  const h = age / 3600_000;
  return h < 48 ? `read ${Math.round(h)} h ago` : `read ${Math.round(h / 24)} days ago`;
}
