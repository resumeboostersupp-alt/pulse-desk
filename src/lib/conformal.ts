// Conformal ranges (models5 stage A, 2026-12-12): the pieces every "N-in-100 range" of the models5 family shares.
//
// A range here is  close x exp(lo x sigma x sqrt(h))  to  close x exp(hi x sigma x sqrt(h)),  where sigma is a daily
// swing forecast and (lo, hi) are quantiles of PAST standardised moves  z = ln(close[t+h] / close[t]) / (sigma[t] sqrt h)
// whose outcomes were already known when the range was issued. Three things make it "conformal" rather than the plain
// quantile table the older ranges use:
//
//   1. the finite-sample correction: with n past moves the lower edge is the floor((n + 1) a / 2)-th smallest and the
//      upper edge the ceil((n + 1)(1 - a / 2))-th smallest, so the range holds at least 1 - a of the time when the
//      past and the future are exchangeable (Vovk, Gammerman and Shafer 2005; split conformal, two-sided);
//   2. separate lower and upper edges, so a lopsided past gives a lopsided range;
//   3. group tables ("Mondrian" conformal): a range issued in a group (an earnings window, a wild-swing third) reads
//      that group's own past moves, falling back to the pooled table while the group is thin;
//   and optionally the adaptive rule of Gibbs and Candes (2021): the miss rate asked for is nudged after each batch of
//   known outcomes, a(t+1) = a(t) + gamma x (target miss - observed miss), so coverage recovers when the market changes.
//
// Pure: no database, no network, no clock. Scripts score with it; the server issues live ranges from a frozen table.

export const LEVELS = [0.5, 0.8, 0.95] as const;
export type Level = (typeof LEVELS)[number];

export type Bounds = { lo: number; hi: number; n: number };

/**
 * The two-sided conformal edges at miss rate `alpha` from past standardised moves sorted ascending.
 * Null when n is too small for the rank asked for (the honest answer is "no range", not a narrower one).
 */
export function conformalBounds(sorted: ArrayLike<number>, alpha: number): Bounds | null {
  const n = sorted.length;
  if (!(alpha > 0 && alpha < 1) || n < 1) return null;
  const kLo = Math.floor(((n + 1) * alpha) / 2);
  const kHi = Math.ceil((n + 1) * (1 - alpha / 2));
  if (kLo < 1 || kHi > n) return null;
  return { lo: sorted[kLo - 1], hi: sorted[kHi - 1], n };
}

/** The plain empirical quantile edges (type 7, no correction): the older ranges' recipe, kept as the baseline. */
export function plainBounds(sorted: ArrayLike<number>, alpha: number): Bounds | null {
  const n = sorted.length;
  if (n < 2) return null;
  const q = (p: number) => {
    const x = (n - 1) * p;
    const i = Math.floor(x);
    const f = x - i;
    return i + 1 < n ? sorted[i] * (1 - f) + sorted[i + 1] * f : sorted[n - 1];
  };
  return { lo: q(alpha / 2), hi: q(1 - alpha / 2), n };
}

/** One step of the adaptive rule. `miss` is the observed miss share of the batch just known; clamped to [0.01, 0.6]. */
export function adaptStep(alpha: number, miss: number, target: number, gamma: number): number {
  if (!Number.isFinite(miss)) return alpha;
  return Math.min(0.6, Math.max(0.01, alpha + gamma * (target - miss)));
}

/** Interval score (Winkler 1972; proper for a central 1 - alpha range): width plus 2/alpha times the miss distance. Lower is better. */
export function intervalScore(lo: number, hi: number, y: number, alpha: number): number {
  return hi - lo + (y < lo ? (2 / alpha) * (lo - y) : 0) + (y > hi ? (2 / alpha) * (y - hi) : 0);
}

/** RiskMetrics daily variance: v[t] = lambda v[t-1] + (1 - lambda) r[t]^2, seeded with the mean of the first `seed` squared returns. v[t] uses returns through t only. */
export function ewmaVariance(ret: ArrayLike<number>, lambda = 0.94, seed = 20): Float64Array {
  const n = ret.length;
  const v = new Float64Array(n).fill(NaN);
  if (n < seed) return v;
  let s = 0;
  for (let i = 0; i < seed; i++) s += ret[i] * ret[i];
  let cur = s / seed;
  v[seed - 1] = cur;
  for (let t = seed; t < n; t++) {
    cur = lambda * cur + (1 - lambda) * ret[t] * ret[t];
    v[t] = cur;
  }
  return v;
}

// ------------------------------------------------------------------ a frozen table, for the live range

/** Edges per level for one group, as stored in a results file. */
export type FrozenGroup = { n: number; edges: Array<{ level: number; lo: number; hi: number }> };
export type FrozenTable = {
  /** Bars ahead the table was measured for. */
  horizon: number;
  /** The last decision date whose outcomes are in the table. */
  through: string;
  /** A group with fewer past moves than this reads the pooled table. */
  minGroup: number;
  pooled: FrozenGroup;
  groups: Record<string, FrozenGroup>;
};

export type LiveRange = { level: number; low: number; high: number; lowMove: number; highMove: number; group: string; fromPooled: boolean; n: number };

/**
 * The live range from a frozen table: the same arithmetic as the scored one. `sigmaDaily` is the EWMA daily swing
 * through the last close. Null when the inputs are unusable or the level is not in the table.
 */
export function liveRange(table: FrozenTable, group: string, close: number, sigmaDaily: number, level: number): LiveRange | null {
  if (!(close > 0) || !(sigmaDaily > 0) || !Number.isFinite(sigmaDaily)) return null;
  const own = table.groups[group];
  const usePooled = !own || own.n < table.minGroup;
  const g = usePooled ? table.pooled : own;
  const e = g.edges.find((x) => Math.abs(x.level - level) < 1e-9);
  if (!e || !Number.isFinite(e.lo) || !Number.isFinite(e.hi)) return null;
  const k = sigmaDaily * Math.sqrt(table.horizon);
  return { level, low: close * Math.exp(e.lo * k), high: close * Math.exp(e.hi * k), lowMove: Math.exp(e.lo * k) - 1, highMove: Math.exp(e.hi * k) - 1, group: usePooled ? "pooled" : group, fromPooled: usePooled, n: g.n };
}

/** Whether a later close landed inside an issued range (edges included). */
export const inside = (low: number, high: number, close: number): boolean => close >= low && close <= high;

// ------------------------------------------------------------------ said versus held

export type CoverageCell = { label: string; n: number; held: number | null; below: number | null; above: number | null };

/** "Said 80, held x" in plain words, with the sample; "too few" under `min`. */
export function coverageWords(level: number, cell: Pick<CoverageCell, "n" | "held">, min = 30): string {
  const said = Math.round(level * 100);
  if (cell.held == null || cell.n < min) return `${cell.n.toLocaleString("en-US")} so far: too few to read (it needs ${min}).`;
  return `Said ${said} in 100; held ${(cell.held * 100).toFixed(0)} in 100 of ${cell.n.toLocaleString("en-US")}.`;
}
