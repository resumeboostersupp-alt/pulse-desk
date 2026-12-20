// The NFL game model of register entry 2026-12-05-nfl-game-model-history: an Elo rating, recent-weighted EPA per
// play, the rest gap, the away team's travel, a change of starting quarterback and home field, turned into a
// predicted margin and a win chance. Pure arithmetic over nflverse's games file and its team statistics by week. The
// history test (scripts/backtest-nfl-game.mjs) and the live page call the same functions, so a figure means the same
// thing in both. Nothing here is advice; whether the model beat the market is in nfl-game-results.ts.
import { parseCsv } from "./outside/nflverse-usage.ts";
import { miles, STADIUMS } from "./nfl-stadiums.ts";

// ---------------------------------------------------------------- the games file

export type QbRef = { id: string; name: string };

export type Game = {
  id: string;
  season: number;
  /** REG, WC, DIV, CON, SB (nflverse's game_type). */
  type: string;
  week: number;
  /** Eastern date YYYY-MM-DD, and kickoff in epoch ms (NaN when the file gives no time). */
  day: string;
  kickoff: number;
  away: string;
  home: string;
  awayScore: number | null;
  homeScore: number | null;
  neutral: boolean;
  awayRest: number | null;
  homeRest: number | null;
  awayMl: number | null;
  homeMl: number | null;
  /** Points the home team is favoured by (nflverse's spread_line); negative when the away team is favoured. */
  spread: number | null;
  total: number | null;
  awaySpreadOdds: number | null;
  homeSpreadOdds: number | null;
  roof: string;
  awayQb: QbRef | null;
  homeQb: QbRef | null;
  stadiumId: string;
  stadium: string;
  div: boolean;
};

const numOrNull = (s: string | undefined): number | null => {
  if (s == null) return null;
  const t = s.trim();
  if (t === "" || t === "NA") return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : null;
};

/** Kickoff in UTC from an Eastern wall-clock day and time. */
export function easternToUtc(day: string, hhmm: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const [h, min] = hhmm.split(":").map(Number);
  if (![y, m, d, h, min].every(Number.isFinite)) return NaN;
  const guess = Date.UTC(y, m - 1, d, h, min);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(guess));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const shown = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return guess + (guess - shown);
}

/** Rows of the games file (header first) as games. Rows without teams, a season or a day are skipped. */
export function gamesFromRows(rows: string[][]): Game[] {
  if (!rows.length) return [];
  const head = new Map(rows[0].map((name, i) => [name.trim(), i]));
  const need = ["game_id", "season", "game_type", "week", "gameday", "away_team", "home_team"];
  if (need.some((n) => !head.has(n))) return [];
  const at = (r: string[], n: string) => {
    const i = head.get(n);
    return i == null ? undefined : r[i];
  };
  const out: Game[] = [];
  for (const r of rows.slice(1)) {
    const id = at(r, "game_id") ?? "";
    const season = Number(at(r, "season"));
    const week = Number(at(r, "week"));
    const day = at(r, "gameday") ?? "";
    const away = at(r, "away_team") ?? "";
    const home = at(r, "home_team") ?? "";
    if (!id || !Number.isInteger(season) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !away || !home) continue;
    const time = at(r, "gametime") ?? "";
    const qb = (idCol: string, nameCol: string): QbRef | null => {
      const qid = (at(r, idCol) ?? "").trim();
      return qid && qid !== "NA" ? { id: qid, name: (at(r, nameCol) ?? "").trim() } : null;
    };
    out.push({
      id,
      season,
      type: at(r, "game_type") ?? "REG",
      week: Number.isFinite(week) ? week : 0,
      day,
      kickoff: /^\d{1,2}:\d{2}$/.test(time) ? easternToUtc(day, time) : NaN,
      away,
      home,
      awayScore: numOrNull(at(r, "away_score")),
      homeScore: numOrNull(at(r, "home_score")),
      neutral: (at(r, "location") ?? "").trim() === "Neutral",
      awayRest: numOrNull(at(r, "away_rest")),
      homeRest: numOrNull(at(r, "home_rest")),
      awayMl: numOrNull(at(r, "away_moneyline")),
      homeMl: numOrNull(at(r, "home_moneyline")),
      spread: numOrNull(at(r, "spread_line")),
      total: numOrNull(at(r, "total_line")),
      awaySpreadOdds: numOrNull(at(r, "away_spread_odds")),
      homeSpreadOdds: numOrNull(at(r, "home_spread_odds")),
      roof: (at(r, "roof") ?? "").trim(),
      awayQb: qb("away_qb_id", "away_qb_name"),
      homeQb: qb("home_qb_id", "home_qb_name"),
      stadiumId: (at(r, "stadium_id") ?? "").trim(),
      stadium: (at(r, "stadium") ?? "").trim(),
      div: (at(r, "div_game") ?? "") === "1",
    });
  }
  return out;
}

export const parseGamesCsv = (text: string): Game[] => gamesFromRows(parseCsv(text));

/** A game with a final score. */
export const played = (g: Game) => g.homeScore != null && g.awayScore != null;

// ---------------------------------------------------------------- team statistics by week

/** One team's offense in one game, from nflverse's team statistics file. */
export type TeamGame = { gameId: string; season: number; week: number; team: string; opp: string; passPlays: number; passEpa: number; rushPlays: number; rushEpa: number };

export function teamGamesFromRows(rows: string[][]): TeamGame[] {
  if (!rows.length) return [];
  const head = new Map(rows[0].map((name, i) => [name.trim(), i]));
  const col = (...names: string[]) => names.map((n) => head.get(n)).find((i) => i != null) ?? -1;
  const c = { game: col("game_id"), season: col("season"), week: col("week"), team: col("team"), opp: col("opponent_team"), att: col("attempts"), sacks: col("sacks_suffered", "sacks"), carries: col("carries"), pe: col("passing_epa"), re: col("rushing_epa") };
  if (c.team < 0 || c.att < 0 || c.carries < 0 || c.pe < 0 || c.re < 0) return [];
  const n = (r: string[], i: number) => (i < 0 ? 0 : numOrNull(r[i]) ?? 0);
  const out: TeamGame[] = [];
  for (const r of rows.slice(1)) {
    const team = r[c.team] ?? "";
    const season = Number(r[c.season]);
    const week = Number(r[c.week]);
    if (!team || !Number.isInteger(season) || !Number.isInteger(week)) continue;
    out.push({
      gameId: c.game >= 0 ? r[c.game] ?? "" : "",
      season,
      week,
      team,
      opp: c.opp >= 0 ? r[c.opp] ?? "" : "",
      passPlays: n(r, c.att) + n(r, c.sacks),
      passEpa: n(r, c.pe),
      rushPlays: n(r, c.carries),
      rushEpa: n(r, c.re),
    });
  }
  return out;
}

export const parseTeamWeekCsv = (text: string): TeamGame[] => teamGamesFromRows(parseCsv(text));

// ---------------------------------------------------------------- inputs

/** Franchises that moved keep one rating. */
const FRANCHISE: Record<string, string> = { STL: "LA", SD: "LAC", OAK: "LV" };
export const franchise = (team: string) => FRANCHISE[team] ?? team;

export const ELO = { start: 1500, k: 20, home: 48, carry: 2 / 3 } as const;
export const EPA_DECAY = 0.85;
export const EPA_WINDOW = 20;
export const EPA_OLD_SEASON = 0.5;
export const EPA_MIN_GAMES = 3;

/** One game's per-play figures for a team: offense, defense (what its opponent did), and the pass and rush parts. */
export type EpaGame = { season: number; week: number; gameId: string; off: number; def: number; passOff: number | null; rushOff: number | null; passDef: number | null; rushDef: number | null };

export type Epa = { off: number; def: number; net: number; passOff: number | null; rushOff: number | null; passDef: number | null; rushDef: number | null; games: number };

/** Recent-weighted averages over a team's last EPA_WINDOW games, as of a game in `season`. Null with too few games. */
export function weightedEpa(list: EpaGame[], season: number): Epa | null {
  const recent = list.slice(-EPA_WINDOW);
  if (recent.length < EPA_MIN_GAMES) return null;
  const avg = (pick: (g: EpaGame) => number | null) => {
    let w = 0;
    let s = 0;
    recent.forEach((g, i) => {
      const v = pick(g);
      if (v == null || !Number.isFinite(v)) return;
      const wt = EPA_DECAY ** (recent.length - 1 - i) * (g.season < season ? EPA_OLD_SEASON : 1);
      w += wt;
      s += wt * v;
    });
    return w > 0 ? s / w : null;
  };
  const off = avg((g) => g.off) ?? 0;
  const def = avg((g) => g.def) ?? 0;
  return { off, def, net: off - def, passOff: avg((g) => g.passOff), rushOff: avg((g) => g.rushOff), passDef: avg((g) => g.passDef), rushDef: avg((g) => g.rushDef), games: recent.length };
}

export type Features = {
  home: number;
  eloHome: number;
  eloAway: number;
  /** Home Elo minus away Elo, without home field. */
  eloGap: number;
  epaHome: Epa | null;
  epaAway: Epa | null;
  epaGap: number;
  restGap: number;
  travel: number;
  /** Miles the away team travels (and the home team, at a neutral site). Null when a stadium is not in the table. */
  awayMiles: number | null;
  homeMiles: number | null;
  qbChangeHome: 0 | 1;
  qbChangeAway: 0 | 1;
  qbGap: number;
  /** The previous starter each side, for the page. */
  prevQbHome: QbRef | null;
  prevQbAway: QbRef | null;
  missingStadium: boolean;
};

export type Walked = { game: Game; f: Features };

export type WalkState = {
  elo: Map<string, number>;
  epa: Map<string, EpaGame[]>;
  lastQb: Map<string, QbRef>;
  /** Elo after each played game, per team (franchise), oldest first. */
  eloTrail: Map<string, Array<{ gameId: string; season: number; week: number; elo: number }>>;
};

/** The franchise's most used home stadium in each season (neutral sites left out). From the schedule alone. */
export function homeStadiums(games: Game[]): Map<string, string> {
  const count = new Map<string, Map<string, number>>();
  for (const g of games) {
    if (g.neutral || !g.stadiumId) continue;
    const key = `${g.season}|${franchise(g.home)}`;
    const m = count.get(key) ?? new Map<string, number>();
    m.set(g.stadiumId, (m.get(g.stadiumId) ?? 0) + 1);
    count.set(key, m);
  }
  const out = new Map<string, string>();
  for (const [key, m] of count) out.set(key, [...m].sort((a, b) => b[1] - a[1])[0][0]);
  return out;
}

const eloExpected = (gap: number) => 1 / (1 + 10 ** (-gap / 400));
/** Elo's own home win chance, with home field unless neutral. */
export const eloChance = (f: Pick<Features, "eloGap" | "home">) => eloExpected(f.eloGap + ELO.home * f.home);

const byKickoff = (a: Game, b: Game) => a.day.localeCompare(b.day) || (Number.isFinite(a.kickoff) && Number.isFinite(b.kickoff) ? a.kickoff - b.kickoff : 0) || a.id.localeCompare(b.id);

/**
 * Walks every game in kickoff order. Each game's inputs come only from games that finished before it; a played game
 * then updates the ratings, the EPA lists and the last starter. `qbOverride` replaces the games file's starter for a
 * game not yet played (the live page's depth-chart reading); it never touches a played game.
 */
export function walk(games: Game[], stats: TeamGame[], qbOverride: Map<string, { home?: QbRef | null; away?: QbRef | null }> = new Map(), starters: Map<string, { home?: QbRef; away?: QbRef }> = new Map()): { rows: Walked[]; state: WalkState } {
  const sorted = [...games].sort(byKickoff);
  const homes = homeStadiums(sorted);
  const byGame = new Map<string, TeamGame[]>();
  for (const s of stats) {
    if (!s.gameId) continue;
    byGame.set(s.gameId, [...(byGame.get(s.gameId) ?? []), s]);
  }
  const elo = new Map<string, number>();
  const epa = new Map<string, EpaGame[]>();
  const lastQb = new Map<string, QbRef>();
  const eloTrail = new Map<string, Array<{ gameId: string; season: number; week: number; elo: number }>>();
  let season = -1;
  const rows: Walked[] = [];
  const rating = (t: string) => elo.get(t) ?? ELO.start;
  for (const g of sorted) {
    if (g.season !== season) {
      if (season !== -1) for (const [t, r] of elo) elo.set(t, ELO.start + ELO.carry * (r - ELO.start));
      season = g.season;
    }
    const H = franchise(g.home);
    const A = franchise(g.away);
    const epaHome = weightedEpa(epa.get(H) ?? [], g.season);
    const epaAway = weightedEpa(epa.get(A) ?? [], g.season);
    const site = STADIUMS[g.stadiumId];
    const awayBase = STADIUMS[homes.get(`${g.season}|${A}`) ?? ""];
    const homeBase = STADIUMS[homes.get(`${g.season}|${H}`) ?? ""];
    const awayMiles = site && awayBase ? miles(awayBase, site) : null;
    const homeMiles = g.neutral ? (site && homeBase ? miles(homeBase, site) : null) : 0;
    const missingStadium = awayMiles == null || homeMiles == null;
    const travel = missingStadium ? 0 : ((awayMiles ?? 0) - (g.neutral ? homeMiles ?? 0 : 0)) / 1000;
    const over = played(g) ? undefined : qbOverride.get(g.id);
    // A finished game's quarterback is the side's main passer in play-by-play where the season record has it
    // (register 2026-12-20-nfl2-qb-starter-from-play-by-play); the schedule's named starter otherwise.
    const ran = played(g) ? starters.get(g.id) : undefined;
    const qbH = over && "home" in over ? over.home ?? null : ran?.home ?? g.homeQb;
    const qbA = over && "away" in over ? over.away ?? null : ran?.away ?? g.awayQb;
    const prevH = lastQb.get(H) ?? null;
    const prevA = lastQb.get(A) ?? null;
    const changeH: 0 | 1 = qbH && prevH && qbH.id !== prevH.id ? 1 : 0;
    const changeA: 0 | 1 = qbA && prevA && qbA.id !== prevA.id ? 1 : 0;
    const rest = (g.homeRest ?? 0) - (g.awayRest ?? 0);
    const f: Features = {
      home: g.neutral ? 0 : 1,
      eloHome: rating(H),
      eloAway: rating(A),
      eloGap: rating(H) - rating(A),
      epaHome,
      epaAway,
      epaGap: (epaHome?.net ?? 0) - (epaAway?.net ?? 0),
      restGap: g.homeRest == null || g.awayRest == null ? 0 : Math.max(-7, Math.min(7, rest)),
      travel,
      awayMiles,
      homeMiles,
      qbChangeHome: changeH,
      qbChangeAway: changeA,
      qbGap: changeH - changeA,
      prevQbHome: prevH,
      prevQbAway: prevA,
      missingStadium,
    };
    rows.push({ game: g, f });
    if (!played(g)) continue;
    // Elo update.
    const margin = (g.homeScore ?? 0) - (g.awayScore ?? 0);
    const exp = eloExpected(f.eloGap + ELO.home * f.home);
    const result = margin > 0 ? 1 : margin < 0 ? 0 : 0.5;
    const winnerEdge = margin > 0 ? f.eloGap + ELO.home * f.home : margin < 0 ? -(f.eloGap + ELO.home * f.home) : 0;
    const mult = margin === 0 ? 1 : (Math.log(Math.abs(margin) + 1) * 2.2) / (0.001 * winnerEdge + 2.2);
    const shift = ELO.k * mult * (result - exp);
    elo.set(H, rating(H) + shift);
    elo.set(A, rating(A) - shift);
    for (const [t, r] of [[H, elo.get(H)!], [A, elo.get(A)!]] as const) eloTrail.set(t, [...(eloTrail.get(t) ?? []), { gameId: g.id, season: g.season, week: g.week, elo: r }]);
    // EPA lists.
    const pair = byGame.get(g.id) ?? [];
    const of = (team: string) => pair.find((s) => franchise(s.team) === team);
    const h = of(H);
    const a = of(A);
    if (h && a) {
      const per = (epaSum: number, plays: number) => (plays > 0 ? epaSum / plays : null);
      const offOf = (s: TeamGame) => per(s.passEpa + s.rushEpa, s.passPlays + s.rushPlays);
      const ho = offOf(h);
      const ao = offOf(a);
      if (ho != null && ao != null) {
        epa.set(H, [...(epa.get(H) ?? []), { season: g.season, week: g.week, gameId: g.id, off: ho, def: ao, passOff: per(h.passEpa, h.passPlays), rushOff: per(h.rushEpa, h.rushPlays), passDef: per(a.passEpa, a.passPlays), rushDef: per(a.rushEpa, a.rushPlays) }].slice(-EPA_WINDOW));
        epa.set(A, [...(epa.get(A) ?? []), { season: g.season, week: g.week, gameId: g.id, off: ao, def: ho, passOff: per(a.passEpa, a.passPlays), rushOff: per(a.rushEpa, a.rushPlays), passDef: per(h.passEpa, h.passPlays), rushDef: per(h.rushEpa, h.rushPlays) }].slice(-EPA_WINDOW));
      }
    }
    if (qbH) lastQb.set(H, qbH);
    if (qbA) lastQb.set(A, qbA);
  }
  return { rows, state: { elo, epa, lastQb, eloTrail } };
}

// ---------------------------------------------------------------- the fit

export const FEATURE_NAMES = ["home", "eloGap25", "epaGap", "restGap", "travel", "qbGap"] as const;
export const vector = (f: Features): number[] => [f.home, f.eloGap / 25, f.epaGap, f.restGap, f.travel, f.qbGap];

export type Fit = { coef: number[]; s: number; n: number };

/** Ordinary least squares by the normal equations. */
export function ols(X: number[][], y: number[]): Fit | null {
  const p = X[0]?.length ?? 0;
  if (!p || X.length <= p) return null;
  const A = Array.from({ length: p }, () => new Array(p + 1).fill(0));
  for (let i = 0; i < X.length; i++) {
    for (let a = 0; a < p; a++) {
      for (let b = 0; b < p; b++) A[a][b] += X[i][a] * X[i][b];
      A[a][p] += X[i][a] * y[i];
    }
  }
  for (let c = 0; c < p; c++) {
    let piv = c;
    for (let r = c + 1; r < p; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-12) return null;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < p; r++) {
      if (r === c) continue;
      const k = A[r][c] / A[c][c];
      for (let j = c; j <= p; j++) A[r][j] -= k * A[c][j];
    }
  }
  const coef = A.map((row, i) => row[p] / row[i]);
  let sse = 0;
  for (let i = 0; i < X.length; i++) sse += (y[i] - X[i].reduce((s, x, j) => s + x * coef[j], 0)) ** 2;
  return { coef, s: Math.sqrt(sse / (X.length - p)), n: X.length };
}

/** Standard normal CDF (Abramowitz-Stegun 7.1.26 through erf, error under 1.5e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

export type Prediction = { margin: number; home: number };
export function predict(fit: Pick<Fit, "coef" | "s">, f: Features): Prediction {
  const margin = vector(f).reduce((s, x, j) => s + x * fit.coef[j], 0);
  return { margin, home: normalCdf(margin / fit.s) };
}

// ---------------------------------------------------------------- prices and scores

/** The chance an American moneyline implies, margin included. */
export function mlImplied(ml: number | null): number | null {
  if (ml == null || !Number.isFinite(ml) || (ml > -100 && ml < 100)) return null;
  return ml < 0 ? -ml / (-ml + 100) : 100 / (ml + 100);
}

/** The home chance from two moneylines with the bookmaker's margin removed proportionally. */
export function marketChance(homeMl: number | null, awayMl: number | null): number | null {
  const h = mlImplied(homeMl);
  const a = mlImplied(awayMl);
  if (h == null || a == null || h + a <= 0) return null;
  return h / (h + a);
}

/** What a winning one-unit stake gains at these American odds. */
export function payout(ml: number | null): number | null {
  if (ml == null || !Number.isFinite(ml) || (ml > -100 && ml < 100)) return null;
  return ml > 0 ? ml / 100 : 100 / -ml;
}

const clampP = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));
export const logLoss = (p: number, y: number) => -(y * Math.log(clampP(p)) + (1 - y) * Math.log(1 - clampP(p)));
export const brier = (p: number, y: number) => (p - y) ** 2;

/** Mean and a standard error clustered by key, with t = mean / se. */
export function clustered(values: Array<{ v: number; key: string }>): { mean: number; se: number; t: number; n: number; clusters: number } {
  const n = values.length;
  if (!n) return { mean: 0, se: 0, t: 0, n: 0, clusters: 0 };
  const mean = values.reduce((s, x) => s + x.v, 0) / n;
  const sums = new Map<string, number>();
  for (const x of values) sums.set(x.key, (sums.get(x.key) ?? 0) + (x.v - mean));
  let ss = 0;
  for (const s of sums.values()) ss += s * s;
  const se = Math.sqrt(ss) / n;
  return { mean, se, t: se > 0 ? mean / se : 0, n, clusters: sums.size };
}

/** Logistic fit of the result on logit(p): intercept and slope (Newton's method). */
export function calibrationFit(rows: Array<{ p: number; y: number }>): { intercept: number; slope: number } | null {
  if (rows.length < 20) return null;
  const xs = rows.map((r) => Math.log(clampP(r.p) / (1 - clampP(r.p))));
  let a = 0;
  let b = 1;
  for (let it = 0; it < 50; it++) {
    let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
    rows.forEach((r, i) => {
      const q = 1 / (1 + Math.exp(-(a + b * xs[i])));
      const w = q * (1 - q);
      g0 += r.y - q;
      g1 += (r.y - q) * xs[i];
      h00 += w;
      h01 += w * xs[i];
      h11 += w * xs[i] * xs[i];
    });
    const det = h00 * h11 - h01 * h01;
    if (Math.abs(det) < 1e-12) return null;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (-h01 * g0 + h00 * g1) / det;
    a += da;
    b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  return { intercept: a, slope: b };
}

export type Band = { from: number; to: number; n: number; said: number | null; happened: number | null };
/** Ten bands of chance: how many games, the average chance said, and how often the home side won. */
export function reliability(rows: Array<{ p: number; y: number }>): Band[] {
  return Array.from({ length: 10 }, (_, i) => {
    const inBand = rows.filter((r) => r.p >= i / 10 && (i === 9 ? r.p <= 1 : r.p < (i + 1) / 10));
    const n = inBand.length;
    return { from: i / 10, to: (i + 1) / 10, n, said: n ? inBand.reduce((s, r) => s + r.p, 0) / n : null, happened: n ? inBand.reduce((s, r) => s + r.y, 0) / n : null };
  });
}

/** A small seeded random source (mulberry32), so placebo runs repeat exactly. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- the four parts

export type TestRow = { id: string; season: number; week: number; key: string; p: number; q: number; elo: number; y: number; margin: number; result: number; spread: number | null; homeMl: number; awayMl: number; homeSpreadOdds: number | null; awaySpreadOdds: number | null };

export type PickTally = { picks: number; wins: number; pushes: number; mean: number; se: number; t: number; firstHalf: number; secondHalf: number; pass: boolean };

const HALF_SPLIT = 2022;

/** Part A: the market's log loss minus the model's, clustered by season-week, with the same sign in both halves. */
export function partA(rows: TestRow[], ys: number[] = rows.map((r) => r.y)): { mean: number; se: number; t: number; first: number; second: number; pass: boolean } {
  const d = rows.map((r, i) => ({ v: logLoss(r.q, ys[i]) - logLoss(r.p, ys[i]), key: r.key, season: r.season }));
  const all = clustered(d);
  const mean = (xs: typeof d) => (xs.length ? xs.reduce((s, x) => s + x.v, 0) / xs.length : 0);
  const first = mean(d.filter((x) => x.season < HALF_SPLIT));
  const second = mean(d.filter((x) => x.season >= HALF_SPLIT));
  return { mean: all.mean, se: all.se, t: all.t, first, second, pass: all.mean > 0 && all.t >= 2 && first > 0 && second > 0 };
}

function tallyPicks(bets: Array<{ v: number; key: string; season: number; win: boolean; push: boolean }>): PickTally {
  const c = clustered(bets.map((b) => ({ v: b.v, key: b.key })));
  const half = (xs: typeof bets) => (xs.length ? xs.reduce((s, x) => s + x.v, 0) / xs.length : 0);
  const firstHalf = half(bets.filter((b) => b.season < HALF_SPLIT));
  const secondHalf = half(bets.filter((b) => b.season >= HALF_SPLIT));
  return { picks: bets.length, wins: bets.filter((b) => b.win).length, pushes: bets.filter((b) => b.push).length, mean: c.mean, se: c.se, t: c.t, firstHalf, secondHalf, pass: bets.length >= 300 && c.mean > 0 && c.t >= 2 && firstHalf > 0 && secondHalf > 0 };
}

/** Part C: where the model and the market differ by 0.05 or more, the model's side at its recorded moneyline. */
export function partC(rows: TestRow[], gap = 0.05): PickTally {
  const bets = [];
  for (const r of rows) {
    if (Math.abs(r.p - r.q) < gap) continue;
    const homeSide = r.p > r.q;
    const pay = payout(homeSide ? r.homeMl : r.awayMl);
    if (pay == null) continue;
    const win = homeSide ? r.y === 1 : r.y === 0;
    bets.push({ v: win ? pay : -1, key: r.key, season: r.season, win, push: false });
  }
  return tallyPicks(bets);
}

/** Part D: where the predicted margin is 2 or more points from the spread, the model's side at its recorded spread odds. */
export function partD(rows: TestRow[], gap = 2): PickTally {
  const bets = [];
  for (const r of rows) {
    if (r.spread == null || Math.abs(r.margin - r.spread) < gap) continue;
    const homeSide = r.margin > r.spread;
    const pay = payout((homeSide ? r.homeSpreadOdds : r.awaySpreadOdds) ?? -110) ?? 100 / 110;
    const push = r.result === r.spread;
    const win = !push && (homeSide ? r.result > r.spread : r.result < r.spread);
    bets.push({ v: push ? 0 : win ? pay : -1, key: r.key, season: r.season, win, push });
  }
  return tallyPicks(bets);
}

/** Model figures moved among games of the same season-week (placebo for C and D). */
export function shuffleWithinWeek(rows: TestRow[], rand: () => number): TestRow[] {
  const groups = new Map<string, number[]>();
  rows.forEach((r, i) => groups.set(r.key, [...(groups.get(r.key) ?? []), i]));
  const out = rows.map((r) => ({ ...r }));
  for (const idx of groups.values()) {
    const perm = [...idx];
    for (let i = perm.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    idx.forEach((to, k) => {
      out[to].p = rows[perm[k]].p;
      out[to].margin = rows[perm[k]].margin;
    });
  }
  return out;
}
