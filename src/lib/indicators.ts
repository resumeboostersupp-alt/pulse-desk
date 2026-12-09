// Chart indicators: pure maths, no imports, shared by the price chart (src/components/price-chart.tsx) and the
// walk-forward test of register entry 2026-12-06-indicator-direction-baselines (scripts/backtest-indicator-direction.mjs),
// so the chart draws exactly what the test scored.
//
// Every function takes arrays aligned by bar and returns arrays of the same length. A missing value (null, undefined,
// NaN, or a price of zero or below) is a gap: the output at a gap is null, and a running state (an average, Wilder's
// smoothing, on-balance volume) skips the gap and carries on from the last valid bar. A window that contains a gap
// gives null. Warm-up bars (too few values yet) give null, never a guess.
//
// Conventions, written once:
// - SMA: the plain mean of the last n values.
// - EMA: alpha = 2 / (n + 1), seeded with the SMA of the first n valid values (the seed sits on the n-th valid bar).
// - Wilder smoothing (RSI, ATR, ADX): alpha = 1 / n, seeded with the plain mean of the first n values.
// - ROC is a fraction (0.05 = 5%). CMF and the A/D line use Chaikin's money-flow multiplier; MFI uses plain n-bar sums.
// - Bollinger: the middle is the SMA; the width uses the population standard deviation (divide by n, not n - 1).
// - Ichimoku: conversion 9, base 26, leading span B 52; the leading spans are drawn 26 bars ahead and the lagging
//   line 26 bars behind. Returned arrays are aligned to the bar on which each value is DRAWN, so spanA[i] was
//   computed from bars up to i - 26 and chikou[i] is close[i + 26].

export type Num = number | null | undefined;
export type Series = Array<number | null>;

const ok = (x: Num): x is number => typeof x === "number" && Number.isFinite(x);
const okPrice = (x: Num): x is number => ok(x) && x > 0;

/** Simple moving average over the last n bars; null during warm-up or when the window holds a gap. */
export function sma(values: readonly Num[], n: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (n < 1) return out;
  let sum = 0;
  let bad = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (ok(v)) sum += v;
    else bad++;
    if (i >= n) {
      const old = values[i - n];
      if (ok(old)) sum -= old;
      else bad--;
    }
    if (i >= n - 1 && bad === 0) out[i] = sum / n;
  }
  return out;
}

/** Exponential moving average (alpha 2 / (n + 1)), seeded with the SMA of the first n valid values; gaps are skipped. */
export function ema(values: readonly Num[], n: number): Series {
  return smoothed(values, n, 2 / (n + 1));
}

/** Wilder's moving average (alpha 1 / n), seeded with the mean of the first n valid values; gaps are skipped. */
export function wilder(values: readonly Num[], n: number): Series {
  return smoothed(values, n, 1 / n);
}

function smoothed(values: readonly Num[], n: number, alpha: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (n < 1) return out;
  let seen = 0;
  let seed = 0;
  let prev: number | null = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!ok(v)) continue;
    if (prev == null) {
      seed += v;
      seen++;
      if (seen === n) {
        prev = seed / n;
        out[i] = prev;
      }
      continue;
    }
    prev = prev + alpha * (v - prev);
    out[i] = prev;
  }
  return out;
}

/** Relative strength index (Wilder): average gain and loss over n changes, each Wilder-smoothed. 0 to 100. */
export function rsi(closes: readonly Num[], n = 14): Series {
  const out: Series = new Array(closes.length).fill(null);
  let last: number | null = null;
  let count = 0;
  let g = 0;
  let l = 0;
  let avgG: number | null = null;
  let avgL: number | null = null;
  for (let i = 0; i < closes.length; i++) {
    const c = closes[i];
    if (!okPrice(c)) continue;
    if (last == null) {
      last = c;
      continue;
    }
    const ch = c - last;
    last = c;
    const up = ch > 0 ? ch : 0;
    const dn = ch < 0 ? -ch : 0;
    if (avgG == null || avgL == null) {
      g += up;
      l += dn;
      count++;
      if (count === n) {
        avgG = g / n;
        avgL = l / n;
      } else continue;
    } else {
      avgG = (avgG * (n - 1) + up) / n;
      avgL = (avgL * (n - 1) + dn) / n;
    }
    out[i] = avgL === 0 ? (avgG === 0 ? 50 : 100) : 100 - 100 / (1 + avgG / avgL);
  }
  return out;
}

/** Stochastic RSI: where RSI sits in its own n-bar range (0 to 100), %K smoothed over k bars and %D over d bars of %K. */
export function stochRsi(closes: readonly Num[], n = 14, len = 14, k = 3, d = 3): { k: Series; d: Series; raw: Series } {
  const r = rsi(closes, n);
  const raw: Series = new Array(closes.length).fill(null);
  for (let i = len - 1; i < r.length; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    let full = true;
    for (let j = i - len + 1; j <= i; j++) {
      const v = r[j];
      if (v == null) {
        full = false;
        break;
      }
      if (v > hi) hi = v;
      if (v < lo) lo = v;
    }
    if (full) raw[i] = hi === lo ? 50 : ((r[i]! - lo) / (hi - lo)) * 100;
  }
  const kLine = sma(raw, k);
  return { raw, k: kLine, d: sma(kLine, d) };
}

/** MACD: EMA(fast) - EMA(slow) of the close; the signal is the EMA(signal) of MACD seeded with its first `signal` values; hist = MACD - signal. */
export function macd(closes: readonly Num[], fast = 12, slow = 26, signal = 9): { macd: Series; signal: Series; hist: Series } {
  const f = ema(closes, fast);
  const s = ema(closes, slow);
  const line: Series = f.map((x, i) => (x != null && s[i] != null ? x - s[i]! : null));
  const sig = ema(line, signal);
  const hist: Series = line.map((x, i) => (x != null && sig[i] != null ? x - sig[i]! : null));
  return { macd: line, signal: sig, hist };
}

/** Bollinger bands: SMA(n) +/- k population standard deviations; %b = (close - lower) / (upper - lower). */
export function bollinger(closes: readonly Num[], n = 20, k = 2): { mid: Series; upper: Series; lower: Series; pctB: Series; width: Series } {
  const mid = sma(closes, n);
  const upper: Series = new Array(closes.length).fill(null);
  const lower: Series = new Array(closes.length).fill(null);
  const pctB: Series = new Array(closes.length).fill(null);
  const width: Series = new Array(closes.length).fill(null);
  for (let i = 0; i < closes.length; i++) {
    const m = mid[i];
    if (m == null) continue;
    let ss = 0;
    for (let j = i - n + 1; j <= i; j++) ss += ((closes[j] as number) - m) ** 2;
    const sd = Math.sqrt(ss / n);
    upper[i] = m + k * sd;
    lower[i] = m - k * sd;
    width[i] = m !== 0 ? (upper[i]! - lower[i]!) / m : null;
    const c = closes[i] as number;
    pctB[i] = sd > 0 ? (c - lower[i]!) / (upper[i]! - lower[i]!) : 0.5;
  }
  return { mid, upper, lower, pctB, width };
}

/** Highest value of the last n bars (this bar included unless `previous`); null when the window holds a gap. */
export function highest(values: readonly Num[], n: number, previous = false): Series {
  return extreme(values, n, previous, (a, b) => a > b);
}
/** Lowest value of the last n bars (this bar included unless `previous`). */
export function lowest(values: readonly Num[], n: number, previous = false): Series {
  return extreme(values, n, previous, (a, b) => a < b);
}
function extreme(values: readonly Num[], n: number, previous: boolean, better: (a: number, b: number) => boolean): Series {
  const out: Series = new Array(values.length).fill(null);
  const off = previous ? 1 : 0;
  for (let i = n - 1 + off; i < values.length; i++) {
    let best: number | null = null;
    for (let j = i - off - n + 1; j <= i - off; j++) {
      const v = values[j];
      if (!ok(v)) {
        best = null;
        break;
      }
      if (best == null || better(v, best)) best = v;
    }
    out[i] = best;
  }
  return out;
}

/** Donchian channel: the highest high and lowest low of the last n bars, and their midpoint. */
export function donchian(highs: readonly Num[], lows: readonly Num[], n = 20, previous = false): { upper: Series; lower: Series; mid: Series } {
  const upper = highest(highs, n, previous);
  const lower = lowest(lows, n, previous);
  return { upper, lower, mid: upper.map((u, i) => (u != null && lower[i] != null ? (u + lower[i]!) / 2 : null)) };
}

/** True range per bar: max(high - low, |high - previous close|, |low - previous close|); the first valid bar is high - low. */
export function trueRange(highs: readonly Num[], lows: readonly Num[], closes: readonly Num[]): Series {
  const out: Series = new Array(closes.length).fill(null);
  let prev: number | null = null;
  for (let i = 0; i < closes.length; i++) {
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    if (!okPrice(h) || !okPrice(l) || !okPrice(c)) continue;
    out[i] = prev == null ? h - l : Math.max(h - l, Math.abs(h - prev), Math.abs(l - prev));
    prev = c;
  }
  return out;
}

/** Average true range (Wilder, n bars), seeded with the mean of the first n true ranges. */
export function atr(highs: readonly Num[], lows: readonly Num[], closes: readonly Num[], n = 14): Series {
  return wilder(trueRange(highs, lows, closes), n);
}

/**
 * ADX with +DI and -DI (Wilder, n bars). +DM / -DM from the second valid bar; TR, +DM and -DM are each summed over
 * their first n values, then smoothed as S = S - S / n + x; DI = 100 x DM / TR; DX = 100 x |+DI - -DI| / (+DI + -DI);
 * ADX is the mean of the first n DX values, then Wilder-smoothed.
 */
export function adx(highs: readonly Num[], lows: readonly Num[], closes: readonly Num[], n = 14): { adx: Series; plusDI: Series; minusDI: Series } {
  const len = closes.length;
  const outAdx: Series = new Array(len).fill(null);
  const plusDI: Series = new Array(len).fill(null);
  const minusDI: Series = new Array(len).fill(null);
  let ph: number | null = null;
  let pl: number | null = null;
  let pc: number | null = null;
  let count = 0;
  let sTR = 0;
  let sP = 0;
  let sM = 0;
  let dxCount = 0;
  let dxSum = 0;
  let a: number | null = null;
  for (let i = 0; i < len; i++) {
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    if (!okPrice(h) || !okPrice(l) || !okPrice(c)) continue;
    if (ph == null || pl == null || pc == null) {
      ph = h;
      pl = l;
      pc = c;
      continue;
    }
    const upMove = h - ph;
    const downMove = pl - l;
    const pdm = upMove > downMove && upMove > 0 ? upMove : 0;
    const mdm = downMove > upMove && downMove > 0 ? downMove : 0;
    const tr = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
    ph = h;
    pl = l;
    pc = c;
    count++;
    if (count <= n) {
      sTR += tr;
      sP += pdm;
      sM += mdm;
      if (count < n) continue;
    } else {
      sTR = sTR - sTR / n + tr;
      sP = sP - sP / n + pdm;
      sM = sM - sM / n + mdm;
    }
    const pdi = sTR > 0 ? (100 * sP) / sTR : 0;
    const mdi = sTR > 0 ? (100 * sM) / sTR : 0;
    plusDI[i] = pdi;
    minusDI[i] = mdi;
    const dx = pdi + mdi > 0 ? (100 * Math.abs(pdi - mdi)) / (pdi + mdi) : 0;
    if (a == null) {
      dxSum += dx;
      dxCount++;
      if (dxCount === n) {
        a = dxSum / n;
        outAdx[i] = a;
      }
    } else {
      a = (a * (n - 1) + dx) / n;
      outAdx[i] = a;
    }
  }
  return { adx: outAdx, plusDI, minusDI };
}

/** On-balance volume: add the day's volume on an up close, subtract it on a down close; starts at 0 on the first valid bar. A bar with no volume is a gap. */
export function obv(closes: readonly Num[], volumes: readonly Num[]): Series {
  const out: Series = new Array(closes.length).fill(null);
  let prev: number | null = null;
  let total = 0;
  for (let i = 0; i < closes.length; i++) {
    const c = closes[i];
    const v = volumes[i];
    if (!okPrice(c) || !ok(v) || v < 0) continue;
    if (prev != null) total += c > prev ? v : c < prev ? -v : 0;
    prev = c;
    out[i] = total;
  }
  return out;
}

/** Rate of change: close / close n bars earlier - 1 (a fraction, not a percent); null when either bar is a gap. */
export function roc(closes: readonly Num[], n = 20): Series {
  const out: Series = new Array(closes.length).fill(null);
  for (let i = n; i < closes.length; i++) {
    const a = closes[i - n];
    const b = closes[i];
    if (okPrice(a) && okPrice(b)) out[i] = b / a - 1;
  }
  return out;
}

/**
 * Money-flow multiplier of a bar: ((close - low) - (high - close)) / (high - low), from -1 (closed on the low) to +1
 * (closed on the high); 0 when the bar has no range. Null on a gap.
 */
function flowMultiplier(h: Num, l: Num, c: Num): number | null {
  if (!okPrice(h) || !okPrice(l) || !okPrice(c)) return null;
  return h > l ? (c - l - (h - c)) / (h - l) : 0;
}

/** Accumulation/Distribution line (Chaikin): the running sum of money-flow multiplier x volume; starts at the first valid bar's own flow. Gaps are skipped. */
export function adLine(highs: readonly Num[], lows: readonly Num[], closes: readonly Num[], volumes: readonly Num[]): Series {
  const out: Series = new Array(closes.length).fill(null);
  let total = 0;
  for (let i = 0; i < closes.length; i++) {
    const m = flowMultiplier(highs[i], lows[i], closes[i]);
    const v = volumes[i];
    if (m == null || !ok(v) || v < 0) continue;
    total += m * v;
    out[i] = total;
  }
  return out;
}

/** Chaikin Money Flow: sum of (money-flow multiplier x volume) over n bars / sum of volume over n bars, -1 to +1; null with a gap in the window or no volume. */
export function cmf(highs: readonly Num[], lows: readonly Num[], closes: readonly Num[], volumes: readonly Num[], n = 20): Series {
  const out: Series = new Array(closes.length).fill(null);
  for (let i = n - 1; i < closes.length; i++) {
    let mfv = 0;
    let vol = 0;
    let full = true;
    for (let j = i - n + 1; j <= i; j++) {
      const m = flowMultiplier(highs[j], lows[j], closes[j]);
      const v = volumes[j];
      if (m == null || !ok(v) || v < 0) {
        full = false;
        break;
      }
      mfv += m * v;
      vol += v;
    }
    if (full && vol > 0) out[i] = mfv / vol;
  }
  return out;
}

/**
 * Money Flow Index: typical price (high + low + close) / 3; a bar's raw flow is typical x volume, counted as positive
 * when the typical price rose from the bar before and negative when it fell; MFI = 100 - 100 / (1 + positive / negative)
 * over the last n bars (plain sums, not Wilder). 100 when there is no negative flow, 50 when there is neither.
 */
export function mfi(highs: readonly Num[], lows: readonly Num[], closes: readonly Num[], volumes: readonly Num[], n = 14): Series {
  const len = closes.length;
  const out: Series = new Array(len).fill(null);
  const pos: Series = new Array(len).fill(null);
  const neg: Series = new Array(len).fill(null);
  let prev: number | null = null;
  for (let i = 0; i < len; i++) {
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    const v = volumes[i];
    if (!okPrice(h) || !okPrice(l) || !okPrice(c) || !ok(v) || v < 0) {
      prev = null;
      continue;
    }
    const tp = (h + l + c) / 3;
    if (prev != null) {
      pos[i] = tp > prev ? tp * v : 0;
      neg[i] = tp < prev ? tp * v : 0;
    }
    prev = tp;
  }
  for (let i = n; i < len; i++) {
    let p = 0;
    let q = 0;
    let full = true;
    for (let j = i - n + 1; j <= i; j++) {
      if (pos[j] == null || neg[j] == null) {
        full = false;
        break;
      }
      p += pos[j]!;
      q += neg[j]!;
    }
    if (full) out[i] = q === 0 ? (p === 0 ? 50 : 100) : 100 - 100 / (1 + p / q);
  }
  return out;
}

/**
 * Where each bar's Bollinger width sits among the widths of the `window` bars before it: the share (0 to 1) of those
 * earlier widths that are below it. 0.1 = narrower than nine in ten of them. Null with fewer than `min` earlier widths.
 */
export function bollingerWidthPercentile(closes: readonly Num[], n = 20, k = 2, window = 250, min = 60): Series {
  const w = bollinger(closes, n, k).width;
  const out: Series = new Array(closes.length).fill(null);
  for (let i = 0; i < closes.length; i++) {
    const cur = w[i];
    if (cur == null) continue;
    let below = 0;
    let count = 0;
    for (let j = Math.max(0, i - window); j < i; j++) {
      const v = w[j];
      if (v == null) continue;
      count++;
      if (v < cur) below++;
    }
    if (count >= min) out[i] = below / count;
  }
  return out;
}

/** VWAP anchored at bar `from`: cumulative (typical price x volume) / cumulative volume, typical = (high + low + close) / 3 (the close when high or low is missing). */
export function anchoredVwap(highs: readonly Num[], lows: readonly Num[], closes: readonly Num[], volumes: readonly Num[], from = 0): Series {
  const out: Series = new Array(closes.length).fill(null);
  let pv = 0;
  let vol = 0;
  for (let i = Math.max(0, from); i < closes.length; i++) {
    const c = closes[i];
    const v = volumes[i];
    if (!okPrice(c) || !ok(v) || v < 0) continue;
    const h = highs[i];
    const l = lows[i];
    const tp = okPrice(h) && okPrice(l) ? (h + l + c) / 3 : c;
    pv += tp * v;
    vol += v;
    if (vol > 0) out[i] = pv / vol;
  }
  return out;
}

/** Ichimoku lines, each aligned to the bar on which it is drawn (see the header). */
export function ichimoku(highs: readonly Num[], lows: readonly Num[], closes: readonly Num[], conv = 9, base = 26, spanBLen = 52, shift = 26): { tenkan: Series; kijun: Series; spanA: Series; spanB: Series; chikou: Series } {
  const mid = (n: number) => {
    const hi = highest(highs, n);
    const lo = lowest(lows, n);
    return hi.map((h, i) => (h != null && lo[i] != null ? (h + lo[i]!) / 2 : null));
  };
  const tenkan = mid(conv);
  const kijun = mid(base);
  const b = mid(spanBLen);
  const len = closes.length;
  const spanA: Series = new Array(len).fill(null);
  const spanB: Series = new Array(len).fill(null);
  const chikou: Series = new Array(len).fill(null);
  for (let i = shift; i < len; i++) {
    const t = tenkan[i - shift];
    const k = kijun[i - shift];
    spanA[i] = t != null && k != null ? (t + k) / 2 : null;
    spanB[i] = b[i - shift];
  }
  for (let i = 0; i + shift < len; i++) {
    const c = closes[i + shift];
    chikou[i] = okPrice(c) ? c : null;
  }
  return { tenkan, kijun, spanA, spanB, chikou };
}

export type Pivots = { p: number; r1: number; r2: number; r3: number; s1: number; s2: number; s3: number };

/** Classic floor-trader pivots from one session's high, low and close. Null when any is missing. */
export function classicPivots(high: Num, low: Num, close: Num): Pivots | null {
  if (!okPrice(high) || !okPrice(low) || !okPrice(close) || high < low) return null;
  const p = (high + low + close) / 3;
  return { p, r1: 2 * p - low, s1: 2 * p - high, r2: p + (high - low), s2: p - (high - low), r3: high + 2 * (p - low), s3: low - 2 * (high - p) };
}

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;

/** Fibonacci retracement prices between a window's low and high, measured down from the high (level 0 = the high). */
export function fibonacci(high: Num, low: Num): Array<{ level: number; price: number }> {
  if (!ok(high) || !ok(low) || high <= low) return [];
  return FIB_LEVELS.map((level) => ({ level, price: high - (high - low) * level }));
}

/** Volume by price: the window's close range cut into `bins` equal slices, each bar's volume put in the slice of its close. */
export function volumeProfile(closes: readonly Num[], volumes: readonly Num[], bins = 24): Array<{ lo: number; hi: number; volume: number }> {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < closes.length; i++) {
    const c = closes[i];
    if (!okPrice(c) || !ok(volumes[i])) continue;
    if (c < lo) lo = c;
    if (c > hi) hi = c;
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || bins < 1) return [];
  const step = hi > lo ? (hi - lo) / bins : 1;
  const out = Array.from({ length: hi > lo ? bins : 1 }, (_, k) => ({ lo: lo + k * step, hi: lo + (k + 1) * step, volume: 0 }));
  for (let i = 0; i < closes.length; i++) {
    const c = closes[i];
    const v = volumes[i];
    if (!okPrice(c) || !ok(v) || v < 0) continue;
    const k = Math.min(out.length - 1, Math.floor((c - lo) / step));
    out[k].volume += v;
  }
  return out;
}

/** Close-to-close log returns' standard deviation (n - 1) over the last n returns, annualised by sqrt(periods); null with a gap. */
export function realisedVol(closes: readonly Num[], n = 20, periods = 252): Series {
  const r: Series = closes.map((c, i) => (i > 0 && okPrice(c) && okPrice(closes[i - 1]) ? Math.log(c / (closes[i - 1] as number)) : null));
  const out: Series = new Array(closes.length).fill(null);
  for (let i = n; i < closes.length; i++) {
    let s = 0;
    let full = true;
    for (let j = i - n + 1; j <= i; j++) {
      if (r[j] == null) {
        full = false;
        break;
      }
      s += r[j]!;
    }
    if (!full) continue;
    const m = s / n;
    let ss = 0;
    for (let j = i - n + 1; j <= i; j++) ss += (r[j]! - m) ** 2;
    out[i] = Math.sqrt(ss / (n - 1)) * Math.sqrt(periods);
  }
  return out;
}

/** Share (0 to 1) of the earlier valid values in the trailing window that are below the last value; null with fewer than `min` of them. */
export function percentileOfLast(values: readonly Num[], window = 252, min = 60): number | null {
  const last = values[values.length - 1];
  if (!ok(last)) return null;
  const from = Math.max(0, values.length - 1 - window);
  let below = 0;
  let count = 0;
  for (let i = from; i < values.length - 1; i++) {
    const v = values[i];
    if (!ok(v)) continue;
    count++;
    if (v < last) below++;
  }
  return count >= min ? below / count : null;
}

export type Regime = {
  trend: "up" | "down" | "sideways" | null;
  /** Close against its 200-day average, as a fraction; null without 200 bars. */
  vs200: number | null;
  adx: number | null;
  /** 20-day realised volatility, annualised, and its percentile within its own last year. */
  vol20: number | null;
  volPct: number | null;
  volLabel: "calm" | "normal" | "wild" | null;
  /** Fall from the highest close of the series' last 252 bars to the last close (0 or negative). */
  drawdown: number | null;
};

/**
 * A description of where a series stands now: trend (close vs its 200-day average, and whether ADX says a trend is
 * present), volatility (20-day realised against its own past year), and drawdown from the year's high. `yearBars` is the bars in a year: 252 sessions for stocks, 365 days for coins (which trade
 * every day), so the yearly swing is annualised by sqrt(yearBars) and the year windows cover 52 weeks. Untested as a
 * forecast; a label for the chart only.
 */
export function regime(highs: readonly Num[], lows: readonly Num[], closes: readonly Num[], yearBars = 252): Regime {
  const n = closes.length;
  const c = closes[n - 1];
  const s200 = sma(closes, 200)[n - 1] ?? null;
  const vs200 = okPrice(c) && s200 != null ? c / s200 - 1 : null;
  const a = n ? (adx(highs, lows, closes, 14).adx[n - 1] ?? null) : null;
  const trend = vs200 == null ? null : a != null && a < 20 ? "sideways" : vs200 >= 0 ? "up" : "down";
  const rv = realisedVol(closes, 20, yearBars);
  const vol20 = rv[n - 1] ?? null;
  const volPct = percentileOfLast(rv, yearBars, 60);
  const volLabel = volPct == null ? null : volPct < 1 / 3 ? "calm" : volPct < 2 / 3 ? "normal" : "wild";
  let peak = -Infinity;
  for (let i = Math.max(0, n - yearBars); i < n; i++) {
    const v = closes[i];
    if (okPrice(v) && v > peak) peak = v;
  }
  const drawdown = okPrice(c) && Number.isFinite(peak) && peak > 0 ? c / peak - 1 : null;
  return { trend, vs200, adx: a, vol20, volPct, volLabel, drawdown };
}
