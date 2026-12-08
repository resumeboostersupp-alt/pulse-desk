// The models4 harness (research/models4-design.md section 3): the pieces every registered model test shares, added to the
// walk-forward, purge/embargo, logistic and calibration-bucket tools of model-eval.ts (which it does not replace).
// Pure: no database, no network, no clock, no imports beyond model-eval. Scripts that score a registered test use it;
// pages only read the results files those scripts write.
//
//   COSTS                         one table of round-trip costs (fractions) every models4 return figure is net of
//   neweyWestT(xs, lag)           mean, Newey-West (Bartlett) standard error and t of a series
//   pTwoSided(t)                  two-sided normal p
//   benjaminiHochberg(ps, q)      which hypotheses survive the false-discovery rule, and BH-adjusted p values
//   holm(ps)                      Holm step-down adjusted p values
//   deflatedSharpe(xs, trials)    Bailey and Lopez de Prado (2014): chance the true Sharpe beats the best of N tries' luck
//   blockBootstrapMean(xs, ...)   stationary bootstrap (Politis and Romano 1994) interval of a mean
//   wilson(k, n)                  Wilson interval of a share
//   reliability(p, y, bins)       calibration table with Wilson intervals per bin
//   plattFit / isotonicFit        probability calibration, fitted on training predictions only
//   blendWithMarket(pm, pk, w)    logit pooling with the market price as the prior (bets)
//   olsFit / ridgeFit             linear regression (HAR-RV is olsFit on ln RV1/5/22)
//   gbtFit / gbtPredict           gradient-boosted trees: squared or logistic loss, quantile-bin splits, depth-limited,
//                                 optional monotone constraints per feature, seeded subsampling
//   regressionGain(...)           per-date squared-error gain of a candidate over a baseline, Newey-West t, halves
//
// Rules: every function is deterministic given its seed; nothing here reads a label it is not handed; a calibration or
// model is fitted only on rows the caller passes as training rows.

/** Round-trip costs (fraction of the amount traded), research/models4-design.md section 3 and the signals family. */
export const COSTS = Object.freeze({
  stock: 0.005,
  stockUnder5: 0.01,
  sectorFund: 0.002,
  countryFund: 0.002,
  spy: 0.0002,
  futures: 0.001,
  fx: 0.001,
  coin: 0.003,
});

export const mean = (xs: ArrayLike<number>): number => {
  let s = 0;
  for (let i = 0; i < xs.length; i++) s += xs[i];
  return xs.length ? s / xs.length : NaN;
};

export function sd(xs: ArrayLike<number>): number {
  const n = xs.length;
  if (n < 2) return NaN;
  const m = mean(xs);
  let v = 0;
  for (let i = 0; i < n; i++) v += (xs[i] - m) ** 2;
  return Math.sqrt(v / (n - 1));
}

export function normCdf(x: number): number {
  // Zelen and Severo (Abramowitz-Stegun 26.2.17), absolute error < 7.5e-8.
  const z = Math.abs(x);
  const k = 1 / (1 + 0.2316419 * z);
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const q = d * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  return x >= 0 ? 1 - q : q;
}

/** Inverse normal CDF (Acklam), relative error about 1e-9. */
export function normInv(p: number): number {
  if (!(p > 0 && p < 1)) return p <= 0 ? -Infinity : Infinity;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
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

export const pTwoSided = (t: number | null): number | null => (t == null || !Number.isFinite(t) ? null : 2 * (1 - normCdf(Math.abs(t))));

export type NwT = { n: number; mean: number; se: number | null; t: number | null; lag: number };

/** Mean with a Newey-West (Bartlett) standard error: the t to use when consecutive values overlap or are correlated. */
export function neweyWestT(xs: ArrayLike<number>, lag: number): NwT {
  const n = xs.length;
  const m = mean(xs);
  if (n < 3) return { n, mean: m, se: null, t: null, lag };
  let v = 0;
  for (let i = 0; i < n; i++) v += (xs[i] - m) ** 2;
  v /= n;
  const L = Math.max(0, Math.min(lag, n - 1));
  for (let l = 1; l <= L; l++) {
    let c = 0;
    for (let i = l; i < n; i++) c += (xs[i] - m) * (xs[i - l] - m);
    v += 2 * (1 - l / (L + 1)) * (c / n);
  }
  const se = v > 0 ? Math.sqrt(v / n) : null;
  return { n, mean: m, se, t: se ? m / se : null, lag: L };
}

/** Benjamini-Hochberg: adjusted p values (monotone) and which survive at q. Null p counts as 1 (not yet scored). */
export function benjaminiHochberg(ps: ReadonlyArray<number | null>, q: number): { adjusted: number[]; survives: boolean[] } {
  const m = ps.length;
  const p = ps.map((x) => (x == null || !Number.isFinite(x) ? 1 : x));
  const order = p.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const adjusted = new Array<number>(m).fill(1);
  let running = 1;
  for (let r = m - 1; r >= 0; r--) {
    const [x, i] = order[r];
    running = Math.min(running, (x * m) / (r + 1));
    adjusted[i] = Math.min(1, running);
  }
  return { adjusted, survives: adjusted.map((a) => a <= q) };
}

/** Holm step-down adjusted p values. */
export function holm(ps: ReadonlyArray<number | null>): number[] {
  const m = ps.length;
  const p = ps.map((x) => (x == null || !Number.isFinite(x) ? 1 : x));
  const order = p.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(m).fill(1);
  let running = 0;
  order.forEach(([x, i], r) => {
    running = Math.max(running, Math.min(1, (m - r) * x));
    out[i] = running;
  });
  return out;
}

/**
 * Deflated Sharpe ratio (Bailey and Lopez de Prado 2014) of a per-period return series after `trials` tries: the chance
 * that the true Sharpe exceeds the best Sharpe expected from `trials` tries of pure luck (per period, not annualised).
 * The variance of the tries' Sharpe ratios is taken as 1/T (independent tries with no true edge).
 */
export function deflatedSharpe(xs: ArrayLike<number>, trials: number): { sr: number; sr0: number; dsr: number } | null {
  const T = xs.length;
  if (T < 10 || trials < 1) return null;
  const m = mean(xs);
  const s = sd(xs);
  if (!(s > 0)) return null;
  const sr = m / s;
  let g3 = 0;
  let g4 = 0;
  for (let i = 0; i < T; i++) {
    const z = (xs[i] - m) / s;
    g3 += z ** 3;
    g4 += z ** 4;
  }
  g3 /= T;
  g4 /= T;
  const euler = 0.5772156649015329;
  const sr0 = trials <= 1 ? 0 : Math.sqrt(1 / T) * ((1 - euler) * normInv(1 - 1 / trials) + euler * normInv(1 - 1 / (trials * Math.E)));
  const z = ((sr - sr0) * Math.sqrt(T - 1)) / Math.sqrt(Math.max(1e-12, 1 - g3 * sr + ((g4 - 1) / 4) * sr * sr));
  return { sr, sr0, dsr: normCdf(z) };
}

/** The site's seeded generator (mulberry32), as in model-boost.ts and the backtest scripts. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stationary bootstrap (mean block length `block`) percentile interval of the mean. */
export function blockBootstrapMean(xs: ArrayLike<number>, opts: { block: number; draws?: number; seed?: number; level?: number }): { mean: number; lo: number; hi: number } {
  const n = xs.length;
  const draws = opts.draws ?? 2000;
  const rnd = mulberry32(opts.seed ?? 1);
  const pNew = 1 / Math.max(1, opts.block);
  const means = new Float64Array(draws);
  for (let d = 0; d < draws; d++) {
    let i = Math.floor(rnd() * n);
    let s = 0;
    for (let k = 0; k < n; k++) {
      if (k > 0) i = rnd() < pNew ? Math.floor(rnd() * n) : (i + 1) % n;
      s += xs[i];
    }
    means[d] = s / n;
  }
  means.sort();
  const a = (1 - (opts.level ?? 0.95)) / 2;
  const at = (q: number) => means[Math.min(draws - 1, Math.max(0, Math.floor(q * draws)))];
  return { mean: mean(xs), lo: at(a), hi: at(1 - a) };
}

/** Wilson score interval of k successes in n (95% by default). */
export function wilson(k: number, n: number, z = 1.959963984540054): { p: number | null; lo: number | null; hi: number | null } {
  if (n <= 0) return { p: null, lo: null, hi: null };
  const p = k / n;
  const den = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return { p, lo: Math.max(0, mid - half), hi: Math.min(1, mid + half) };
}

export type ReliabilityBin = { lo: number; hi: number; n: number; meanP: number | null; rate: number | null; rateLo: number | null; rateHi: number | null };

/** Reliability table: equal-width bins of the forecast chance, the observed rate in each with its Wilson interval. */
export function reliability(ps: ArrayLike<number>, ys: ArrayLike<number>, bins = 10): ReliabilityBin[] {
  const out: ReliabilityBin[] = [];
  for (let b = 0; b < bins; b++) out.push({ lo: b / bins, hi: (b + 1) / bins, n: 0, meanP: 0, rate: 0, rateLo: null, rateHi: null });
  const k = new Array<number>(bins).fill(0);
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (!Number.isFinite(p)) continue;
    const b = Math.min(bins - 1, Math.max(0, Math.floor(p * bins)));
    out[b].n++;
    out[b].meanP = (out[b].meanP as number) + p;
    k[b] += ys[i] ? 1 : 0;
  }
  out.forEach((o, b) => {
    if (!o.n) {
      o.meanP = null;
      o.rate = null;
      return;
    }
    o.meanP = (o.meanP as number) / o.n;
    const w = wilson(k[b], o.n);
    o.rate = w.p;
    o.rateLo = w.lo;
    o.rateHi = w.hi;
  });
  return out;
}

const clampP = (p: number) => Math.min(1 - 1e-9, Math.max(1e-9, p));
const logit = (p: number) => Math.log(clampP(p) / (1 - clampP(p)));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** Platt scaling: p' = sigmoid(a + b logit(p)), fitted by Newton on training chances and labels. */
export function plattFit(ps: ArrayLike<number>, ys: ArrayLike<number>, iters = 50): { a: number; b: number; apply: (p: number) => number } {
  let a = 0;
  let b = 1;
  for (let it = 0; it < iters; it++) {
    let ga = 0, gb = 0, haa = 0, hab = 0, hbb = 0;
    for (let i = 0; i < ps.length; i++) {
      const x = logit(ps[i]);
      const q = sigmoid(a + b * x);
      const r = q - (ys[i] ? 1 : 0);
      const w = q * (1 - q) + 1e-12;
      ga += r;
      gb += r * x;
      haa += w;
      hab += w * x;
      hbb += w * x * x;
    }
    const det = haa * hbb - hab * hab;
    if (!(Math.abs(det) > 1e-12)) break;
    const da = (hbb * ga - hab * gb) / det;
    const db = (haa * gb - hab * ga) / det;
    a -= da;
    b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  return { a, b, apply: (p: number) => sigmoid(a + b * logit(p)) };
}

/** Isotonic regression (pool adjacent violators) of labels on chances; returns a step function. */
export function isotonicFit(ps: ArrayLike<number>, ys: ArrayLike<number>): { knots: number[]; values: number[]; apply: (p: number) => number } {
  const idx = Array.from({ length: ps.length }, (_, i) => i).filter((i) => Number.isFinite(ps[i])).sort((i, j) => ps[i] - ps[j]);
  const blocks: Array<{ lo: number; hi: number; sum: number; n: number }> = [];
  for (const i of idx) {
    blocks.push({ lo: ps[i], hi: ps[i], sum: ys[i] ? 1 : 0, n: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].sum / blocks[blocks.length - 2].n >= blocks[blocks.length - 1].sum / blocks[blocks.length - 1].n) {
      const top = blocks.pop()!;
      const prev = blocks[blocks.length - 1];
      prev.hi = top.hi;
      prev.sum += top.sum;
      prev.n += top.n;
    }
  }
  const knots = blocks.map((b) => b.hi);
  const values = blocks.map((b) => b.sum / b.n);
  const apply = (p: number) => {
    if (!blocks.length) return p;
    let lo = 0, hi = knots.length - 1;
    if (p >= knots[hi]) return values[hi];
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (knots[m] >= p) hi = m;
      else lo = m + 1;
    }
    return values[lo];
  };
  return { knots, values, apply };
}

/** Logit pooling with the market price as the prior: w = 0 returns the market's chance, w = 1 the model's. */
export function blendWithMarket(pModel: number, pMarket: number, w: number): number {
  const k = Math.min(1, Math.max(0, w));
  return sigmoid((1 - k) * logit(pMarket) + k * logit(pModel));
}

/** Least squares with an optional ridge penalty (not on the intercept, column 0). X is row-major n x k incl. a 1 column. */
export function ridgeFit(X: ArrayLike<number>, y: ArrayLike<number>, n: number, k: number, lambda = 0): Float64Array {
  const A = new Float64Array(k * k);
  const b = new Float64Array(k);
  for (let i = 0; i < n; i++) {
    const yi = y[i];
    for (let a = 0; a < k; a++) {
      const xa = X[i * k + a];
      b[a] += xa * yi;
      for (let c = a; c < k; c++) A[a * k + c] += xa * X[i * k + c];
    }
  }
  for (let a = 0; a < k; a++) for (let c = 0; c < a; c++) A[a * k + c] = A[c * k + a];
  for (let a = 1; a < k; a++) A[a * k + a] += lambda;
  return solve(A, b, k);
}
export const olsFit = (X: ArrayLike<number>, y: ArrayLike<number>, n: number, k: number) => ridgeFit(X, y, n, k, 0);

function solve(A: Float64Array, b: Float64Array, k: number): Float64Array {
  const M = Float64Array.from(A);
  const v = Float64Array.from(b);
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(M[r * k + c]) > Math.abs(M[piv * k + c])) piv = r;
    if (Math.abs(M[piv * k + c]) < 1e-14) continue;
    if (piv !== c) {
      for (let j = 0; j < k; j++) [M[c * k + j], M[piv * k + j]] = [M[piv * k + j], M[c * k + j]];
      [v[c], v[piv]] = [v[piv], v[c]];
    }
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = M[r * k + c] / M[c * k + c];
      if (!f) continue;
      for (let j = c; j < k; j++) M[r * k + j] -= f * M[c * k + j];
      v[r] -= f * v[c];
    }
  }
  const out = new Float64Array(k);
  for (let c = 0; c < k; c++) out[c] = Math.abs(M[c * k + c]) < 1e-14 ? 0 : v[c] / M[c * k + c];
  return out;
}

export const dot = (w: ArrayLike<number>, X: ArrayLike<number>, i: number, k: number): number => {
  let s = 0;
  for (let a = 0; a < k; a++) s += w[a] * X[i * k + a];
  return s;
};

// ------------------------------------------------------------------ gradient-boosted trees

export type GbtRule = {
  loss: "squared" | "logistic";
  rounds: number;
  rate: number;
  depth: number;
  minLeaf: number;
  bins: number;
  subsample: number;
  /** Per feature: +1 increasing, -1 decreasing, 0 free. */
  monotone?: number[];
  /** L2 on leaf values (added to the leaf's row count / hessian). */
  lambda?: number;
};
type Node = { f: number; edge: number; left: number; right: number } | { leaf: number };
export type GbtModel = { base: number; rate: number; loss: GbtRule["loss"]; edges: Float64Array[]; trees: Node[][] };

/** Quantile bin edges per feature from the rows given (training rows only): at most bins-1 distinct inner edges. */
export function quantileEdges(X: ArrayLike<number>, n: number, k: number, bins: number): Float64Array[] {
  const out: Float64Array[] = [];
  const col = new Float64Array(n);
  for (let f = 0; f < k; f++) {
    let m = 0;
    for (let i = 0; i < n; i++) {
      const v = X[i * k + f];
      if (Number.isFinite(v)) col[m++] = v;
    }
    const s = col.subarray(0, m).slice().sort();
    const e: number[] = [];
    for (let b = 1; b < bins; b++) {
      if (!m) break;
      const v = s[Math.min(m - 1, Math.floor((b * m) / bins))];
      if (!e.length || v > e[e.length - 1]) e.push(v);
    }
    out.push(Float64Array.from(e));
  }
  return out;
}

/** Bin index of v: the number of edges <= v (values below the first edge are bin 0). NaN -> bin 0. */
function binOf(v: number, e: Float64Array): number {
  if (!Number.isFinite(v)) return 0;
  let lo = 0, hi = e.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (e[m] <= v) lo = m + 1;
    else hi = m;
  }
  return lo;
}

export function binMatrix(X: ArrayLike<number>, n: number, k: number, edges: Float64Array[]): Uint8Array {
  const B = new Uint8Array(n * k);
  for (let i = 0; i < n; i++) for (let f = 0; f < k; f++) B[i * k + f] = binOf(X[i * k + f], edges[f]);
  return B;
}

/**
 * Gradient-boosted trees (Friedman 2001) with second-order leaf values, histogram splits and, where asked, monotone
 * constraints (a split on an increasing feature must give the right child a value at least the left's; values are
 * then kept inside bounds passed down the tree, the standard method of LightGBM's basic mode). `init` (optional) is a
 * per-row starting prediction (for example HAR's), so the trees fit only what it leaves.
 */
export function gbtFit(X: ArrayLike<number>, y: ArrayLike<number>, n: number, k: number, seed: number, rule: GbtRule, init?: ArrayLike<number>): GbtModel {
  const edges = quantileEdges(X, n, k, rule.bins);
  const B = binMatrix(X, n, k, edges);
  const nb = rule.bins;
  const lambda = rule.lambda ?? 1;
  const mono = rule.monotone ?? new Array(k).fill(0);
  let base: number;
  if (init) base = 0;
  else if (rule.loss === "logistic") {
    const m = Math.min(1 - 1e-6, Math.max(1e-6, mean(y)));
    base = Math.log(m / (1 - m));
  } else base = mean(y);
  const F = new Float64Array(n);
  for (let i = 0; i < n; i++) F[i] = base + (init ? init[i] : 0);
  const g = new Float64Array(n);
  const h = new Float64Array(n);
  const rnd = mulberry32(seed);
  const trees: Node[][] = [];
  const rows = new Int32Array(n);
  const G = new Float64Array(k * nb);
  const H = new Float64Array(k * nb);
  const C = new Int32Array(k * nb);
  for (let r = 0; r < rule.rounds; r++) {
    for (let i = 0; i < n; i++) {
      if (rule.loss === "logistic") {
        const p = 1 / (1 + Math.exp(-F[i]));
        g[i] = p - y[i];
        h[i] = Math.max(1e-6, p * (1 - p));
      } else {
        g[i] = F[i] - y[i];
        h[i] = 1;
      }
    }
    let m = 0;
    for (let i = 0; i < n; i++) if (rule.subsample >= 1 || rnd() < rule.subsample) rows[m++] = i;
    const tree: Node[] = [];
    const grow = (from: number, to: number, depth: number, lo: number, hi: number): number => {
      let sg = 0, sh = 0;
      for (let j = from; j < to; j++) {
        sg += g[rows[j]];
        sh += h[rows[j]];
      }
      const leafValue = Math.min(hi, Math.max(lo, -sg / (sh + lambda)));
      const id = tree.length;
      tree.push({ leaf: leafValue });
      if (depth >= rule.depth || to - from < 2 * rule.minLeaf) return id;
      G.fill(0);
      H.fill(0);
      C.fill(0);
      for (let j = from; j < to; j++) {
        const i = rows[j];
        const off = i * k;
        for (let f = 0; f < k; f++) {
          const c = f * nb + B[off + f];
          G[c] += g[i];
          H[c] += h[i];
          C[c]++;
        }
      }
      const parentScore = (sg * sg) / (sh + lambda);
      let best = 0, bf = -1, bb = -1, bvl = 0, bvr = 0;
      for (let f = 0; f < k; f++) {
        let gl = 0, hl = 0, cl = 0;
        const nEdges = edges[f].length;
        for (let b = 0; b < nEdges; b++) {
          gl += G[f * nb + b];
          hl += H[f * nb + b];
          cl += C[f * nb + b];
          const cr = to - from - cl;
          if (cl < rule.minLeaf) continue;
          if (cr < rule.minLeaf) break;
          const gr = sg - gl, hr = sh - hl;
          const vl = Math.min(hi, Math.max(lo, -gl / (hl + lambda)));
          const vr = Math.min(hi, Math.max(lo, -gr / (hr + lambda)));
          if (mono[f] > 0 && vl > vr) continue;
          if (mono[f] < 0 && vl < vr) continue;
          // Gain with the (possibly clipped) values: -2 * sum(g v) - sum(h v^2), the second-order loss reduction.
          const gain = -(2 * gl * vl + (hl + lambda) * vl * vl) - (2 * gr * vr + (hr + lambda) * vr * vr) - parentScore;
          if (gain > best + 1e-12) {
            best = gain;
            bf = f;
            bb = b;
            bvl = vl;
            bvr = vr;
          }
        }
      }
      if (bf < 0) return id;
      // Partition rows[from..to) by bin <= bb.
      let a = from, z = to - 1;
      while (a <= z) {
        if (B[rows[a] * k + bf] <= bb) a++;
        else {
          const t = rows[a];
          rows[a] = rows[z];
          rows[z] = t;
          z--;
        }
      }
      let llo = lo, lhi = hi, rlo = lo, rhi = hi;
      if (mono[bf] !== 0) {
        const mid = (bvl + bvr) / 2;
        if (mono[bf] > 0) {
          lhi = Math.min(lhi, mid);
          rlo = Math.max(rlo, mid);
        } else {
          llo = Math.max(llo, mid);
          rhi = Math.min(rhi, mid);
        }
      }
      const left = grow(from, a, depth + 1, llo, lhi);
      const right = grow(a, to, depth + 1, rlo, rhi);
      tree[id] = { f: bf, edge: edges[bf][bb], left, right };
      return id;
    };
    grow(0, m, 0, -Infinity, Infinity);
    trees.push(tree);
    // Update F on every row (not only the subsample) with the shrunk tree output.
    for (let i = 0; i < n; i++) F[i] += rule.rate * walk(tree, X, i, k);
  }
  return { base, rate: rule.rate, loss: rule.loss, edges, trees };
}

function walk(tree: Node[], X: ArrayLike<number>, i: number, k: number): number {
  let id = 0;
  for (;;) {
    const nd = tree[id];
    if ("leaf" in nd) return nd.leaf;
    const v = X[i * k + nd.f];
    // A value equal to the edge falls in the right-hand bin (binOf counts edges <= v); missing values go left (bin 0).
    id = Number.isFinite(v) && v >= nd.edge ? nd.right : nd.left;
  }
}

/** Raw scores (log-odds for logistic loss) for row-major X; add the same `init` the model was fitted with, if any. */
export function gbtPredict(m: GbtModel, X: ArrayLike<number>, n: number, k: number, init?: ArrayLike<number>): Float64Array {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = m.base + (init ? init[i] : 0);
    for (const t of m.trees) s += m.rate * walk(t, X, i, k);
    out[i] = s;
  }
  return out;
}

// ------------------------------------------------------------------ regression comparison

export type GainReport = {
  n: number;
  dates: number;
  mseBase: number;
  mseCand: number;
  relReduction: number;
  pooled: NwT;
  halves: Array<{ from: string; to: string; dates: number; nw: NwT; p: number | null }>;
};

/**
 * Per date (any sortable key, e.g. ISO week), g = mean over that date's rows of (baseline squared error - candidate
 * squared error); Newey-West t over dates in order, pooled and within each half [from, to] (inclusive keys).
 */
export function regressionGain(
  rows: ReadonlyArray<{ key: string; y: number; base: number; cand: number }>,
  lag: number,
  halves: ReadonlyArray<readonly [string, string]>,
): GainReport {
  const byKey = new Map<string, { s: number; n: number }>();
  let sb = 0, sc = 0, n = 0;
  for (const r of rows) {
    if (!Number.isFinite(r.y) || !Number.isFinite(r.base) || !Number.isFinite(r.cand)) continue;
    const eb = (r.y - r.base) ** 2;
    const ec = (r.y - r.cand) ** 2;
    sb += eb;
    sc += ec;
    n++;
    const o = byKey.get(r.key) ?? { s: 0, n: 0 };
    o.s += eb - ec;
    o.n++;
    byKey.set(r.key, o);
  }
  const keys = [...byKey.keys()].sort();
  const series = keys.map((k2) => byKey.get(k2)!.s / byKey.get(k2)!.n);
  const half = halves.map(([from, to]) => {
    const xs = keys.map((k2, i) => (k2 >= from && k2 <= to ? series[i] : NaN)).filter((x) => Number.isFinite(x));
    const nw = neweyWestT(xs, lag);
    return { from, to, dates: xs.length, nw, p: pTwoSided(nw.t) };
  });
  return { n, dates: keys.length, mseBase: n ? sb / n : NaN, mseCand: n ? sc / n : NaN, relReduction: sb > 0 ? (sb - sc) / sb : NaN, pooled: neweyWestT(series, lag), halves: half };
}
