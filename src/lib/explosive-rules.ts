// The owner's "Explosive Moves" research program (register entries 2026-12-06-explosive-*): the event labels, the cost
// model, the liquidity tiers and the statistics every hypothesis uses. Pure: no I/O, no clock. Used by
// scripts/backtest-explosive.mjs (history), src/lib/explosive-forward.ts (forward records) and the research panel.
// Nothing here is a forecast or advice; there is no sizing.

// ------------------------------------------------------------------ event labels (the doc's, used exactly)

export const LABEL = {
  /** EXPLODE_1D: the day's return is at least mean + 3 SD of the prior 60 daily returns. */
  explodeSd: 3,
  explodeLookback: 60,
  /** EXPLODE_RUN: +50% within 5 sessions. */
  runGain: 0.5,
  runSessions: 5,
  /** SQUEEZE: an EXPLODE_1D run of 1 to 3 sessions. */
  squeezeMaxRun: 3,
  /** CRYPTO_FLUSH: daily OI change below mean - 2 SD of the trailing 365 days; events within 7 days merged. */
  flushSd: 2,
  flushLookback: 365,
  flushMerge: 7,
} as const;

export const LABEL_WORDS: Record<"EXPLODE_1D" | "EXPLODE_RUN" | "SQUEEZE" | "CRYPTO_FLUSH", string> = {
  EXPLODE_1D: "A one-day return at least 3 standard deviations above the stock's own mean of the 60 sessions before.",
  EXPLODE_RUN: "A rise of 50% or more within 5 sessions.",
  SQUEEZE: "An EXPLODE_1D run (1 to 3 days) after which FINRA's next report shows fewer shares short than the one before it.",
  CRYPTO_FLUSH: "A day whose fall in open interest is beyond 2 standard deviations of the past year's daily changes (events within 7 days merged).",
};

/** Simple daily returns; r[i] is close[i]/close[i-1]-1 (r[0] = NaN). */
export function dailyReturns(close: readonly number[]): number[] {
  const r = new Array<number>(close.length).fill(Number.NaN);
  for (let i = 1; i < close.length; i++) if (close[i - 1] > 0 && close[i] > 0) r[i] = close[i] / close[i - 1] - 1;
  return r;
}

/** Mean and sample SD of r[from..to] (inclusive), skipping non-finite values; null when fewer than `min` values. */
export function meanSd(r: readonly number[], from: number, to: number, min = 2): { mean: number; sd: number } | null {
  let n = 0;
  let s = 0;
  let s2 = 0;
  for (let i = Math.max(0, from); i <= to; i++) {
    const x = r[i];
    if (!Number.isFinite(x)) continue;
    n++;
    s += x;
    s2 += x * x;
  }
  if (n < min) return null;
  const mean = s / n;
  const v = (s2 - n * mean * mean) / (n - 1);
  return { mean, sd: v > 0 ? Math.sqrt(v) : 0 };
}

/** EXPLODE_1D flags per session (null where the 60 prior returns are not all there). */
export function explode1d(close: readonly number[]): Array<boolean | null> {
  const r = dailyReturns(close);
  const L = LABEL.explodeLookback;
  // Rolling sums over the previous L returns.
  const out = new Array<boolean | null>(close.length).fill(null);
  let n = 0;
  let s = 0;
  let s2 = 0;
  for (let i = 1; i < close.length; i++) {
    // window i-L..i-1
    if (i - 1 >= 1 && Number.isFinite(r[i - 1])) {
      n++;
      s += r[i - 1];
      s2 += r[i - 1] * r[i - 1];
    }
    const drop = i - 1 - L;
    if (drop >= 1 && Number.isFinite(r[drop])) {
      n--;
      s -= r[drop];
      s2 -= r[drop] * r[drop];
    }
    if (n < L || !Number.isFinite(r[i])) continue;
    const mean = s / n;
    const v = (s2 - n * mean * mean) / (n - 1);
    const sd = v > 0 ? Math.sqrt(v) : 0;
    out[i] = sd > 0 ? r[i] >= mean + LABEL.explodeSd * sd : false;
  }
  return out;
}

/** EXPLODE_RUN event starts: close[i] >= 1.5 x close[i-k] for some k in 1..5; later sessions within 5 merge. */
export function explodeRunStarts(close: readonly number[]): boolean[] {
  const out = new Array<boolean>(close.length).fill(false);
  let last = -Infinity;
  for (let i = 1; i < close.length; i++) {
    let hit = false;
    for (let k = 1; k <= LABEL.runSessions && i - k >= 0; k++) {
      if (close[i - k] > 0 && close[i] / close[i - k] - 1 >= LABEL.runGain) {
        hit = true;
        break;
      }
    }
    if (!hit) continue;
    if (i - last > LABEL.runSessions) out[i] = true;
    last = i;
  }
  return out;
}

/** Starts of EXPLODE_1D runs (first day of 1..3 consecutive flags) and the run's last index. */
export function explodeRuns(flags: ReadonlyArray<boolean | null>): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  for (let i = 0; i < flags.length; i++) {
    if (flags[i] !== true || flags[i - 1] === true) continue;
    let j = i;
    while (j + 1 < flags.length && flags[j + 1] === true) j++;
    if (j - i + 1 <= LABEL.squeezeMaxRun) out.push({ start: i, end: j });
  }
  return out;
}

/**
 * CRYPTO_FLUSH event starts from daily open interest (one value a day, oldest first). A day needs the 365 earlier
 * daily changes; an event within 7 days after the previous event's day is merged into it.
 */
export function cryptoFlushStarts(oi: ReadonlyArray<number | null>): Array<boolean | null> {
  const ch = oi.map((x, i) => (i > 0 && x != null && oi[i - 1] != null && (oi[i - 1] as number) > 0 && x > 0 ? x / (oi[i - 1] as number) - 1 : Number.NaN));
  const out = new Array<boolean | null>(oi.length).fill(null);
  let last = -Infinity;
  for (let i = LABEL.flushLookback + 1; i < oi.length; i++) {
    if (!Number.isFinite(ch[i])) continue;
    const ms = meanSd(ch, i - LABEL.flushLookback, i - 1, Math.floor(LABEL.flushLookback * 0.9));
    if (!ms) continue;
    const hit = ch[i] < ms.mean - LABEL.flushSd * ms.sd;
    if (hit && i - last > LABEL.flushMerge) {
      out[i] = true;
      last = i;
    } else {
      if (hit) last = i;
      out[i] = false;
    }
  }
  return out;
}

// ------------------------------------------------------------------ liquidity tiers and costs

export type Tier = 1 | 2 | 3;
/** Half spread by tier, one way (assumed: there is no free history of quoted spreads). */
export const HALF_SPREAD: Record<Tier, number> = { 1: 0.0002, 2: 0.001, 3: 0.003 };
export const ORDER_DOLLARS = 10_000;
export const TIER_WORDS: Record<Tier, string> = { 1: "$50M+ a day", 2: "$5M-$50M a day", 3: "$1M-$5M a day" };

/** Tier from the 20-session mean dollar volume; null under $1 million (not eligible). */
export function tierOf(dollarVolume: number): Tier | null {
  if (!(dollarVolume >= 1e6)) return null;
  return dollarVolume >= 50e6 ? 1 : dollarVolume >= 5e6 ? 2 : 3;
}

/** One-way cost: half spread + 0.5 x sigma x sqrt(order / dollar volume). */
export function oneWayCost(tier: Tier, sigma: number, dollarVolume: number, order = ORDER_DOLLARS): number {
  const impact = dollarVolume > 0 && Number.isFinite(sigma) ? 0.5 * sigma * Math.sqrt(order / dollarVolume) : 0;
  return HALF_SPREAD[tier] + impact;
}

export const roundTrip = (tier: Tier, sigma: number, dollarVolume: number, order = ORDER_DOLLARS) => 2 * oneWayCost(tier, sigma, dollarVolume, order);

/** A crypto perpetual round trip: taker fee 0.05% a side. */
export const CRYPTO_ROUND_TRIP = 0.001;

// ------------------------------------------------------------------ statistics

export function mean(xs: readonly number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function sampleSd(xs: readonly number[]): number | null {
  if (xs.length < 2) return null;
  const m = mean(xs) as number;
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

/** t of a mean over independent units (e.g. months): mean / (sd / sqrt(n)). */
export function tOfMean(xs: readonly number[]): { n: number; mean: number | null; se: number | null; t: number | null } {
  const m = mean(xs);
  const s = sampleSd(xs);
  if (m == null || s == null || s === 0) return { n: xs.length, mean: m, se: null, t: null };
  const se = s / Math.sqrt(xs.length);
  return { n: xs.length, mean: m, se, t: m / se };
}

/** Standard normal CDF (Abramowitz-Stegun 7.1.26 via erf). */
export function normCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

export const pTwoSided = (t: number | null): number | null => (t == null || !Number.isFinite(t) ? null : 2 * (1 - normCdf(Math.abs(t))));

function logFact(n: number): number {
  let s = 0;
  for (let i = 2; i <= n; i++) s += Math.log(i);
  return s;
}

/**
 * One-sided Fisher exact p that the rate among firings (a hits of n) is ABOVE the rate among the rest (b hits of m).
 * Exact hypergeometric tail; for large tables a normal approximation of the same comparison.
 */
export function fisherGreater(a: number, n: number, b: number, m: number): number | null {
  if (n <= 0 || m <= 0) return null;
  const K = a + b;
  const N = n + m;
  if (N > 20000) {
    const p = K / N;
    const se = Math.sqrt(p * (1 - p) * (1 / n + 1 / m));
    if (!(se > 0)) return null;
    return 1 - normCdf((a / n - b / m) / se);
  }
  const lc = (x: number, y: number) => logFact(x) - logFact(y) - logFact(x - y);
  const denom = lc(N, n);
  let p = 0;
  for (let x = a; x <= Math.min(n, K); x++) {
    if (K - x > m) continue;
    p += Math.exp(lc(K, x) + lc(N - K, n - x) - denom);
  }
  return Math.min(1, p);
}

/** Benjamini-Hochberg adjusted p values (same order as given; null stays null and is not counted). */
export function bhAdjust(ps: ReadonlyArray<number | null>): Array<number | null> {
  const idx = ps.map((p, i) => [p, i] as const).filter((x): x is readonly [number, number] => x[0] != null).sort((a, b) => a[0] - b[0]);
  const m = idx.length;
  const out = new Array<number | null>(ps.length).fill(null);
  let running = 1;
  for (let k = m - 1; k >= 0; k--) {
    const [p, i] = idx[k];
    running = Math.min(running, (p * m) / (k + 1));
    out[i] = Math.min(1, running);
  }
  return out;
}

/** Holm adjusted p values (same order; null stays null). */
export function holmAdjust(ps: ReadonlyArray<number | null>): Array<number | null> {
  const idx = ps.map((p, i) => [p, i] as const).filter((x): x is readonly [number, number] => x[0] != null).sort((a, b) => a[0] - b[0]);
  const m = idx.length;
  const out = new Array<number | null>(ps.length).fill(null);
  let running = 0;
  idx.forEach(([p, i], k) => {
    running = Math.max(running, Math.min(1, (m - k) * p));
    out[i] = running;
  });
  return out;
}

/** Largest peak-to-trough fall of the running sum of a series (0 when it never falls). */
export function worstDrawdown(xs: readonly number[]): number {
  let cum = 0;
  let peak = 0;
  let worst = 0;
  for (const x of xs) {
    cum += x;
    peak = Math.max(peak, cum);
    worst = Math.min(worst, cum - peak);
  }
  return worst;
}

/** Benjamini-Hochberg threshold and the anecdotal line. */
export const Q = 0.05;
export const ANECDOTAL_N = 30;

export type Verdict = "holds" | "fails" | "inconclusive";

/**
 * The registered verdict: holds = n >= 30, effect in the predicted direction, adjusted p below 0.05, same sign in both
 * halves; fails = n >= 30 and not holds; inconclusive = n < 30 or nothing read.
 */
export function verdictOf(v: { n: number; effect: number | null; direction: 1 | -1; adjustedP: number | null; early: number | null; late: number | null }): Verdict {
  if (!(v.n >= ANECDOTAL_N) || v.effect == null) return "inconclusive";
  const right = (x: number | null) => x != null && Math.sign(x) === v.direction;
  return right(v.effect) && v.adjustedP != null && v.adjustedP < Q && right(v.early) && right(v.late) ? "holds" : "fails";
}

/** Precision, base, lift and recall from counts. */
export function rates(c: { flagged: number; flaggedHits: number; all: number; allHits: number }): { precision: number | null; base: number | null; lift: number | null; recall: number | null } {
  const precision = c.flagged ? c.flaggedHits / c.flagged : null;
  const base = c.all ? c.allHits / c.all : null;
  return { precision, base, lift: precision != null && base ? precision / base : null, recall: c.allHits ? c.flaggedHits / c.allHits : null };
}

// ------------------------------------------------------------------ Black-Scholes delta (H4)

/** Call delta under Black-Scholes with no dividends; null for unusable inputs. */
export function callDelta(spot: number, strike: number, years: number, vol: number, rate = 0.04): number | null {
  if (!(spot > 0 && strike > 0 && years > 0 && vol > 0)) return null;
  const d1 = (Math.log(spot / strike) + (rate + (vol * vol) / 2) * years) / (vol * Math.sqrt(years));
  return normCdf(d1);
}
