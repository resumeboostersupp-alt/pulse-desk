// models7 (prediction models round 7, 2026-12-25): the player model of register entry 2026-12-02-props-model-gate,
// as amended by 2026-12-25-models7-props-gate-freeze-trigger. Version gate-v1. Pure: no server, no network, no clock.
//
// "A volume-first player model with the implied team total and the injury/teammate-out share-out":
//   volume  = the player's recency-weighted share of his team's carries (rushing yards) or targets (receiving yards,
//             receptions) in his games for that team, times the team's mean carries or targets a game,
//             times (implied team points / league implied points) ^ gamma when the game term is on;
//   share-out = when a same-position teammate who played in one of the team's last two games is listed Out or Doubtful
//             on nflverse's injury report for a SUNDAY game, rho times his share is handed to the active same-position
//             players in proportion to their shares (term off for Thursday, Saturday and Monday games);
//   efficiency = yards a carry, yards a target or catches a target, the player's own shrunk to the position's mean
//             with a prior weight k (in volume units);
//   mean    = volume x efficiency; the chance of reaching the rung comes from a gamma (yards, shifted by 10 so a
//             negative day fits) or a negative binomial (receptions) with that mean and a dispersion by stat and
//             position.
// Every number in Params is fitted on nflverse 2024 by scripts/props-gate-fit.mjs and frozen in
// data/props-gate-model.json. Only games strictly before the unit's week are read (buildIndex's beforeWeek).
import type { Stat } from "../props-score.ts";

export const MODEL_VERSION = "gate-v1";
export type Pos = "QB" | "RB" | "WR" | "TE";
export const MODEL_POSITIONS: Pos[] = ["QB", "RB", "WR", "TE"];
/** Positions the model prices for each stat (the others have too few props or too few games to fit). */
export const PRICED: Record<Stat, Pos[]> = { rush: ["QB", "RB"], recyds: ["RB", "WR", "TE"], rec: ["RB", "WR", "TE"] };
export const SHIFT = 10;
export const MIN_GAMES = 3;
/** A player himself listed Out for a Sunday game: his chance is set to this, not fitted. */
export const OWN_OUT_CHANCE = 0.02;
export const CHANCE_FLOOR = 0.01;

export type MLine = { pid: string; name: string; team: string; ra: number; ry: number; tgt: number; rec: number; recy: number };
export type MGame = { id: string; week: number; home: string; away: string; date?: string | null; kickoff?: string | null; lines: MLine[] };

export type Params = {
  version: string;
  /** Weight of a game k games back in the share average: decay^k. */
  decay: number;
  /** Efficiency prior by stat and position: the 2024 league mean and its weight in volume units. */
  eff: Record<Stat, Partial<Record<Pos, { mean: number; k: number }>>>;
  /** Volume elasticity to implied team points, for carries and for targets. */
  gamma: { carries: number; targets: number };
  /** The league's mean implied team points (2024 closing lines), the game term's centre. */
  leagueImplied: number;
  /** Share of an absent teammate's share handed to the active same-position players. */
  rho: number;
  /** Gamma shape (yards) or negative binomial size (receptions), by stat and position. */
  dispersion: Record<Stat, Partial<Record<Pos, number>>>;
};

export const volumeOf = (stat: Stat): "carries" | "targets" => (stat === "rush" ? "carries" : "targets");
const vol = (l: MLine, stat: Stat) => (stat === "rush" ? l.ra : l.tgt);
export const outcomeOf = (l: MLine, stat: Stat) => (stat === "rush" ? l.ry : stat === "recyds" ? l.recy : l.rec);

type PG = { week: number; team: string; v: number; out: number; teamV: number };
export type Index = {
  beforeWeek: number;
  /** pid -> games for any team, most recent first. */
  player: Map<string, PG[]>;
  /** team -> weeks played (most recent first) with the team's carries and targets. */
  team: Map<string, Array<{ week: number; carries: number; targets: number; pids: Set<string> }>>;
  names: Map<string, { name: string; team: string; lastWeek: number }>;
};

/** Everything the model reads for a unit in `beforeWeek`: games of weeks strictly before it. Nothing later is read. */
export function buildIndex(games: MGame[], beforeWeek: number, stat: Stat): Index {
  const player = new Map<string, PG[]>();
  const team = new Map<string, Array<{ week: number; carries: number; targets: number; pids: Set<string> }>>();
  const names = new Map<string, { name: string; team: string; lastWeek: number }>();
  for (const g of games) {
    if (!(g.week < beforeWeek)) continue;
    for (const side of [g.home, g.away]) {
      const lines = g.lines.filter((l) => l.team === side);
      if (!lines.length) continue;
      const carries = lines.reduce((s, l) => s + l.ra, 0);
      const targets = lines.reduce((s, l) => s + l.tgt, 0);
      team.set(side, [...(team.get(side) ?? []), { week: g.week, carries, targets, pids: new Set(lines.filter((l) => l.ra > 0 || l.tgt > 0).map((l) => l.pid)) }]);
      const teamV = stat === "rush" ? carries : targets;
      for (const l of lines) {
        player.set(l.pid, [...(player.get(l.pid) ?? []), { week: g.week, team: side, v: vol(l, stat), out: outcomeOf(l, stat), teamV }]);
        const was = names.get(l.pid);
        if (!was || g.week >= was.lastWeek) names.set(l.pid, { name: l.name, team: side, lastWeek: g.week });
      }
    }
  }
  for (const list of player.values()) list.sort((a, b) => b.week - a.week);
  for (const list of team.values()) list.sort((a, b) => b.week - a.week);
  return { beforeWeek, player, team, names };
}

/** The recency-weighted share of team volume over the player's games for `team`, most recent first; null under MIN_GAMES. */
export function shareOf(ix: Index, pid: string, team: string, decay: number): { share: number; games: number } | null {
  const games = (ix.player.get(pid) ?? []).filter((g) => g.team === team && g.teamV > 0);
  if (games.length < MIN_GAMES) return null;
  let w = 1;
  let num = 0;
  let den = 0;
  for (const g of games) {
    num += w * (g.v / g.teamV);
    den += w;
    w *= decay;
  }
  return { share: num / den, games: games.length };
}

export type UnitInputs = {
  pid: string;
  team: string;
  pos: Pos;
  stat: Stat;
  threshold: number;
  /** Implied team points from a game row written before the price time, or null (game term off). */
  implied: number | null;
  /** Sunday game: players of the team listed Out or Doubtful (pids). Empty set otherwise (term off). */
  outPids: Set<string>;
  /** pid -> position, for the share-out's same-position teammates. */
  posOf: (pid: string) => Pos | null;
};

export type ModelRead = { chance: number | null; why: string; mean?: number; share?: number; shareOut?: number; teamVolume?: number; env?: number; eff?: number };

/** The player model's chance of reaching the rung (X >= threshold), or null with the reason it is off. */
export function modelChance(ix: Index, p: Params, u: UnitInputs): ModelRead {
  if (!PRICED[u.stat].includes(u.pos)) return { chance: null, why: `position ${u.pos} not priced for ${u.stat}` };
  const eff = p.eff[u.stat][u.pos];
  const disp = p.dispersion[u.stat][u.pos];
  if (!eff || !disp) return { chance: null, why: "no fitted parameters" };
  if (u.outPids.has(u.pid)) return { chance: OWN_OUT_CHANCE, why: "listed out" };
  const own = shareOf(ix, u.pid, u.team, p.decay);
  if (!own) return { chance: null, why: `fewer than ${MIN_GAMES} games for the team` };
  const tg = ix.team.get(u.team) ?? [];
  if (!tg.length) return { chance: null, why: "no team games" };
  const recent = tg.slice(0, 2);
  // The share-out: same-position teammates who played lately and are listed out for this (Sunday) game.
  let freed = 0;
  let activeSum = 0;
  const seen = new Set<string>();
  for (const w of recent) for (const pid of w.pids) {
    if (seen.has(pid) || u.posOf(pid) !== u.pos) continue;
    seen.add(pid);
    const s = shareOf(ix, pid, u.team, p.decay)?.share ?? 0;
    if (u.outPids.has(pid)) freed += s;
    else activeSum += s;
  }
  if (!seen.has(u.pid)) activeSum += own.share;
  const bonus = freed > 0 && activeSum > 0 ? (p.rho * freed * own.share) / activeSum : 0;
  const key = volumeOf(u.stat);
  const teamVolume = tg.reduce((s, w) => s + w[key], 0) / tg.length;
  const env = u.implied != null && u.implied > 0 ? Math.pow(u.implied / p.leagueImplied, p.gamma[key]) : 1;
  const games = (ix.player.get(u.pid) ?? []).filter((g) => g.team === u.team);
  const sumV = games.reduce((s, g) => s + g.v, 0);
  const sumO = games.reduce((s, g) => s + g.out, 0);
  // A player with no carries (targets) yet for the team takes the position's mean.
  const e = sumV + eff.k > 0 ? (sumO + eff.k * eff.mean) / (sumV + eff.k) : eff.mean;
  const mean = Math.max(0, (own.share + bonus) * teamVolume * env * e);
  const chance = tailChance(u.stat, mean, disp, u.threshold);
  return { chance, why: "priced", mean, share: own.share, shareOut: bonus, teamVolume, env, eff: e };
}

export function tailChance(stat: Stat, mean: number, disp: number, threshold: number): number {
  const raw = stat === "rec" ? nbTail(mean, disp, Math.ceil(threshold)) : gammaTail(disp, (mean + SHIFT) / disp, threshold + SHIFT);
  return Math.min(1 - CHANCE_FLOOR, Math.max(CHANCE_FLOOR, raw));
}

// ---- Special functions ----

const LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
export function lgamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  x -= 1;
  let a = 0.99999999999980993;
  const t = x + 7.5;
  for (let i = 0; i < 8; i++) a += LANCZOS[i] / (x + i + 1);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Regularized lower incomplete gamma P(a, x). */
export function gammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  if (x < a + 1) {
    let sum = 1 / a;
    let term = sum;
    for (let n = 1; n < 500; n++) {
      term *= x / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-14) break;
    }
    return Math.min(1, sum * Math.exp(-x + a * Math.log(x) - lgamma(a)));
  }
  // Continued fraction for Q (Lentz).
  let b = x + 1 - a;
  let c = 1 / 1e-300;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.max(0, 1 - Math.exp(-x + a * Math.log(x) - lgamma(a)) * h);
}

/** P(Y >= y) for Y ~ Gamma(shape, scale). */
export const gammaTail = (shape: number, scale: number, y: number) => (y <= 0 ? 1 : 1 - gammaP(shape, y / scale));

/** log P(K = k) for a negative binomial with this mean and size. */
export function nbLogPmf(k: number, mean: number, size: number): number {
  if (mean <= 0) return k === 0 ? 0 : -Infinity;
  const p = size / (size + mean);
  return lgamma(k + size) - lgamma(size) - lgamma(k + 1) + size * Math.log(p) + k * Math.log(1 - p);
}

/** P(K >= k) for a negative binomial with this mean and size. */
export function nbTail(mean: number, size: number, k: number): number {
  if (k <= 0) return 1;
  let below = 0;
  for (let i = 0; i < k; i++) below += Math.exp(nbLogPmf(i, mean, size));
  return Math.max(0, 1 - below);
}

/** log density of a gamma at y. */
export const gammaLogPdf = (y: number, shape: number, scale: number) => (y <= 0 ? -Infinity : (shape - 1) * Math.log(y) - y / scale - shape * Math.log(scale) - lgamma(shape));

// ---- Inputs from the site's own records ----

const ALIAS: Record<string, string> = { LA: "LAR", WAS: "WSH", JAC: "JAX", OAK: "LV", SD: "LAC", STL: "LAR" };
/** nflverse team codes as the site's season file spells them (ESPN's: LAR, WSH). */
export const teamCode = (t: string) => ALIAS[t] ?? t;

/** Out or Doubtful on the final report: the two statuses the share-out reads. */
export const isOutStatus = (s: string | null | undefined) => /^(out|doubtful)$/i.test(String(s ?? "").trim());

/** The Eastern weekday of a YYYY-MM-DD day (the gate's kickoffDay is Eastern): 0 = Sunday. */
export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/**
 * Implied team points from one of the site's 'game' ledger rows, only when the row was last written strictly before
 * the price time (T-6h). The row is rewritten until an hour before kickoff, so a row written after T-6h is not used.
 */
export function impliedFromRow(row: { made_at: string | Date; detail: unknown } | null | undefined, isHome: boolean, priceTime: number): number | null {
  if (!row) return null;
  const made = row.made_at instanceof Date ? row.made_at.getTime() : Date.parse(String(row.made_at));
  if (!Number.isFinite(made) || !(made < priceTime)) return null;
  const d = (typeof row.detail === "string" ? JSON.parse(row.detail) : row.detail) as { homeImplied?: unknown; awayImplied?: unknown } | null;
  const v = Number(isHome ? d?.homeImplied : d?.awayImplied);
  return Number.isFinite(v) && v > 0 ? v : null;
}
