// Shared arithmetic for the two registered NFL props tests (research/register.json):
//   2026-12-02-props-sportsbook-line (plan item 7) and 2026-12-02-props-model-gate (plan item 8).
// Both have the same pass rule shape, written down before any data was joined to an outcome:
//   "Brier gap > 0 at t >= 2; [challenger] right more often where picks differ, sign test p < 0.05;
//    same sign in at least 2 of the 3 stats."
// Unit: one player-stat-game. Gap = crowd's Brier minus challenger's Brier (positive = challenger better), mean over
// units, error bar clustered by game. Pure: no server, no network. Kept free of bundler imports for node tests.

export type Stat = "rush" | "recyds" | "rec";
export const STATS: Stat[] = ["rush", "recyds", "rec"];

/** One scored unit. `game` is the cluster; `challenger` is the book's chance (item 7) or the stacked chance (item 8). */
export type ScoreUnit = { game: string; stat: Stat; yes: boolean; crowd: number; challenger: number };

const brier = (p: number, yes: boolean) => (p - (yes ? 1 : 0)) ** 2;
/** Log loss with chances held at 1e-6 or more on either side. */
export const logLoss = (p: number, yes: boolean) => -Math.log(Math.min(1 - 1e-6, Math.max(1e-6, yes ? p : 1 - p)));

/** Mean of `values` with a standard error clustered by `clusters` (the usual sandwich with a G/(G-1) correction). */
export function clusteredMean(values: number[], clusters: string[]): { n: number; mean: number | null; se: number | null; t: number | null; clusters: number } {
  const n = values.length;
  if (!n) return { n: 0, mean: null, se: null, t: null, clusters: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sums = new Map<string, number>();
  values.forEach((v, i) => sums.set(clusters[i], (sums.get(clusters[i]) ?? 0) + (v - mean)));
  const g = sums.size;
  if (g < 2) return { n, mean, se: null, t: null, clusters: g };
  let s = 0;
  for (const x of sums.values()) s += x * x;
  const se = Math.sqrt((g / (g - 1)) * s) / n;
  return { n, mean, se, t: se > 0 ? mean / se : null, clusters: g };
}

function logChoose(n: number, k: number): number {
  let s = 0;
  for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
  return s;
}

/** One-sided sign test: the chance of `k` or more successes in `n` fair coin flips. 1 when n = 0. */
export function signTestP(k: number, n: number): number {
  if (n <= 0) return 1;
  let p = 0;
  for (let i = Math.max(0, k); i <= n; i++) p += Math.exp(logChoose(n, i) - n * Math.LN2);
  return Math.min(1, p);
}

/** A side is picked when a chance is above or below one half; exactly 0.5 picks nothing. */
const side = (p: number) => (p > 0.5 ? 1 : p < 0.5 ? -1 : 0);

export type RuleResult = {
  n: number;
  games: number;
  crowdBrier: number | null;
  challengerBrier: number | null;
  /** Crowd's Brier minus the challenger's: positive means the challenger missed by less. */
  gap: number | null;
  se: number | null;
  t: number | null;
  /** Units where both chances pick a side and the sides differ. */
  differ: number;
  challengerRight: number;
  signP: number;
  byStat: Record<Stat, { n: number; gap: number | null }>;
  statsPositive: number;
  /** Log-loss gap (crowd minus challenger), reported beside the Brier gap. */
  logLossGap: number | null;
  logLossSe: number | null;
  pass: boolean;
};

/** The registered pass rule shared by both entries. */
export function passRule(units: ScoreUnit[]): RuleResult {
  const gaps = units.map((u) => brier(u.crowd, u.yes) - brier(u.challenger, u.yes));
  const clusters = units.map((u) => u.game);
  const g = clusteredMean(gaps, clusters);
  const ll = clusteredMean(units.map((u) => logLoss(u.crowd, u.yes) - logLoss(u.challenger, u.yes)), clusters);
  let differ = 0;
  let right = 0;
  for (const u of units) {
    const a = side(u.crowd);
    const b = side(u.challenger);
    if (a === 0 || b === 0 || a === b) continue;
    differ += 1;
    if ((b > 0) === u.yes) right += 1;
  }
  const signP = signTestP(right, differ);
  const byStat = Object.fromEntries(
    STATS.map((s) => {
      const idx = units.flatMap((u, i) => (u.stat === s ? [i] : []));
      return [s, { n: idx.length, gap: idx.length ? idx.reduce((a, i) => a + gaps[i], 0) / idx.length : null }];
    }),
  ) as Record<Stat, { n: number; gap: number | null }>;
  const statsPositive = STATS.filter((s) => (byStat[s].gap ?? 0) > 0).length;
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const pass = g.mean != null && g.mean > 0 && g.t != null && g.t >= 2 && differ > 0 && signP < 0.05 && statsPositive >= 2;
  return {
    n: units.length,
    games: g.clusters,
    crowdBrier: mean(units.map((u) => brier(u.crowd, u.yes))),
    challengerBrier: mean(units.map((u) => brier(u.challenger, u.yes))),
    gap: g.mean,
    se: g.se,
    t: g.t,
    differ,
    challengerRight: right,
    signP,
    byStat,
    statsPositive,
    logLossGap: ll.mean,
    logLossSe: ll.se,
    pass,
  };
}

/** A small seeded random source (mulberry32), so every placebo can be re-run exactly. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Placebo (1) of both entries: outcomes drawn from the crowd's own price, `seeds` times; share of seeds that pass. */
export function simulatedNull(units: ScoreUnit[], seeds = 200): { seeds: number; passed: number; share: number; ok: boolean } {
  let passed = 0;
  for (let s = 1; s <= seeds; s++) {
    const r = rng(s);
    if (passRule(units.map((u) => ({ ...u, yes: r() < u.crowd }))).pass) passed += 1;
  }
  const share = seeds ? passed / seeds : 0;
  return { seeds, passed, share, ok: share <= 0.05 };
}

/**
 * Placebo by shuffling the challenger among units of the same group (item 7: same stat, position and week; item 8:
 * same position within team-week). Each unit takes the challenger of a DIFFERENT unit in its group (a random order
 * shifted by one place); a unit alone in its group has no partner and is left out of that shuffle.
 */
export function shuffledPlacebo(units: Array<ScoreUnit & { group: string }>, shuffles = 200): { shuffles: number; passed: number; share: number; ok: boolean; kept: number } {
  const groups = new Map<string, number[]>();
  units.forEach((u, i) => groups.set(u.group, [...(groups.get(u.group) ?? []), i]));
  const usable = [...groups.values()].filter((g) => g.length >= 2);
  const kept = usable.reduce((a, g) => a + g.length, 0);
  let passed = 0;
  for (let s = 1; s <= shuffles; s++) {
    const r = rng(10_000 + s);
    const out: ScoreUnit[] = [];
    for (const g of usable) {
      const order = [...g];
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      order.forEach((idx, k) => out.push({ ...units[idx], challenger: units[order[(k + 1) % order.length]].challenger }));
    }
    if (passRule(out).pass) passed += 1;
  }
  const share = shuffles ? passed / shuffles : 0;
  return { shuffles, passed, share, ok: share <= 0.05, kept };
}

// ---- NFL calendar ----

/** The US Eastern calendar date of a moment, YYYY-MM-DD. */
export function easternDay(iso: string | number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/** NFL weeks run Tuesday to Monday; week 1 starts the Tuesday after Labor Day (the first Monday in September). */
function weekOneTuesday(year: number): number {
  const sep1 = new Date(Date.UTC(year, 8, 1));
  const toMonday = (8 - sep1.getUTCDay()) % 7;
  return Date.UTC(year, 8, 1 + toMonday + 1);
}

/** Season and week of a game date (YYYY-MM-DD, Eastern). Weeks after 18 are the playoffs (19 wild card ... ). */
export function nflWeekOf(day: string): { season: number; week: number } {
  const t = Date.parse(`${day}T00:00:00Z`);
  const y = Number(day.slice(0, 4));
  const season = t >= weekOneTuesday(y) ? y : y - 1;
  return { season, week: Math.floor((t - weekOneTuesday(season)) / (7 * 86400000)) + 1 };
}

/** The moment a season's regular-season week has fully finished: 10:00 UTC on the Tuesday after it. */
export function afterWeek(season: number, week: number): number {
  return weekOneTuesday(season) + week * 7 * 86400000 + 10 * 3600_000;
}
