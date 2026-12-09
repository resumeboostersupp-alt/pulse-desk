// "Will revenue growth continue?" (owner 2026-12-08; research/revgrowth-design.md; register family
// revgrowth-2026-12-08). Pure: no network, no database, no clock. The history script (scripts/backtest-revgrowth.mjs,
// runner only), the forward record and the growth cards all use these same functions, so a card's estimate is computed
// exactly as the tested one was.
//
//   chain / classify / features     a company's consecutive quarters -> its class (normal, lumpy, tiny base, ...) and the
//                                   twelve registered features (design note section 4)
//   fitScaler / fitLogit / fitRidge the registered fits: standardise on training rows, ridge 1.0 off the intercept
//   fitCells / cellOf               residual quantiles by size x volatility cell, for the 80% ranges
//   estimate                        one company's chances and ranges from a fitted model (revgrowth-results.ts)
//   bandOf / paceOf / cellKey       the base-rate table's cells
//
// Nothing here is advice, an order or a size: it estimates a company's own reported revenue.

export const LN10 = Math.log(10);
/** A year-ago quarter (or next quarter's comparison quarter) under this is a tiny base: growth from it is not a trend. */
export const TINY_BASE_FLOOR = 1_000_000;
/** One of the last four quarters holding this share of their sum or more is lumpy revenue. */
export const LUMPY_SHARE = 0.6;
/** Latest over year-ago at or beyond this (or its inverse) is a jump, not a growth rate. */
export const JUMP_RATIO = 10;
/** Quarter ends this many days apart are consecutive (a 52-53 week year moves an end by a few days). */
export const CONSECUTIVE: readonly [number, number] = [75, 105];
/** Rows growing at least this much are asked whether they keep half their pace (entry b). */
export const PACE_MIN_GROWTH = 0.05;

export const FEATURES = ["g0", "hinge", "g1", "g2", "runrate", "comp", "qoq", "streak", "vol", "size", "lumpy", "short"] as const;
export type FeatureName = (typeof FEATURES)[number];
export const K: number = FEATURES.length;

const DAY = 86_400_000;
const dayMs = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);
export const daysApart = (a: string, b: string): number => Math.round((dayMs(b) - dayMs(a)) / DAY);
const clip = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const sigmoid = (x: number) => (x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x)));

/** ln(x / y) clipped to +-ln 10; null unless both are above zero. The one growth measure every feature uses. */
export function L(x: number | null | undefined, y: number | null | undefined): number | null {
  if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y) || !(x > 0) || !(y > 0)) return null;
  return clip(Math.log(x / y), -LN10, LN10);
}

export type Q = { end: string; val: number };

/**
 * The consecutive run of quarters ending at the newest one: [R0 (latest), R1, ...]. A missing quarter (ends not 75 to
 * 105 days apart) ends the run, so a feature never compares quarters that are not a year apart.
 */
export function chain(quarters: readonly Q[], max = 12): number[] {
  const qs = [...quarters].filter((q) => q && typeof q.end === "string" && Number.isFinite(q.val)).sort((a, b) => (a.end < b.end ? 1 : -1));
  const out: number[] = [];
  for (let i = 0; i < qs.length && out.length < max; i++) {
    if (i > 0) {
      const gap = daysApart(qs[i].end, qs[i - 1].end);
      if (gap < CONSECUTIVE[0] || gap > CONSECUTIVE[1]) break;
    }
    out.push(Math.max(0, qs[i].val));
  }
  return out;
}

export type RevClass = "ok" | "tiny-base" | "lumpy" | "jump" | "too-few" | "no-revenue";

/** The largest of the last four quarters over their sum (1 when the sum is nil). */
export function lumpyShare(R: readonly number[]): number {
  const four = R.slice(0, 4);
  const sum = four.reduce((a, b) => a + b, 0);
  return sum > 0 ? Math.max(...four) / sum : 1;
}

/**
 * Whether a year-on-year growth rate means anything for this company right now (design note section 3). Only "ok"
 * rows are fitted on, scored or given a chance; the others get a plain sentence and their own base rate.
 */
export function classify(R: readonly number[]): RevClass {
  if (R.length < 5) return "too-few";
  if (!(R[0] > 0)) return "no-revenue";
  if (R[4] < TINY_BASE_FLOOR || R[3] < TINY_BASE_FLOOR) return "tiny-base";
  if (lumpyShare(R) >= LUMPY_SHARE) return "lumpy";
  const ratio = R[0] / R[4];
  if (ratio >= JUMP_RATIO || ratio <= 1 / JUMP_RATIO) return "jump";
  return "ok";
}

/** Year-on-year log growth k quarters back, when both quarters are on file and above zero. */
const yoyAt = (R: readonly number[], k: number): number | null => (k + 4 < R.length ? L(R[k], R[k + 4]) : null);

/** The twelve registered features of an "ok" chain, in FEATURES order. Null for any other class. */
export function features(R: readonly number[]): Float64Array | null {
  if (classify(R) !== "ok") return null;
  const g0 = L(R[0], R[4]) as number;
  const g1 = yoyAt(R, 1) ?? g0;
  const g2 = yoyAt(R, 2) ?? g1;
  let streak = 0;
  for (let k = 0; k < 8; k++) {
    const g = yoyAt(R, k);
    if (g == null || !(g > 0)) break;
    streak++;
  }
  const logs: number[] = [];
  for (let k = 0; k < 8; k++) {
    const g = yoyAt(R, k);
    if (g != null) logs.push(g);
  }
  let vol = 0;
  if (logs.length >= 3) {
    const m = logs.reduce((a, b) => a + b, 0) / logs.length;
    vol = Math.sqrt(logs.reduce((a, b) => a + (b - m) ** 2, 0) / (logs.length - 1));
  }
  const ttm = R[0] + R[1] + R[2] + R[3];
  return Float64Array.from([
    g0,
    Math.max(g0 - Math.log(1.5), 0),
    g1,
    g2,
    L(R[0], R[3]) as number,
    (R.length >= 8 ? L(R[3], R[7]) : null) ?? 0,
    L(R[0], R[1]) ?? 0,
    streak / 8,
    vol,
    clip(Math.log(Math.max(ttm, 1)), Math.log(1e5), Math.log(1e11)) - Math.log(1e8),
    lumpyShare(R),
    R.length < 8 ? 1 : 0,
  ]);
}

// ------------------------------------------------------------------ the base-rate table's cells

export const BANDS: ReadonlyArray<{ lo: number; hi: number; label: string }> = [
  { lo: -Infinity, hi: -0.2, label: "shrinking more than 20%" },
  { lo: -0.2, hi: 0, label: "shrinking up to 20%" },
  { lo: 0, hi: 0.1, label: "growing up to 10%" },
  { lo: 0.1, hi: 0.25, label: "growing 10-25%" },
  { lo: 0.25, hi: 0.6, label: "growing 25-60%" },
  { lo: 0.6, hi: 1, label: "growing 60-100%" },
  { lo: 1, hi: Infinity, label: "more than doubling" },
];
/** The growth band of a simple year-on-year change (0.82 = +82%). */
export const bandOf = (growth: number): number => {
  for (let i = 0; i < BANDS.length; i++) if (growth < BANDS[i].hi) return i;
  return BANDS.length - 1;
};
export type Pace = "speeding up" | "slowing" | "mixed";
export const PACES: readonly Pace[] = ["speeding up", "slowing", "mixed"];
/** Growth rose in each of the last two quarters, fell in each, or neither (exact figures; no rounding ranges here). */
export function paceOf(R: readonly number[]): Pace {
  const a = yoyAt(R, 0);
  const b = yoyAt(R, 1);
  const c = yoyAt(R, 2);
  if (a == null || b == null || c == null) return "mixed";
  if (a > b && b > c) return "speeding up";
  if (a < b && b < c) return "slowing";
  return "mixed";
}
export const cellKey = (band: number, pace: Pace, small: boolean): string => `${band}|${pace}|${small ? "small" : "all"}`;

export type BaseRate = {
  /** Past company-quarters in the cell with a next report. */
  n: number;
  /** Share whose next quarter was above the same quarter a year earlier. */
  grew: number | null;
  /** Median next-quarter year-on-year growth (simple, 0.48 = +48%). */
  medianNext: number | null;
  /** Among those growing at least 5%: share that kept at least half the pace. */
  keptPace: number | null;
  /** Share whose next four quarters were above the last four (rows with a year of later filings). */
  higherYearOn: number | null;
};

// ------------------------------------------------------------------ the registered fits

export type Scaler = { mean: number[]; sd: number[] };

/** Mean and standard deviation of each column over the training rows (a constant column gets sd 1). */
export function fitScaler(X: ArrayLike<number>, idx: ArrayLike<number>, k = K): Scaler {
  const mean = new Array<number>(k).fill(0);
  const sd = new Array<number>(k).fill(0);
  const n = idx.length;
  for (let r = 0; r < n; r++) for (let j = 0; j < k; j++) mean[j] += X[idx[r] * k + j];
  for (let j = 0; j < k; j++) mean[j] /= Math.max(1, n);
  for (let r = 0; r < n; r++) for (let j = 0; j < k; j++) sd[j] += (X[idx[r] * k + j] - mean[j]) ** 2;
  for (let j = 0; j < k; j++) {
    sd[j] = Math.sqrt(sd[j] / Math.max(1, n - 1));
    if (!(sd[j] > 1e-12)) sd[j] = 1;
  }
  return { mean, sd };
}

/** intercept + sum of w_j x standardised x_j for row i. */
export function linear(w: ArrayLike<number>, X: ArrayLike<number>, i: number, s: Scaler, k = K): number {
  let v = w[0];
  for (let j = 0; j < k; j++) v += w[j + 1] * ((X[i * k + j] - s.mean[j]) / s.sd[j]);
  return v;
}

function solveSym(A: Float64Array, b: Float64Array, m: number): Float64Array {
  const M = Float64Array.from(A);
  const v = Float64Array.from(b);
  for (let c = 0; c < m; c++) {
    let piv = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(M[r * m + c]) > Math.abs(M[piv * m + c])) piv = r;
    if (Math.abs(M[piv * m + c]) < 1e-14) continue;
    if (piv !== c) {
      for (let j = 0; j < m; j++) [M[c * m + j], M[piv * m + j]] = [M[piv * m + j], M[c * m + j]];
      [v[c], v[piv]] = [v[piv], v[c]];
    }
    for (let r = 0; r < m; r++) {
      if (r === c) continue;
      const f = M[r * m + c] / M[c * m + c];
      if (!f) continue;
      for (let j = c; j < m; j++) M[r * m + j] -= f * M[c * m + j];
      v[r] -= f * v[c];
    }
  }
  const out = new Float64Array(m);
  for (let c = 0; c < m; c++) out[c] = Math.abs(M[c * m + c]) < 1e-14 ? 0 : v[c] / M[c * m + c];
  return out;
}

/**
 * Logistic regression on standardised features by Newton's method, ridge penalty `l2` on every weight but the
 * intercept. Returns [intercept, w_1..w_k]. y is 0/1 per row index.
 */
export function fitLogit(X: ArrayLike<number>, y: ArrayLike<number>, idx: ArrayLike<number>, s: Scaler, k = K, l2 = 1, iters = 200): number[] {
  const m = k + 1;
  const w = new Float64Array(m);
  const n = idx.length;
  if (!n) return Array.from(w);
  let pos = 0;
  for (let r = 0; r < n; r++) pos += y[idx[r]] ? 1 : 0;
  const p0 = clip(pos / n, 1e-6, 1 - 1e-6);
  w[0] = Math.log(p0 / (1 - p0));
  const row = new Float64Array(m);
  row[0] = 1;
  for (let it = 0; it < iters; it++) {
    const H = new Float64Array(m * m);
    const g = new Float64Array(m);
    for (let r = 0; r < n; r++) {
      const i = idx[r];
      let z = w[0];
      for (let j = 0; j < k; j++) {
        row[j + 1] = (X[i * k + j] - s.mean[j]) / s.sd[j];
        z += w[j + 1] * row[j + 1];
      }
      const p = sigmoid(z);
      const e = p - (y[i] ? 1 : 0);
      const wt = Math.max(p * (1 - p), 1e-9);
      for (let a = 0; a < m; a++) {
        g[a] += e * row[a];
        const xa = wt * row[a];
        for (let c = a; c < m; c++) H[a * m + c] += xa * row[c];
      }
    }
    for (let a = 0; a < m; a++) for (let c = 0; c < a; c++) H[a * m + c] = H[c * m + a];
    for (let a = 1; a < m; a++) {
      H[a * m + a] += l2;
      g[a] += l2 * w[a];
    }
    const step = solveSym(H, g, m);
    let big = 0;
    for (let a = 0; a < m; a++) {
      const d = clip(step[a], -5, 5);
      w[a] -= d;
      big = Math.max(big, Math.abs(d));
    }
    if (big < 1e-8) break;
  }
  return Array.from(w);
}

/** Ridge regression of z on standardised features (penalty off the intercept). Returns [intercept, w_1..w_k]. */
export function fitRidge(X: ArrayLike<number>, z: ArrayLike<number>, idx: ArrayLike<number>, s: Scaler, k = K, l2 = 1): number[] {
  const m = k + 1;
  const A = new Float64Array(m * m);
  const b = new Float64Array(m);
  const row = new Float64Array(m);
  row[0] = 1;
  for (let r = 0; r < idx.length; r++) {
    const i = idx[r];
    for (let j = 0; j < k; j++) row[j + 1] = (X[i * k + j] - s.mean[j]) / s.sd[j];
    for (let a = 0; a < m; a++) {
      b[a] += row[a] * z[i];
      for (let c = a; c < m; c++) A[a * m + c] += row[a] * row[c];
    }
  }
  for (let a = 0; a < m; a++) for (let c = 0; c < a; c++) A[a * m + c] = A[c * m + a];
  for (let a = 1; a < m; a++) A[a * m + a] += l2;
  return Array.from(solveSym(A, b, m));
}

export const chanceOf = (w: ArrayLike<number>, X: ArrayLike<number>, i: number, s: Scaler, k = K): number => sigmoid(linear(w, X, i, s, k));

/** The q-th quantile of a sorted array (linear between ranks). NaN when empty. */
export function quantileSorted(sorted: ArrayLike<number>, q: number): number {
  const n = sorted.length;
  if (!n) return NaN;
  const pos = clip(q, 0, 1) * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(n - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
export const quantiles3 = (xs: number[]): [number, number, number] => {
  const s = Float64Array.from(xs).sort();
  return [quantileSorted(s, 0.1), quantileSorted(s, 0.5), quantileSorted(s, 0.9)];
};

const SIZE_J = FEATURES.indexOf("size");
const VOL_J = FEATURES.indexOf("vol");
export const CELL_MIN = 500;

/** Residual quantiles (10%, 50%, 90%) per size-tercile x vol-tercile cell of the training rows; pooled under CELL_MIN rows. */
export type Cells = { sizeCuts: [number, number]; volCuts: [number, number]; pooled: [number, number, number]; cells: Array<[number, number, number] | null> };

export function cellOf(c: Pick<Cells, "sizeCuts" | "volCuts">, size: number, vol: number): number {
  const a = size <= c.sizeCuts[0] ? 0 : size <= c.sizeCuts[1] ? 1 : 2;
  const b = vol <= c.volCuts[0] ? 0 : vol <= c.volCuts[1] ? 1 : 2;
  return a * 3 + b;
}

export function fitCells(X: ArrayLike<number>, resid: ArrayLike<number>, idx: ArrayLike<number>, k = K, minCell = CELL_MIN): Cells {
  const sizes = new Float64Array(idx.length);
  const vols = new Float64Array(idx.length);
  for (let r = 0; r < idx.length; r++) {
    sizes[r] = X[idx[r] * k + SIZE_J];
    vols[r] = X[idx[r] * k + VOL_J];
  }
  const ss = Float64Array.from(sizes).sort();
  const vs = Float64Array.from(vols).sort();
  const out: Cells = { sizeCuts: [quantileSorted(ss, 1 / 3), quantileSorted(ss, 2 / 3)], volCuts: [quantileSorted(vs, 1 / 3), quantileSorted(vs, 2 / 3)], pooled: [0, 0, 0], cells: [] };
  const buckets: number[][] = Array.from({ length: 9 }, () => []);
  const all: number[] = [];
  for (let r = 0; r < idx.length; r++) {
    const e = resid[idx[r]];
    if (!Number.isFinite(e)) continue;
    all.push(e);
    buckets[cellOf(out, sizes[r], vols[r])].push(e);
  }
  out.pooled = all.length ? quantiles3(all) : [0, 0, 0];
  out.cells = buckets.map((b) => (b.length >= minCell ? quantiles3(b) : null));
  return out;
}

/** The 10%, 50%, 90% points for a row: the regression's prediction plus its cell's residual quantiles. */
export function rangeOf(pred: number, c: Cells, size: number, vol: number): [number, number, number] {
  const q = c.cells[cellOf(c, size, vol)] ?? c.pooled;
  return [pred + q[0], pred + q[1], pred + q[2]];
}

// ------------------------------------------------------------------ the fitted model the cards read

export type RangeModel = { w: number[]; cells: Cells };
export type RevgrowthModel = {
  /** Which history run fitted it: the results file's scoredAt day. */
  version: string;
  features: readonly string[];
  scaler: Scaler;
  /** Entry a (keeps growing), b (keeps half its pace; growing rows), d (higher a year on): logistic weights. */
  a: number[];
  b: number[] | null;
  d: number[] | null;
  /** Entry c (next quarter's log growth) and d's range (log change in four-quarter revenue). */
  c: RangeModel | null;
  dRange: RangeModel | null;
};

export type Estimate = {
  cls: RevClass;
  /** Simple year-on-year growth now (0.82 = +82%); null without a year-ago quarter above zero. */
  growthNow: number | null;
  pace: Pace;
  band: number | null;
  /** Chances, present only for an "ok" chain with a fitted model. */
  pGrow: number | null;
  pPace: number | null;
  pYear: number | null;
  /** Next quarter's year-on-year growth: the 10%, 50%, 90% points as simple changes. */
  next: [number, number, number] | null;
  year: [number, number, number] | null;
  /** The model's largest pushes on chance a, signed (positive supports growth continuing), largest first. */
  pushes: Array<{ feature: FeatureName; push: number }>;
  /** The features themselves, for the reasons' figures. */
  x: number[] | null;
};

const expm1Clip = (x: number) => Math.exp(clip(x, -LN10, LN10)) - 1;

/**
 * One company's estimate from its quarters (newest known figures) and a fitted model. Without a model, or for a chain
 * that is not "ok", only the facts (class, growth now, pace, band) are filled in: no chance is ever invented.
 */
export function estimate(quarters: readonly Q[], model: RevgrowthModel | null): Estimate {
  const R = chain(quarters);
  const cls = classify(R);
  const g = R.length >= 5 && R[0] > 0 && R[4] > 0 ? R[0] / R[4] - 1 : null;
  const out: Estimate = { cls, growthNow: g, pace: paceOf(R), band: g == null ? null : bandOf(g), pGrow: null, pPace: null, pYear: null, next: null, year: null, pushes: [], x: null };
  const x = features(R);
  if (!x) return out;
  out.x = Array.from(x);
  if (!model || model.features.length !== K || model.features.some((f, j) => f !== FEATURES[j])) return out;
  const s = model.scaler;
  out.pGrow = chanceOf(model.a, x, 0, s);
  if (model.b && g != null && g >= PACE_MIN_GROWTH) out.pPace = chanceOf(model.b, x, 0, s);
  if (model.d && R.length >= 5) out.pYear = chanceOf(model.d, x, 0, s);
  if (model.c) {
    const r = rangeOf(linear(model.c.w, x, 0, s), model.c.cells, x[SIZE_J], x[VOL_J]);
    out.next = [expm1Clip(r[0]), expm1Clip(r[1]), expm1Clip(r[2])];
  }
  if (model.dRange) {
    const r = rangeOf(linear(model.dRange.w, x, 0, s), model.dRange.cells, x[SIZE_J], x[VOL_J]);
    out.year = [expm1Clip(r[0]), expm1Clip(r[1]), expm1Clip(r[2])];
  }
  out.pushes = FEATURES.map((feature, j) => ({ feature, push: model.a[j + 1] * ((x[j] - s.mean[j]) / s.sd[j]) })).sort((p, q) => Math.abs(q.push) - Math.abs(p.push));
  return out;
}

// ------------------------------------------------------------------ outcomes (labels and grading share one rule)

export type Outcome = {
  /** Next quarter above its year-ago quarter. */
  grew: 0 | 1;
  /** Next quarter's simple year-on-year growth and its clipped log. */
  nextGrowth: number;
  z: number;
  /** Kept at least half the pace; null when the row was not growing at least 5%. */
  keptPace: 0 | 1 | null;
};

/** The outcome of a decision made on chain R, given the next quarter's revenue and its year-ago quarter as then known. */
export function outcomeOf(R: readonly number[], nextRev: number, nextYearAgo: number): Outcome | null {
  const z = L(nextRev, nextYearAgo);
  if (z == null && !(nextYearAgo > 0)) return null;
  const nextGrowth = nextYearAgo > 0 ? nextRev / nextYearAgo - 1 : 0;
  const now = R.length >= 5 && R[4] > 0 ? R[0] / R[4] - 1 : null;
  return {
    grew: nextRev > nextYearAgo ? 1 : 0,
    nextGrowth,
    z: z ?? -LN10,
    keptPace: now != null && now >= PACE_MIN_GROWTH ? (nextGrowth >= 0.5 * now ? 1 : 0) : null,
  };
}
