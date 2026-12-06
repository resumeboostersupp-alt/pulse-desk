// Pure maths for register entry 2026-12-06-indicator-direction-baselines (scripts/backtest-indicator-direction.mjs):
// an L2-regularised logistic regression fitted by Newton steps, scoring, the Newey-West t, and a seeded shuffle.
// No imports, so scripts/indicator-direction-lib.test.mjs runs under plain node --test.

const clampP = (p) => (p < 1e-6 ? 1e-6 : p > 1 - 1e-6 ? 1 - 1e-6 : p);

/** Log loss of chance p for outcome y (0 or 1), with p kept inside 1e-6..1-1e-6. */
export const logLoss = (p, y) => {
  const q = clampP(p);
  return y ? -Math.log(q) : -Math.log(1 - q);
};
/** Brier score of chance p for outcome y. */
export const brier = (p, y) => (p - y) ** 2;

/** Solve A x = b (A is k x k, row-major Float64Array) by Gaussian elimination with partial pivoting. Returns null when singular. */
export function solve(A, b, k) {
  const M = Float64Array.from(A);
  const x = Float64Array.from(b);
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(M[r * k + c]) > Math.abs(M[piv * k + c])) piv = r;
    if (Math.abs(M[piv * k + c]) < 1e-12) return null;
    if (piv !== c) {
      for (let j = 0; j < k; j++) {
        const t = M[c * k + j];
        M[c * k + j] = M[piv * k + j];
        M[piv * k + j] = t;
      }
      const t = x[c];
      x[c] = x[piv];
      x[piv] = t;
    }
    for (let r = c + 1; r < k; r++) {
      const f = M[r * k + c] / M[c * k + c];
      if (f === 0) continue;
      for (let j = c; j < k; j++) M[r * k + j] -= f * M[c * k + j];
      x[r] -= f * x[c];
    }
  }
  for (let r = k - 1; r >= 0; r--) {
    let s = x[r];
    for (let j = r + 1; j < k; j++) s -= M[r * k + j] * x[j];
    x[r] = s / M[r * k + r];
  }
  return x;
}

/**
 * Fit P(y = 1) = 1 / (1 + exp(-(b0 + b . z))) on rows [0, end) of a row-major feature table, where z is each chosen
 * column standardised by the fitted rows' mean and (population) sd (sd 1 when a column does not vary).
 * L2 penalty `lambda` on the slopes, not the intercept: the objective is the summed log loss + lambda/2 * |b|^2.
 * `weight` (optional, 0 or 1 per row) leaves rows out. `start` warm-starts the coefficients. Newton steps until the
 * largest step is below 1e-8 or 50 steps.
 */
export function fitLogistic({ X, width, cols, y, end, weight = null, lambda = 1, start = null }) {
  const d = cols.length;
  const k = d + 1;
  const mean = new Float64Array(d);
  const sd = new Float64Array(d);
  let n = 0;
  for (let i = 0; i < end; i++) {
    if (weight && !weight[i]) continue;
    n++;
    for (let j = 0; j < d; j++) mean[j] += X[i * width + cols[j]];
  }
  if (n === 0) return null;
  for (let j = 0; j < d; j++) mean[j] /= n;
  for (let i = 0; i < end; i++) {
    if (weight && !weight[i]) continue;
    for (let j = 0; j < d; j++) sd[j] += (X[i * width + cols[j]] - mean[j]) ** 2;
  }
  for (let j = 0; j < d; j++) {
    sd[j] = Math.sqrt(sd[j] / n);
    if (!(sd[j] > 1e-12)) sd[j] = 1;
  }
  const beta = start && start.length === k ? Float64Array.from(start) : new Float64Array(k);
  const z = new Float64Array(k);
  z[0] = 1;
  for (let step = 0; step < 50; step++) {
    const g = new Float64Array(k);
    const H = new Float64Array(k * k);
    for (let i = 0; i < end; i++) {
      if (weight && !weight[i]) continue;
      let eta = beta[0];
      for (let j = 0; j < d; j++) {
        z[j + 1] = (X[i * width + cols[j]] - mean[j]) / sd[j];
        eta += beta[j + 1] * z[j + 1];
      }
      const p = 1 / (1 + Math.exp(-eta));
      const r = p - y[i];
      const w = p * (1 - p);
      for (let a = 0; a < k; a++) {
        g[a] += r * z[a];
        const wa = w * z[a];
        for (let b = a; b < k; b++) H[a * k + b] += wa * z[b];
      }
    }
    for (let a = 1; a < k; a++) {
      g[a] += lambda * beta[a];
      H[a * k + a] += lambda;
    }
    for (let a = 0; a < k; a++) for (let b = 0; b < a; b++) H[a * k + b] = H[b * k + a];
    const delta = solve(H, g, k);
    if (!delta) break;
    let big = 0;
    for (let a = 0; a < k; a++) {
      beta[a] -= delta[a];
      big = Math.max(big, Math.abs(delta[a]));
    }
    if (big < 1e-8) break;
  }
  return { beta, mean, sd, cols, n };
}

/** The fitted chance for row i. */
export function predict(model, X, width, i) {
  let eta = model.beta[0];
  for (let j = 0; j < model.cols.length; j++) eta += (model.beta[j + 1] * (X[i * width + model.cols[j]] - model.mean[j])) / model.sd[j];
  return 1 / (1 + Math.exp(-eta));
}

/** Newey-West t of a series' mean being different from zero, Bartlett weights with `lag` lags. Null with fewer than lag + 3 values or no spread. */
export function neweyWestT(xs, lag = 4) {
  const n = xs.length;
  if (n < lag + 3) return null;
  const m = xs.reduce((s, x) => s + x, 0) / n;
  const e = xs.map((x) => x - m);
  let v = e.reduce((s, x) => s + x * x, 0) / n;
  for (let L = 1; L <= lag; L++) {
    let c = 0;
    for (let t = L; t < n; t++) c += e[t] * e[t - L];
    v += 2 * (1 - L / (lag + 1)) * (c / n);
  }
  if (!(v > 0)) return null;
  return m / Math.sqrt(v / n);
}

/** A seeded generator (mulberry32) giving numbers in [0, 1). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A Fisher-Yates permutation of 0..n-1 from a generator. */
export function permutation(n, rand) {
  const p = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  return p;
}

/**
 * The registered pass rule for one model: skill above 0 with Newey-West t >= 2 on the final 2 years, and pooled skill
 * above 0 in both halves of the earlier walk-forward.
 */
export const passes = (holdout, halves) => holdout.skill != null && holdout.skill > 0 && holdout.nwT != null && holdout.nwT >= 2 && halves.length === 2 && halves.every((h) => h.skill != null && h.skill > 0);
