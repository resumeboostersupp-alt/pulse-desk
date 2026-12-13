// The shared per-asset feature definitions, version f1 (datafound stage B; published in
// research/datafound-feature-table.md, frozen: a changed definition is a new name or a new version, never an edit).
// Pure: bars in, values out. Inputs are daily bars oldest first on one basis; a window that is not full gives null,
// never zero. `n` is the number of sessions actually used.

export const FEATURE_VERSION = "f1";

export type Bar = { day: string; close: number; open?: number | null; high?: number | null; low?: number | null; volume?: number | null };
export type Value = { value: number | null; n: number };

/** Every f1 feature name, in the published order. */
export const F1 = [
  "ret_1", "ret_5", "ret_20", "ret_63", "ret_252", "logret_1", "mom_12_1",
  "sma_20", "sma_50", "sma_200", "px_vs_sma_50", "px_vs_sma_200",
  "rsi_14_wilder", "rsi_14_simple", "rsi_2_wilder", "rsi_2_simple",
  "true_range", "atr_14_wilder", "atr_14_simple", "atr_14_pct",
  "rv_20", "rv_60", "relvol_20", "relvol_50", "dollar_vol_20", "gap_open",
  "hi_252_close", "off_hi_252_close", "hi_252_high", "off_hi_252_high", "range_pos_252",
  "bb_width_20", "bb_width_pctile_126", "sessions_stored",
] as const;
export type FeatureName = (typeof F1)[number];

/** The features that need only closes (the rest need open, high, low or volume). */
export const CLOSE_ONLY: ReadonlySet<FeatureName> = new Set<FeatureName>([
  "ret_1", "ret_5", "ret_20", "ret_63", "ret_252", "logret_1", "mom_12_1", "sma_20", "sma_50", "sma_200", "px_vs_sma_50", "px_vs_sma_200",
  "rsi_14_wilder", "rsi_14_simple", "rsi_2_wilder", "rsi_2_simple", "rv_20", "rv_60", "hi_252_close", "off_hi_252_close", "bb_width_20", "bb_width_pctile_126", "sessions_stored",
]);

const fin = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const none = (n = 0): Value => ({ value: null, n });
const val = (value: number, n: number): Value => (Number.isFinite(value) ? { value, n } : none(n));

export function ret(c: readonly number[], t: number, k: number): Value {
  if (t - k < 0 || !(c[t - k] > 0)) return none();
  return val(c[t] / c[t - k] - 1, k + 1);
}

export function sma(c: readonly number[], t: number, k: number): Value {
  if (t + 1 < k) return none();
  let s = 0;
  for (let i = t - k + 1; i <= t; i++) s += c[i];
  return val(s / k, k);
}

/** RSI from average gain and loss: 100 when the average loss is 0. */
const rsiOf = (g: number, l: number) => (l === 0 ? 100 : 100 - 100 / (1 + g / l));

/** Wilder's RSI: first averages = plain means of the first k changes of the series, then (prev × (k−1) + new) / k. */
export function rsiWilder(c: readonly number[], t: number, k: number): Value {
  if (t < k) return none();
  let g = 0;
  let l = 0;
  for (let i = 1; i <= k; i++) {
    const d = c[i] - c[i - 1];
    if (d > 0) g += d;
    else l -= d;
  }
  g /= k;
  l /= k;
  for (let i = k + 1; i <= t; i++) {
    const d = c[i] - c[i - 1];
    g = (g * (k - 1) + Math.max(d, 0)) / k;
    l = (l * (k - 1) + Math.max(-d, 0)) / k;
  }
  return val(rsiOf(g, l), t + 1);
}

/** RSI from the plain mean of the last k gains and losses. */
export function rsiSimple(c: readonly number[], t: number, k: number): Value {
  if (t < k) return none();
  let g = 0;
  let l = 0;
  for (let i = t - k + 1; i <= t; i++) {
    const d = c[i] - c[i - 1];
    if (d > 0) g += d;
    else l -= d;
  }
  return val(rsiOf(g / k, l / k), k + 1);
}

export function trueRange(b: readonly Bar[], t: number): number | null {
  const h = b[t]?.high;
  const lo = b[t]?.low;
  const pc = b[t - 1]?.close;
  if (!fin(h) || !fin(lo) || t < 1 || !fin(pc)) return null;
  return Math.max(h - lo, Math.abs(h - pc), Math.abs(lo - pc));
}

export function atrWilder(b: readonly Bar[], t: number, k: number): Value {
  if (t < k) return none();
  let a = 0;
  for (let i = 1; i <= k; i++) {
    const tr = trueRange(b, i);
    if (tr == null) return none();
    a += tr;
  }
  a /= k;
  for (let i = k + 1; i <= t; i++) {
    const tr = trueRange(b, i);
    if (tr == null) return none();
    a = (a * (k - 1) + tr) / k;
  }
  return val(a, t + 1);
}

export function atrSimple(b: readonly Bar[], t: number, k: number): Value {
  if (t < k) return none();
  let a = 0;
  for (let i = t - k + 1; i <= t; i++) {
    const tr = trueRange(b, i);
    if (tr == null) return none();
    a += tr;
  }
  return val(a / k, k + 1);
}

/** Standard deviation (n − 1) of the last k log returns, times sqrt(252). */
export function rv(c: readonly number[], t: number, k: number): Value {
  if (t < k) return none();
  const xs: number[] = [];
  for (let i = t - k + 1; i <= t; i++) {
    if (!(c[i] > 0 && c[i - 1] > 0)) return none();
    xs.push(Math.log(c[i] / c[i - 1]));
  }
  const m = xs.reduce((a, x) => a + x, 0) / k;
  return val(Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (k - 1)) * Math.sqrt(252), k + 1);
}

/** Today's volume over the mean of the k sessions before it (today not in the average). */
export function relvol(b: readonly Bar[], t: number, k: number): Value {
  if (t < k) return none();
  const v = b[t].volume;
  if (!fin(v)) return none();
  let s = 0;
  for (let i = t - k; i < t; i++) {
    const x = b[i].volume;
    if (!fin(x)) return none();
    s += x;
  }
  return s > 0 ? val(v / (s / k), k + 1) : none(k + 1);
}

export function dollarVol(b: readonly Bar[], t: number, k: number): Value {
  if (t + 1 < k) return none();
  let s = 0;
  for (let i = t - k + 1; i <= t; i++) {
    const v = b[i].volume;
    if (!fin(v)) return none();
    s += b[i].close * v;
  }
  return val(s / k, k);
}

function windowMax(xs: ReadonlyArray<number | null | undefined>, t: number, k: number): number | null {
  if (t + 1 < k) return null;
  let m = -Infinity;
  for (let i = t - k + 1; i <= t; i++) {
    const x = xs[i];
    if (!fin(x)) return null;
    if (x > m) m = x;
  }
  return m;
}
function windowMin(xs: ReadonlyArray<number | null | undefined>, t: number, k: number): number | null {
  if (t + 1 < k) return null;
  let m = Infinity;
  for (let i = t - k + 1; i <= t; i++) {
    const x = xs[i];
    if (!fin(x)) return null;
    if (x < m) m = x;
  }
  return m;
}

/** 4 × the population standard deviation of the last 20 closes, over their mean. */
export function bbWidth20(c: readonly number[], t: number): Value {
  if (t + 1 < 20) return none();
  const xs = c.slice(t - 19, t + 1);
  const m = xs.reduce((a, x) => a + x, 0) / 20;
  const sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / 20);
  return m > 0 ? val((4 * sd) / m, 20) : none(20);
}

/** The share of the 126 sessions before today whose bb_width_20 was below today's. */
export function bbWidthPctile(c: readonly number[], t: number, k = 126): Value {
  const today = bbWidth20(c, t).value;
  if (today == null || t - k - 19 < 0) return none();
  let below = 0;
  for (let i = t - k; i < t; i++) if ((bbWidth20(c, i).value as number) < today) below++;
  return val(below / k, k + 20);
}

/** Every f1 feature of the bar at index t. Features whose inputs are absent (no high, low, open or volume) are null. */
export function featuresAt(b: readonly Bar[], t: number): Record<FeatureName, Value> {
  const c = b.map((x) => x.close);
  const r = (k: number) => ret(c, t, k);
  const s50 = sma(c, t, 50);
  const s200 = sma(c, t, 200);
  const tr = trueRange(b, t);
  const atrW = atrWilder(b, t, 14);
  const hiC = windowMax(c, t, 252);
  const hiH = windowMax(b.map((x) => x.high), t, 252);
  const loL = windowMin(b.map((x) => x.low), t, 252);
  const open = b[t]?.open;
  return {
    ret_1: r(1), ret_5: r(5), ret_20: r(20), ret_63: r(63), ret_252: r(252),
    logret_1: t >= 1 && c[t - 1] > 0 && c[t] > 0 ? val(Math.log(c[t] / c[t - 1]), 2) : none(),
    mom_12_1: t >= 252 && c[t - 252] > 0 ? val(c[t - 21] / c[t - 252] - 1, 253) : none(),
    sma_20: sma(c, t, 20), sma_50: s50, sma_200: s200,
    px_vs_sma_50: s50.value ? val(c[t] / s50.value - 1, 50) : none(),
    px_vs_sma_200: s200.value ? val(c[t] / s200.value - 1, 200) : none(),
    rsi_14_wilder: rsiWilder(c, t, 14), rsi_14_simple: rsiSimple(c, t, 14), rsi_2_wilder: rsiWilder(c, t, 2), rsi_2_simple: rsiSimple(c, t, 2),
    true_range: tr == null ? none() : val(tr, 2),
    atr_14_wilder: atrW, atr_14_simple: atrSimple(b, t, 14),
    atr_14_pct: atrW.value != null && c[t] > 0 ? val(atrW.value / c[t], atrW.n) : none(),
    rv_20: rv(c, t, 20), rv_60: rv(c, t, 60),
    relvol_20: relvol(b, t, 20), relvol_50: relvol(b, t, 50), dollar_vol_20: dollarVol(b, t, 20),
    gap_open: t >= 1 && fin(open) && c[t - 1] > 0 ? val(open / c[t - 1] - 1, 2) : none(),
    hi_252_close: hiC == null ? none() : val(hiC, 252),
    off_hi_252_close: hiC ? val(c[t] / hiC - 1, 252) : none(),
    hi_252_high: hiH == null ? none() : val(hiH, 252),
    off_hi_252_high: hiH ? val(c[t] / hiH - 1, 252) : none(),
    range_pos_252: hiH != null && loL != null && hiH > loL ? val((c[t] - loL) / (hiH - loL), 252) : none(),
    bb_width_20: bbWidth20(c, t), bb_width_pctile_126: bbWidthPctile(c, t),
    sessions_stored: { value: t + 1, n: t + 1 },
  };
}
