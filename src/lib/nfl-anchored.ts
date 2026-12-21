// The market-anchored NFL figure of register entry 2026-12-06-nfl-game-anchored-forward. It starts from the betting
// market's own win chance (the two moneylines with the margin removed) and moves it only by small fixed amounts for
// news the market may not have fully priced when the line was read: a new starting quarterback, starters out, a short
// week or a bye, crossing time zones eastward for an early kickoff, and high wind or likely rain or snow at an
// outdoor kickoff. Every amount is fixed here before any graded game; nothing is fitted to outcomes. The total move is
// capped at 5 points of chance either way. The closing line is very hard to beat, and this figure is expected to lose
// to it or tie; it is written down before each kickoff and judged against the market by log loss and Brier.
//
// Pure: the page, the forward record and the tests call the same functions.
import { clustered, logLoss, normalCdf, reliability, seeded, type Band } from "./nfl-game-model.ts";
import type { Matchup, NflCore, Weather } from "./nfl-data.ts";
import { STADIUMS } from "./nfl-stadiums.ts";
import { signedMinus } from "./signed-text.ts";

export const ANCHORED_ID = "2026-12-06-nfl-game-anchored-forward";

/** The fixed amounts (points of home margin unless named otherwise). Registered; never tuned. */
export const ANCHOR = {
  /** Standard deviation of an NFL margin around the line, used to turn a chance into points and back. */
  sd: 13.5,
  /** The most the figure may differ from the market's chance, either way. */
  cap: 0.05,
  /** A side starting a different quarterback from its last game. */
  qbChange: 1.5,
  /** Each of a side's starting RB, two top WRs and top TE listed Out or Doubtful; capped per side. */
  skillOut: 0.5,
  skillCap: 1.0,
  /** A side on 5 or fewer days' rest when the other has 6 or more. */
  shortWeek: 0.5,
  /** A side on 13 or more days' rest (a bye) when the other has 9 or fewer. */
  bye: 0.5,
  /** The away side crossing 2 or more time zones eastward to a kickoff before 2 p.m. at the stadium. */
  eastEarly: 0.5,
  /** Wind at kickoff of 20 mph or more, or a 60% or higher chance of rain or snow, at an outdoor kickoff: the margin is shrunk by this factor. */
  windMph: 20,
  precipChance: 60,
  weatherShrink: 0.95,
} as const;

/** Standard time offset from UTC of each team's home stadium (the body clock the team travels from). */
export const TEAM_TZ: Record<string, number> = {
  ATL: -5, BAL: -5, BUF: -5, CAR: -5, CIN: -5, CLE: -5, DET: -5, IND: -5, JAX: -5, MIA: -5, NE: -5, NYG: -5, NYJ: -5, PHI: -5, PIT: -5, TB: -5, WAS: -5,
  CHI: -6, DAL: -6, GB: -6, HOU: -6, KC: -6, MIN: -6, NO: -6, TEN: -6,
  ARI: -7, DEN: -7,
  LA: -8, LAC: -8, LV: -8, SEA: -8, SF: -8,
};

/** The stadium's standard offset: the home team's, or at a neutral site the stadium's longitude band. Null if unknown. */
export function siteTz(m: Pick<Matchup, "neutral" | "stadiumId" | "home">): number | null {
  if (!m.neutral) return TEAM_TZ[m.home.team] ?? null;
  const s = STADIUMS[m.stadiumId];
  return s ? Math.round(s.lon / 15) || 0 : null;
}

/** Inverse of the standard normal CDF (Acklam's rational approximation, relative error under 1.2e-9). */
export function normalInv(p: number): number {
  if (!(p > 0 && p < 1)) return p <= 0 ? -Infinity : Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) return -normalInv(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * One variable on a matchup. `used`: whether it moves the market-anchored figure (with `points` of home margin, 0 when
 * the rule did not fire). Context chips are shown only; `value` is "–" when the input is missing.
 */
export type Chip = { key: string; label: string; value: string; used: boolean; points: number; source: string; tone: "home" | "away" | "neutral" };

export type Anchored = {
  /** The market's home chance; null when no moneylines are stored (then no figure is made). */
  market: number | null;
  /** The market-anchored home chance, or null with no market. */
  home: number | null;
  /** home minus market, in chance (0.03 = 3 points). */
  gap: number | null;
  /** Home margin points added before the weather shrink, and the shrink applied (1 = none). */
  points: number;
  shrink: number;
  capped: boolean;
  chips: Chip[];
};

const signedPts = (x: number) => `${signedMinus(x, 1)}`;
const ordinal = (x: number) => `${x}${x % 100 >= 11 && x % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][x % 10] ?? "th"}`;
const isIndoor = (roof: string) => /^(dome|closed)$/i.test(roof);
const isOutdoor = (roof: string) => /^(outdoors|open)$/i.test(roof);

/** The stadium-local hour of kickoff (by the standard offset), or null. */
export function localHour(kickoff: number | null, tz: number | null): number | null {
  if (kickoff == null || tz == null) return null;
  return (((new Date(kickoff).getUTCHours() + tz) % 24) + 24) % 24;
}

/**
 * The hour of kickoff on a team's own clock, daylight time included (nfl2, 2026-12-20). localHour above works by the
 * standard offset, which is the registered rule for whether the early-kickoff chip fires (kept as it is: no kickoff
 * hour lands on the other side of its 14:00 bar either way); the words on the chip used it too and read an hour early
 * from September to the first Sunday of November ("kickoff 9:00 on SEA's body clock" for a 10:00 start). Arizona keeps
 * standard time all year.
 */
export function clockHour(kickoff: number | null, tz: number | null, team: string): number | null {
  const h = localHour(kickoff, tz);
  if (h == null || kickoff == null) return null;
  const ny = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(new Date(kickoff)));
  const dst = ((new Date(kickoff).getUTCHours() - 5 + 24) % 24) !== ny;
  return dst && team !== "ARI" ? (h + 1) % 24 : h;
}

/** The market-anchored figure and every variable chip for one matchup. */
export function anchoredFor(m: Matchup, weather: Weather | null | undefined): Anchored {
  const chips: Chip[] = [];
  let pts = 0;
  const H = m.home.team;
  const A = m.away.team;

  // Quarterback status.
  for (const [s, sign] of [[m.home, 1], [m.away, -1]] as const) {
    const qbName = s.qb.qb?.name ?? null;
    const fired = s.qbChange;
    const p = fired ? -sign * ANCHOR.qbChange : 0;
    pts += p;
    chips.push({
      key: `qb-${s.team}`,
      label: `${s.team} QB`,
      value: qbName ? `${qbName}${fired ? ` (new starter; last game ${s.prevQb?.name ?? "someone else"})` : ""}${s.qb.injury ? `, ${s.qb.injury.toLowerCase()}` : ""}${s.qb.source === "depth chart" ? ", by the depth chart" : ""}` : "–",
      used: true,
      points: p,
      source: "nflverse games file, depth chart and injury report",
      tone: fired ? (sign === 1 ? "away" : "home") : "neutral",
    });
  }

  // Starters out (RB1, WR1-2, TE1 by the depth chart) listed Out or Doubtful.
  for (const [s, sign] of [[m.home, 1], [m.away, -1]] as const) {
    const n = s.startersOut?.length ?? null;
    const p = n == null ? 0 : -sign * Math.min(ANCHOR.skillCap, n * ANCHOR.skillOut);
    pts += p;
    chips.push({
      key: `out-${s.team}`,
      label: `${s.team} starters out`,
      value: n == null ? "–" : n === 0 ? "none" : s.startersOut!.join(", "),
      used: true,
      points: p,
      source: "nflverse injury report and depth chart",
      tone: n ? (sign === 1 ? "away" : "home") : "neutral",
    });
  }

  // Rest: short week, bye.
  const hr = m.home.rest;
  const ar = m.away.rest;
  if (hr == null || ar == null) {
    chips.push({ key: "rest", label: "Rest", value: "–", used: true, points: 0, source: "nflverse games file", tone: "neutral" });
  } else {
    let p = 0;
    const why: string[] = [];
    const rule = (fires: boolean, by: number, text: string) => {
      if (!fires) return;
      p += by;
      why.push(text);
    };
    rule(hr <= 5 && ar >= 6, -ANCHOR.shortWeek, `${H} short week`);
    rule(ar <= 5 && hr >= 6, ANCHOR.shortWeek, `${A} short week`);
    rule(hr >= 13 && ar <= 9, ANCHOR.bye, `${H} off a bye`);
    rule(ar >= 13 && hr <= 9, -ANCHOR.bye, `${A} off a bye`);
    pts += p;
    chips.push({ key: "rest", label: "Rest", value: `${A} ${ar} days, ${H} ${hr} days${why.length ? ` (${why.join("; ")})` : ""}`, used: true, points: p, source: "nflverse games file", tone: p > 0 ? "home" : p < 0 ? "away" : "neutral" });
  }

  // Travel and time zones.
  const tzSite = siteTz(m);
  const tzAway = TEAM_TZ[A] ?? null;
  const hour = localHour(m.kickoff, tzSite);
  if (tzSite == null || tzAway == null) {
    chips.push({ key: "travel", label: "Travel", value: m.away.miles != null ? `${A} ${Math.round(m.away.miles).toLocaleString("en-US")} mi` : "–", used: true, points: 0, source: "stadium table (nfl-stadiums.ts)", tone: "neutral" });
  } else {
    const east = tzSite - tzAway;
    const fired = east >= 2 && hour != null && hour < 14;
    const p = fired ? ANCHOR.eastEarly : 0;
    pts += p;
    const zones = east === 0 ? "same time zone" : `${Math.abs(east)} time zone${Math.abs(east) === 1 ? "" : "s"} ${east > 0 ? "east" : "west"}`;
    const own = clockHour(m.kickoff, tzAway, A);
    const body = fired && own != null ? `, kickoff ${own}:${String(new Date(m.kickoff!).getUTCMinutes()).padStart(2, "0")} on ${A}'s body clock` : "";
    chips.push({ key: "travel", label: "Travel", value: `${A} ${m.away.miles != null ? `${Math.round(m.away.miles).toLocaleString("en-US")} mi, ` : ""}${zones}${body}`, used: true, points: p, source: "stadium table and team time zones", tone: fired ? "home" : "neutral" });
  }

  // Weather at kickoff.
  let shrink = 1;
  if (isIndoor(m.roof)) chips.push({ key: "weather", label: "Weather", value: "indoors", used: true, points: 0, source: "nflverse games file (roof)", tone: "neutral" });
  else if (!weather) chips.push({ key: "weather", label: "Weather", value: "–", used: true, points: 0, source: "Open-Meteo forecast", tone: "neutral" });
  else {
    const windy = weather.windMph != null && weather.windMph >= ANCHOR.windMph;
    const wet = weather.precipChance != null && weather.precipChance >= ANCHOR.precipChance;
    const fired = isOutdoor(m.roof) && (windy || wet);
    if (fired) shrink = ANCHOR.weatherShrink;
    const bits = [weather.tempF != null ? `${Math.round(weather.tempF)}°F` : null, weather.windMph != null ? `wind ${Math.round(weather.windMph)} mph` : null, weather.precipChance != null ? `${Math.round(weather.precipChance)}% rain or snow` : null].filter(Boolean);
    chips.push({ key: "weather", label: "Weather", value: `${bits.join(", ") || "–"}${!isOutdoor(m.roof) ? " (retractable roof: not used)" : ""}`, used: true, points: 0, source: "Open-Meteo forecast at kickoff", tone: "neutral" });
  }

  // Context only: EPA per play, Elo, the line move.
  const r = (x: number | null) => (x == null ? "–" : ordinal(x));
  chips.push({ key: "epa", label: "Net EPA/play rank", value: m.home.netRank == null && m.away.netRank == null ? "–" : `${A} ${r(m.away.netRank)}, ${H} ${r(m.home.netRank)}`, used: false, points: 0, source: "nflverse team statistics (last 20 games, recent weighted)", tone: "neutral" });
  chips.push({ key: "elo", label: "Elo", value: `${A} ${Math.round(m.away.elo)}, ${H} ${Math.round(m.home.elo)}`, used: false, points: 0, source: "the site's Elo from every game since 1999", tone: "neutral" });
  const moved = m.firstSpread != null && m.market.spread != null ? m.market.spread - m.firstSpread : null;
  chips.push({ key: "line", label: "Line move", value: moved == null ? "–" : moved === 0 ? "no move since first read" : `spread ${signedPts(moved)} toward ${moved > 0 ? H : A} since first read`, used: false, points: 0, source: "nflverse games file, first spread kept by the site", tone: "neutral" });

  const q = m.market.home;
  if (q == null || !(q > 0 && q < 1)) return { market: null, home: null, gap: null, points: pts, shrink, capped: false, chips };
  const m0 = ANCHOR.sd * normalInv(q);
  // With no rule firing the figure is the market's chance exactly (no round trip through the normal curve).
  const raw = pts === 0 && shrink === 1 ? q : normalCdf(((m0 + pts) * shrink) / ANCHOR.sd);
  const home = Math.min(q + ANCHOR.cap, Math.max(q - ANCHOR.cap, raw));
  return { market: q, home, gap: home - q, points: pts, shrink, capped: home !== raw, chips };
}

// ---------------------------------------------------------------- the forward record

/** The first week written: 2026 week 14, the same start as the frozen model's forward record. */
export const ANCHORED_FROM = { season: 2026, week: 14 } as const;
export const ANCHORED_LOCK_MS = 3600_000;
export const ANCHORED_AHEAD_MS = 7 * 86400_000;
export const ANCHORED_DECIDE_AT = 400;
export const ANCHORED_MIN_MOVED = 100;
/** The day after the 2027 regular season's last scheduled Sunday; the decision is made then if not before. */
export const ANCHORED_JUDGE_DATE = "2028-01-10";

export type AnchoredRow = {
  id: string;
  season: number;
  week: number;
  kickoff: number;
  home: string;
  away: string;
  writtenAt: number;
  market: number;
  anchored: number;
  points: number;
  shrink: number;
  fired: string[];
};

/** Writes or rewrites rows for games with a market chance in the window; a row is locked from an hour before kickoff. */
export function anchoredWrite(rows: Record<string, AnchoredRow>, matchups: Matchup[], figures: Record<string, Anchored>, now: number): number {
  let changed = 0;
  for (const m of matchups) {
    const a = figures[m.id];
    if (m.played || m.kickoff == null || !a || a.home == null || a.market == null) continue;
    if (m.season < ANCHORED_FROM.season || (m.season === ANCHORED_FROM.season && m.week < ANCHORED_FROM.week)) continue;
    if (now >= m.kickoff - ANCHORED_LOCK_MS || m.kickoff - now > ANCHORED_AHEAD_MS) continue;
    rows[m.id] = {
      id: m.id, season: m.season, week: m.week, kickoff: m.kickoff, home: m.home.team, away: m.away.team, writtenAt: now,
      market: a.market, anchored: a.home, points: a.points, shrink: a.shrink,
      fired: a.chips.filter((c) => c.used && c.points !== 0).map((c) => c.key).concat(a.shrink !== 1 ? ["weather"] : []),
    };
    changed++;
  }
  return changed;
}

export type AnchoredTally = {
  written: number;
  graded: number;
  /** Graded games where the figure differed from the market. */
  moved: number;
  ties: number;
  anchoredLogLoss: number | null;
  marketLogLoss: number | null;
  anchoredBrier: number | null;
  marketBrier: number | null;
  /** Mean (market log loss - anchored log loss) and its t, clustered by season-week. */
  diff: number | null;
  t: number | null;
  status: "filling in";
  need: number;
  judgeDate: string;
  bands: Band[];
  /** accuracy2: closing-line value, described only (nfl-clv.ts). */
  clv?: import("./nfl-clv.ts").ClvSummary;
};

type Graded = { row: AnchoredRow; y: number };

function gradedRows(rows: Record<string, AnchoredRow>, results: NflCore["results"]): { graded: Graded[]; ties: number } {
  const final = new Map(results.map((r) => [r.id, r]));
  const graded: Graded[] = [];
  let ties = 0;
  for (const row of Object.values(rows)) {
    const r = final.get(row.id);
    if (!r) continue;
    if (r.homeScore === r.awayScore) {
      ties++;
      continue;
    }
    graded.push({ row, y: r.homeScore > r.awayScore ? 1 : 0 });
  }
  return { graded, ties };
}

/** Grades locked rows against final scores. Decides nothing; the decision rule is in the register entry. */
export function anchoredTally(rows: Record<string, AnchoredRow>, results: NflCore["results"]): AnchoredTally {
  const { graded, ties } = gradedRows(rows, results);
  const n = graded.length;
  const mean = (f: (g: Graded) => number) => (n ? graded.reduce((s, g) => s + f(g), 0) / n : null);
  const c = n ? clustered(graded.map((g) => ({ v: logLoss(g.row.market, g.y) - logLoss(g.row.anchored, g.y), key: `${g.row.season}-${g.row.week}` }))) : null;
  return {
    written: Object.keys(rows).length,
    graded: n,
    moved: graded.filter((g) => Math.abs(g.row.anchored - g.row.market) > 1e-9).length,
    ties,
    anchoredLogLoss: mean((g) => logLoss(g.row.anchored, g.y)),
    marketLogLoss: mean((g) => logLoss(g.row.market, g.y)),
    anchoredBrier: mean((g) => (g.row.anchored - g.y) ** 2),
    marketBrier: mean((g) => (g.row.market - g.y) ** 2),
    diff: c ? c.mean : null,
    t: c ? c.t : null,
    status: "filling in",
    need: ANCHORED_DECIDE_AT,
    judgeDate: ANCHORED_JUDGE_DATE,
    bands: reliability(graded.map((g) => ({ p: g.row.anchored, y: g.y }))),
  };
}

/**
 * The registered placebo: each game's move from the market (anchored minus market, in chance) handed to another game of
 * the same season-week, 200 shuffles with fixed seeds. Returns the share of shuffles that would pass the bar
 * (mean difference > 0 at t >= 2); above 0.05 voids a pass.
 */
export function anchoredPlacebo(rows: Record<string, AnchoredRow>, results: NflCore["results"], shuffles = 200): number {
  const { graded } = gradedRows(rows, results);
  if (!graded.length) return 0;
  const byWeek = new Map<string, number[]>();
  graded.forEach((g, i) => byWeek.set(`${g.row.season}-${g.row.week}`, [...(byWeek.get(`${g.row.season}-${g.row.week}`) ?? []), i]));
  let passes = 0;
  for (let s = 1; s <= shuffles; s++) {
    const rand = seeded(s);
    const moves = graded.map((g) => g.row.anchored - g.row.market);
    const shuffled = [...moves];
    for (const idx of byWeek.values()) {
      const perm = [...idx];
      for (let i = perm.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [perm[i], perm[j]] = [perm[j], perm[i]];
      }
      idx.forEach((to, k) => (shuffled[to] = moves[perm[k]]));
    }
    const c = clustered(graded.map((g, i) => {
      const p = Math.min(0.999, Math.max(0.001, g.row.market + shuffled[i]));
      return { v: logLoss(g.row.market, g.y) - logLoss(p, g.y), key: `${g.row.season}-${g.row.week}` };
    }));
    if (c.mean > 0 && c.t >= 2) passes++;
  }
  return passes / shuffles;
}
