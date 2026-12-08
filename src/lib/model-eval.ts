// The shared evaluation harness for every predictive model on the site (brief picks-models, 2026-12-07).
// Pure: no database, no network, no clock, no imports. Scripts that score a registered test and the unit tests use it;
// pages only read the results files those scripts write.
//
// ------------------------------------------------------------------ API (keep it small)
//
// Rows. One row = one decision: a symbol (or a market-wide series, symbol "*") on a decision day, the features known
// by that day's close, and the outcome that is known only at `exitDay`.
//
//   type EvalRow = {
//     day: "YYYY-MM-DD";                  decision day; features must be known by its close
//     symbol: string;
//     features: Record<string, number | null>;
//     publishedAt?: Record<string, string | null> | string | null;
//                                         when each feature (or the whole row) became public, ISO day or time.
//                                         pointInTime() nulls any feature published AFTER `day` (late = unusable).
//     exitDay: "YYYY-MM-DD";              the day the outcome is complete (end of the horizon)
//     ret?: number | null;                forward return over the horizon, before cost
//     y?: 0 | 1 | null;                   binary label, for probability models
//     bench?: number | null;              benchmark return over the same window (e.g. SPY); optional
//   }
//
// Steps, in the order a test uses them:
//   pointInTime(rows)                     -> { rows, nulled }      drop features published after the decision day
//   walkForwardSplits(rows, opts)         -> Split[]               monthly (or any key) train/test splits with
//                                                                  PURGE (no training row whose outcome window reaches
//                                                                  the test block) and EMBARGO (no training row dated
//                                                                  within `embargoDays` calendar days before it)
//   walkForward(rows, model, opts)        -> Float64Array          out-of-sample predictions, NaN where none
//       models: logisticModel(names, {l2}) fixed L2 on standardised features, unpenalised intercept
//               rankAverageModel(names, signs) no fitting: mean of each feature's within-day percentile rank
//               baseRateModel()           the training rows' share with y = 1
//   evaluateProbabilities(rows, p, opts)  -> ProbabilityReport     Brier, log loss, vs a base rate (or any comparator),
//                                                                  monthly gains with a Newey-West t, both halves,
//                                                                  calibration buckets and slope
//   evaluateRanking(rows, score, opts)    -> RankingReport         top-K (or top share) per day after a round-trip
//                                                                  cost (0.5% default) against the day's average or
//                                                                  `bench`; hit rate vs the base rate, mean excess,
//                                                                  Newey-West t over days (lag = overlap of horizons)
//   multipleTesting(tried, alpha)         -> TrialsNote            Bonferroni alpha and t needed, and the t that the
//                                                                  best of `tried` null variants would reach by luck
//
// Building blocks also exported: brier, logLoss, neweyWest, nonOverlapping, calibrationBuckets, calibrationSlope,
// percentileRanks, pTwo, monthOf, halves.
//
// Rules this file enforces, so a test cannot quietly break them: a prediction is only made from rows whose outcome was
// complete before the test block starts; a feature published after its decision day is never used; every return
// figure in a ranking report is after cost; every t over overlapping horizons is Newey-West corrected.

export type EvalRow = {
  day: string;
  symbol: string;
  features: Record<string, number | null>;
  publishedAt?: Record<string, string | null> | string | null;
  exitDay: string;
  ret?: number | null;
  y?: 0 | 1 | null;
  bench?: number | null;
};

// ------------------------------------------------------------------ small maths

export const monthOf = (day: string) => day.slice(0, 7);
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const clampP = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));
export const brier = (p: number, y: number) => (p - y) * (p - y);
export const logLoss = (p: number, y: number) => -(y ? Math.log(clampP(p)) : Math.log(1 - clampP(p)));
const sigmoid = (z: number) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

function normCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
/** Two-sided normal p of a t. */
export const pTwo = (t: number | null) => (t == null || !Number.isFinite(t) ? null : 2 * (1 - normCdf(Math.abs(t))));

/** Inverse normal CDF (Acklam's rational approximation; |error| < 1.2e-9). */
function normInv(p: number): number {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) return -normInv(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

export type TStat = { n: number; mean: number | null; se: number | null; t: number | null; lag: number };

/**
 * Mean, Newey-West standard error (Bartlett weights) and t of a series. lag 0 is the plain t. For returns measured
 * over h periods but sampled every period, use lag = h - 1: neighbouring values share h - 1 periods of outcome.
 */
export function neweyWest(xs: readonly number[], lag: number): TStat {
  const n = xs.length;
  const L = Math.max(0, Math.min(Math.floor(lag), n - 1));
  if (n < 2) return { n, mean: n ? xs[0] : null, se: null, t: null, lag: L };
  const m = xs.reduce((s, x) => s + x, 0) / n;
  const e = xs.map((x) => x - m);
  let s = 0;
  for (let i = 0; i < n; i++) s += e[i] * e[i];
  for (let k = 1; k <= L; k++) {
    let c = 0;
    for (let i = k; i < n; i++) c += e[i] * e[i - k];
    s += 2 * (1 - k / (L + 1)) * c;
  }
  // Small-sample scaling n / (n - 1), so lag 0 equals the textbook t.
  const v = Math.max(0, s / (n - 1)) / n;
  const se = Math.sqrt(v);
  return { n, mean: m, se, t: se > 0 ? m / se : null, lag: L };
}

/** Every `step`-th value starting at `offset`: the non-overlapping alternative to Newey-West. */
export const nonOverlapping = <T,>(xs: readonly T[], step: number, offset = 0): T[] => xs.filter((_, i) => i >= offset && (i - offset) % Math.max(1, step) === 0);

/** Percentile ranks 0..1 (average ranks for ties; a single value gets 0.5). Nulls stay null. */
export function percentileRanks(xs: ReadonlyArray<number | null>): Array<number | null> {
  const idx = xs.map((v, i) => ({ v, i })).filter((x): x is { v: number; i: number } => isNum(x.v)).sort((a, b) => a.v - b.v);
  const out: Array<number | null> = xs.map(() => null);
  const n = idx.length;
  if (n === 1) out[idx[0].i] = 0.5;
  for (let a = 0; a < n && n > 1; ) {
    let b = a;
    while (b + 1 < n && idx[b + 1].v === idx[a].v) b++;
    const r = (a + b) / 2 / (n - 1);
    for (let k = a; k <= b; k++) out[idx[k].i] = r;
    a = b + 1;
  }
  return out;
}

/** Split an ordered series of { key } into an earlier and a later half by count of keys. */
export function halves<T extends { key: string }>(series: readonly T[]): { early: T[]; late: T[]; split: string | null } {
  const h = Math.floor(series.length / 2);
  return { early: series.slice(0, h), late: series.slice(h), split: series[h]?.key ?? null };
}

// ------------------------------------------------------------------ point in time

const dayPart = (s: string) => s.slice(0, 10);

/** Null every feature published after its row's decision day. A row-level publishedAt applies to every feature. */
export function pointInTime(rows: readonly EvalRow[]): { rows: EvalRow[]; nulled: number } {
  let nulled = 0;
  const out = rows.map((r) => {
    if (r.publishedAt == null) return r;
    const f: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(r.features)) {
      const at = typeof r.publishedAt === "string" ? r.publishedAt : (r.publishedAt[k] ?? null);
      if (v != null && at != null && dayPart(at) > r.day) {
        f[k] = null;
        nulled++;
      } else f[k] = v;
    }
    return { ...r, features: f };
  });
  return { rows: out, nulled };
}

// ------------------------------------------------------------------ walk-forward

export type Split = { key: string; start: string; train: number[]; test: number[]; purged: number; embargoed: number };
export type SplitOptions = {
  /** Block key of a row; default its month. Blocks are tested in key order. */
  keyOf?: (r: EvalRow) => string;
  /** First day of a block (rows of the block have day >= start); default key + "-01" for months. */
  startOf?: (key: string) => string;
  /** Blocks of training needed before the first test block; default 12. */
  minTrainBlocks?: number;
  /** Calendar days before the test block's start in which a row may not train; default 0. */
  embargoDays?: number;
  /** Expanding (default) or rolling window of this many blocks. */
  window?: number | null;
};

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/**
 * Walk-forward splits. For each block B (in key order), train = rows of earlier blocks whose exitDay is before B's start
 * (PURGE: an outcome still open when B starts would leak B's prices into training) and whose day is not within
 * embargoDays before B's start (EMBARGO). A block is tested once at least minTrainBlocks earlier blocks contribute rows.
 */
export function walkForwardSplits(rows: readonly EvalRow[], opts: SplitOptions = {}): Split[] {
  const keyOf = opts.keyOf ?? ((r: EvalRow) => monthOf(r.day));
  const startOf = opts.startOf ?? ((k: string) => (k.length === 7 ? `${k}-01` : k));
  const minTrain = opts.minTrainBlocks ?? 12;
  const embargo = opts.embargoDays ?? 0;
  const keys = rows.map(keyOf);
  const blocks = [...new Set(keys)].sort();
  const out: Split[] = [];
  for (let bi = 0; bi < blocks.length; bi++) {
    const key = blocks[bi];
    const start = startOf(key);
    const lo = opts.window ? blocks[Math.max(0, bi - opts.window)] : null;
    const cut = addDays(start, -embargo);
    const train: number[] = [];
    const used = new Set<string>();
    let purged = 0;
    let embargoed = 0;
    for (let i = 0; i < rows.length; i++) {
      const k = keys[i];
      if (!(k < key) || (lo != null && k < lo)) continue;
      if (!(rows[i].exitDay < start)) {
        purged++;
        continue;
      }
      if (embargo > 0 && rows[i].day >= cut) {
        embargoed++;
        continue;
      }
      train.push(i);
      used.add(k);
    }
    if (used.size < minTrain) continue;
    const test: number[] = [];
    for (let i = 0; i < rows.length; i++) if (keys[i] === key) test.push(i);
    out.push({ key, start, train, test, purged, embargoed });
  }
  return out;
}

export type Predictor = (r: EvalRow, i: number) => number;
export type Model = { name: string; fit: (rows: readonly EvalRow[], train: readonly number[]) => Predictor | null };

/** Out-of-sample predictions: each test row is predicted by a model fitted on its split's training rows only. */
export function walkForward(rows: readonly EvalRow[], model: Model, splits: readonly Split[]): Float64Array {
  const pred = new Float64Array(rows.length).fill(Number.NaN);
  for (const s of splits) {
    const f = model.fit(rows, s.train);
    if (!f) continue;
    for (const i of s.test) pred[i] = f(rows[i], i);
  }
  return pred;
}

/** The training rows' share with y = 1 (rows with no label are skipped). */
export function baseRateModel(): Model {
  return {
    name: "base rate",
    fit: (rows, train) => {
      let n = 0;
      let k = 0;
      for (const i of train) {
        const y = rows[i].y;
        if (y == null) continue;
        n++;
        k += y;
      }
      if (!n) return null;
      const p = k / n;
      return () => p;
    },
  };
}

/**
 * Logistic regression on the named features, standardised on the training rows (a missing value enters as the
 * training mean, z = 0), fixed L2 penalty on the slopes (not the intercept), Newton-Raphson. No penalty search.
 */
export function logisticModel(names: readonly string[], opts: { l2?: number; iters?: number } = {}): Model {
  const l2 = opts.l2 ?? 1;
  const iters = opts.iters ?? 50;
  return {
    name: `logistic(${names.join(", ")}; L2 ${l2})`,
    fit: (rows, train) => {
      const k = names.length;
      const tr = train.filter((i) => rows[i].y != null);
      if (tr.length < k + 2) return null;
      const mu = new Array<number>(k).fill(0);
      const sd = new Array<number>(k).fill(1);
      for (let j = 0; j < k; j++) {
        const v = tr.map((i) => rows[i].features[names[j]]).filter(isNum);
        const m = mean(v) ?? 0;
        const s = v.length > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - m) * (x - m), 0) / (v.length - 1)) : 0;
        mu[j] = m;
        sd[j] = s > 0 ? s : 1;
      }
      const zOf = (r: EvalRow) => names.map((nm, j) => {
        const v = r.features[nm];
        return isNum(v) ? (v - mu[j]) / sd[j] : 0;
      });
      const Z = tr.map((i) => zOf(rows[i]));
      const Y = tr.map((i) => rows[i].y as number);
      const ybar = Y.reduce((a, y) => a + y, 0) / Y.length;
      const beta = new Array<number>(k + 1).fill(0);
      const p0 = Math.min(1 - 1e-9, Math.max(1e-9, ybar));
      beta[0] = Math.log(p0 / (1 - p0));
      const d = k + 1;
      for (let it = 0; it < iters; it++) {
        const g = new Array<number>(d).fill(0);
        const H = Array.from({ length: d }, () => new Array<number>(d).fill(0));
        for (let j = 1; j < d; j++) {
          g[j] -= l2 * beta[j];
          H[j][j] += l2;
        }
        for (let r = 0; r < Z.length; r++) {
          const z = Z[r];
          let eta = beta[0];
          for (let j = 0; j < k; j++) eta += beta[j + 1] * z[j];
          const p = sigmoid(eta);
          const res = Y[r] - p;
          const w = p * (1 - p);
          g[0] += res;
          for (let j = 0; j < k; j++) g[j + 1] += res * z[j];
          for (let a = 0; a < d; a++) {
            const xa = a === 0 ? 1 : z[a - 1];
            for (let b = a; b < d; b++) H[a][b] += w * xa * (b === 0 ? 1 : z[b - 1]);
          }
        }
        for (let a = 0; a < d; a++) for (let b = 0; b < a; b++) H[a][b] = H[b][a];
        const step = solveLinear(H, g);
        if (!step) break;
        let big = 0;
        for (let j = 0; j < d; j++) {
          beta[j] += step[j];
          big = Math.max(big, Math.abs(step[j]));
        }
        if (big < 1e-9) break;
      }
      const predictor: Predictor = (r) => {
        const z = zOf(r);
        let eta = beta[0];
        for (let j = 0; j < k; j++) eta += beta[j + 1] * z[j];
        return sigmoid(eta);
      };
      return Object.assign(predictor, { beta, mu, sd });
    },
  };
}

/**
 * No fitting: the mean, over the named features, of each feature's percentile rank among the rows of the same day
 * (sign -1 ranks a feature reversed). A missing value takes the middle rank 0.5. A score, not a probability.
 */
export function rankAverageModel(names: readonly string[], signs: readonly number[] = names.map(() => 1)): Model {
  return {
    name: `rank average(${names.join(", ")})`,
    fit: (rows) => {
      const cache = new Map<string, Map<number, number>>();
      let byDay: Map<string, number[]> | null = null;
      const scoreDay = (day: string) => {
        if (!byDay) {
          byDay = new Map();
          const m = byDay;
          rows.forEach((r, i) => {
            const a = m.get(r.day);
            if (a) a.push(i);
            else m.set(r.day, [i]);
          });
        }
        const ids = byDay.get(day) ?? [];
        const acc = new Map<number, number>(ids.map((i) => [i, 0]));
        names.forEach((nm, j) => {
          const vals = ids.map((i) => {
            const v = rows[i].features[nm];
            return isNum(v) ? v * (signs[j] ?? 1) : null;
          });
          const rk = percentileRanks(vals);
          ids.forEach((i, q) => acc.set(i, (acc.get(i) ?? 0) + (rk[q] ?? 0.5)));
        });
        for (const i of ids) acc.set(i, (acc.get(i) ?? 0) / names.length);
        cache.set(day, acc);
        return acc;
      };
      return (r, i) => (cache.get(r.day) ?? scoreDay(r.day)).get(i) ?? Number.NaN;
    },
  };
}

function solveLinear(A: number[][], bvec: number[]): number[] | null {
  const n = bvec.length;
  const M = A.map((row, i) => [...row, bvec[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (!(Math.abs(M[piv][c]) > 1e-12)) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let j = c; j <= n; j++) M[r][j] -= f * M[c][j];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

// ------------------------------------------------------------------ probability models

export type Bucket = { lo: number; hi: number; n: number; meanP: number | null; rate: number | null };

/** Equal-count buckets of the predictions (sorted by p): what was said on average, and what happened. */
export function calibrationBuckets(ps: ArrayLike<number>, ys: ArrayLike<number>, bins = 10): Bucket[] {
  const idx: number[] = [];
  for (let i = 0; i < ps.length; i++) if (isNum(ps[i]) && (ys[i] === 0 || ys[i] === 1)) idx.push(i);
  idx.sort((a, b) => ps[a] - ps[b]);
  const out: Bucket[] = [];
  for (let b = 0; b < bins; b++) {
    const part = idx.slice(Math.floor((b * idx.length) / bins), Math.floor(((b + 1) * idx.length) / bins));
    const n = part.length;
    out.push({
      lo: n ? ps[part[0]] : Number.NaN,
      hi: n ? ps[part[n - 1]] : Number.NaN,
      n,
      meanP: n ? part.reduce((s, i) => s + ps[i], 0) / n : null,
      rate: n ? part.reduce((s, i) => s + ys[i], 0) / n : null,
    });
  }
  return out;
}

/** Calibration slope and intercept: logistic fit of y on logit(p). Slope 1, intercept 0 is perfect; below 1 is overconfident. */
export function calibrationSlope(ps: ArrayLike<number>, ys: ArrayLike<number>): { slope: number | null; intercept: number | null } {
  // Group by logit rounded to 1e-3, then a two-parameter Newton fit (unpenalised).
  const groups = new Map<number, { x: number; n: number; y: number }>();
  for (let i = 0; i < ps.length; i++) {
    if (!isNum(ps[i]) || !(ys[i] === 0 || ys[i] === 1)) continue;
    const p = clampP(ps[i]);
    const x = Math.round(Math.log(p / (1 - p)) * 1000) / 1000;
    const g = groups.get(x) ?? { x, n: 0, y: 0 };
    g.n++;
    g.y += ys[i];
    groups.set(x, g);
  }
  if (groups.size < 2) return { slope: null, intercept: null };
  let a = 0;
  let b = 1;
  for (let it = 0; it < 100; it++) {
    let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
    for (const g of groups.values()) {
      const p = sigmoid(a + b * g.x);
      const r = g.y - g.n * p;
      const w = g.n * p * (1 - p);
      g0 += r;
      g1 += r * g.x;
      h00 += w;
      h01 += w * g.x;
      h11 += w * g.x * g.x;
    }
    const det = h00 * h11 - h01 * h01;
    if (!(Math.abs(det) > 1e-12)) return { slope: null, intercept: null };
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (h00 * g1 - h01 * g0) / det;
    a += da;
    b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  return { slope: b, intercept: a };
}

export type GainSeries = Array<{ key: string; v: number; n: number }>;
export type HalfGain = { from: string | null; to: string | null; blocks: number; mean: number | null };
export type ProbabilityReport = {
  n: number;
  blocks: number;
  baseRate: number | null;
  brier: { model: number | null; comparator: number | null };
  logLoss: { model: number | null; comparator: number | null };
  /** Per block: mean of (comparator Brier - model Brier); positive = the model is better. */
  gain: TStat & { p: number | null };
  early: HalfGain;
  late: HalfGain;
  calibration: { slope: number | null; intercept: number | null };
  buckets: Bucket[];
  series: GainSeries;
};

/**
 * Score probabilities p against a comparator (default: `base`, e.g. walk-forward base-rate predictions). Only rows
 * where both are numbers and y is 0/1 count. Gains are averaged per block (month by default) and the t over blocks is
 * Newey-West with `lag` (default 1: a block's last outcomes can run into the next).
 */
export function evaluateProbabilities(
  rows: readonly EvalRow[],
  p: ArrayLike<number>,
  comparator: ArrayLike<number>,
  opts: { keyOf?: (r: EvalRow) => string; lag?: number; bins?: number } = {},
): ProbabilityReport {
  const keyOf = opts.keyOf ?? ((r: EvalRow) => monthOf(r.day));
  const by = new Map<string, { s: number; n: number }>();
  const ps: number[] = [];
  const ys: number[] = [];
  let bm = 0, bc = 0, lm = 0, lc = 0, n = 0, pos = 0;
  for (let i = 0; i < rows.length; i++) {
    const y = rows[i].y;
    if (!(y === 0 || y === 1) || !isNum(p[i]) || !isNum(comparator[i])) continue;
    const g = brier(comparator[i], y) - brier(p[i], y);
    const k = keyOf(rows[i]);
    const c = by.get(k) ?? { s: 0, n: 0 };
    c.s += g;
    c.n++;
    by.set(k, c);
    bm += brier(p[i], y);
    bc += brier(comparator[i], y);
    lm += logLoss(p[i], y);
    lc += logLoss(comparator[i], y);
    n++;
    pos += y;
    ps.push(p[i]);
    ys.push(y);
  }
  const series: GainSeries = [...by.keys()].sort().map((key) => ({ key, v: by.get(key)!.s / by.get(key)!.n, n: by.get(key)!.n }));
  const t = neweyWest(series.map((x) => x.v), opts.lag ?? 1);
  const h = halves(series);
  const half = (xs: GainSeries): HalfGain => ({ from: xs[0]?.key ?? null, to: xs[xs.length - 1]?.key ?? null, blocks: xs.length, mean: mean(xs.map((x) => x.v)) });
  return {
    n,
    blocks: series.length,
    baseRate: n ? pos / n : null,
    brier: { model: n ? bm / n : null, comparator: n ? bc / n : null },
    logLoss: { model: n ? lm / n : null, comparator: n ? lc / n : null },
    gain: { ...t, p: pTwo(t.t) },
    early: half(h.early),
    late: half(h.late),
    calibration: calibrationSlope(ps, ys),
    buckets: calibrationBuckets(ps, ys, opts.bins ?? 10),
    series,
  };
}

// ------------------------------------------------------------------ rankings (returns after cost)

export type RankingReport = {
  days: number;
  picks: number;
  cost: number;
  /** Mean over days of (top picks' mean return - cost - the day's benchmark). */
  excess: TStat & { p: number | null };
  /** Share of picks whose return after cost beat the benchmark. */
  hitRate: number | null;
  /** Share of ALL rows whose return after the same cost beat the benchmark: what picking at random gives. */
  baseRate: number | null;
  /** Mean pick return after cost, and mean benchmark, per day. */
  pickMean: number | null;
  benchMean: number | null;
  early: HalfGain;
  late: HalfGain;
  series: GainSeries;
};

/**
 * Each day, take the `topK` highest scores (or the top `topShare` of the day's scored rows), charge `cost` (a round
 * trip, default 0.005) on each pick, and compare with the benchmark: `bench` on the row when `benchmark` is "bench",
 * else the plain mean return of every scored row that day ("day mean"). Days with fewer than `minRows` scored rows
 * are skipped. The t over days is Newey-West with `lag` (set it to horizon / spacing - 1 when windows overlap).
 */
export function evaluateRanking(
  rows: readonly EvalRow[],
  score: ArrayLike<number>,
  opts: { topK?: number; topShare?: number; cost?: number; benchmark?: "day mean" | "bench"; lag?: number; minRows?: number; keyOf?: (r: EvalRow) => string } = {},
): RankingReport {
  const cost = opts.cost ?? 0.005;
  const keyOf = opts.keyOf ?? ((r: EvalRow) => r.day);
  const byDay = new Map<string, number[]>();
  for (let i = 0; i < rows.length; i++) {
    if (!isNum(score[i]) || !isNum(rows[i].ret)) continue;
    if (opts.benchmark === "bench" && !isNum(rows[i].bench)) continue;
    const k = keyOf(rows[i]);
    const a = byDay.get(k) ?? [];
    a.push(i);
    byDay.set(k, a);
  }
  const series: GainSeries = [];
  let picks = 0, hits = 0, all = 0, allHits = 0;
  const pm: number[] = [];
  const bm: number[] = [];
  for (const key of [...byDay.keys()].sort()) {
    const ids = byDay.get(key)!;
    if (ids.length < (opts.minRows ?? 1)) continue;
    const k = opts.topK ?? Math.max(1, Math.floor(ids.length * (opts.topShare ?? 0.1)));
    if (ids.length < k) continue;
    const dayMean = ids.reduce((s, i) => s + (rows[i].ret as number), 0) / ids.length;
    const benchOf = (i: number) => (opts.benchmark === "bench" ? (rows[i].bench as number) : dayMean);
    const top = [...ids].sort((a, b) => score[b] - score[a] || (rows[a].symbol < rows[b].symbol ? -1 : 1)).slice(0, k);
    const after = top.map((i) => (rows[i].ret as number) - cost);
    const bench = top.reduce((s, i) => s + benchOf(i), 0) / top.length;
    const m = after.reduce((s, x) => s + x, 0) / after.length;
    series.push({ key, v: m - bench, n: top.length });
    pm.push(m);
    bm.push(bench);
    top.forEach((i, q) => {
      picks++;
      if (after[q] > benchOf(i)) hits++;
    });
    for (const i of ids) {
      all++;
      if ((rows[i].ret as number) - cost > benchOf(i)) allHits++;
    }
  }
  const t = neweyWest(series.map((x) => x.v), opts.lag ?? 0);
  const h = halves(series);
  const half = (xs: GainSeries): HalfGain => ({ from: xs[0]?.key ?? null, to: xs[xs.length - 1]?.key ?? null, blocks: xs.length, mean: mean(xs.map((x) => x.v)) });
  return {
    days: series.length,
    picks,
    cost,
    excess: { ...t, p: pTwo(t.t) },
    hitRate: picks ? hits / picks : null,
    baseRate: all ? allHits / all : null,
    pickMean: mean(pm),
    benchMean: mean(bm),
    early: half(h.early),
    late: half(h.late),
    series,
  };
}

// ------------------------------------------------------------------ how many variants were tried

export type TrialsNote = { tried: number; alpha: number; bonferroniAlpha: number; tNeeded: number; luckyBestT: number; words: string };

/**
 * Bonferroni: with `tried` variants judged at two-sided `alpha`, each needs p < alpha / tried, i.e. |t| above tNeeded.
 * luckyBestT is about what the best of `tried` independent null variants reaches by luck (sqrt(2 ln N), the usual
 * deflation yardstick); a reported t near it is not evidence.
 */
export function multipleTesting(tried: number, alpha = 0.05): TrialsNote {
  const N = Math.max(1, Math.floor(tried));
  const a = alpha / N;
  const tNeeded = -normInv(a / 2);
  const luckyBestT = N > 1 ? Math.sqrt(2 * Math.log(N)) : 0;
  return {
    tried: N,
    alpha,
    bonferroniAlpha: a,
    tNeeded,
    luckyBestT,
    words: N === 1
      // Math fix 2026-12-07: the registered bar is t of 2 or more, not 1.96; with one variant no adjustment is made.
      ? "One variant was tried, so no adjustment for trying several is needed; the registered bar (t of 2 or more) applies."
      : `${N} variants were tried, so each needs |t| above ${tNeeded.toFixed(2)} (Bonferroni, p below ${a.toPrecision(2)}); the best of ${N} variants with no edge would reach about t ${luckyBestT.toFixed(2)} by luck.`,
  };
}
