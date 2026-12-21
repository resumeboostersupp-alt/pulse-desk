// learn1 (owner 2026-12-14: "make sure we're consistently making upgrades to our predictive modeling so we can
// correctly predict winners and losers"; "We need to be as reliable as possible with our predictions"): the winners
// and losers model's pure parts. The training job (scripts/learn-wl-train.mjs, GitHub Actions only) and the site's
// daily rating job (src/lib/learn/ratings.server.ts) both import this file, so the inputs a stock is rated on are
// computed by exactly the code the model was tested with.
//
// What it predicts: the chance that a US stock beats SPY over the next H sessions AFTER a round-trip cost (0.5%, 1%
// under $5). Register 2026-12-14-learn1-wl-model-history fixes every number in this file.
//
// No server, bundler or network imports: node tests, the Actions runner and the server all run the same arithmetic.
import { macd, rsi } from "../indicators.ts";

export const WL_VERSION = "wl-1";
export const WL_REGISTER_ID = "2026-12-14-learn1-wl-model-history";
export const WL_FORWARD_ID = "2026-12-14-learn1-wl-model-forward";

/** Closes a row needs: today plus the 252 sessions before it. */
export const WINDOW = 253;

/** The fixed settings of the history test (registered). */
export const WL = {
  horizons: [5, 20] as const,
  /** Decision dates: every 5th session of SPY's calendar. */
  step: 5,
  minPrice: 1,
  /** Median 20-session dollar volume at least this (training universe only; the site rates every scanned stock). */
  minDollarVol: 1e6,
  cost: 0.005,
  costUnder5: 0.01,
  /** Decision dates before the first test date that every first fit needs. */
  firstTrainDates: 50,
  /** Refit the logistic and rank models every 13 decision dates (about a quarter); the trees every 26. */
  refitEvery: 13,
  gbtRefitEvery: 26,
  /** Share of a fit's labelled dates kept apart (the later ones) for calibration. */
  calibShare: 0.2,
  logit: { lambda: 1, iters: 8, maxRows: 120_000 },
  gbt: { trees: 100, depth: 3, lr: 0.05, bins: 32, minLeaf: 500, maxRows: 100_000 },
  /** Abstention: a rating is given only where the chosen model's held-out hit rate (selection period) clears these. */
  levels: { buy: 0.55, strongBuy: 0.6, sell: 0.55, strongSell: 0.6 },
  /** Fewest names a threshold may rest on in the selection period. */
  minNamesForCut: 300,
  /** Fewest names in a regime or year cell before a band is judged in it. */
  minCell: 200,
  seed: 20261214,
} as const;

export const costOf = (close: number): number => (close < 5 ? WL.costUnder5 : WL.cost);

export const FEATURES = [
  "mom12_1", "mom6_1", "rev21", "rev5", "vol60", "volRatio", "max21", "min21", "skew60", "beta120", "idio120",
  "hi52", "lo52", "sma50gap", "sma200gap", "rsi14", "macdGap", "lnPrice", "rel63", "riskMom", "trend20",
] as const;
export type FeatureName = (typeof FEATURES)[number];
export const P = FEATURES.length;
/** Inputs the logistic model also reads squared (U-shaped effects). */
export const SQUARED: readonly FeatureName[] = ["vol60", "max21", "idio120", "hi52", "rev5", "mom12_1"];

const fin = (x: number) => Number.isFinite(x);

/**
 * The 21 inputs of one stock on one session, from its last WINDOW closes (oldest first, the last is the decision
 * session) and SPY's closes on the same sessions (NaN where SPY has none). Null when any close is missing or not
 * positive. Uses nothing after the decision session.
 */
export function featureRow(c: ArrayLike<number>, spy: ArrayLike<number>): Float64Array | null {
  const n = c.length;
  if (n !== WINDOW || spy.length !== WINDOW) return null;
  for (let i = 0; i < n; i++) if (!(c[i] > 0) || !fin(c[i])) return null;
  const t = n - 1;
  const lr = new Float64Array(n);
  for (let i = 1; i < n; i++) lr[i] = Math.log(c[i] / c[i - 1]);
  const stdOf = (from: number, to: number) => {
    let s = 0, q = 0;
    const m = to - from + 1;
    for (let i = from; i <= to; i++) { s += lr[i]; q += lr[i] * lr[i]; }
    const mu = s / m;
    return Math.sqrt(Math.max(0, q / m - mu * mu));
  };
  const vol60 = stdOf(t - 59, t);
  const vol20 = stdOf(t - 19, t);
  let max21 = -Infinity, min21 = Infinity;
  for (let i = t - 20; i <= t; i++) { if (lr[i] > max21) max21 = lr[i]; if (lr[i] < min21) min21 = lr[i]; }
  let m1 = 0;
  for (let i = t - 59; i <= t; i++) m1 += lr[i];
  m1 /= 60;
  let m2 = 0, m3 = 0;
  for (let i = t - 59; i <= t; i++) { const d = lr[i] - m1; m2 += d * d; m3 += d * d * d; }
  m2 /= 60; m3 /= 60;
  const skew60 = m2 > 0 ? m3 / Math.pow(m2, 1.5) : 0;
  // Beta and the leftover swing against SPY over 120 sessions where both have a return.
  let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0, k = 0;
  for (let i = t - 119; i <= t; i++) {
    const a = spy[i], b = spy[i - 1];
    if (!(a > 0) || !(b > 0)) continue;
    const x = Math.log(a / b), y = lr[i];
    sx += x; sy += y; sxx += x * x; sxy += x * y; syy += y * y; k++;
  }
  let beta120 = 1, idio120 = vol60;
  if (k >= 80) {
    const vx = sxx / k - (sx / k) ** 2;
    const cxy = sxy / k - (sx / k) * (sy / k);
    const vy = syy / k - (sy / k) ** 2;
    if (vx > 0) {
      beta120 = cxy / vx;
      idio120 = Math.sqrt(Math.max(0, vy - beta120 * beta120 * vx));
    }
  }
  let hi = -Infinity, lo = Infinity;
  for (let i = t - 251; i <= t; i++) { if (c[i] > hi) hi = c[i]; if (c[i] < lo) lo = c[i]; }
  let s50 = 0, s200 = 0;
  for (let i = t - 49; i <= t; i++) s50 += c[i];
  for (let i = t - 199; i <= t; i++) s200 += c[i];
  s50 /= 50; s200 /= 200;
  const arr = Array.from(c);
  const r14 = rsi(arr, 14)[t];
  const m = macd(arr);
  const ml = m.macd[t], ms = m.signal[t];
  const mom12_1 = c[t - 21] / c[t - 252] - 1;
  const spy63 = spy[t] > 0 && spy[t - 63] > 0 ? spy[t] / spy[t - 63] - 1 : NaN;
  let up20 = 0;
  for (let i = t - 19; i <= t; i++) if (lr[i] > 0) up20++;
  const row = new Float64Array(P);
  const v: number[] = [
    mom12_1,
    c[t - 21] / c[t - 126] - 1,
    c[t] / c[t - 21] - 1,
    c[t] / c[t - 5] - 1,
    vol60,
    vol60 > 0 ? vol20 / vol60 : 1,
    max21,
    min21,
    skew60,
    beta120,
    idio120,
    c[t] / hi - 1,
    c[t] / lo - 1,
    c[t] / s50 - 1,
    c[t] / s200 - 1,
    r14 ?? NaN,
    ml != null && ms != null ? (ml - ms) / c[t] : NaN,
    Math.log(c[t]),
    fin(spy63) ? c[t] / c[t - 63] - 1 - spy63 : NaN,
    vol60 > 0 ? mom12_1 / (vol60 * Math.sqrt(252)) : NaN,
    up20 / 20,
  ];
  for (let i = 0; i < P; i++) row[i] = fin(v[i]) ? v[i] : NaN;
  return row;
}

/** Each value's rank among one date's stocks, scaled to -0.5..0.5 (ties share the mean rank; missing reads 0). */
export function rankScale(vals: ArrayLike<number>): Float64Array {
  const n = vals.length;
  const out = new Float64Array(n);
  const idx: number[] = [];
  for (let i = 0; i < n; i++) if (fin(vals[i])) idx.push(i);
  const m = idx.length;
  if (m < 2) return out;
  idx.sort((a, b) => vals[a] - vals[b]);
  let i = 0;
  while (i < m) {
    let j = i;
    while (j + 1 < m && vals[idx[j + 1]] === vals[idx[i]]) j++;
    const r = (i + j) / 2 / (m - 1) - 0.5;
    for (let q = i; q <= j; q++) out[idx[q]] = r;
    i = j + 1;
  }
  return out;
}

/** Ranks every input across one date's rows (row-major, P per row). */
export function rankDate(raw: readonly Float64Array[]): Float64Array[] {
  const n = raw.length;
  const p = raw[0]?.length ?? P;
  const out = raw.map(() => new Float64Array(p));
  const col = new Float64Array(n);
  for (let a = 0; a < p; a++) {
    for (let i = 0; i < n; i++) col[i] = raw[i][a];
    const r = rankScale(col);
    for (let i = 0; i < n; i++) out[i][a] = r[i];
  }
  return out;
}

const SQ_IDX = SQUARED.map((f) => FEATURES.indexOf(f));
/** The logistic model's design: intercept, the 21 ranks, then the squared ranks of SQUARED less their mean (1/12);
 *  a challenger's added inputs (columns past the 21) follow, linear only. */
export const LOGIT_COLS = ["const", ...FEATURES, ...SQUARED.map((f) => `${f}^2`)];
export function logitDesign(r: ArrayLike<number>): Float64Array {
  const extra = Math.max(0, r.length - P);
  const x = new Float64Array(LOGIT_COLS.length + extra);
  x[0] = 1;
  for (let a = 0; a < P; a++) x[1 + a] = r[a];
  for (let q = 0; q < SQ_IDX.length; q++) x[1 + P + q] = r[SQ_IDX[q]] ** 2 - 1 / 12;
  for (let a = 0; a < extra; a++) x[LOGIT_COLS.length + a] = r[P + a];
  return x;
}

// ------------------------------------------------------------------------------------------------ the three models

export type LogitModel = { kind: "logit"; beta: number[] };
export type GbtTree = { splits: Array<Array<{ a: number; cut: number } | null>>; leaf: number[] };
export type GbtModel = { kind: "gbt"; base: number; trees: GbtTree[] };
export type RankModel = { kind: "rank"; w: number[] };
export type Model = LogitModel | GbtModel | RankModel;

const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

/** Solves A x = b (A symmetric positive definite, p x p, row-major) by Gaussian elimination with pivoting. */
export function solve(A: Float64Array, b: Float64Array, p: number): Float64Array {
  const M = Float64Array.from(A), x = Float64Array.from(b);
  for (let i = 0; i < p; i++) {
    let piv = i;
    for (let r = i + 1; r < p; r++) if (Math.abs(M[r * p + i]) > Math.abs(M[piv * p + i])) piv = r;
    if (piv !== i) {
      for (let c = 0; c < p; c++) { const tmp = M[i * p + c]; M[i * p + c] = M[piv * p + c]; M[piv * p + c] = tmp; }
      const tb = x[i]; x[i] = x[piv]; x[piv] = tb;
    }
    const d = M[i * p + i] || 1e-12;
    for (let r = i + 1; r < p; r++) {
      const f = M[r * p + i] / d;
      if (!f) continue;
      for (let c = i; c < p; c++) M[r * p + c] -= f * M[i * p + c];
      x[r] -= f * x[i];
    }
  }
  for (let i = p - 1; i >= 0; i--) {
    let s = x[i];
    for (let c = i + 1; c < p; c++) s -= M[i * p + c] * x[c];
    x[i] = s / (M[i * p + i] || 1e-12);
  }
  return x;
}

/** L2-penalised logistic regression by Newton steps (the intercept is not penalised). X: one design row per case. */
export function fitLogit(X: readonly Float64Array[], y: ArrayLike<number>, lambda: number = WL.logit.lambda, iters: number = WL.logit.iters): LogitModel {
  const p = X[0]?.length ?? LOGIT_COLS.length;
  let beta: Float64Array = new Float64Array(p);
  for (let it = 0; it < iters; it++) {
    const H = new Float64Array(p * p), g = new Float64Array(p);
    for (let i = 0; i < X.length; i++) {
      const x = X[i];
      let z = 0;
      for (let a = 0; a < p; a++) z += beta[a] * x[a];
      const mu = sigmoid(z), w = Math.max(1e-6, mu * (1 - mu)), e = y[i] - mu;
      for (let a = 0; a < p; a++) {
        if (!x[a]) continue;
        g[a] += e * x[a];
        const wa = w * x[a];
        for (let b2 = a; b2 < p; b2++) H[a * p + b2] += wa * x[b2];
      }
    }
    for (let a = 0; a < p; a++) for (let b2 = 0; b2 < a; b2++) H[a * p + b2] = H[b2 * p + a];
    for (let a = 1; a < p; a++) { H[a * p + a] += lambda; g[a] -= lambda * beta[a]; }
    const step = solve(H, g, p);
    let size = 0;
    for (let a = 0; a < p; a++) { beta[a] += step[a]; size = Math.max(size, Math.abs(step[a])); }
    if (size < 1e-7) break;
  }
  return { kind: "logit", beta: Array.from(beta, (b) => Math.round(b * 1e6) / 1e6) };
}

/** A small deterministic random stream (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Gradient-boosted trees on the ranks (squared loss on the 0/1 label, histogram splits). Calibrated afterwards. */
export function fitGbt(R: readonly ArrayLike<number>[], y: ArrayLike<number>, opts: { trees: number; depth: number; lr: number; bins: number; minLeaf: number } = WL.gbt): GbtModel {
  const m = R.length, B = opts.bins;
  const P = R[0]?.length ?? FEATURES.length;
  const cuts: number[][] = [];
  for (let a = 0; a < P; a++) {
    const v = Array.from({ length: m }, (_, i) => R[i][a]).sort((x, z) => x - z);
    const cs: number[] = [];
    for (let q = 1; q < B; q++) { const c = v[Math.floor((q * m) / B)]; if (!cs.length || c > cs[cs.length - 1]) cs.push(c); }
    cuts.push(cs);
  }
  const bins = new Uint8Array(m * P);
  for (let r = 0; r < m; r++) for (let a = 0; a < P; a++) {
    const cs = cuts[a], x = R[r][a];
    let lo = 0, hi = cs.length;
    while (lo < hi) { const md = (lo + hi) >> 1; if (x > cs[md]) lo = md + 1; else hi = md; }
    bins[r * P + a] = lo;
  }
  let base = 0;
  for (let r = 0; r < m; r++) base += y[r];
  base = m ? base / m : 0.5;
  const F = new Float64Array(m).fill(base);
  const node = new Int32Array(m);
  const trees: GbtTree[] = [];
  for (let tr = 0; tr < opts.trees; tr++) {
    const g = new Float64Array(m);
    for (let r = 0; r < m; r++) g[r] = y[r] - F[r];
    node.fill(0);
    const splits: GbtTree["splits"] = [];
    let nodes = 1;
    for (let dep = 0; dep < opts.depth; dep++) {
      const S = new Float64Array(nodes * P * B), N = new Int32Array(nodes * P * B), tS = new Float64Array(nodes), tN = new Int32Array(nodes);
      for (let r = 0; r < m; r++) {
        const nd = node[r];
        tS[nd] += g[r]; tN[nd]++;
        const o = nd * P * B;
        for (let a = 0; a < P; a++) { const k = o + a * B + bins[r * P + a]; S[k] += g[r]; N[k]++; }
      }
      const level: Array<{ a: number; b: number; cut: number } | null> = [];
      for (let nd = 0; nd < nodes; nd++) {
        let best: { a: number; b: number; gain: number } | null = null;
        for (let a = 0; a < P; a++) {
          let sl = 0, nl = 0;
          for (let b = 0; b < B - 1 && b < cuts[a].length; b++) {
            const k = nd * P * B + a * B + b;
            sl += S[k]; nl += N[k];
            const nr = tN[nd] - nl;
            if (nl < opts.minLeaf || nr < opts.minLeaf) continue;
            const sr = tS[nd] - sl;
            const gain = (sl * sl) / nl + (sr * sr) / nr - (tS[nd] * tS[nd]) / tN[nd];
            if (!best || gain > best.gain) best = { a, b, gain };
          }
        }
        level.push(best ? { a: best.a, b: best.b, cut: cuts[best.a][best.b] } : null);
      }
      for (let r = 0; r < m; r++) {
        const nd = node[r];
        const sp = level[nd];
        node[r] = sp ? nd * 2 + (bins[r * P + sp.a] > sp.b ? 1 : 0) : nd * 2;
      }
      splits.push(level.map((sp) => (sp ? { a: sp.a, cut: sp.cut } : null)));
      nodes *= 2;
    }
    const lS = new Float64Array(nodes), lN = new Int32Array(nodes);
    for (let r = 0; r < m; r++) { lS[node[r]] += g[r]; lN[node[r]]++; }
    const leaf = Array.from(lS, (s, q) => (lN[q] ? Math.round(((opts.lr * s) / lN[q]) * 1e7) / 1e7 : 0));
    for (let r = 0; r < m; r++) F[r] += leaf[node[r]];
    trees.push({ splits, leaf });
  }
  return { kind: "gbt", base: Math.round(base * 1e7) / 1e7, trees };
}

/** The rank model: each input's weight is its mean rank times (label - mean label) on the fit rows, scaled to sum 1. */
export function fitRank(R: readonly ArrayLike<number>[], y: ArrayLike<number>): RankModel {
  const m = R.length;
  let ybar = 0;
  for (let i = 0; i < m; i++) ybar += y[i];
  ybar = m ? ybar / m : 0;
  const p = R[0]?.length ?? P;
  const w = new Array(p).fill(0);
  for (let i = 0; i < m; i++) for (let a = 0; a < p; a++) w[a] += R[i][a] * (y[i] - ybar);
  const tot = w.reduce((s, x) => s + Math.abs(x), 0) || 1;
  return { kind: "rank", w: w.map((x) => Math.round((x / tot) * 1e6) / 1e6) };
}

/** A model's raw score for one row of ranks (higher = likelier to beat SPY). Not a probability until calibrated. */
export function scoreOf(model: Model, r: ArrayLike<number>): number {
  if (model.kind === "logit") {
    const x = logitDesign(r);
    let z = 0;
    for (let a = 0; a < x.length; a++) z += model.beta[a] * x[a];
    return z;
  }
  if (model.kind === "rank") {
    let s = 0;
    for (let a = 0; a < model.w.length; a++) s += model.w[a] * r[a];
    return s;
  }
  let e = model.base;
  for (const t of model.trees) {
    let nd = 0;
    for (const lv of t.splits) { const sp = lv[nd]; nd = sp ? nd * 2 + (r[sp.a] > sp.cut ? 1 : 0) : nd * 2; }
    e += t.leaf[nd];
  }
  return e;
}

// ------------------------------------------------------------------------------------------------ calibration

/** Isotonic calibration (pool adjacent violators): block upper score edges and each block's observed rate. */
export type Isotonic = { x: number[]; p: number[]; n: number };

export function fitIsotonic(scores: ArrayLike<number>, y: ArrayLike<number>): Isotonic {
  const m = scores.length;
  const idx = Array.from({ length: m }, (_, i) => i).sort((a, b) => scores[a] - scores[b]);
  const sx: number[] = [], sw: number[] = [], sy: number[] = [];
  for (const i of idx) {
    sx.push(scores[i]); sw.push(1); sy.push(y[i]);
    while (sy.length > 1 && sy[sy.length - 2] / sw[sw.length - 2] >= sy[sy.length - 1] / sw[sw.length - 1]) {
      const yy = sy.pop()!, ww = sw.pop()!, xx = sx.pop()!;
      sy[sy.length - 1] += yy; sw[sw.length - 1] += ww; sx[sx.length - 1] = xx;
    }
  }
  return { x: sx.map((v) => Math.round(v * 1e7) / 1e7), p: sy.map((v, i) => Math.round((v / sw[i]) * 1e5) / 1e5), n: m };
}

/** The calibrated chance for a raw score: the rate of the first block whose upper edge is at or above it. */
export function applyIsotonic(iso: Isotonic, s: number): number {
  const xs = iso.x;
  if (!xs.length) return 0.5;
  let lo = 0, hi = xs.length - 1;
  if (s > xs[hi]) return iso.p[hi];
  while (lo < hi) { const md = (lo + hi) >> 1; if (xs[md] >= s) hi = md; else lo = md + 1; }
  return iso.p[lo];
}

export type Calibrated = { model: Model; iso: Isotonic };
/** The ensemble: the mean of its members' calibrated chances. */
export type Champion = { family: "logit" | "gbt" | "rank" | "ensemble"; members: Calibrated[] };

export function chanceOf(ch: Champion, r: ArrayLike<number>): number {
  let s = 0;
  for (const m of ch.members) s += applyIsotonic(m.iso, scoreOf(m.model, r));
  return s / ch.members.length;
}

// ------------------------------------------------------------------------------------------------ ratings

export type Rating = "STRONG BUY" | "BUY" | "HOLD" | "SELL" | "STRONG SELL";
export const RATINGS: readonly Rating[] = ["STRONG BUY", "BUY", "HOLD", "SELL", "STRONG SELL"];
/** Chance thresholds chosen on the selection period (never the report period). Null: that rating is never given. */
export type Cuts = { strongBuy: number | null; buy: number | null; sell: number | null; strongSell: number | null };

export function ratingOf(p: number, cuts: Cuts): Rating {
  if (!fin(p)) return "HOLD";
  if (cuts.strongBuy != null && p >= cuts.strongBuy) return "STRONG BUY";
  if (cuts.buy != null && p >= cuts.buy) return "BUY";
  if (cuts.strongSell != null && p <= cuts.strongSell) return "STRONG SELL";
  if (cuts.sell != null && p <= cuts.sell) return "SELL";
  return "HOLD";
}

export const isBuySide = (r: Rating) => r === "STRONG BUY" || r === "BUY";
export const isSellSide = (r: Rating) => r === "STRONG SELL" || r === "SELL";

/**
 * Picks the cuts on the selection period. Buy side: the lowest chance threshold (most names) at which the names at or
 * above it beat SPY after costs at least `level` of the time, resting on at least minNames names. Sell side: the
 * highest threshold at which the names at or below it trailed SPY by more than costs at least `level` of the time.
 * `win` and `lose` per case: beat after costs, trailed by more than costs. Buy cuts never fall below the period's
 * base rate and sell cuts never rise above it.
 */
export function chooseCuts(p: ArrayLike<number>, win: ArrayLike<number>, lose: ArrayLike<number>, levels: { buy: number; strongBuy: number; sell: number; strongSell: number } = WL.levels, minNames: number = WL.minNamesForCut): Cuts {
  const m = p.length;
  const idx = Array.from({ length: m }, (_, i) => i).filter((i) => fin(p[i])).sort((a, b) => p[b] - p[a]);
  // Buy: walk from the highest chance down; candidate thresholds at each percentile.
  // A buy cut sits at or above the period's base rate (the share of all names that beat SPY after costs) and a sell
  // cut at or below it, so a below-average chance is never a buy and an above-average one never a sell.
  let base = 0;
  for (const i of idx) base += win[i];
  base = idx.length ? base / idx.length : 0.5;
  const pick = (order: number[], hitOf: ArrayLike<number>, level: number, side: "buy" | "sell") => {
    let best: number | null = null;
    let hits = 0;
    const step = Math.max(1, Math.floor(order.length / 200));
    for (let k = 0; k < order.length; k++) {
      hits += hitOf[order[k]];
      const n = k + 1;
      if (n < minNames || (n % step !== 0 && n !== order.length)) continue;
      // A threshold sits between distinct chances only.
      if (k + 1 < order.length && p[order[k + 1]] === p[order[k]]) continue;
      if (side === "buy" ? p[order[k]] < base : p[order[k]] > base) break;
      if (hits / n >= level) best = p[order[k]];
    }
    return best;
  };
  const down = idx;
  const up = [...idx].reverse();
  const buy = pick(down, win, levels.buy, "buy");
  const strongBuy = pick(down, win, levels.strongBuy, "buy");
  const sell = pick(up, lose, levels.sell, "sell");
  const strongSell = pick(up, lose, levels.strongSell, "sell");
  return {
    buy,
    strongBuy: strongBuy != null && (buy == null || strongBuy > buy) ? strongBuy : null,
    sell,
    strongSell: strongSell != null && (sell == null || strongSell < sell) ? strongSell : null,
  };
}

// ------------------------------------------------------------------------------------------------ statistics

/** Mean, Newey-West t (Bartlett weights, `lag`), and count of a series. */
export function neweyWest(xs: readonly number[], lag: number): { mean: number; t: number; n: number } {
  const n = xs.length;
  if (n < 3) return { mean: n ? xs.reduce((a, b) => a + b, 0) / n : NaN, t: NaN, n };
  const mu = xs.reduce((a, b) => a + b, 0) / n;
  const d = xs.map((x) => x - mu);
  let s = d.reduce((a, b) => a + b * b, 0) / n;
  for (let L = 1; L <= Math.min(lag, n - 1); L++) {
    let c = 0;
    for (let i = L; i < n; i++) c += d[i] * d[i - L];
    s += 2 * (1 - L / (lag + 1)) * (c / n);
  }
  const se = Math.sqrt(Math.max(s, 0) / n);
  return { mean: mu, t: se > 0 ? mu / se : NaN, n };
}

/** Area under the ROC curve (Mann-Whitney, ties shared). */
export function auc(score: ArrayLike<number>, y: ArrayLike<number>): number {
  const m = score.length;
  const idx = Array.from({ length: m }, (_, i) => i).sort((a, b) => score[a] - score[b]);
  let pos = 0, rankSum = 0, i = 0;
  while (i < m) {
    let j = i;
    while (j + 1 < m && score[idx[j + 1]] === score[idx[i]]) j++;
    const r = (i + j) / 2 + 1;
    for (let q = i; q <= j; q++) if (y[idx[q]]) { pos++; rankSum += r; }
    i = j + 1;
  }
  const neg = m - pos;
  return pos && neg ? (rankSum - (pos * (pos + 1)) / 2) / (pos * neg) : NaN;
}

export function brier(p: ArrayLike<number>, y: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += (p[i] - y[i]) ** 2;
  return p.length ? s / p.length : NaN;
}

export function logLoss(p: ArrayLike<number>, y: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const q = Math.min(1 - 1e-6, Math.max(1e-6, p[i])); s -= y[i] ? Math.log(q) : Math.log(1 - q); }
  return p.length ? s / p.length : NaN;
}

/** Ten equal-count bins of the chance: mean chance said, share that happened, names. */
export function calibrationCurve(p: ArrayLike<number>, y: ArrayLike<number>, bins = 10): Array<{ said: number; happened: number; n: number }> {
  const idx = Array.from({ length: p.length }, (_, i) => i).sort((a, b) => p[a] - p[b]);
  const out: Array<{ said: number; happened: number; n: number }> = [];
  for (let b = 0; b < bins; b++) {
    const from = Math.floor((b * idx.length) / bins), to = Math.floor(((b + 1) * idx.length) / bins);
    if (to <= from) continue;
    let sp = 0, sy = 0;
    for (let k = from; k < to; k++) { sp += p[idx[k]]; sy += y[idx[k]]; }
    out.push({ said: Math.round((sp / (to - from)) * 1e4) / 1e4, happened: Math.round((sy / (to - from)) * 1e4) / 1e4, n: to - from });
  }
  return out;
}

/** One-sided normal p (upper tail) of t. */
export function pUpper(t: number): number {
  if (!fin(t)) return 1;
  const z = Math.abs(t), k = 1 / (1 + 0.2316419 * z), d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const q = d * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  return t >= 0 ? q : 1 - q;
}

// ------------------------------------------------------------------------------------------------ the shipped report

/** One rating's held-out record, as the page shows it. Every figure from the report period only. */
export type BandRecord = {
  rating: Rating;
  /** Names rated this way in the report period, and their dates. */
  n: number;
  dates: number;
  from: string | null;
  to: string | null;
  /** Buy side: share that beat SPY after costs. Sell side: share that trailed SPY by more than costs. HOLD: beat share. */
  hit: number | null;
  /** Mean return after costs, in the rating's direction (buy: stock minus SPY minus cost; sell: SPY minus stock minus cost). */
  meanAfterCosts: number | null;
  t: number | null;
  /** Held up: the hit rate above 50% and the mean after costs above 0 with t of 2 or more. */
  heldUp: boolean;
  byYear: Array<{ year: string; n: number; hit: number | null }>;
  byRegime: Array<{ regime: Regime; n: number; hit: number | null }>;
  /** Regimes (with at least minCell names) where the hit rate fell under 50%. */
  failsIn: Regime[];
};
export type Regime = "up market" | "down market" | "high volatility" | "calm";

/** The page's one-line held-out accuracy for a rating. */
export function bandLine(b: BandRecord, h: number, base: number | null, sameDates: number | null = null): string {
  if (!b.n || b.hit == null) return `No ${b.rating} calls in the held-out test.`;
  const range = b.from && b.to ? `${b.from.slice(0, 7)} to ${b.to.slice(0, 7)}` : "";
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const what = isSellSide(b.rating) ? `trailed SPY by more than costs over ${h} sessions` : `beat SPY after costs over ${h} sessions`;
  // learn8: the base rate of the same dates, on the rating's own side, when it has been computed (register 2026-12-21-learn8-rating-base-rates)
  const vs = sameDates != null ? ` (any stock on the same dates: ${pct(sameDates)})` : base != null && !isSellSide(b.rating) ? ` (all stocks: ${pct(base)})` : "";
  return `${b.rating} names ${what} ${pct(b.hit)} of the time in held-out tests${range ? `, ${range}` : ""}, n=${b.n.toLocaleString("en-US")}${vs}.`;
}

/** "confirmed" when the model's call and a passing tested rule's BUY agree, "mixed" when they point opposite ways. */
export function agreement(rating: Rating | null, passingRuleBuy: boolean): "confirmed" | "mixed" | null {
  if (!rating || !passingRuleBuy) return null;
  if (isBuySide(rating)) return "confirmed";
  if (isSellSide(rating)) return "mixed";
  return null;
}

// ------------------------------------------------------------------------------------------------ what the page shows

/** Today's market regimes from SPY's last 64 closes (oldest first): direction over 63 sessions, 20-session swing. */
export function regimesNow(spy: readonly number[]): Regime[] {
  const n = spy.length;
  if (n < 64) return [];
  const t = n - 1;
  let s = 0, q = 0;
  for (let i = t - 19; i <= t; i++) { const x = Math.log(spy[i] / spy[i - 1]); s += x; q += x * x; }
  const vol = Math.sqrt(Math.max(0, q / 20 - (s / 20) ** 2) * 252);
  return [spy[t] / spy[t - 63] - 1 >= 0 ? "up market" : "down market", vol >= 0.2 ? "high volatility" : "calm"];
}

export type Shown = {
  rating: Rating;
  /** The call the chance alone gives, when the page shows HOLD instead (the held-out test did not support it). */
  heldBack: Rating | null;
  /** Why it was held back, in a few words; null when shown as called. */
  why: string | null;
};

/**
 * The rating the page shows. The chance gives a call through the cuts (chosen on the selection period); the call is
 * shown only when its band held up in the later report period (hit rate above 50%, mean after costs above 0 with t of
 * 2 or more) and did not fail in a regime the market is in today. Otherwise: HOLD, "no reliable call".
 */
export function shownRating(p: number, cuts: Cuts, bands: readonly BandRecord[], today: readonly Regime[]): Shown {
  const raw = ratingOf(p, cuts);
  if (raw === "HOLD") return { rating: "HOLD", heldBack: null, why: null };
  const b = bands.find((x) => x.rating === raw);
  if (!b || !b.heldUp) return { rating: "HOLD", heldBack: raw, why: "did not hold up in the held-out test" };
  const bad = b.failsIn.filter((g) => today.includes(g));
  if (bad.length) return { rating: "HOLD", heldBack: raw, why: `failed in the held-out test in today's market (${bad.join(", ")})` };
  return { rating: raw, heldBack: null, why: null };
}
