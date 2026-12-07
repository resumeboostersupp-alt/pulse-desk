// explosive-v2 (owner 2026-12-07: "upgrade how we can identify assets and stocks that are about to explode").
// Register entries 2026-12-07-explosive-v2-history and 2026-12-07-explosive-v2-forward. Pure arithmetic only: no
// network, no database, no clock. scripts/backtest-explosive-v2.mjs feeds it the cached bars; the weekly writer in
// src/lib/explosive-v2.server.ts feeds it the exploder forward test's bars.
//
// Every reading here uses closes and volumes at t or before (no highs, no lows, nothing after t). The frozen v1 score
// (src/lib/exploder-score.ts) is read, never changed; v2 is a separate logistic fit on top of it that may use ONLY the
// new ingredients the history entry CONFIRMED (carried on SEARCH, repeated on CHECK). Nothing here is advice.

export const HISTORY_ID = "2026-12-07-explosive-v2-history";
export const FORWARD_ID = "2026-12-07-explosive-v2-forward";
export const VERSION = "explosive-v2";
export const NOT_ADVICE = "Not a forecast unless its test passed, and not advice: no buy or sell, no sizing, no orders.";
export const UNTESTED = "Untested — shown as context, not used in any score.";
export const dash = "–";

/** The registered lines (history entry, procedure). A test checks they match the register text. */
export const LINES = Object.freeze({
  minBars: 271,
  minPrice: 1,
  minDollarVolume: 1e6,
  minPerDate: 300,
  bbWindow: 20,
  bbHistory: 250,
  coiledPct: 0.1,
  coilLookback: 10,
  breakLookback: 20,
  volFast: 5,
  volSlow: 60,
  quietVolRatio: 1.5,
  quietMove5: 0.03,
  quietMove20: 0.05,
  nearHigh: 0.95,
  highVolRatio: 0.8,
  peerJump: 0.2,
  peerOwnMax: 0.1,
  peerMinIndustry: 3,
  earningsAhead: 10,
  squeezeMin: 2.5,
  ranRise: 0.25,
  ranLookback: 10,
  ignitionVol: 2,
  ignitionVolWindow: 50,
  search: ["2022-12-01", "2024-05-31"] as const,
  check: ["2024-06-01", "2025-05-31"] as const,
  judgeFrom: "2025-06-01",
  refitAt: "2026-01-01",
  carryT: 2.0,
  carryN: 100,
  carryMonths: 6,
  confirmT: 1.65,
  confirmN: 50,
  l2: 1e-6,
  iters: 50,
  minJudgeMonths: 12,
  slope: [0.8, 1.25] as const,
  seed: 20261207,
  top: 20,
});

export type TargetId = "UP25_10" | "UP50_20" | "EXPLODE60";
export type ReportId = "DOWN25_10" | "COLLAPSE60";
export const TARGETS: ReadonlyArray<{ id: TargetId; h: number; move: number; words: string }> = [
  { id: "UP25_10", h: 10, move: 0.25, words: "+25% within 10 sessions" },
  { id: "UP50_20", h: 20, move: 0.5, words: "+50% within 20 sessions" },
  { id: "EXPLODE60", h: 60, move: 0.5, words: "+50% within 60 sessions" },
];
export const REPORTED: ReadonlyArray<{ id: ReportId; h: number; move: number; words: string }> = [
  { id: "DOWN25_10", h: 10, move: -0.25, words: "−25% within 10 sessions" },
  { id: "COLLAPSE60", h: 60, move: -0.4, words: "−40% within 60 sessions" },
];

export type IngredientId = "N1" | "N2" | "N3" | "N4" | "N5" | "N6" | "N7";
/** Bar-only ingredients: the forward record can compute these from the weekly read's own bars. */
export const BAR_ONLY: readonly IngredientId[] = ["N1", "N2", "N3", "N4", "N5"];
export const ALL_NEW: readonly IngredientId[] = ["N1", "N2", "N3", "N4", "N5", "N6", "N7"];
export const INGREDIENT_WORDS: Record<IngredientId, { name: string; line: string; source: string }> = {
  N1: { name: "Coiled", line: "Bollinger width (20 sessions) at a 6–12 month low: bottom tenth of its own last 250 days", source: "daily closes" },
  N2: { name: "Coil break", line: "Coiled within the last 10 sessions, and today's close above every close of the 20 before", source: "daily closes" },
  N3: { name: "Quiet buying", line: "Volume (5 sessions) 1.5x its 60-session usual while the price has barely moved (under 3% in 5 sessions, under 5% in 20)", source: "daily closes and volumes" },
  N4: { name: "Quiet high", line: "Within 5% of its 52-week high on light turnover (20-session volume at most 0.8x its yearly usual; a float proxy)", source: "daily closes and volumes" },
  N5: { name: "Peer jumped", line: "Another stock in its industry rose 20%+ in one session in the last 3, while this one has not yet moved 10%", source: "daily closes; industry from the site's stock list" },
  N6: { name: "Earnings ahead", line: "An earnings report within the next 10 sessions (date only; the catalyst size score is separate)", source: "Nasdaq earnings calendar" },
  N7: { name: "Squeeze setup", line: "Squeeze-v1 setup score 2.5 or more (short interest, days to cover, trend, volume, catalyst)", source: "FINRA short interest + daily bars" },
};

// ------------------------------------------------------------------ readings from bars

const meanOf = (xs: readonly number[], from: number, to: number): number => {
  let s = 0;
  for (let k = from; k <= to; k++) s += xs[k];
  return s / (to - from + 1);
};

/** Bollinger width at i: 4 x sd of closes i-19..i over their mean. NaN without 20 closes. */
export function bbWidth(c: readonly number[], i: number, w = LINES.bbWindow): number {
  if (i < w - 1 || i >= c.length) return NaN;
  const m = meanOf(c, i - w + 1, i);
  let v = 0;
  for (let k = i - w + 1; k <= i; k++) v += (c[k] - m) ** 2;
  const sd = Math.sqrt(v / w);
  return m > 0 ? (4 * sd) / m : NaN;
}

/** Bollinger widths for every bar (NaN before 20 closes). */
export function bbWidths(c: readonly number[]): Float64Array {
  const out = new Float64Array(c.length).fill(NaN);
  for (let i = LINES.bbWindow - 1; i < c.length; i++) out[i] = bbWidth(c, i);
  return out;
}

/** N1: width at i in the bottom tenth of its own last 250 values (i included). Null when 250 widths are not there. */
export function coiledAt(widths: ArrayLike<number>, i: number): boolean | null {
  const n = LINES.bbHistory;
  if (i - n + 1 < 0 || !Number.isFinite(widths[i - n + 1])) return null;
  const x = widths[i];
  if (!Number.isFinite(x)) return null;
  let below = 0;
  let cnt = 0;
  for (let k = i - n + 1; k <= i; k++) {
    if (!Number.isFinite(widths[k])) continue;
    cnt++;
    if (widths[k] <= x) below++;
  }
  return cnt >= n && below / cnt <= LINES.coiledPct;
}

/** N2: coiled on some session i-10..i-1 and close i above every close i-20..i-1. */
export function coilBreakAt(c: readonly number[], widths: ArrayLike<number>, i: number): boolean | null {
  if (i - LINES.breakLookback < 0) return null;
  let anyCoiled = false;
  let known = false;
  for (let j = i - LINES.coilLookback; j <= i - 1; j++) {
    const v = coiledAt(widths, j);
    if (v != null) known = true;
    if (v === true) anyCoiled = true;
  }
  if (!known) return null;
  if (!anyCoiled) return false;
  for (let k = i - LINES.breakLookback; k <= i - 1; k++) if (c[k] >= c[i]) return false;
  return true;
}

/** N3: 5-session mean volume at least 1.5x the mean of the 60 before, with the price barely moved. */
export function quietBuyingAt(c: readonly number[], v: readonly number[], i: number): boolean | null {
  if (i - (LINES.volFast + LINES.volSlow - 1) < 0 || i - 20 < 0) return null;
  const fast = meanOf(v, i - LINES.volFast + 1, i);
  const slow = meanOf(v, i - LINES.volFast - LINES.volSlow + 1, i - LINES.volFast);
  if (!(slow > 0)) return null;
  return fast >= LINES.quietVolRatio * slow && Math.abs(c[i] / c[i - 5] - 1) < LINES.quietMove5 && Math.abs(c[i] / c[i - 20] - 1) < LINES.quietMove20;
}

/** N4: close within 5% of the highest close of the last 250, and 20-session volume at most 0.8x the 250-session mean. */
export function quietHighAt(c: readonly number[], v: readonly number[], i: number): boolean | null {
  if (i - 249 < 0) return null;
  let hi = -Infinity;
  for (let k = i - 249; k <= i; k++) if (c[k] > hi) hi = c[k];
  const yearVol = meanOf(v, i - 249, i);
  if (!(yearVol > 0)) return null;
  return c[i] >= LINES.nearHigh * hi && meanOf(v, i - 19, i) <= LINES.highVolRatio * yearVol;
}

/** The largest one-session rise over i-2..i (for N5, both sides). NaN without 3 earlier closes. */
export function maxRise3(c: readonly number[], i: number): number {
  if (i - 3 < 0) return NaN;
  let m = -Infinity;
  for (let k = i - 2; k <= i; k++) if (c[k - 1] > 0) m = Math.max(m, c[k] / c[k - 1] - 1);
  return m;
}

/**
 * N5 across one date's stocks: true when another stock of the same industry (at least 3 eligible that day) rose 20%+
 * in one session on t-2..t and this stock's own largest rise on t-2..t is below 10%. Null for no industry or NaN.
 */
export function peerJumps(rows: ReadonlyArray<{ ind: string | null; rise3: number }>): Array<boolean | null> {
  const byInd = new Map<string, { n: number; jumpers: number }>();
  for (const r of rows) {
    if (!r.ind || !Number.isFinite(r.rise3)) continue;
    const g = byInd.get(r.ind) ?? { n: 0, jumpers: 0 };
    g.n++;
    if (r.rise3 >= LINES.peerJump) g.jumpers++;
    byInd.set(r.ind, g);
  }
  return rows.map((r) => {
    if (!r.ind || !Number.isFinite(r.rise3)) return null;
    const g = byInd.get(r.ind)!;
    if (g.n < LINES.peerMinIndustry) return null;
    const others = g.jumpers - (r.rise3 >= LINES.peerJump ? 1 : 0);
    return others > 0 && r.rise3 < LINES.peerOwnMax;
  });
}

// ------------------------------------------------------------------ stage (timing as a window)

export type Stage = "ran" | "ignition" | "fuel" | "quiet";
export const STAGE_WORDS: Record<Stage, { chip: string; line: string }> = {
  fuel: { chip: "Fuel building", line: "v1 score in the top tenth, no move under way yet (days to weeks before a move, if one comes)" },
  ignition: { chip: "Ignition", line: "A move is under way today: a 3-sigma day, or a close above the 20-session high on 2x volume" },
  ran: { chip: "Already ran", line: "Already 25%+ above its 10-session low: late, shown greyed with how far it went" },
  quiet: { chip: "Quiet", line: "None of the above" },
};

/** Stage at i. `ex1dToday` is EXPLODE_1D on i itself (explosive-rules.ts); `v1Top` is v1 in the date's top tenth. */
export function stageAt(c: readonly number[], v: readonly number[], i: number, ex1dToday: boolean, v1Top: boolean): { stage: Stage; ranBy: number | null } {
  let lo = Infinity;
  for (let k = Math.max(0, i - LINES.ranLookback); k <= i; k++) if (c[k] < lo) lo = c[k];
  const ranBy = lo > 0 ? c[i] / lo - 1 : null;
  if (ranBy != null && ranBy >= LINES.ranRise) return { stage: "ran", ranBy };
  let breakout = i - LINES.breakLookback >= 0;
  if (breakout) for (let k = i - LINES.breakLookback; k <= i - 1; k++) if (c[k] >= c[i]) breakout = false;
  let volHot = false;
  if (i - LINES.ignitionVolWindow >= 0) volHot = v[i] >= LINES.ignitionVol * meanOf(v, i - LINES.ignitionVolWindow, i - 1);
  if (ex1dToday || (breakout && volHot)) return { stage: "ignition", ranBy };
  return { stage: v1Top ? "fuel" : "quiet", ranBy };
}

// ------------------------------------------------------------------ labels

/** Some close in i+1..i+h at least `move` away from close i (down when negative). Null when the bars do not reach. */
export function reached(c: readonly number[], i: number, h: number, move: number): boolean | null {
  if (i < 0 || i + h > c.length - 1 || !(c[i] > 0)) return null;
  for (let k = i + 1; k <= i + h; k++) {
    const r = c[k] / c[i] - 1;
    if (move >= 0 ? r >= move : r <= move) return true;
  }
  return false;
}

// ------------------------------------------------------------------ the logistic fit

export const sigmoid = (z: number) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));
export const clampP = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));
export const brier = (p: number, y: number) => (p - y) * (p - y);
export const logLoss = (p: number, y: number) => -(y ? Math.log(clampP(p)) : Math.log(1 - clampP(p)));

/** Solve A x = b (A symmetric positive definite, small) by Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (!(Math.abs(M[piv][col]) > 1e-14)) return null;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      for (let k = col; k <= n; k++) M[r][k] -= f * M[col][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/**
 * Logistic regression y ~ b0 + sum bk xk by Newton-Raphson with an L2 penalty on the slopes (not the intercept).
 * Rows are grouped by their exact feature vector first, so a fit over 300,000 rows with few distinct vectors is cheap.
 */
export function fitLogit(X: ReadonlyArray<ArrayLike<number>>, y: ArrayLike<number>, opts: { l2?: number; iters?: number; keep?: (i: number) => boolean } = {}): number[] {
  const l2 = opts.l2 ?? LINES.l2;
  const iters = opts.iters ?? LINES.iters;
  const k = X.length ? X[0].length : 0;
  const groups = new Map<string, { x: number[]; n: number; y: number }>();
  for (let i = 0; i < X.length; i++) {
    if (opts.keep && !opts.keep(i)) continue;
    const xs = Array.from(X[i], (v) => Math.round(v * 1e6) / 1e6);
    const key = xs.join(",");
    const g = groups.get(key) ?? { x: xs, n: 0, y: 0 };
    g.n++;
    g.y += y[i];
    groups.set(key, g);
  }
  const G = [...groups.values()];
  const N = G.reduce((s, g) => s + g.n, 0);
  const Y = G.reduce((s, g) => s + g.y, 0);
  const beta = new Array(k + 1).fill(0);
  if (!N) return beta;
  const p0 = Math.min(1 - 1e-9, Math.max(1e-9, Y / N));
  beta[0] = Math.log(p0 / (1 - p0));
  for (let it = 0; it < iters; it++) {
    const grad = new Array(k + 1).fill(0);
    const H = Array.from({ length: k + 1 }, () => new Array(k + 1).fill(0));
    for (let j = 1; j <= k; j++) {
      grad[j] -= l2 * beta[j];
      H[j][j] += l2;
    }
    for (const g of G) {
      const row = [1, ...g.x];
      let z = 0;
      for (let j = 0; j <= k; j++) z += beta[j] * row[j];
      const p = sigmoid(z);
      const w = g.n * p * (1 - p);
      const r = g.y - g.n * p;
      for (let a = 0; a <= k; a++) {
        grad[a] += r * row[a];
        for (let b = a; b <= k; b++) H[a][b] += w * row[a] * row[b];
      }
    }
    for (let a = 0; a <= k; a++) for (let b = 0; b < a; b++) H[a][b] = H[b][a];
    const step = solve(H, grad);
    if (!step) break;
    let big = 0;
    for (let j = 0; j <= k; j++) {
      beta[j] += step[j];
      big = Math.max(big, Math.abs(step[j]));
    }
    if (big < 1e-10) break;
  }
  return beta;
}

export const predictLogit = (beta: readonly number[], x: ArrayLike<number>): number => {
  let z = beta[0];
  for (let j = 1; j < beta.length; j++) z += beta[j] * x[j - 1];
  return sigmoid(z);
};

/** A frozen v2 model for one target: the v1 score's slope first, then one 0/1 slope per ingredient in `uses` order. */
export type V2Model = { target: TargetId; uses: IngredientId[]; beta: number[]; fittedOn: string };

/** v2's chance for one stock: v1 score (log-odds scale of exploder-score.ts) and the ingredient flags it holds. */
export function v2Chance(m: V2Model, v1: number, flags: Partial<Record<IngredientId, boolean | null>>): number {
  return predictLogit(m.beta, [v1, ...m.uses.map((id) => (flags[id] === true ? 1 : 0))]);
}

/** Calibration: slope and intercept of a logistic fit of y on logit(p). */
export function calibration(ps: ArrayLike<number>, ys: ArrayLike<number>): { slope: number; intercept: number } {
  const X: number[][] = [];
  for (let i = 0; i < ps.length; i++) {
    const p = clampP(ps[i]);
    X.push([Math.log(p / (1 - p))]);
  }
  const b = fitLogit(X, ys, { l2: 0 });
  return { slope: b[1], intercept: b[0] };
}

// ------------------------------------------------------------------ small statistics

export function tStat(xs: readonly number[]): { n: number; mean: number | null; se: number | null; t: number | null } {
  const n = xs.length;
  if (!n) return { n, mean: null, se: null, t: null };
  const m = xs.reduce((a, b) => a + b, 0) / n;
  if (n < 2) return { n, mean: m, se: null, t: null };
  const v = xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1);
  const se = Math.sqrt(v / n);
  return { n, mean: m, se, t: se > 0 ? m / se : null };
}

/** Newey-West (Bartlett) t of a mean, for the forward record's weekly series. */
export function nwT(xs: readonly number[], lags = 4): { n: number; mean: number | null; t: number | null } {
  const n = xs.length;
  if (n < 3) return { n, mean: n ? xs.reduce((a, b) => a + b, 0) / n : null, t: null };
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const d = xs.map((x) => x - m);
  let s = d.reduce((a, b) => a + b * b, 0) / n;
  for (let L = 1; L <= Math.min(lags, n - 1); L++) {
    let c = 0;
    for (let i = L; i < n; i++) c += d[i] * d[i - L];
    s += 2 * (1 - L / (lags + 1)) * (c / n);
  }
  const se = Math.sqrt(Math.max(s, 0) / n);
  return { n, mean: m, t: se > 0 ? m / se : null };
}

export function normCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - p : p;
}
export const pTwo = (t: number | null) => (t == null || !Number.isFinite(t) ? null : 2 * (1 - normCdf(Math.abs(t))));

/** Benjamini-Hochberg adjusted p values (nulls stay null). */
export function bh(ps: ReadonlyArray<number | null>): Array<number | null> {
  const idx = ps.map((p, i) => [p, i] as const).filter((x): x is readonly [number, number] => x[0] != null).sort((a, b) => a[0] - b[0]);
  const out: Array<number | null> = ps.map(() => null);
  let min = 1;
  for (let r = idx.length - 1; r >= 0; r--) {
    min = Math.min(min, (idx[r][0] * idx.length) / (r + 1));
    out[idx[r][1]] = min;
  }
  return out;
}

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

// ------------------------------------------------------------------ verdicts

export type IngredientVerdict = "CONFIRMED" | "NOT REPEATED" | "NOT CARRIED" | "TOO FEW";
export type Matched = { n: number; months: number; mean: number | null; t: number | null };

export function ingredientVerdict(search: Matched, check: Matched): IngredientVerdict {
  if (search.n < LINES.carryN || search.months < LINES.carryMonths) return "TOO FEW";
  const carries = search.mean != null && search.mean > 0 && search.t != null && search.t >= LINES.carryT;
  if (!carries) return "NOT CARRIED";
  if (check.n < LINES.confirmN) return "TOO FEW";
  return check.mean != null && check.mean > 0 && check.t != null && check.t >= LINES.confirmT ? "CONFIRMED" : "NOT REPEATED";
}

export type TargetVerdict = "PASSED" | "NOT BETTER THAN V1" | "NO NEW INGREDIENT" | "TOO FEW TO TELL" | "VOID";
export type TargetJudge = {
  confirmed: number;
  months: number;
  gainV1: { mean: number | null; t: number | null };
  gainBase: { mean: number | null };
  bhP: number | null;
  halves: [number | null, number | null];
  slope: number | null;
  placeboPasses: boolean;
};

export function targetVerdict(j: TargetJudge): TargetVerdict {
  if (j.confirmed === 0) return "NO NEW INGREDIENT";
  if (j.months < LINES.minJudgeMonths) return "TOO FEW TO TELL";
  if (j.placeboPasses) return "VOID";
  const ok =
    (j.gainV1.mean ?? 0) > 0 &&
    (j.gainBase.mean ?? 0) > 0 &&
    j.bhP != null &&
    j.bhP < 0.05 &&
    (j.halves[0] ?? 0) > 0 &&
    (j.halves[1] ?? 0) > 0 &&
    j.slope != null &&
    j.slope >= LINES.slope[0] &&
    j.slope <= LINES.slope[1];
  return ok ? "PASSED" : "NOT BETTER THAN V1";
}

export type FileVerdict = "passed" | "passed in part" | "did not pass";
export function fileVerdict(vs: readonly TargetVerdict[]): FileVerdict {
  const n = vs.filter((v) => v === "PASSED").length;
  return n === vs.length ? "passed" : n > 0 ? "passed in part" : "did not pass";
}
