// Explosive round 4 (owner 2026-12-08: "upgrade our stocks and assets tabs to better identify explosive plays"):
// a calibrated chance that a stock or asset makes a BIG move, either way, inside a short window, from evidence known at
// the close. Design: research/explosive4-design.md. Registered tests (research/register.json, written before any
// outcome was computed): 2026-12-08-explosive4-stocks-history, 2026-12-08-explosive4-assets-history,
// 2026-12-08-explosive4-coins-vs-implied-history, 2026-12-08-explosive4-forward, 2026-12-08-explosive4-implied-forward.
//
// Pure functions only (no server, database or bundler imports): the history script (scripts/backtest-explosive4.mjs),
// the collector (explosive4.server.ts) and the page all compute the very same features from this file. The feature
// vectors are named and documented so the shared feature store (models4) can absorb them as they are.
//
// Size, not direction: every target here is "moved at least X either way". Nothing in this file says up or down.

export const STOCKS_ID = "2026-12-08-explosive4-stocks-history";
export const ASSETS_ID = "2026-12-08-explosive4-assets-history";
export const COINS_IMPLIED_ID = "2026-12-08-explosive4-coins-vs-implied-history";
export const FORWARD_ID = "2026-12-08-explosive4-forward";
export const IMPLIED_FORWARD_ID = "2026-12-08-explosive4-implied-forward";

/** Every fixed number of the design, frozen with the register entries. */
export const E4 = Object.freeze({
  /** Stocks: the primary target is a close at least 25% away from close t (either way) within 10 sessions. */
  stockMove: 0.25,
  stockH: 10,
  /** Stocks, secondary target: 15% within 5 sessions. */
  stockMove2: 0.15,
  stockH2: 5,
  /** Assets: a close whose log distance from close t is at least k x the daily log sd (t-249..t) x sqrt(h). */
  assetK: 2,
  assetH: 10,
  assetH2: 5,
  /** Ridge penalty on standardised weights (the intercept is not penalised), as a count of pseudo-rows. */
  ridge: 1,
  /** Walk-forward: at least this many earlier months with exits before the month, and an embargo of sessions. */
  minTrainMonths: 12,
  minTrainMonthsAssets: 24,
  embargo: 5,
  /** Isotonic calibration from the previous 12 months' out-of-sample predictions (exits before the month). */
  isoMonths: 12,
  isoMinRows: 500,
  isoMinRowsAssets: 150,
  /** Held-out stretches (predicted months only; nothing in them was looked at while designing). */
  judgeFromStocks: "2025-06",
  judgeFromAssets: "2025-01",
  /** Pass bars. */
  passT: 2,
  nwLags: 3,
  calInLarge: 0.15,
  calSlopeLo: 0.75,
  calSlopeHi: 1.25,
  /** "Explosive play": our chance at least this far above the market's implied one. */
  playGap: 0.05,
  minPlays: 60,
  seed: 20261208,
  boot: 400,
});

const fin = (x: number) => Number.isFinite(x);
const clip = (x: number, lo: number, hi: number) => (fin(x) ? Math.max(lo, Math.min(hi, x)) : NaN);

export type OHLCV = {
  o: ArrayLike<number>;
  h: ArrayLike<number>;
  l: ArrayLike<number>;
  c: ArrayLike<number>;
  /** Shares traded (stocks) or the venue's volume (coins); null for futures, which carry none through rolls. */
  v: ArrayLike<number> | null;
};

// ------------------------------------------------------------------ bar measures

/** Sample sd of daily log returns over the n returns ending at bar i (NaN when a close is missing). */
export function logSd(c: ArrayLike<number>, i: number, n: number): number {
  if (i - n < 0 || i >= c.length) return NaN;
  let s = 0;
  let s2 = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const a = c[k - 1];
    const b = c[k];
    if (!(a > 0) || !(b > 0)) return NaN;
    const r = Math.log(b / a);
    s += r;
    s2 += r * r;
  }
  const m = s / n;
  return Math.sqrt(Math.max(0, (s2 - n * m * m) / (n - 1)));
}

/** True range of bar k (needs k >= 1). */
function trueRange(b: OHLCV, k: number): number {
  const hi = b.h[k];
  const lo = b.l[k];
  const pc = b.c[k - 1];
  if (!fin(hi) || !fin(lo) || !fin(pc)) return NaN;
  return Math.max(hi - lo, Math.abs(hi - pc), Math.abs(lo - pc));
}

/** Simple mean true range over the n bars ending at i. */
export function atrAt(b: OHLCV, i: number, n: number): number {
  if (i - n < 1 || i >= b.c.length) return NaN;
  let s = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const tr = trueRange(b, k);
    if (!fin(tr)) return NaN;
    s += tr;
  }
  return s / n;
}

/** Bollinger width (2 sd of closes over 20, both sides) as a share of the 20-bar mean, at bar i. */
export function bbWidth(c: ArrayLike<number>, i: number): number {
  if (i - 19 < 0) return NaN;
  let s = 0;
  let s2 = 0;
  for (let k = i - 19; k <= i; k++) {
    const x = c[k];
    if (!fin(x)) return NaN;
    s += x;
    s2 += x * x;
  }
  const m = s / 20;
  const sd = Math.sqrt(Math.max(0, s2 / 20 - m * m));
  return m > 0 ? (4 * sd) / m : NaN;
}

/** Where today's Bollinger width sits among the last `n` bars' widths (0 = narrowest of them, 1 = widest). */
export function bbPercentile(c: ArrayLike<number>, i: number, n = 120): number {
  const w = bbWidth(c, i);
  if (!fin(w) || i - n + 1 - 19 < 0) return NaN;
  let below = 0;
  let count = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const x = bbWidth(c, k);
    if (!fin(x)) continue;
    count++;
    if (x < w) below++;
  }
  return count >= n / 2 ? below / (count - 1 || 1) : NaN;
}

/** NR7: today's high-low range is the narrowest of the last 7 bars. */
export function nr7(b: OHLCV, i: number): number {
  if (i - 6 < 0) return NaN;
  const r = (k: number) => b.h[k] - b.l[k];
  const today = r(i);
  if (!fin(today)) return NaN;
  for (let k = i - 6; k < i; k++) {
    const x = r(k);
    if (!fin(x)) return NaN;
    if (x <= today) return 0;
  }
  return 1;
}

function meanVol(v: ArrayLike<number>, i: number, n: number): number {
  if (i - n + 1 < 0) return NaN;
  let s = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const x = v[k];
    if (!fin(x) || x < 0) return NaN;
    s += x;
  }
  return s / n;
}

/** ln((mean volume of the last a bars + 1) / (mean of the last b bars + 1)). */
export function volRatio(v: ArrayLike<number> | null, i: number, a: number, bN: number): number {
  if (!v) return NaN;
  const x = meanVol(v, i, a);
  const y = meanVol(v, i, bN);
  return fin(x) && fin(y) ? Math.log((x + 1) / (y + 1)) : NaN;
}

/** Largest |open / previous close - 1| over the last n bars. */
export function maxGap(b: OHLCV, i: number, n: number): number {
  if (i - n < 0) return NaN;
  let m = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const o = b.o[k];
    const pc = b.c[k - 1];
    if (!(o > 0) || !(pc > 0)) continue;
    m = Math.max(m, Math.abs(o / pc - 1));
  }
  return m;
}

/** Count of bars among the last n whose |close-to-close return| is at least `move`. */
export function jumpCount(c: ArrayLike<number>, i: number, n: number, move: number): number {
  if (i - n < 0) return NaN;
  let m = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const a = c[k - 1];
    const x = c[k];
    if (a > 0 && x > 0 && Math.abs(x / a - 1) >= move) m++;
  }
  return m;
}

// ------------------------------------------------------------------ stocks: features

/** The stock feature names, in vector order (the fitted weights follow this order). */
export const STOCK_FEATURES = [
  "lvol20",
  "atrRatio",
  "bbPct",
  "nr7",
  "rvol5v60",
  "rvol1v20",
  "absRet5",
  "ret20",
  "maxGap10",
  "lnPrice",
  "lnDollarVol",
  "jumps60",
  "earnNext5",
  "earnNext6to10",
  "earnJust",
  "shortVolRise",
  "shortVolMissing",
  "dtcRank",
  "siChange",
  "siMissing",
] as const;
export type StockFeature = (typeof STOCK_FEATURES)[number];

/** What each feature measures, in plain words (the page's reasons and the method fold). */
export const STOCK_FEATURE_WORDS: Record<StockFeature, { name: string; up: string; down: string; source: string }> = {
  lvol20: { name: "Recent daily swings", up: "Swinging a lot day to day", down: "Quiet day to day", source: "daily bars (last 20 sessions)" },
  atrRatio: { name: "Range this week vs the last 3 months", up: "Daily ranges widening fast", down: "Daily ranges squeezed tight", source: "daily bars (5 vs 60 sessions)" },
  bbPct: { name: "Bollinger width vs its last 6 months", up: "Bands wide open", down: "Bands at their narrowest in months", source: "daily bars (120 sessions)" },
  nr7: { name: "Narrowest day of the week (NR7)", up: "Narrowest range of the last 7 days", down: "Normal range today", source: "daily bars" },
  rvol5v60: { name: "Trading this week vs the last 3 months", up: "Trading picking up sharply", down: "Trading thinner than usual", source: "daily volume (5 vs 60 sessions)" },
  rvol1v20: { name: "Today's trading vs its month", up: "Heavy trading today", down: "Light trading today", source: "daily volume (1 vs 20 sessions)" },
  absRet5: { name: "Size of the 5-day move", up: "Already moving hard this week", down: "Little moved this week", source: "daily closes" },
  ret20: { name: "20-day move", up: "Up strongly over a month", down: "Down over a month", source: "daily closes" },
  maxGap10: { name: "Largest opening gap in 2 weeks", up: "Opened with a big gap recently", down: "No big gaps", source: "daily bars (10 sessions)" },
  lnPrice: { name: "Share price", up: "Higher-priced share", down: "Low-priced share", source: "last close" },
  lnDollarVol: { name: "Dollars traded a day", up: "Heavily traded", down: "Thinly traded", source: "daily bars (20 sessions)" },
  jumps60: { name: "Days with 10%+ moves in 3 months", up: "Has jumped 10% in a day often lately", down: "Rarely jumps", source: "daily closes (60 sessions)" },
  earnNext5: { name: "Earnings within 5 sessions", up: "Reports earnings within 5 sessions", down: "No report within 5 sessions", source: "Nasdaq earnings calendar" },
  earnNext6to10: { name: "Earnings in 6 to 10 sessions", up: "Reports earnings in 6 to 10 sessions", down: "No report in 6 to 10 sessions", source: "Nasdaq earnings calendar" },
  earnJust: { name: "Just reported", up: "Reported in the last 3 sessions", down: "No report in the last 3 sessions", source: "Nasdaq earnings calendar" },
  shortVolRise: { name: "Short selling in daily volume", up: "Short sellers more active this week", down: "Short sellers less active this week", source: "FINRA daily short-sale volume (a day late)" },
  shortVolMissing: { name: "No short-volume read", up: "No FINRA short-volume rows", down: "Short volume read", source: "FINRA daily short-sale volume" },
  dtcRank: { name: "Days to cover (rank)", up: "Among the most heavily shorted by days to cover", down: "Lightly shorted", source: "FINRA short interest (twice a month, ~8 sessions late)" },
  siChange: { name: "Change in shorts held", up: "Shorts held rose since the last report", down: "Shorts held fell since the last report", source: "FINRA short interest" },
  siMissing: { name: "No earlier short report", up: "No earlier FINRA report to compare", down: "Earlier report read", source: "FINRA short interest" },
};

export type StockExtras = {
  /** Earnings report dates known at t, as session counts ahead (1 = next session); null when the calendar was not read. */
  earnAhead: number | null;
  /** Sessions since the last report (0 = today, 1 = yesterday); null when none in the calendar window. */
  earnSince: number | null;
  /** Short-sale share of daily volume: mean of the newest 5 stored days minus the newest 20 (squeeze-v2's trend). */
  svRise: number | null;
  /** Days-to-cover percentile rank among the day's stocks (0..1), FINRA. */
  dtcRank: number | null;
  /** ln(shares short / shares short at the report before). */
  siChange: number | null;
};

/** Bar-only stock features at bar i (the first 12 of STOCK_FEATURES); null with fewer than 141 bars or a gap. */
export function stockBarFeatures(b: OHLCV, i: number): number[] | null {
  if (i < 140 || i >= b.c.length) return null;
  const c = b.c;
  const close = c[i];
  if (!(close > 0)) return null;
  const sd20 = logSd(c, i, 20);
  const a5 = atrAt(b, i, 5);
  const a60 = atrAt(b, i, 60);
  const bbp = bbPercentile(c, i, 120);
  const n7 = nr7(b, i);
  const r5 = c[i - 5] > 0 ? close / c[i - 5] - 1 : NaN;
  const r20 = c[i - 20] > 0 ? close / c[i - 20] - 1 : NaN;
  let dv = 0;
  if (b.v) for (let k = i - 19; k <= i; k++) dv += (b.v[k] ?? 0) * c[k];
  const out = [
    clip(Math.log(Math.max(sd20, 1e-4)), -7, 0),
    clip(a5 > 0 && a60 > 0 ? Math.log(a5 / a60) : NaN, -2, 2),
    bbp,
    n7,
    clip(volRatio(b.v, i, 5, 60), -4, 4),
    clip(volRatio(b.v, i, 1, 20), -4, 4),
    clip(Math.abs(r5), 0, 2),
    clip(r20, -0.9, 3),
    clip(maxGap(b, i, 10), 0, 2),
    clip(Math.log(close), -3, 9),
    clip(Math.log(dv / 20 + 1), 0, 25),
    clip(jumpCount(c, i, 60, 0.1), 0, 30),
  ];
  return out.every(fin) ? out : null;
}

/** The full stock vector: bar features plus the calendar and FINRA parts (missing parts use their flag, value 0). */
export function stockVector(bar: readonly number[], x: StockExtras): number[] {
  const ahead = x.earnAhead;
  const since = x.earnSince;
  const sv = x.svRise;
  const si = x.siChange;
  return [
    ...bar,
    ahead != null && ahead >= 1 && ahead <= 5 ? 1 : 0,
    ahead != null && ahead >= 6 && ahead <= 10 ? 1 : 0,
    since != null && since >= 0 && since <= 2 ? 1 : 0,
    sv == null || !fin(sv) ? 0 : clip(sv, -0.2, 0.2),
    sv == null || !fin(sv) ? 1 : 0,
    x.dtcRank == null || !fin(x.dtcRank) ? 0.5 : clip(x.dtcRank, 0, 1),
    si == null || !fin(si) ? 0 : clip(si, -2, 2),
    si == null || !fin(si) ? 1 : 0,
  ];
}

// ------------------------------------------------------------------ assets: features

export type AssetClass = "coin" | "commodity" | "currency" | "index" | "rates";
export const ASSET_FEATURES = ["volRegime", "atrRatio", "bbPct", "nr7", "absRet5z", "ret20z", "jumps60", "rvol5v60", "isCurrency", "isIndex", "isRates"] as const;
export type AssetFeature = (typeof ASSET_FEATURES)[number];

export const ASSET_FEATURE_WORDS: Record<AssetFeature, { name: string; up: string; down: string; source: string }> = {
  volRegime: { name: "Swings this month vs its year", up: "Swinging more than its usual", down: "Calmer than its usual", source: "daily bars (20 vs 250)" },
  atrRatio: { name: "Range this week vs the last 3 months", up: "Daily ranges widening fast", down: "Daily ranges squeezed tight", source: "daily bars (5 vs 60)" },
  bbPct: { name: "Bollinger width vs its last 6 months", up: "Bands wide open", down: "Bands at their narrowest in months", source: "daily bars (120)" },
  nr7: { name: "Narrowest day of the week (NR7)", up: "Narrowest range of the last 7 days", down: "Normal range today", source: "daily bars" },
  absRet5z: { name: "Size of the 5-day move, in its own swings", up: "Already moving hard this week", down: "Little moved this week", source: "daily closes" },
  ret20z: { name: "20-day move, in its own swings", up: "Up strongly over a month", down: "Down over a month", source: "daily closes" },
  jumps60: { name: "3-sigma days in 3 months", up: "Has had several outsized days lately", down: "No outsized days lately", source: "daily closes (60)" },
  rvol5v60: { name: "Trading this week vs the last 3 months (coins)", up: "Trading picking up sharply", down: "Trading thinner than usual", source: "daily volume (5 vs 60)" },
  isCurrency: { name: "Currency future", up: "A currency future", down: "", source: "class" },
  isIndex: { name: "Stock-index future", up: "A stock-index future", down: "", source: "class" },
  isRates: { name: "Interest-rate future", up: "An interest-rate future", down: "", source: "class" },
};

/** Daily log sd over the 250 returns ending at i (the asset move unit). */
export const yearSd = (c: ArrayLike<number>, i: number) => logSd(c, i, 250);

/** The asset vector at bar i; null with fewer than 251 bars. Coins carry volume; futures put 0 there (fitted apart). */
export function assetVector(b: OHLCV, i: number, cls: AssetClass): number[] | null {
  if (i < 251 || i >= b.c.length) return null;
  const c = b.c;
  const sd = yearSd(c, i);
  if (!(sd > 0)) return null;
  const sd20 = logSd(c, i, 20);
  const a5 = atrAt(b, i, 5);
  const a60 = atrAt(b, i, 60);
  const l5 = c[i - 5] > 0 && c[i] > 0 ? Math.log(c[i] / c[i - 5]) : NaN;
  const l20 = c[i - 20] > 0 && c[i] > 0 ? Math.log(c[i] / c[i - 20]) : NaN;
  let jumps = 0;
  for (let k = i - 59; k <= i; k++) if (c[k - 1] > 0 && c[k] > 0 && Math.abs(Math.log(c[k] / c[k - 1])) >= 3 * sd) jumps++;
  const out = [
    clip(sd20 > 0 ? Math.log(sd20 / sd) : NaN, -3, 3),
    clip(a5 > 0 && a60 > 0 ? Math.log(a5 / a60) : NaN, -2, 2),
    bbPercentile(c, i, 120),
    nr7(b, i),
    clip(Math.abs(l5) / (sd * Math.sqrt(5)), 0, 6),
    clip(l20 / (sd * Math.sqrt(20)), -6, 6),
    clip(jumps, 0, 30),
    cls === "coin" ? clip(volRatio(b.v, i, 5, 60), -4, 4) : 0,
    cls === "currency" ? 1 : 0,
    cls === "index" ? 1 : 0,
    cls === "rates" ? 1 : 0,
  ];
  return out.every(fin) ? out : null;
}

// ------------------------------------------------------------------ labels

/** Some close in i+1..i+h at least `move` (a share, e.g. 0.25) above or below close i; null when the bars do not reach. */
export function bigMove(c: ArrayLike<number>, i: number, h: number, move: number): { big: 0 | 1; up: 0 | 1; down: 0 | 1 } | null {
  if (i < 0 || i + h > c.length - 1 || !(c[i] > 0)) return null;
  let up: 0 | 1 = 0;
  let down: 0 | 1 = 0;
  for (let k = i + 1; k <= i + h; k++) {
    const x = c[k];
    if (!(x > 0)) return null;
    const r = x / c[i] - 1;
    if (r >= move) up = 1;
    if (r <= -move) down = 1;
  }
  return { big: up || down ? 1 : 0, up, down };
}

/** Assets: |ln(close k / close i)| >= k x sd x sqrt(h) for some k in 1..h (sd = the 250-return log sd at i). */
export function bigMoveSigma(c: ArrayLike<number>, i: number, h: number, k = E4.assetK): { big: 0 | 1; up: 0 | 1; down: 0 | 1; x: number } | null {
  if (i + h > c.length - 1 || !(c[i] > 0)) return null;
  const sd = yearSd(c, i);
  if (!(sd > 0)) return null;
  const x = k * sd * Math.sqrt(h);
  let up: 0 | 1 = 0;
  let down: 0 | 1 = 0;
  for (let j = i + 1; j <= i + h; j++) {
    if (!(c[j] > 0)) return null;
    const r = Math.log(c[j] / c[i]);
    if (r >= x) up = 1;
    if (r <= -x) down = 1;
  }
  return { big: up || down ? 1 : 0, up, down, x };
}

// ------------------------------------------------------------------ model: ridge logistic + isotonic

export type Standard = { mean: number[]; sd: number[] };

export function standardOf(xs: ReadonlyArray<ArrayLike<number>>, weights?: ArrayLike<number> | null): Standard {
  const d = xs[0]?.length ?? 0;
  const mean = new Array(d).fill(0);
  const sd = new Array(d).fill(0);
  let W = 0;
  for (let j = 0; j < xs.length; j++) {
    const wt = weights ? weights[j] : 1;
    W += wt;
    for (let k = 0; k < d; k++) mean[k] += wt * xs[j][k];
  }
  for (let k = 0; k < d; k++) mean[k] /= W || 1;
  for (let j = 0; j < xs.length; j++) {
    const wt = weights ? weights[j] : 1;
    for (let k = 0; k < d; k++) sd[k] += wt * (xs[j][k] - mean[k]) ** 2;
  }
  for (let k = 0; k < d; k++) sd[k] = Math.sqrt(sd[k] / Math.max(1, W - 1)) || 1;
  return { mean, sd };
}

export type Logit = { a: number; w: number[]; std: Standard };

const sigmoid = (z: number) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

/**
 * Ridge logistic regression by Newton steps on standardised features (penalty ridge x |w|^2 / 2, intercept free),
 * with optional row weights (a weighted row counts as that many rows). Estimates the log-odds of the target as a
 * straight-line sum of the standardised features: the simplest calibrated baseline the design asks for first.
 */
export function fitLogit(xs: ReadonlyArray<ArrayLike<number>>, ys: ArrayLike<number>, opts: { ridge?: number; iters?: number; weights?: ArrayLike<number> | null } = {}): Logit {
  const wts = opts.weights ?? null;
  const std = standardOf(xs, wts);
  const n = xs.length;
  const d = std.mean.length;
  const D = d + 1;
  const lam = opts.ridge ?? E4.ridge;
  // Flat standardised design with a leading 1 for the intercept.
  const Z = new Float64Array(n * D);
  for (let j = 0; j < n; j++) {
    Z[j * D] = 1;
    for (let k = 0; k < d; k++) Z[j * D + k + 1] = (xs[j][k] - std.mean[k]) / std.sd[k];
  }
  let ybar = 0;
  let W = 0;
  for (let j = 0; j < n; j++) {
    const wt = wts ? wts[j] : 1;
    ybar += wt * ys[j];
    W += wt;
  }
  ybar = W ? ybar / W : 0.5;
  const p0 = Math.min(1 - 1e-6, Math.max(1e-6, ybar));
  const beta = new Array(D).fill(0);
  beta[0] = Math.log(p0 / (1 - p0));
  const g = new Float64Array(D);
  const H = new Float64Array(D * D);
  /** Weighted penalised log-likelihood (higher is better). */
  const objective = (b: readonly number[]): number => {
    let ll = 0;
    for (let j = 0; j < n; j++) {
      const o = j * D;
      let eta = 0;
      for (let k = 0; k < D; k++) eta += b[k] * Z[o + k];
      const wt = wts ? wts[j] : 1;
      // log(1 + e^eta), stable both ways.
      const sp = eta > 0 ? eta + Math.log1p(Math.exp(-eta)) : Math.log1p(Math.exp(eta));
      ll += wt * (ys[j] * eta - sp);
    }
    let pen = 0;
    for (let k = 1; k < D; k++) pen += b[k] * b[k];
    return ll - (lam * pen) / 2;
  };
  for (let it = 0; it < (opts.iters ?? 30); it++) {
    g.fill(0);
    H.fill(0);
    for (let j = 0; j < n; j++) {
      const o = j * D;
      let eta = 0;
      for (let k = 0; k < D; k++) eta += beta[k] * Z[o + k];
      const p = sigmoid(eta);
      const wt = wts ? wts[j] : 1;
      const r = wt * (ys[j] - p);
      const h = wt * Math.max(p * (1 - p), 1e-9);
      for (let k = 0; k < D; k++) {
        const zk = Z[o + k];
        g[k] += r * zk;
        const hz = h * zk;
        const row = k * D;
        for (let m = k; m < D; m++) H[row + m] += hz * Z[o + m];
      }
    }
    for (let k = 1; k < D; k++) {
      g[k] -= lam * beta[k];
      H[k * D + k] += lam;
    }
    const A: number[][] = [];
    for (let k = 0; k < D; k++) {
      const row: number[] = [];
      for (let m = 0; m < D; m++) row.push(m >= k ? H[k * D + m] : H[m * D + k]);
      A.push(row);
    }
    const step = solve(A, Array.from(g));
    if (!step) break;
    // Damped Newton (2026-12-08, after the first stocks run diverged to an intercept of -2.6e8 on heavy-tailed
    // features): halve the step until the penalised log-likelihood does not fall. The estimator is unchanged (the
    // penalised maximum is unique); only the search now reaches it.
    const before = objective(beta);
    let t = 1;
    let next = beta.map((b, k) => b + step[k]);
    for (let h = 0; h < 40 && !(objective(next) >= before - 1e-12); h++) {
      t /= 2;
      next = beta.map((b, k) => b + t * step[k]);
    }
    let mx = 0;
    for (let k = 0; k < D; k++) {
      mx = Math.max(mx, Math.abs(next[k] - beta[k]));
      beta[k] = next[k];
    }
    if (mx < 1e-7) break;
  }
  return { a: beta[0], w: beta.slice(1), std };
}

/** Gaussian elimination with partial pivoting; null when singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (!f) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

export function logitEta(m: Pick<Logit, "a" | "w" | "std">, x: ArrayLike<number>): number {
  let eta = m.a;
  for (let k = 0; k < m.w.length; k++) eta += m.w[k] * ((x[k] - m.std.mean[k]) / m.std.sd[k]);
  return eta;
}
export const logitP = (m: Pick<Logit, "a" | "w" | "std">, x: ArrayLike<number>) => sigmoid(logitEta(m, x));

/** Each feature's push on the log-odds (weight x standardised value): the page's "reasons". */
export function contributions(m: Pick<Logit, "a" | "w" | "std">, x: ArrayLike<number>): number[] {
  return m.w.map((w, k) => w * ((x[k] - m.std.mean[k]) / m.std.sd[k]));
}

/** Isotonic map: ascending knots (raw p -> calibrated rate), fitted by pool-adjacent-violators. */
export type Iso = { x: number[]; y: number[] };

/**
 * Pool-adjacent-violators: the non-decreasing step function of the raw chance that best fits the outcomes (least
 * squares). Used to turn the logistic's raw chance into a rate that matched what happened on earlier months.
 */
export function fitIso(ps: ArrayLike<number>, ys: ArrayLike<number>): Iso {
  const idx = Array.from({ length: ps.length }, (_, i) => i).filter((i) => fin(ps[i])).sort((a, b) => ps[a] - ps[b]);
  const blocks: Array<{ lo: number; hi: number; s: number; n: number }> = [];
  for (const i of idx) {
    blocks.push({ lo: ps[i], hi: ps[i], s: ys[i], n: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].s / blocks[blocks.length - 2].n >= blocks[blocks.length - 1].s / blocks[blocks.length - 1].n) {
      const b = blocks.pop()!;
      const a = blocks[blocks.length - 1];
      a.hi = b.hi;
      a.s += b.s;
      a.n += b.n;
    }
  }
  const x: number[] = [];
  const y: number[] = [];
  for (const b of blocks) {
    const r = b.s / b.n;
    x.push(b.lo);
    y.push(r);
    if (b.hi > b.lo) {
      x.push(b.hi);
      y.push(r);
    }
  }
  return { x, y };
}

/** Apply an isotonic map with linear interpolation between knots, flat beyond the ends; clipped to [0.001, 0.999]. */
export function applyIso(iso: Iso | null, p: number): number {
  if (!iso || !iso.x.length || !fin(p)) return p;
  const { x, y } = iso;
  let out: number;
  if (p <= x[0]) out = y[0];
  else if (p >= x[x.length - 1]) out = y[y.length - 1];
  else {
    let lo = 0;
    let hi = x.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (x[mid] <= p) lo = mid;
      else hi = mid;
    }
    out = x[hi] === x[lo] ? y[hi] : y[lo] + ((y[hi] - y[lo]) * (p - x[lo])) / (x[hi] - x[lo]);
  }
  return Math.min(0.999, Math.max(0.001, out));
}

/** Thin an isotonic map to at most `max` knots (for the results file; the value at each kept knot is exact). */
export function thinIso(iso: Iso, max = 60): Iso {
  if (iso.x.length <= max) return iso;
  const keep = new Set<number>([0, iso.x.length - 1]);
  for (let k = 1; k < max - 1; k++) keep.add(Math.round((k * (iso.x.length - 1)) / (max - 1)));
  const ids = [...keep].sort((a, b) => a - b);
  return { x: ids.map((i) => iso.x[i]), y: ids.map((i) => iso.y[i]) };
}

// ------------------------------------------------------------------ the market's implied chance

/** Standard normal CDF (Abramowitz-Stegun 26.2.17, error under 7.5e-8). */
export function normCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

/**
 * Chance that a driftless log-price with per-step sd `s` (h steps) closes at least `up` (log) above OR `down` (log)
 * below its start on some step. Reflection principle for a continuous path (P(max >= a) = 2(1 - N(a / (s sqrt h))))
 * per side, with Broadie-Glasserman's shift (barrier moved out by 0.5826 s) because closes are watched once a step,
 * and the two sides added (they rarely both happen inside 10 steps; capped at 1). This is the move the options price
 * implies under its own (risk-neutral) volatility, not a forecast of what will happen.
 */
export function touchChance(s: number, h: number, up: number, down: number): number {
  if (!(s > 0) || !(h > 0)) return NaN;
  const shift = 0.5826 * s;
  const side = (a: number) => (a > 0 ? Math.min(1, 2 * (1 - normCdf((a + shift) / (s * Math.sqrt(h))))) : 1);
  return Math.min(1, side(up) + side(down));
}

/** Implied chance of a +/-move (a share) within h sessions from an annualised implied volatility (252 sessions a year for stocks, 365 days for coins). */
export function impliedBigChance(annualVol: number, h: number, move: number, periodsPerYear: number): number {
  const s = annualVol / Math.sqrt(periodsPerYear);
  return touchChance(s, h, Math.log(1 + move), -Math.log(1 - move));
}

/**
 * Annualised volatility from an at-the-money straddle that costs `move` of the spot and expires in `days` calendar
 * days: a straddle is worth about sqrt(2/pi) x sigma x sqrt(T) of the spot (Brenner-Subrahmanyam), so
 * sigma = move / (0.7979 x sqrt(days / 365)).
 */
export function volFromStraddle(move: number, days: number): number {
  if (!(move > 0) || !(days > 0)) return NaN;
  return move / (0.7978845608 * Math.sqrt(days / 365));
}

// ------------------------------------------------------------------ the frozen model the page uses

export type FrozenModel = {
  /** Month whose walk-forward fit this is (fitted on rows whose window ended before it). */
  month: string;
  features: readonly string[];
  a: number;
  w: number[];
  mean: number[];
  sd: number[];
  iso: Iso | null;
  base: number;
};

export function scoreFrozen(m: FrozenModel, x: ArrayLike<number>): { raw: number; p: number; contrib: number[] } {
  const model = { a: m.a, w: m.w, std: { mean: m.mean, sd: m.sd } };
  const raw = logitP(model, x);
  return { raw, p: applyIso(m.iso, raw), contrib: contributions(model, x) };
}

/** The top `n` reasons pushing the chance up, in plain words (positive pushes only, largest first). */
export function topReasons<K extends string>(names: readonly K[], words: Record<K, { up: string; down: string }>, contrib: readonly number[], x: ArrayLike<number>, w: readonly number[], n = 3): string[] {
  const order = contrib.map((c, k) => ({ c, k })).filter((o) => o.c > 0.05).sort((a, b) => b.c - a.c);
  const out: string[] = [];
  for (const { k } of order) {
    const key = names[k];
    // A positive push comes from a high value with a positive weight, or a low value with a negative weight.
    const high = (w[k] >= 0) === (contrib[k] >= 0);
    const word = high ? words[key].up : words[key].down;
    if (word && !out.includes(word)) out.push(word);
    if (out.length >= n) break;
  }
  void x;
  return out;
}

/** "31 in 100" style. */
export const inHundred = (p: number) => `${Math.round(p * 100)} in 100`;

// ------------------------------------------------------------------ the results file's shape

export type ArmStats = { n: number; brier: number | null; logLoss: number | null; auc: number | null; meanP: number | null; rate: number | null; top10Rate: number | null; p20: number | null; prAuc: number | null };
export type GainStat = { mean: number | null; t: number | null; early: number | null; late: number | null; months: number };
export type CalRow = { bin: number; n: number; meanP: number | null; rate: number | null };
export type TargetResult = {
  target: string;
  words: string;
  dev: { rows: number; months: number; rate: number | null };
  judge: { rows: number; months: number; from: string | null; to: string | null; big: number; rate: number | null; up: number | null; down: number | null };
  arms: { model: ArmStats; base: ArmStats; current: ArmStats; vol: ArmStats };
  aucCi: { lo: number | null; hi: number | null };
  gainBase: GainStat;
  gainCurrent: GainStat;
  gainVol: GainStat;
  cal: { inLarge: number | null; slope: number | null; table: CalRow[] };
  bars: { A: boolean; B: boolean; C: boolean };
  placeboA: boolean | null;
  why: string;
};
export type GroupVerdict = "passed" | "passed in part" | "did not pass" | "void" | "too few to tell";
export type GroupResult = {
  group: "stocks" | "coins" | "futures";
  verdict: GroupVerdict;
  /** The registered display rule: a number is shown only when the primary target met A and C. */
  showNumber: boolean;
  primary: TargetResult;
  secondary: TargetResult;
  frozen: FrozenModel | null;
  frozen2: FrozenModel | null;
  coverage: { rows: number; markets: number; formations: number; from: string | null; to: string | null };
  /** Per asset class (futures group): JUDGE rows, big moves and mean chance. */
  classes?: Array<{ cls: AssetClass; rows: number; rate: number | null; meanP: number | null }>;
};
export type E4History = {
  registerId: string;
  status: "scored" | "not run";
  generatedAt: string | null;
  entrySha256: string | null;
  verdict: GroupVerdict | "not yet run";
  headline: string;
  answer: string;
  groups: GroupResult[];
  caveats: string[];
};
export type E4Implied = {
  registerId: string;
  status: "scored" | "not run";
  generatedAt: string | null;
  entrySha256: string | null;
  verdict: "passed" | "did not pass" | "too few to tell" | "not yet run";
  headline: string;
  answer: string;
  rows: number;
  plays: number;
  D: GainStat;
  brier: { ours: number | null; implied: number | null };
  meanImplied: number | null;
  meanOurs: number | null;
  rate: number | null;
  byCoin: Array<{ coin: string; rows: number; plays: number; rate: number | null; meanImplied: number | null; meanOurs: number | null }>;
  caveats: string[];
};

// ------------------------------------------------------------------ live: what the collectors store and the page shows

/** kv: the coin and futures vectors the breakout collector computes after each session's reads. */
export const E4_ASSETS_KEY = "explosive4-assets";
/** kv: the scored lists the page reads (one read per view). */
export const E4_VIEW_KEY = "explosive4-view";
/** kv: the forward record's running tally per group. */
export const E4_TALLY_KEY = "explosive4-tally";
/** estimates kind of the forward record (one row per group and session). */
export const E4_DAY_KIND = "explosive4-day";
/** The first session written (the day after the history files were scored). */
export const E4_FIRST_RECORD_DAY = "2026-12-09";

export type AssetE4 = { cls: AssetClass; x: number[]; sd: number; thr: number };

/** One coin's or future's vector at its last bar, the class it is judged in, its daily sd and its 10-bar threshold. */
export function assetE4FromBars(b: { open: ArrayLike<number>; high: ArrayLike<number>; low: ArrayLike<number>; close: ArrayLike<number>; coinVolume?: ArrayLike<number> | null }, cls: AssetClass | null): AssetE4 | null {
  if (!cls) return null;
  const n = b.close.length;
  const v = cls === "coin" && b.coinVolume && b.coinVolume.length === n ? b.coinVolume : null;
  if (cls === "coin" && !v) return null;
  const x = assetVector({ o: b.open, h: b.high, l: b.low, c: b.close, v }, n - 1, cls);
  if (!x) return null;
  const sd = yearSd(b.close, n - 1);
  return { cls, x, sd, thr: E4.assetK * sd * Math.sqrt(E4.assetH) };
}

export type E4Group = "stocks" | "coins" | "futures";
export type E4Chip = { label: string; value: string; source: string; asOf: string | null };
export type E4Row = {
  id: string;
  /** Yahoo symbol the grader reads (stocks: the symbol itself). */
  yahoo: string;
  name: string;
  group: E4Group;
  cls: "stock" | AssetClass;
  band: "under10" | "10to50" | "50plus" | null;
  price: number;
  barDay: string;
  /** Calibrated chance of the group's primary move (stocks 25% in 10 sessions; assets 2 sigma in 10 bars), either way. */
  p: number;
  /** The move in percent of the price (25 for stocks; the 2-sigma 10-bar move for assets, as a log move). */
  movePct: number;
  reasons: string[];
  catalyst: { what: string; date: string; source: string } | null;
  /** The options market's implied chance of the same move, where a chain or DVOL was read. */
  implied: { p: number; source: string; asOf: string | null; detail: string } | null;
  context: E4Chip[];
};
export type E4View = {
  v: 1;
  builtAt: string;
  stocks: { day: string | null; rows: E4Row[]; scored: number; note: string | null };
  assets: { day: string | null; rows: E4Row[]; scored: number; note: string | null };
};

/**
 * The stock list to keep when the view is rebuilt (bug sweep 3, 2026-12-08). The list is scored from the charts the
 * Explosive board has read for the session; after each close the board starts over with none, so the rebuilt list was
 * empty and then partial for the hours the board took, every evening, and stayed empty for a session whose listing
 * failed. Until the board has finished the new session the last finished list stays, with a note saying which session
 * it is from; the new one replaces it when it is whole. The forward record is unchanged: it was already written only
 * from a finished session.
 */
export function stocksToKeep(prev: E4View["stocks"] | null | undefined, next: E4View["stocks"], sessionBuilt: boolean): E4View["stocks"] {
  if (sessionBuilt || !prev?.day || !prev.scored || prev.day === next.day) return next;
  const reading = next.day && next.day > prev.day ? ` The ${next.day} session's charts are still being read (${next.scored} scored so far).` : "";
  return { ...prev, note: `This list is from the ${prev.day} session, the last one the board finished.${reading}` };
}

/** A record row: [id, yahoo, chance, implied chance or null, threshold (share or log move), barDay]. */
export type E4RecRow = [string, string, number, number | null, number, string];
export type E4Day = { day: string; group: E4Group; v: string; rows: E4RecRow[] };
/** Graded: per id, 1 if the move happened within 10 bars after barDay, 0 if not. */
export type E4Outcome = { gradedAt: string; big: Record<string, 0 | 1>; missing: number; /** Per id left without a label: why (graded from 2026-12-09). */ noLabel?: Record<string, string> };

/** The record's label from a daily close series: |move| at the threshold within h bars after `day`; null when not covered. */
export function e4LabelAfter(days: readonly string[], closes: readonly number[], day: string, thr: number, log: boolean, h = 10): 0 | 1 | null {
  const i = days.indexOf(day);
  if (i < 0 || i + h > closes.length - 1 || !(closes[i] > 0)) return null;
  for (let k = i + 1; k <= i + h; k++) {
    const c = closes[k];
    if (!(c > 0)) return null;
    const m = log ? Math.abs(Math.log(c / closes[i])) : Math.abs(c / closes[i] - 1);
    if (m >= thr) return 1;
  }
  return 0;
}

export type E4Tally = { at: string; groups: Array<{ group: E4Group; sessions: number; graded: number; big: number; meanP: number | null; rate: number | null; topRate: number | null; topN: number }> };

/** Running counts of the forward record per group: graded rows, how often they moved, and how the top 10 a session did. */
export function e4Tally(days: ReadonlyArray<{ rec: E4Day; out: E4Outcome | null }>, at: string): E4Tally {
  const groups: E4Tally["groups"] = [];
  for (const g of ["stocks", "coins", "futures"] as const) {
    let sessions = 0;
    let graded = 0;
    let big = 0;
    let sumP = 0;
    let topN = 0;
    let topBig = 0;
    for (const { rec, out } of days) {
      if (rec.group !== g || !out) continue;
      sessions++;
      const scored = rec.rows.filter((r) => out.big[r[0]] != null);
      for (const r of scored) {
        graded++;
        big += out.big[r[0]];
        sumP += r[2];
      }
      for (const r of scored.slice().sort((a, b) => b[2] - a[2]).slice(0, 10)) {
        topN++;
        topBig += out.big[r[0]];
      }
    }
    groups.push({ group: g, sessions, graded, big, meanP: graded ? sumP / graded : null, rate: graded ? big / graded : null, topRate: topN ? topBig / topN : null, topN });
  }
  return { at, groups };
}
