// explosive-v3: the owner's research items explosive2 left (briefs/explosive3-brief.md), for stocks, coins and futures.
// Register entries 2026-12-07-explosive-v3-history (stocks, R1-R12 on top of the frozen v1 score),
// 2026-12-07-explosive-downside-history (D1-D6: can a filter tell a coming rise from a coming fall?),
// 2026-12-07-explosive-assets-history (coins and futures, A1-A10). Pure arithmetic: no network, no database, no clock.
// scripts/backtest-explosive-v3.mjs feeds it cached bars; the breakout collector feeds it each coin's and future's
// daily chart after the close (assetReading), and the page ranks those within their class (assetFlags).
//
// Every reading uses bars t and earlier. Nothing here is advice.

export const V3_ID = "2026-12-07-explosive-v3-history";
export const DOWNSIDE_ID = "2026-12-07-explosive-downside-history";
export const ASSETS_ID = "2026-12-07-explosive-assets-history";
export const PEAD_ID = "2026-12-07-pead-history";

/** The registered lines. A test checks the register text names them. */
export const LINES3 = Object.freeze({
  rsLong: 63,
  rsShort: 20,
  roc: 10,
  topFifth: 0.2,
  topTenth: 0.1,
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
  macdLookback: 3,
  rvolFast: 5,
  rvolSlow: [20, 50, 100] as const,
  rvolMin: 1.5,
  dollarRise: 1.25,
  obvSpan: 120,
  obvHigh: 50,
  obvPriceBelow: 0.95,
  cmfWindow: 20,
  cmfMin: 0.1,
  cmfFlat: 0.05,
  mfiWindow: 14,
  mfiMin: 60,
  mfiFlat: 0.03,
  kcEma: 20,
  kcAtr: 20,
  kcMult: 1.5,
  bbMult: 2,
  atrPctHistory: 250,
  atrPctMax: 0.2,
  lowBlock: 10,
  resFrom: 60,
  resTo: 21,
  resNear: 0.98,
  resTests: 2,
  momSkip: 21,
  momLong: 252,
  zHistory: 250,
  zMin: 3,
  zSources: 2,
  // Downside candidates.
  sma200: 200,
  nearHigh60: 0.85,
  ranRise: 0.25,
  ranLookback: 10,
  // Regime.
  vixStress: 25,
  spyDrawdown: 0.1,
  breadthMin: 0.5,
});

export type RId = "R1" | "R2" | "R3" | "R4" | "R5" | "R6" | "R7" | "R8" | "R9" | "R10" | "R11" | "R12";
export const R_IDS: readonly RId[] = ["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8", "R9", "R10", "R11", "R12"];
/** Plain names first (the owner: "as easy to understand as possible"); the technical name in `tech`. */
export const R_WORDS: Record<RId, { name: string; tech: string; line: string }> = {
  R1: { name: "Beating the market", tech: "Relative strength vs SPY", line: "3-month gain minus SPY's, in the day's top fifth" },
  R2: { name: "Beating its sector", tech: "Relative strength vs sector fund", line: "3-month gain minus its sector fund's, in the day's top fifth" },
  R3: { name: "Pulling ahead faster", tech: "Relative-strength acceleration", line: "Its 1-month lead over SPY grew the most in a month (top fifth) and is positive" },
  R4: { name: "Speeding up", tech: "Momentum acceleration (ROC, MACD)", line: "2-week gain positive and growing fastest (top fifth), MACD histogram positive and rising" },
  R5: { name: "Trading picking up", tech: "Relative volume vs 20/50/100 days + dollar volume", line: "5-day volume 1.5x each of its 20, 50 and 100-day usual, dollar volume up 25% on the month" },
  R6: { name: "Buying ahead of price", tech: "OBV divergence", line: "On-balance volume at a 50-day high while the price is still 5% or more below its own" },
  R7: { name: "Money flowing in, price flat", tech: "Chaikin money flow", line: "Chaikin money flow (20 days) 0.10 or more while the price moved under 5% in a month" },
  R8: { name: "Buying pressure, price flat", tech: "Money-flow index", line: "Money-flow index (14 days) 60 or more while the price moved under 3% in 2 weeks" },
  R9: { name: "Coiled tight", tech: "Keltner squeeze + low ATR", line: "Bollinger band inside the Keltner channel and daily range in its bottom fifth of the year" },
  R10: { name: "Higher lows under a ceiling", tech: "Higher lows + resistance tests", line: "Three rising 10-day lows and 2+ tests of a 2-3 month ceiling it has not broken" },
  R11: { name: "Year's big winner", tech: "12-1 momentum", line: "Gain over 12 months leaving out the last one, in the day's top tenth" },
  R12: { name: "Several things abnormal at once", tech: "Anomaly flag (per-source z-scores)", line: "2 or more of volume, move size, day range and gap at 3+ standard deviations from its own year" },
};

export type DId = "D1" | "D2" | "D3" | "D4" | "D5" | "D6";
export const D_IDS: readonly DId[] = ["D1", "D2", "D3", "D4", "D5", "D6"];
export const D_WORDS: Record<DId, { name: string; line: string }> = {
  D1: { name: "Above its 200-day average", line: "Close above the mean of its last 200 closes" },
  D2: { name: "Beating SPY over 3 months", line: "3-month gain above SPY's" },
  D3: { name: "Not in a slide", line: "Within 15% of its highest close of the last 60 sessions" },
  D4: { name: "Has not already run", line: "Less than 25% above its lowest close of the last 10 sessions" },
  D5: { name: "Calm market", line: "Market regime trending or ranging (not stressed or recovering)" },
  D6: { name: "Up over the month", line: "1-month gain above 0" },
};

export type AId = "A1" | "A2" | "A3" | "A4" | "A5" | "A6" | "A7" | "A8" | "A9" | "A10";
export const A_IDS: readonly AId[] = ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8", "A9", "A10"];
export const A_WORDS: Record<AId, { name: string; tech: string; line: string; coinsOnly?: boolean }> = {
  A1: { name: "Leading its class", tech: "Relative strength in class", line: "3-month gain in the top fifth of its class (coins, commodities, indexes, rates, currencies)" },
  A2: { name: "Pulling ahead faster", tech: "Relative-strength acceleration", line: "Its 1-month lead over its class's middle grew over the month and is positive" },
  A3: { name: "Speeding up", tech: "Momentum acceleration (ROC, MACD)", line: "2-week gain positive and above its value 2 weeks ago; MACD histogram positive and rising" },
  A4: { name: "Trading picking up", tech: "Relative volume vs 20/50/100 days", line: "As R5 (coins only: futures volume breaks at contract rolls)", coinsOnly: true },
  A5: { name: "Buying ahead of price", tech: "OBV divergence", line: "As R6 (coins only)", coinsOnly: true },
  A6: { name: "Money flowing in, price flat", tech: "Chaikin money flow", line: "As R7 (coins only)", coinsOnly: true },
  A7: { name: "Coiled tight", tech: "Keltner squeeze + low ATR", line: "As R9" },
  A8: { name: "Higher lows under a ceiling", tech: "Higher lows + resistance tests", line: "As R10" },
  A9: { name: "Year's big winner", tech: "12-1 momentum", line: "Gain over 12 months leaving out the last one, top fifth of its class" },
  A10: { name: "Several things abnormal at once", tech: "Anomaly flag", line: "2 or more of move size, day range, gap (and volume for coins) at 3+ standard deviations from its own year" },
};

export type Bars = {
  c: ArrayLike<number>;
  h: ArrayLike<number> | null;
  l: ArrayLike<number> | null;
  o: ArrayLike<number> | null;
  v: ArrayLike<number> | null;
};

const fin = (x: number) => Number.isFinite(x);

/** close i / close i-n - 1; NaN when not computable. */
export function ret(c: ArrayLike<number>, i: number, n: number): number {
  if (i - n < 0 || i >= c.length) return NaN;
  const a = c[i - n];
  const b = c[i];
  return a > 0 && fin(b) ? b / a - 1 : NaN;
}

/** Exponential average of the series, seeded with its first value; alpha 2/(n+1). */
export function ema(xs: ArrayLike<number>, n: number): Float64Array {
  const out = new Float64Array(xs.length).fill(NaN);
  const a = 2 / (n + 1);
  let e = NaN;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    if (!fin(x)) {
      out[i] = e;
      continue;
    }
    e = fin(e) ? e + a * (x - e) : x;
    out[i] = e;
  }
  return out;
}

/** MACD histogram: (EMA12 - EMA26) minus its own EMA9. */
export function macdHist(c: ArrayLike<number>): Float64Array {
  const f = ema(c, LINES3.macdFast);
  const s = ema(c, LINES3.macdSlow);
  const line = new Float64Array(c.length);
  for (let i = 0; i < c.length; i++) line[i] = f[i] - s[i];
  const sig = ema(line, LINES3.macdSignal);
  const out = new Float64Array(c.length);
  for (let i = 0; i < c.length; i++) out[i] = line[i] - sig[i];
  return out;
}

/** Simple mean of true range over the `n` bars ending at each i (NaN before). */
export function atrSeries(b: Bars, n = LINES3.kcAtr): Float64Array {
  const { c, h, l } = b;
  const out = new Float64Array(c.length).fill(NaN);
  if (!h || !l) return out;
  const tr = new Float64Array(c.length).fill(NaN);
  for (let i = 1; i < c.length; i++) {
    const hi = h[i];
    const lo = l[i];
    const pc = c[i - 1];
    if (!fin(hi) || !fin(lo) || !fin(pc)) continue;
    tr[i] = Math.max(hi - lo, Math.abs(hi - pc), Math.abs(lo - pc));
  }
  for (let i = n; i < c.length; i++) {
    let s = 0;
    let ok = true;
    for (let k = i - n + 1; k <= i; k++) {
      if (!fin(tr[k])) {
        ok = false;
        break;
      }
      s += tr[k];
    }
    if (ok) out[i] = s / n;
  }
  return out;
}

const meanOf = (xs: ArrayLike<number>, from: number, to: number): number => {
  let s = 0;
  for (let k = from; k <= to; k++) s += xs[k];
  return s / (to - from + 1);
};

/** Precomputed series for one market, so a row reads in O(window). */
export type Prepared = { b: Bars; macd: Float64Array; ema20: Float64Array; atr: Float64Array };
export function prepare(b: Bars): Prepared {
  return { b, macd: macdHist(b.c), ema20: ema(b.c, LINES3.kcEma), atr: atrSeries(b) };
}

/** R4/A3's momentum part: r(10) > 0 and MACD histogram > 0 and above its value 3 bars before. */
export function macdRising(p: Prepared, i: number): boolean | null {
  if (i - LINES3.macdLookback < LINES3.macdSlow) return null;
  const x = p.macd[i];
  const y = p.macd[i - LINES3.macdLookback];
  if (!fin(x) || !fin(y)) return null;
  return x > 0 && x > y;
}

/** R5: 5-bar mean volume at least 1.5x each slower mean (before the 5), and 20-bar dollar volume up 25% on the 20 before. */
export function rvolAt(b: Bars, i: number): boolean | null {
  const { c, v } = b;
  if (!v) return null;
  const longest = LINES3.rvolSlow[LINES3.rvolSlow.length - 1];
  if (i - LINES3.rvolFast - longest + 1 < 0 || i - 39 < 0) return null;
  const fast = meanOf(v, i - LINES3.rvolFast + 1, i);
  for (const n of LINES3.rvolSlow) {
    const slow = meanOf(v, i - LINES3.rvolFast - n + 1, i - LINES3.rvolFast);
    if (!(slow > 0)) return null;
    if (!(fast >= LINES3.rvolMin * slow)) return false;
  }
  let a = 0;
  let p = 0;
  for (let k = i - 19; k <= i; k++) a += c[k] * v[k];
  for (let k = i - 39; k <= i - 20; k++) p += c[k] * v[k];
  if (!(p > 0)) return null;
  return a >= LINES3.dollarRise * p;
}

/** R6: OBV (from i-119) at its highest of the last 50 bars while the close is under 95% of its own 50-bar high. */
export function obvDivergenceAt(b: Bars, i: number): boolean | null {
  const { c, v } = b;
  if (!v || i - LINES3.obvSpan + 1 < 1) return null;
  let obv = 0;
  let best = -Infinity;
  let hi = -Infinity;
  for (let k = i - LINES3.obvSpan + 2; k <= i; k++) {
    const d = c[k] - c[k - 1];
    obv += d > 0 ? v[k] : d < 0 ? -v[k] : 0;
    if (k >= i - LINES3.obvHigh + 1) {
      if (k < i) best = Math.max(best, obv);
      hi = Math.max(hi, c[k]);
    }
  }
  return obv >= best && c[i] < LINES3.obvPriceBelow * hi;
}

/** OBV's place in its last 50 values, 0 (low) to 1 (high); a boosted-tree feature. */
export function obvPlace(b: Bars, i: number): number {
  const { c, v } = b;
  if (!v || i - LINES3.obvSpan + 1 < 1) return NaN;
  let obv = 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = i - LINES3.obvSpan + 2; k <= i; k++) {
    const d = c[k] - c[k - 1];
    obv += d > 0 ? v[k] : d < 0 ? -v[k] : 0;
    if (k >= i - LINES3.obvHigh + 1) {
      lo = Math.min(lo, obv);
      hi = Math.max(hi, obv);
    }
  }
  return hi > lo ? (obv - lo) / (hi - lo) : 0.5;
}

/** Chaikin money flow over n bars ending at i. */
export function cmfAt(b: Bars, i: number, n = LINES3.cmfWindow): number {
  const { c, h, l, v } = b;
  if (!h || !l || !v || i - n + 1 < 0) return NaN;
  let mf = 0;
  let vol = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const range = h[k] - l[k];
    const m = range > 0 ? (c[k] - l[k] - (h[k] - c[k])) / range : 0;
    mf += m * v[k];
    vol += v[k];
  }
  return vol > 0 ? mf / vol : NaN;
}

/** Money-flow index over n bars ending at i (typical price (H+L+C)/3); 100 when no bar flowed down. */
export function mfiAt(b: Bars, i: number, n = LINES3.mfiWindow): number {
  const { c, h, l, v } = b;
  if (!h || !l || !v || i - n < 0) return NaN;
  const tp = (k: number) => (h[k] + l[k] + c[k]) / 3;
  let pos = 0;
  let neg = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const a = tp(k);
    const p = tp(k - 1);
    if (a > p) pos += a * v[k];
    else if (a < p) neg += a * v[k];
  }
  if (!(pos + neg > 0)) return NaN;
  return neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
}

/** Bollinger width over Keltner width at i (below 1: the band sits inside the channel). */
export function squeezeRatio(p: Prepared, i: number): number {
  const c = p.b.c;
  if (i - LINES3.kcEma + 1 < 0 || !fin(p.atr[i]) || !(p.atr[i] > 0)) return NaN;
  const m = meanOf(c, i - 19, i);
  let s = 0;
  for (let k = i - 19; k <= i; k++) s += (c[k] - m) ** 2;
  const sd = Math.sqrt(s / 20);
  return (LINES3.bbMult * sd) / (LINES3.kcMult * p.atr[i]);
}

/** ATR/close at i as a share of its own last 250 values at or below it (0 lowest, 1 highest). */
export function atrPercentile(p: Prepared, i: number): number {
  const c = p.b.c;
  const n = LINES3.atrPctHistory;
  if (i - n + 1 < 0) return NaN;
  const x = p.atr[i] / c[i];
  if (!fin(x)) return NaN;
  let below = 0;
  let cnt = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const y = p.atr[k] / c[k];
    if (!fin(y)) continue;
    cnt++;
    if (y <= x) below++;
  }
  return cnt >= n ? below / cnt : NaN;
}

/** R9: band inside the channel (both sides) and ATR/close in its bottom fifth of the year. */
export function keltnerSqueezeAt(p: Prepared, i: number): boolean | null {
  const c = p.b.c;
  const pct = atrPercentile(p, i);
  if (!fin(pct) || !fin(p.ema20[i])) return null;
  const m = meanOf(c, i - 19, i);
  let s = 0;
  for (let k = i - 19; k <= i; k++) s += (c[k] - m) ** 2;
  const sd = Math.sqrt(s / 20);
  const up = m + LINES3.bbMult * sd;
  const dn = m - LINES3.bbMult * sd;
  const ku = p.ema20[i] + LINES3.kcMult * p.atr[i];
  const kd = p.ema20[i] - LINES3.kcMult * p.atr[i];
  return up < ku && dn > kd && pct <= LINES3.atrPctMax;
}

/** R10's parts: how many of the two block-to-block steps are higher lows (0-2), and how many tests of the ceiling. */
export function lowsAndTests(b: Bars, i: number): { higher: number; tests: number; below: boolean } | null {
  const { c, h, l } = b;
  if (!h || !l || i - LINES3.resFrom < 0 || i - 3 * LINES3.lowBlock + 1 < 0) return null;
  const lowOf = (from: number, to: number) => {
    let m = Infinity;
    for (let k = from; k <= to; k++) m = Math.min(m, l[k]);
    return m;
  };
  const a = lowOf(i - 9, i);
  const bb = lowOf(i - 19, i - 10);
  const cc = lowOf(i - 29, i - 20);
  let R = -Infinity;
  for (let k = i - LINES3.resFrom; k <= i - LINES3.resTo; k++) R = Math.max(R, h[k]);
  let tests = 0;
  for (let k = i - 19; k <= i; k++) if (h[k] >= LINES3.resNear * R) tests++;
  return { higher: (a > bb ? 1 : 0) + (bb > cc ? 1 : 0), tests, below: c[i] <= R };
}

export function higherLowsAt(b: Bars, i: number): boolean | null {
  const x = lowsAndTests(b, i);
  if (!x) return null;
  return x.higher === 2 && x.tests >= LINES3.resTests && x.below;
}

/** 12-1 momentum: close t-21 / close t-252 - 1. */
export function mom12_1(c: ArrayLike<number>, i: number): number {
  if (i - LINES3.momLong < 0) return NaN;
  const a = c[i - LINES3.momLong];
  const b = c[i - LINES3.momSkip];
  return a > 0 ? b / a - 1 : NaN;
}

/** R12/A10: how many sources sit at z of 3 or more against their own previous 250 bars, and of how many. */
export function anomalyAt(b: Bars, i: number, withVolume = true): { count: number; of: number } | null {
  const { c, h, l, o, v } = b;
  const n = LINES3.zHistory;
  if (i - n - 1 < 0) return null;
  const sources: Array<(k: number) => number> = [(k) => Math.abs(c[k] / c[k - 1] - 1)];
  if (h && l) sources.push((k) => (h[k] - l[k]) / c[k]);
  if (o) sources.push((k) => Math.abs(o[k] / c[k - 1] - 1));
  if (v && withVolume) sources.push((k) => (v[k] > 0 ? Math.log(v[k]) : NaN));
  let count = 0;
  let of = 0;
  for (const f of sources) {
    let s = 0;
    let s2 = 0;
    let m = 0;
    for (let k = i - n; k <= i - 1; k++) {
      const x = f(k);
      if (!fin(x)) continue;
      s += x;
      s2 += x * x;
      m++;
    }
    const x = f(i);
    if (m < n * 0.9 || !fin(x)) continue;
    const mean = s / m;
    const sd = Math.sqrt(Math.max(0, s2 / m - mean * mean));
    of++;
    if (sd > 0 && (x - mean) / sd >= LINES3.zMin) count++;
  }
  return of ? { count, of } : null;
}

export function anomalyFlag(a: { count: number; of: number } | null): boolean | null {
  return a == null ? null : a.count >= LINES3.zSources;
}

/** True for the values in the top `share` of the finite ones (ties at the cut kept); null where the value is not finite. */
export function topShare(values: ReadonlyArray<number>, share: number, minCount = 1): Array<boolean | null> {
  const f = values.filter(fin).sort((a, b) => b - a);
  if (f.length < minCount) return values.map(() => null);
  const k = Math.max(1, Math.floor(f.length * share));
  const cut = f[k - 1];
  return values.map((x) => (fin(x) ? x >= cut : null));
}

export function median(xs: ReadonlyArray<number>): number {
  const f = xs.filter(fin).sort((a, b) => a - b);
  if (!f.length) return NaN;
  const m = f.length >> 1;
  return f.length % 2 ? f[m] : (f[m - 1] + f[m]) / 2;
}

// ------------------------------------------------------------------ downside candidates (stocks)

export function aboveSma200(c: ArrayLike<number>, i: number): boolean | null {
  if (i - LINES3.sma200 + 1 < 0) return null;
  return c[i] > meanOf(c, i - LINES3.sma200 + 1, i);
}
export function nearHigh60(c: ArrayLike<number>, i: number): boolean | null {
  if (i - 59 < 0) return null;
  let hi = -Infinity;
  for (let k = i - 59; k <= i; k++) hi = Math.max(hi, c[k]);
  return c[i] >= LINES3.nearHigh60 * hi;
}
export function notRan(c: ArrayLike<number>, i: number): boolean | null {
  if (i - LINES3.ranLookback < 0) return null;
  let lo = Infinity;
  for (let k = i - LINES3.ranLookback; k <= i; k++) lo = Math.min(lo, c[k]);
  return c[i] < (1 + LINES3.ranRise) * lo;
}

// ------------------------------------------------------------------ market regime

export type Regime = "trending" | "ranging" | "stressed" | "recovering";
export const REGIME_WORDS: Record<Regime, string> = {
  trending: "Trending (SPY above its 200-day average, most stocks above their 50-day)",
  ranging: "Ranging (no clear trend, no stress)",
  stressed: "Stressed (VIX 25+ or SPY 10%+ off its high)",
  recovering: "Recovering (rising off a weak patch)",
};

/** The registered rule. `spy` closes up to t (at least 252), `vix` VIX close at t, `breadth` share of stocks above their 50-day mean. */
export function regimeAt(spy: ArrayLike<number>, i: number, vix: number, breadth: number): Regime | null {
  if (i - 251 < 0 || !fin(spy[i])) return null;
  let hi = -Infinity;
  for (let k = i - 251; k <= i; k++) if (fin(spy[k])) hi = Math.max(hi, spy[k]);
  if ((fin(vix) && vix >= LINES3.vixStress) || spy[i] <= (1 - LINES3.spyDrawdown) * hi) return "stressed";
  const m200 = meanOf(spy, i - 199, i);
  const m50 = meanOf(spy, i - 49, i);
  if (!fin(m200) || !fin(m50) || !fin(breadth)) return null;
  if (spy[i] > m200 && m50 > m200 && breadth >= LINES3.breadthMin) return "trending";
  const r20 = ret(spy, i, 20);
  if (r20 > 0 && (spy[i] <= m200 || breadth < LINES3.breadthMin)) return "recovering";
  return "ranging";
}

// ------------------------------------------------------------------ coins and futures

export type AssetGroup = "coin" | "commodity" | "currency" | "index" | "rates";
const INDEX = new Set(["ES=F", "NQ=F", "YM=F", "RTY=F"]);
const RATES = new Set(["ZB=F", "ZN=F", "ZF=F", "ZT=F", "UB=F", "ZQ=F", "SR3=F"]);
const CURRENCY = new Set(["6A=F", "6B=F", "6C=F", "6E=F", "6J=F", "6M=F", "6N=F", "6S=F"]);
/** Crypto futures are left out: the coins themselves are listed. */
export const LEFT_OUT = new Set(["BTC=F", "ETH=F"]);
export function assetGroup(id: string, kind: "crypto" | "futures"): AssetGroup | null {
  if (kind === "crypto") return "coin";
  if (LEFT_OUT.has(id)) return null;
  if (INDEX.has(id)) return "index";
  if (RATES.has(id)) return "rates";
  if (CURRENCY.has(id)) return "currency";
  return "commodity";
}

/** The 10-bar move each class is judged on (registered); currencies and rates scale with their own volatility. */
export const CLASS_MOVE: Record<AssetGroup, { h1: number | null; h10: number | null; h90: number | null }> = {
  coin: { h1: 0.1, h10: 0.25, h90: 0.5 },
  commodity: { h1: 0.03, h10: 0.07, h90: 0.15 },
  index: { h1: 0.02, h10: 0.05, h90: 0.1 },
  currency: { h1: null, h10: null, h90: null },
  rates: { h1: null, h10: null, h90: null },
};

/** Daily log-return sd over i-249..i (for the volatility-scaled classes). */
export function dailySd(c: ArrayLike<number>, i: number): number {
  if (i - 250 < 0) return NaN;
  let s = 0;
  let s2 = 0;
  for (let k = i - 249; k <= i; k++) {
    const r = Math.log(c[k] / c[k - 1]);
    s += r;
    s2 += r * r;
  }
  const m = s / 250;
  return Math.sqrt(Math.max(0, s2 / 250 - m * m));
}

export function moveFor(g: AssetGroup, h: 1 | 10 | 90, c: ArrayLike<number>, i: number): number {
  const fixed = CLASS_MOVE[g][h === 1 ? "h1" : h === 10 ? "h10" : "h90"];
  if (fixed != null) return fixed;
  const sd = dailySd(c, i);
  return fin(sd) && sd > 0 ? 2 * sd * Math.sqrt(h) : NaN;
}

/** What one market's own bars say at its last bar (or at i): the raw values the class ranking and the flags need. */
export type AssetReading = {
  r63: number | null;
  r20: number | null;
  r20Prev: number | null;
  r10: number | null;
  r10Prev: number | null;
  macdUp: boolean | null;
  rvol: boolean | null;
  obvDiv: boolean | null;
  cmfFlat: boolean | null;
  squeeze: boolean | null;
  higherLows: boolean | null;
  mom12: number | null;
  anomaly: { count: number; of: number } | null;
  /** Annualised-free daily sd (for the volatility-scaled moves on the page). */
  sd: number | null;
};

const nn = (x: number) => (fin(x) ? x : null);

export function assetReading(p: Prepared, i: number, withVolume: boolean): AssetReading {
  const c = p.b.c;
  const r20 = ret(c, i, LINES3.rsShort);
  const cmf = cmfAt(p.b, i);
  return {
    r63: nn(ret(c, i, LINES3.rsLong)),
    r20: nn(r20),
    r20Prev: nn(ret(c, i - LINES3.rsShort, LINES3.rsShort)),
    r10: nn(ret(c, i, LINES3.roc)),
    r10Prev: nn(ret(c, i - LINES3.roc, LINES3.roc)),
    macdUp: macdRising(p, i),
    rvol: withVolume ? rvolAt(p.b, i) : null,
    obvDiv: withVolume ? obvDivergenceAt(p.b, i) : null,
    cmfFlat: withVolume && fin(cmf) && fin(r20) ? cmf >= LINES3.cmfMin && Math.abs(r20) < LINES3.cmfFlat : null,
    squeeze: keltnerSqueezeAt(p, i),
    higherLows: higherLowsAt(p.b, i),
    mom12: nn(mom12_1(c, i)),
    anomaly: anomalyAt(p.b, i, withVolume),
    sd: nn(dailySd(c, i)),
  };
}

export type AssetFlags = Record<AId, boolean | null>;

/**
 * A1-A10 for the markets of one class on one day, from their readings (the class ranking needs them together).
 * A class with fewer than 5 markets carrying a value leaves the ranked ingredients (A1, A2, A9) null.
 */
export function assetFlags(rows: ReadonlyArray<AssetReading>): AssetFlags[] {
  const val = (x: number | null) => (x == null ? NaN : x);
  const a1 = topShare(rows.map((r) => val(r.r63)), LINES3.topFifth, 5);
  const a9 = topShare(rows.map((r) => val(r.mom12)), LINES3.topFifth, 5);
  const now = rows.map((r) => val(r.r20));
  const prev = rows.map((r) => val(r.r20Prev));
  const enough = now.filter(fin).length >= 5 && prev.filter(fin).length >= 5;
  const mNow = median(now);
  const mPrev = median(prev);
  return rows.map((r, k) => {
    const leadNow = val(r.r20) - mNow;
    const leadPrev = val(r.r20Prev) - mPrev;
    const a2 = !enough || !fin(leadNow) || !fin(leadPrev) ? null : leadNow > 0 && leadNow - leadPrev > 0;
    const a3 = r.r10 == null || r.r10Prev == null || r.macdUp == null ? null : r.r10 > 0 && r.r10 > r.r10Prev && r.macdUp;
    return { A1: a1[k], A2: a2, A3: a3, A4: r.rvol, A5: r.obvDiv, A6: r.cmfFlat, A7: r.squeeze, A8: r.higherLows, A9: a9[k], A10: anomalyFlag(r.anomaly) };
  });
}

// ------------------------------------------------------------------ labels

/** Some close in i+1..i+h at least `move` above (move > 0) or below (move < 0) close i; null when the bars do not reach. */
export function reachedBy(c: ArrayLike<number>, i: number, h: number, move: number): boolean | null {
  if (!fin(move) || i < 0 || i + h > c.length - 1 || !(c[i] > 0)) return null;
  for (let k = i + 1; k <= i + h; k++) {
    const r = c[k] / c[i] - 1;
    if (move >= 0 ? r >= move : r <= move) return true;
  }
  return false;
}

// ------------------------------------------------------------------ the live readings (breakout collector -> page)

/** kv key the breakout collector writes after each session's coin and futures reads. */
export const ASSET_READINGS_KEY = "explosive-asset-readings";

type BarsLike = { close: ArrayLike<number>; high: ArrayLike<number>; low: ArrayLike<number>; open: ArrayLike<number>; coinVolume?: ArrayLike<number> | null };

/** One coin's or future's readings at its last bar (null with fewer than 272 bars). Futures carry no volume. */
export function readingFromBars(b: BarsLike, kind: "crypto" | "futures"): AssetReading | null {
  const n = b.close.length;
  if (n < 272) return null;
  const v = kind === "crypto" && b.coinVolume && b.coinVolume.length === n ? b.coinVolume : null;
  const p = prepare({ c: b.close, h: b.high, l: b.low, o: b.open, v });
  return assetReading(p, n - 1, v != null);
}

export type AssetLiveRow = { id: string; name: string; group: AssetGroup; barDay: string; close: number; reading: AssetReading; flags: AssetFlags };
export type AssetStore = { day: string; at: string; rows: AssetLiveRow[] };

/** The session's coin and futures rows with their class-ranked flags. Markets with no reading are left out. */
export function assetRowsOf(reads: ReadonlyArray<{ id: string; name: string; kind: string; barDay: string; close: number; x3?: AssetReading | null }>): AssetLiveRow[] {
  const byGroup = new Map<AssetGroup, Array<{ r: (typeof reads)[number]; g: AssetGroup }>>();
  for (const r of reads) {
    if ((r.kind !== "crypto" && r.kind !== "futures") || !r.x3) continue;
    const g = assetGroup(r.id, r.kind);
    if (!g) continue;
    const list = byGroup.get(g) ?? [];
    list.push({ r, g });
    byGroup.set(g, list);
  }
  const out: AssetLiveRow[] = [];
  for (const [, list] of byGroup) {
    const flags = assetFlags(list.map((x) => x.r.x3 as AssetReading));
    list.forEach((x, k) => out.push({ id: x.r.id, name: x.r.name, group: x.g, barDay: x.r.barDay, close: x.r.close, reading: x.r.x3 as AssetReading, flags: flags[k] }));
  }
  return out;
}
