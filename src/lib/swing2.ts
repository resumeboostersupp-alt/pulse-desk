/**
 * Swing round 2 (2026-12-08): the exact definitions behind research/swing2-design.md and the register entries
 * 2026-12-08-sw2-*. One file holds every feature formula, the strategy families' rules, the fixed-weight checklist
 * score, the engines' and the ensemble's scoring and the labels, so the history script (scripts/backtest-swing2.mjs),
 * the nightly step (swing2.server.ts) and the page all read the same code; none copies it.
 *
 * Pure: no database, no network, no clock. Every feature at session t reads bars up to and including t only; the
 * label and trade functions read later closes and are used only for grading.
 *
 * Indicators come from src/lib/indicators.ts (Wilder RSI and ATR, EMA-seeded MACD, population-sd Bollinger, Chaikin
 * money flow, plain-sum MFI, on-balance volume, A/D line, Donchian, Ichimoku, anchored VWAP).
 */
import * as I from "./indicators.ts";
import type { Num, Series } from "./indicators.ts";
import type { GbtModel } from "./harness.ts";
import { gbtPredict } from "./harness.ts";
import { nextSession } from "./nyse-calendar.ts";
import { tradeAt, type Trade } from "./swing-rules.ts";

export const FAMILY_BH = "swing2-2026-12-08";
export const ENSEMBLE_ID = "2026-12-08-sw2-ensemble-history";
export const ENSEMBLE_FORWARD_ID = "2026-12-08-sw2-ensemble-forward";
export const CHECKLIST_ID = "2026-12-08-sw2-checklist-history";
export const FLAGSHIP_ID = "2026-12-08-sw2-flagship-history";
export const FAMILIES_ID = "2026-12-08-sw2-families-history";
export const HORIZONS_ID = "2026-12-08-sw2-horizons-history";

/** Fixed in the register entries. */
export const R2 = {
  minPrice: 5,
  minDollarVolume: 20e6,
  minBars: 252,
  hold: 20,
  cost: 0.005,
  /** The live step reads this many of the highest close-only (baseline) chances, then ranks them by the ensemble. */
  prescreen: 60,
  top: 20,
  /** Decisions of the model tests: every 5th session. */
  step: 5,
  l2: 1,
  clipZ: 5,
} as const;

export type Bars2 = { days: string[]; open: Num[]; high: Num[]; low: Num[]; close: number[]; volume: Num[] };

/** What a feature needs beside the stock's own bars. All of it must be known at the close of the day asked for. */
export type Ext = {
  /** SPY's close by day. */
  spy: ReadonlyMap<string, number>;
  /** The stock's sector fund's close by day (SPDR sector fund), or null. */
  sector: ReadonlyMap<string, number> | null;
  /** Market context of a day. */
  market: (day: string) => MarketDay | null;
  /** The stock's report dates (past and scheduled), sorted. */
  earnings: readonly string[];
  /** Live only: past report dates are not stored, so "sessions since", the report reaction and its volume stay missing (a model then enters the training average) instead of reading as "no recent report". */
  earningsPastUnknown?: boolean;
  /** FINRA daily short-sale volume aligned to the stock's bars: short and total shares, null where not on file. */
  svShort?: readonly Num[] | null;
  svTotal?: readonly Num[] | null;
  /** The newest FINRA short-interest report PUBLISHED by the day: days to cover and short interest over the report before. */
  si?: (day: string) => { dtc: number | null; chg: number | null } | null;
};

export type MarketDay = {
  /** SPY close over its 200-session average, minus 1. */
  spy200: number | null;
  spy20: number | null;
  vixLn: number | null;
  vix5: number | null;
  /** HYG 20-session return minus IEF's. */
  credit20: number | null;
  /** Change in the 10-year yield over 20 sessions, percentage points. */
  rates20: number | null;
  /** Share of the day's universe closing above its own 50-session average. */
  breadth50: number | null;
};

export type EngineId = "trend" | "momentum" | "reversal" | "breakout" | "catalyst";
export const ENGINES: ReadonlyArray<{ id: EngineId; name: string }> = [
  { id: "trend", name: "Trend" },
  { id: "momentum", name: "Momentum" },
  { id: "reversal", name: "Reversal" },
  { id: "breakout", name: "Breakout" },
  { id: "catalyst", name: "Catalyst" },
];

export type FeatureSpec = {
  id: string;
  /** Which engine reads it; "context" features go to the ensemble's second stage. */
  group: EngineId | "context";
  /** C: the stock's closes (and SPY / sector closes) only. V: needs open, high, low or volume. X: an outside file. */
  src: "C" | "V" | "X";
  /** The formula's name, shown in the per-asset detail. */
  formula: string;
  /** Monotone direction for boosted trees where theory gives one (+1 rising, 0 free). */
  mono: -1 | 0 | 1;
  /** Plain words when the value is above / below the training average. */
  hi: string;
  lo: string;
  /** Display: "pct" (x100 with %), "num", "flag". */
  show: "pct" | "num" | "flag";
};

const F = (id: string, group: FeatureSpec["group"], src: FeatureSpec["src"], formula: string, mono: -1 | 0 | 1, hi: string, lo: string, show: FeatureSpec["show"] = "pct"): FeatureSpec => ({ id, group, src, formula, mono, hi, lo, show });

export const FEATURES: readonly FeatureSpec[] = [
  // ---- trend
  F("c_sma20", "trend", "C", "close / SMA(20) - 1", 0, "above its 20-day average", "below its 20-day average"),
  F("sma20_50", "trend", "C", "SMA(20) / SMA(50) - 1", 1, "20-day average above the 50-day", "20-day average below the 50-day"),
  F("c_sma200", "trend", "C", "close / SMA(200) - 1", 1, "above its 200-day average", "below its 200-day average"),
  F("sma50_200", "trend", "C", "SMA(50) / SMA(200) - 1", 1, "50-day average above the 200-day", "50-day average below the 200-day"),
  F("macd_hist", "trend", "C", "MACD(12,26,9) histogram / close", 0, "MACD above its signal line", "MACD below its signal line"),
  F("hh_hl", "trend", "V", "highest high and lowest low of the last 10 bars both above the 10 bars before (1/0)", 0, "higher highs and higher lows", "no higher highs and lows", "flag"),
  F("ichi", "trend", "V", "Ichimoku: close above the cloud +1, inside 0, below -1", 0, "above the Ichimoku cloud", "below the Ichimoku cloud", "num"),
  F("adx14", "trend", "V", "ADX(14) / 100", 0, "a strong trend (high ADX)", "a weak trend (low ADX)", "num"),
  // ---- momentum
  F("rsi14", "momentum", "C", "RSI(14, Wilder) / 100", 0, "high RSI", "low RSI", "num"),
  F("roc20", "momentum", "C", "close / close 20 sessions ago - 1", 0, "up over the last month", "down over the last month"),
  F("rs63", "momentum", "C", "63-session return minus SPY's", 1, "beating SPY over three months", "lagging SPY over three months"),
  F("rs126", "momentum", "C", "126-session return minus SPY's", 1, "beating SPY over six months", "lagging SPY over six months"),
  F("sec_rs63", "momentum", "C", "sector fund's 63-session return minus SPY's", 1, "in a sector beating SPY", "in a sector lagging SPY"),
  F("stk_sec63", "momentum", "C", "63-session return minus its sector fund's", 0, "beating its sector", "lagging its sector"),
  F("hi250", "momentum", "C", "close / highest close of 250 sessions - 1", 0, "near its 52-week high", "far below its 52-week high"),
  F("macd_cross", "momentum", "C", "MACD crossed above its signal within 3 bars (1/0)", 0, "a fresh MACD cross up", "no fresh MACD cross", "flag"),
  F("vol_trend", "momentum", "V", "mean volume of 10 bars / mean volume of 50 bars - 1", 0, "volume rising", "volume fading"),
  // ---- reversal
  F("rsi2", "reversal", "C", "RSI(2, Wilder) / 100", 0, "a sharp 2-day rise", "a sharp 2-day dip", "num"),
  F("pct_b", "reversal", "C", "Bollinger %b (20, 2)", 0, "near its upper band", "near or under its lower band", "num"),
  F("ret5_x", "reversal", "C", "5-session return minus SPY's", 0, "a strong week against SPY", "a weak week against SPY"),
  F("fib_depth", "reversal", "V", "(60-bar high - close) / (60-bar high - 60-bar low)", 0, "deep in its 3-month range", "near the top of its 3-month range", "num"),
  F("rev_bar", "reversal", "V", "up close in the top 40% of the bar after a down close (1/0)", 0, "a reversal bar today", "no reversal bar", "flag"),
  F("rsi_div", "reversal", "C", "lower closing low than 5-25 bars ago with a higher RSI low (1/0)", 0, "a bullish RSI divergence", "no RSI divergence", "flag"),
  F("dn_vol", "reversal", "V", "down-day share of volume, 5 bars minus 20 bars", 0, "selling volume rising", "selling volume falling"),
  F("avwap", "reversal", "V", "close / VWAP anchored at the 60-bar low - 1", 0, "above its VWAP from the last low", "below its VWAP from the last low"),
  // ---- breakout (and volume accumulation)
  F("bbw_pct", "breakout", "C", "Bollinger width's percentile in 250 sessions", 0, "a wide range", "a tight range (narrow bands)", "num"),
  F("atr_ratio", "breakout", "V", "ATR(14) / ATR(14) 20 bars ago - 1", 0, "ranges widening", "ranges narrowing"),
  F("nr_seq", "breakout", "V", "count of successively narrower 10-bar ranges (0-3)", 0, "a series of narrower ranges", "no narrowing ranges", "num"),
  F("don20", "breakout", "V", "(close - highest high of the 20 bars before) / ATR(14)", 1, "breaking its 20-day high", "under its 20-day high", "num"),
  F("don55_pos", "breakout", "V", "(close - 55-bar low) / (55-bar high - 55-bar low)", 0, "high in its 55-day range", "low in its 55-day range", "num"),
  F("vol_ratio", "breakout", "V", "volume / mean volume of the 50 bars before", 0, "heavy volume today", "light volume today", "num"),
  F("touches", "breakout", "V", "separate touches (within 1%) of the 50-bar high before the last 3 bars (0-5)", 0, "a ceiling tested several times", "no tested ceiling", "num"),
  F("cmf20", "breakout", "V", "Chaikin Money Flow (20)", 1, "money flowing in (CMF above 0)", "money flowing out (CMF below 0)", "num"),
  F("mfi14", "breakout", "V", "Money Flow Index (14) / 100", 0, "a high Money Flow Index", "a low Money Flow Index", "num"),
  F("obv_slope", "breakout", "V", "20-bar change in on-balance volume / 20-bar volume", 1, "on-balance volume rising", "on-balance volume falling", "num"),
  F("ad_slope", "breakout", "V", "50-bar change in the A/D line / 50-bar volume", 0, "accumulation (A/D line rising)", "distribution (A/D line falling)", "num"),
  F("updown_vol", "breakout", "V", "ln(volume on up days / volume on down days), 20 bars", 0, "more volume on up days", "more volume on down days", "num"),
  // ---- catalyst (and short interest)
  F("earn_next", "catalyst", "X", "a report date within the next 14 calendar days (1/0)", 0, "earnings due within two weeks", "no earnings due soon", "flag"),
  F("earn_since", "catalyst", "X", "sessions since the last report (capped at 63) / 63", 0, "a long time since its last report", "just reported", "num"),
  F("earn_react", "catalyst", "X", "close the session after the last report / close the session before it - 1 (reports in the last 20 sessions)", 0, "rose on its last report", "fell on its last report"),
  F("earn_vol", "catalyst", "X", "heaviest of the two report sessions' volume / mean of the 50 bars before (reports in the last 20 sessions)", 0, "heavy volume on its report", "no recent report volume", "num"),
  F("gap", "catalyst", "V", "open / previous close - 1", 0, "gapped up today", "gapped down today"),
  F("sv_ratio", "catalyst", "X", "FINRA short-sale share of volume, mean of the 5 sessions before today", 0, "heavy short selling", "light short selling", "num"),
  F("sv_chg", "catalyst", "X", "short-sale share, last 5 sessions minus the 20 before", 0, "short selling rising", "short volume falling", "num"),
  F("dtc", "catalyst", "X", "ln(1 + days to cover), newest published FINRA report", 0, "many days to cover", "few days to cover", "num"),
  F("si_chg", "catalyst", "X", "short interest / the report before - 1", 0, "short interest rising", "short interest falling"),
  F("down_day_hold", "catalyst", "C", "mean return minus SPY's on SPY's down days, 20 sessions", 0, "holding up on down-market days", "weak on down-market days"),
  // ---- context (ensemble stage 2)
  F("spy_200", "context", "C", "SPY close / SMA(200) - 1", 0, "the market above its 200-day average", "the market below its 200-day average"),
  F("spy_20", "context", "C", "SPY 20-session return", 0, "the market up over the month", "the market down over the month"),
  F("vix_ln", "context", "X", "ln(VIX close)", 0, "a high VIX", "a calm VIX", "num"),
  F("vix_5", "context", "X", "VIX close / close 5 sessions ago - 1", 0, "VIX rising", "VIX falling"),
  F("credit20", "context", "X", "HYG 20-session return minus IEF's", 0, "credit firm", "credit weak"),
  F("rates20", "context", "X", "10-year yield change over 20 sessions (points)", 0, "yields rising", "yields falling", "num"),
  F("breadth50", "context", "C", "share of the universe above its 50-session average", 0, "broad participation", "narrow participation", "num"),
  F("tom", "context", "C", "last session of a month or one of the first three (1/0)", 0, "turn of the month", "mid-month", "flag"),
  F("atr_pct", "context", "V", "ATR(14) / close", 0, "a volatile stock", "a quiet stock"),
  F("ln_dv", "context", "V", "ln(mean of close x volume, 20 bars)", 0, "very liquid", "less liquid", "num"),
  F("rv20", "context", "C", "sd of 20 daily log returns", 0, "large daily moves", "small daily moves"),
];
export const FI: Readonly<Record<string, number>> = Object.fromEntries(FEATURES.map((f, i) => [f.id, i]));
export const NF = FEATURES.length;
export const featuresOf = (group: FeatureSpec["group"]): string[] => FEATURES.filter((f) => f.group === group).map((f) => f.id);
/** The simple baseline (and the live step's close-only prescreen): eight features from closes and SPY only. */
export const BASELINE: readonly string[] = ["c_sma200", "sma50_200", "rsi14", "rs63", "ret5_x", "bbw_pct", "hi250", "rv20"];
/** The second stage reads the five engines' log-odds and these. */
export const STACK_CONTEXT: readonly string[] = ["spy_200", "spy_20", "vix_ln", "vix_5", "credit20", "rates20", "breadth50", "tom", "atr_pct", "ln_dv"];
/** The context readings that are the stock's own (the rest are the same for every stock on a day). */
export const OWN_CONTEXT: readonly string[] = ["atr_pct", "ln_dv"];
/** Features of the multi-horizon models. */
export const HORIZON_FEATURES: readonly string[] = [...BASELINE, "atr_pct", "vix_ln", "spy_200", "earn_next"];

// ------------------------------------------------------------------ prepared series

const ok = (x: Num): x is number => typeof x === "number" && Number.isFinite(x);

export type Prepared = {
  bars: Bars2;
  sma20: Series; sma50: Series; sma200: Series;
  macd: Series; macdSig: Series; macdHist: Series;
  rsi14: Series; rsi2: Series;
  bbUpper: Series; bbLower: Series; pctB: Series; bbwPct: Series;
  atr: Series; adx: Series; spanA: Series; spanB: Series;
  obv: Series; ad: Series; cmf: Series; mfi: Series;
  hi10: Series; lo10: Series; hi250c: Series; rv20: Series;
};

/** Every indicator series a feature reads, computed once per stock. */
export function prepare(bars: Bars2): Prepared {
  const { open: _o, high: h, low: l, close: c, volume: v } = bars;
  void _o;
  const m = I.macd(c);
  const bb = I.bollinger(c, 20, 2);
  const ich = I.ichimoku(h, l, c);
  return {
    bars,
    sma20: I.sma(c, 20), sma50: I.sma(c, 50), sma200: I.sma(c, 200),
    macd: m.macd, macdSig: m.signal, macdHist: m.hist,
    rsi14: I.rsi(c, 14), rsi2: I.rsi(c, 2),
    bbUpper: bb.upper, bbLower: bb.lower, pctB: bb.pctB, bbwPct: I.bollingerWidthPercentile(c, 20, 2, 250, 60),
    atr: I.atr(h, l, c, 14), adx: I.adx(h, l, c, 14).adx, spanA: ich.spanA, spanB: ich.spanB,
    obv: I.obv(c, v), ad: I.adLine(h, l, c, v), cmf: I.cmf(h, l, c, v, 20), mfi: I.mfi(h, l, c, v, 14),
    hi10: I.highest(h, 10), lo10: I.lowest(l, 10), hi250c: I.highest(c, 250), rv20: I.realisedVol(c, 20, 1),
  };
}

/** Highest / lowest / sum / mean of xs[from..to]; null when out of range or the window holds a gap. */
function win(xs: readonly Num[], from: number, to: number): { max: number; min: number; sum: number; mean: number; argmin: number } | null {
  if (from < 0 || to >= xs.length || to < from) return null;
  let max = -Infinity, min = Infinity, sum = 0, argmin = from;
  for (let i = from; i <= to; i++) {
    const x = xs[i];
    if (!ok(x)) return null;
    if (x > max) max = x;
    if (x < min) {
      min = x;
      argmin = i;
    }
    sum += x;
  }
  return { max, min, sum, mean: sum / (to - from + 1), argmin };
}
const at = (s: readonly Num[], i: number): number | null => (i >= 0 && i < s.length && ok(s[i]) ? (s[i] as number) : null);
const ratio = (a: number | null, b: number | null): number | null => (a != null && b != null && b > 0 ? a / b - 1 : null);
const retK = (c: readonly number[], t: number, k: number): number | null => (t - k >= 0 && c[t - k] > 0 && c[t] > 0 ? c[t] / c[t - k] - 1 : null);
const mapRet = (m: ReadonlyMap<string, number> | null, a: string | undefined, b: string | undefined): number | null => {
  if (!m || a == null || b == null) return null;
  const x = m.get(a);
  const y = m.get(b);
  return ok(x) && ok(y) && x > 0 ? y / x - 1 : null;
};

/** Index of the first bar on or after a day (bars.length when none). */
export function indexOnOrAfter(days: readonly string[], day: string): number {
  let lo = 0, hi = days.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (days[m] < day) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** The last report on or before the day and the next one after it. */
export function earningsAround(dates: readonly string[], day: string): { last: string | null; next: string | null } {
  let lo = 0, hi = dates.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (dates[m] <= day) lo = m + 1;
    else hi = m;
  }
  return { last: lo > 0 ? dates[lo - 1] : null, next: lo < dates.length ? dates[lo] : null };
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);

/** Turn of the month: the month's last session, or one of its first three (from the stock's own bars and the NYSE calendar). */
export function turnOfMonth(days: readonly string[], t: number): number {
  const d = days[t];
  if (nextSession(d).slice(0, 7) !== d.slice(0, 7)) return 1;
  return t >= 3 && days[t - 3].slice(0, 7) === d.slice(0, 7) ? 0 : 1;
}

/**
 * The feature vector at session t (order of FEATURES). NaN marks a value that cannot be read (too few bars, a gap, a
 * file that does not cover the stock); a model enters it as the training average.
 */
export function featuresAt(p: Prepared, t: number, ext: Ext): Float64Array {
  const out = new Float64Array(NF).fill(Number.NaN);
  const { days, open: o, high: h, low: l, close: c, volume: v } = p.bars;
  const set = (id: string, x: number | null | undefined) => {
    if (x != null && Number.isFinite(x)) out[FI[id]] = x;
  };
  const flag = (id: string, x: boolean | null) => {
    if (x != null) out[FI[id]] = x ? 1 : 0;
  };
  if (t < 0 || t >= c.length || !(c[t] > 0)) return out;
  const day = days[t];
  const a = at(p.atr, t);
  // ---- trend
  set("c_sma20", ratio(c[t], at(p.sma20, t)));
  set("sma20_50", ratio(at(p.sma20, t), at(p.sma50, t)));
  set("c_sma200", ratio(c[t], at(p.sma200, t)));
  set("sma50_200", ratio(at(p.sma50, t), at(p.sma200, t)));
  const mh = at(p.macdHist, t);
  set("macd_hist", mh == null ? null : mh / c[t]);
  {
    const h1 = at(p.hi10, t), h0 = at(p.hi10, t - 10), l1 = at(p.lo10, t), l0 = at(p.lo10, t - 10);
    flag("hh_hl", h1 == null || h0 == null || l1 == null || l0 == null ? null : h1 > h0 && l1 > l0);
    const sa = at(p.spanA, t), sb = at(p.spanB, t);
    if (sa != null && sb != null) set("ichi", c[t] > Math.max(sa, sb) ? 1 : c[t] < Math.min(sa, sb) ? -1 : 0);
    const ad = at(p.adx, t);
    set("adx14", ad == null ? null : ad / 100);
  }
  // ---- momentum
  const r14 = at(p.rsi14, t);
  set("rsi14", r14 == null ? null : r14 / 100);
  set("roc20", retK(c, t, 20));
  const r63 = retK(c, t, 63);
  const s63 = t >= 63 ? mapRet(ext.spy, days[t - 63], day) : null;
  const r126 = retK(c, t, 126);
  const s126 = t >= 126 ? mapRet(ext.spy, days[t - 126], day) : null;
  set("rs63", r63 != null && s63 != null ? r63 - s63 : null);
  set("rs126", r126 != null && s126 != null ? r126 - s126 : null);
  const sec63 = t >= 63 ? mapRet(ext.sector, days[t - 63], day) : null;
  set("sec_rs63", sec63 != null && s63 != null ? sec63 - s63 : null);
  set("stk_sec63", r63 != null && sec63 != null ? r63 - sec63 : null);
  set("hi250", ratio(c[t], at(p.hi250c, t)));
  {
    let cross: boolean | null = null;
    for (let k = t - 2; k <= t; k++) {
      const m1 = at(p.macd, k), s1 = at(p.macdSig, k), m0 = at(p.macd, k - 1), s0 = at(p.macdSig, k - 1);
      if (m1 == null || s1 == null || m0 == null || s0 == null) continue;
      cross = (cross ?? false) || (m1 > s1 && m0 <= s0);
    }
    flag("macd_cross", cross);
    const v10 = win(v, t - 9, t), v50 = win(v, t - 49, t);
    set("vol_trend", v10 && v50 && v50.mean > 0 ? v10.mean / v50.mean - 1 : null);
  }
  // ---- reversal
  const r2 = at(p.rsi2, t);
  set("rsi2", r2 == null ? null : r2 / 100);
  set("pct_b", at(p.pctB, t));
  {
    const r5 = retK(c, t, 5);
    const s5 = t >= 5 ? mapRet(ext.spy, days[t - 5], day) : null;
    set("ret5_x", r5 != null && s5 != null ? r5 - s5 : null);
    const hw = win(h, t - 59, t), lw = win(l, t - 59, t);
    if (hw && lw) set("fib_depth", hw.max > lw.min ? (hw.max - c[t]) / (hw.max - lw.min) : 0);
    flag("rev_bar", reversalBar(p.bars, t));
    const c1 = win(c, t - 4, t), c0 = win(c, t - 25, t - 5), q1 = win(p.rsi14, t - 4, t), q0 = win(p.rsi14, t - 25, t - 5);
    flag("rsi_div", c1 && c0 && q1 && q0 ? c1.min < c0.min && q1.min > q0.min : null);
    const share = (n: number): number | null => {
      if (t - n < 0) return null;
      let dn = 0, all = 0;
      for (let k = t - n + 1; k <= t; k++) {
        const x = v[k];
        if (!ok(x)) return null;
        all += x;
        if (c[k] < c[k - 1]) dn += x;
      }
      return all > 0 ? dn / all : null;
    };
    const s5v = share(5), s20v = share(20);
    set("dn_vol", s5v != null && s20v != null ? s5v - s20v : null);
    if (lw) {
      const from = lw.argmin;
      const av = I.anchoredVwap(h.slice(from, t + 1), l.slice(from, t + 1), c.slice(from, t + 1), v.slice(from, t + 1), 0);
      set("avwap", ratio(c[t], av[av.length - 1] ?? null));
    }
  }
  // ---- breakout
  set("bbw_pct", at(p.bbwPct, t));
  set("atr_ratio", ratio(a, at(p.atr, t - 20)));
  {
    const rng = (k: number): number | null => {
      const hh = at(p.hi10, t - 10 * k), ll = at(p.lo10, t - 10 * k);
      return hh != null && ll != null ? hh - ll : null;
    };
    const r = [rng(0), rng(1), rng(2), rng(3)];
    if (r[0] != null && r[1] != null) {
      let n = 0;
      while (n < 3 && r[n] != null && r[n + 1] != null && (r[n] as number) < (r[n + 1] as number)) n++;
      set("nr_seq", n);
    }
    const hp20 = win(h, t - 20, t - 1);
    set("don20", hp20 && a != null && a > 0 ? (c[t] - hp20.max) / a : null);
    const h55 = win(h, t - 54, t), l55 = win(l, t - 54, t);
    if (h55 && l55) set("don55_pos", h55.max > l55.min ? (c[t] - l55.min) / (h55.max - l55.min) : 0.5);
    const vp = win(v, t - 50, t - 1);
    set("vol_ratio", vp && vp.mean > 0 && ok(v[t]) ? (v[t] as number) / vp.mean : null);
    set("touches", touches(p.bars, t));
    set("cmf20", at(p.cmf, t));
    const mf = at(p.mfi, t);
    set("mfi14", mf == null ? null : mf / 100);
    const v20 = win(v, t - 19, t);
    const ob1 = at(p.obv, t), ob0 = at(p.obv, t - 20), ad1 = at(p.ad, t), ad0 = at(p.ad, t - 50);
    set("obv_slope", v20 && v20.sum > 0 && ob1 != null && ob0 != null ? (ob1 - ob0) / v20.sum : null);
    // 50 bars, not 20: the 20-bar change in the A/D line over 20-bar volume IS Chaikin Money Flow (20).
    const v50s = win(v, t - 49, t);
    set("ad_slope", v50s && v50s.sum > 0 && ad1 != null && ad0 != null ? (ad1 - ad0) / v50s.sum : null);
    if (v20 && t - 20 >= 0) {
      let up = 0, dn = 0;
      for (let k = t - 19; k <= t; k++) {
        if (c[k] > c[k - 1]) up += v[k] as number;
        else if (c[k] < c[k - 1]) dn += v[k] as number;
      }
      set("updown_vol", Math.log((1 + up) / (1 + dn)));
    }
  }
  // ---- catalyst
  {
    const e = earningsAround(ext.earnings, day);
    flag("earn_next", e.next != null && daysBetween(day, e.next) <= 14);
    let since = 63;
    let react = 0;
    let evol = 0;
    if (e.last != null) {
      const d = indexOnOrAfter(days, e.last);
      if (d <= t) {
        since = Math.min(63, t - d);
        if (t - d <= 20 && d + 1 <= t && d >= 1 && c[d - 1] > 0) {
          react = c[d + 1] / c[d - 1] - 1;
          const vb = win(v, d - 50, d - 1);
          evol = vb && vb.mean > 0 && ok(v[d]) && ok(v[d + 1]) ? Math.max(v[d] as number, v[d + 1] as number) / vb.mean : Number.NaN;
        }
      }
    }
    if (!ext.earningsPastUnknown) {
      set("earn_since", since / 63);
      set("earn_react", react);
      set("earn_vol", evol);
    }
    set("gap", t >= 1 && ok(o[t]) && c[t - 1] > 0 ? (o[t] as number) / c[t - 1] - 1 : null);
    if (ext.svShort && ext.svTotal) {
      const share = (from: number, to: number, need: number): number | null => {
        let s = 0, n = 0;
        for (let k = Math.max(0, from); k <= to; k++) {
          const sh = ext.svShort![k], tot = ext.svTotal![k];
          if (ok(sh) && ok(tot) && tot > 0) {
            s += sh / tot;
            n++;
          }
        }
        return n >= need ? s / n : null;
      };
      const s5 = share(t - 5, t - 1, 3), s20 = share(t - 25, t - 6, 10);
      set("sv_ratio", s5);
      set("sv_chg", s5 != null && s20 != null ? s5 - s20 : null);
    }
    const si = ext.si?.(day) ?? null;
    if (si) {
      set("dtc", si.dtc != null && si.dtc >= 0 ? Math.log(1 + si.dtc) : null);
      set("si_chg", si.chg);
    }
    if (t >= 20) {
      let s = 0, n = 0;
      for (let k = t - 19; k <= t; k++) {
        const m = mapRet(ext.spy, days[k - 1], days[k]);
        if (m == null || !(m < 0) || !(c[k - 1] > 0)) continue;
        s += c[k] / c[k - 1] - 1 - m;
        n++;
      }
      set("down_day_hold", n >= 3 ? s / n : null);
    }
  }
  // ---- context
  const mk = ext.market(day);
  if (mk) {
    set("spy_200", mk.spy200);
    set("spy_20", mk.spy20);
    set("vix_ln", mk.vixLn);
    set("vix_5", mk.vix5);
    set("credit20", mk.credit20);
    set("rates20", mk.rates20);
    set("breadth50", mk.breadth50);
  }
  set("tom", turnOfMonth(days, t));
  set("atr_pct", a != null ? a / c[t] : null);
  {
    let s = 0;
    let full = t >= 19;
    for (let k = t - 19; full && k <= t; k++) {
      if (!ok(v[k])) full = false;
      else s += c[k] * (v[k] as number);
    }
    set("ln_dv", full && s > 0 ? Math.log(s / 20) : null);
  }
  set("rv20", at(p.rv20, t));
  return out;
}

/** An up close in the top 40% of the bar's range, above yesterday's close, after a down close. */
export function reversalBar(b: Bars2, t: number): boolean | null {
  if (t < 2) return null;
  const o = b.open[t], h = b.high[t], l = b.low[t];
  if (!ok(o) || !ok(h) || !ok(l)) return null;
  const c = b.close;
  return c[t] > o && h > l && (c[t] - l) / (h - l) >= 0.6 && c[t] > c[t - 1] && c[t - 1] < c[t - 2];
}

/** Separate touches of the ceiling: runs of bars in t-50..t-4 whose high is within 1% of the highest high of t-50..t-1. Capped at 5. */
export function touches(b: Bars2, t: number): number | null {
  const w = win(b.high, t - 50, t - 1);
  if (!w) return null;
  let n = 0;
  let inRun = false;
  for (let k = t - 50; k <= t - 4; k++) {
    const hit = (b.high[k] as number) >= 0.99 * w.max;
    if (hit && !inRun) n++;
    inRun = hit;
  }
  return Math.min(5, n);
}

export type Qualify2 = { ok: boolean; atr: number | null; dollarVolume: number | null; why: string | null };

/** The universe rule at t: 252 bars, close at least $5, $20M a day over 20 sessions, a positive ATR(14). */
export function qualifies2(p: Prepared, t: number, minBars: number = R2.minBars): Qualify2 {
  const c = p.bars.close;
  const a = at(p.atr, t);
  let dv: number | null = null;
  if (t >= 19) {
    let s = 0;
    let full = true;
    for (let k = t - 19; k <= t; k++) {
      const v = p.bars.volume[k];
      if (!ok(v)) {
        full = false;
        break;
      }
      s += c[k] * v;
    }
    dv = full ? s / 20 : null;
  }
  if (t + 1 < minBars) return { ok: false, atr: a, dollarVolume: dv, why: "too little history" };
  if (!(c[t] >= R2.minPrice)) return { ok: false, atr: a, dollarVolume: dv, why: "under $5" };
  if (dv == null || dv < R2.minDollarVolume) return { ok: false, atr: a, dollarVolume: dv, why: "under $20M a day" };
  if (a == null || !(a > 0)) return { ok: false, atr: a, dollarVolume: dv, why: "no ATR" };
  return { ok: true, atr: a, dollarVolume: dv, why: null };
}

// ------------------------------------------------------------------ the strategy families

export type Family2Id = "F1" | "F2" | "F3" | "F4" | "F5" | "F6" | "F7" | "F10" | "F11" | "FLAG";
export type Family2 = { id: Family2Id; n: number; name: string; rule: string; hold: number; engine: EngineId };

export const FAMILIES2: readonly Family2[] = [
  { id: "F1", n: 1, name: "Momentum and trend", rule: "Close above its 20-day average, 20-day above 50-day, RSI(14) 50-70, 10-day volume above 50-day, higher highs and lows, MACD crossed up within 3 bars, beating SPY over 63 sessions", hold: 20, engine: "trend" },
  { id: "F2", n: 2, name: "Breakout through a tested ceiling", rule: "Close above the 50-day high, which was touched at least twice before, on 1.5x usual volume, after bands in their narrowest fifth of the year within the last 5 sessions", hold: 15, engine: "breakout" },
  { id: "F3", n: 3, name: "Pullback to the average in an uptrend", rule: "50-day above 200-day and close above the 200-day; the low came within 1% of the 20- or 50-day average; RSI(14) 40-50; selling volume falling; a reversal bar", hold: 10, engine: "reversal" },
  { id: "F4", n: 4, name: "Oversold, then a reversal bar", rule: "RSI(14) under 30 today or yesterday, yesterday's close under the lower Bollinger band or 10% under the 20-day average, and a reversal bar today", hold: 10, engine: "reversal" },
  { id: "F5", n: 5, name: "Strongest stocks in the strongest sectors", rule: "Its sector fund is one of the three strongest against SPY over 63 sessions (and ahead of SPY), the stock is in its sector's top tenth over 63 sessions, above its 50-day average", hold: 20, engine: "momentum" },
  { id: "F6", n: 6, name: "Quiet accumulation", rule: "Chaikin Money Flow above 0, on-balance volume up over 20 sessions and the A/D line up over 50, more volume on up days than down days, and price within 5% of where it was 20 sessions ago", hold: 20, engine: "breakout" },
  { id: "F7", n: 7, name: "Volatility contraction, then the break", rule: "Yesterday: two or more successively narrower 10-day ranges, ATR lower than 20 sessions ago, bands in their narrowest fifth within 5 sessions, 10-day volume under 50-day, above the 50-day average, beating SPY over 63 sessions. Today: a close above the 10-day high on 1.5x usual volume", hold: 15, engine: "breakout" },
  { id: "F10", n: 10, name: "Earnings drift", rule: "Reported within the last 3 sessions, the two report sessions rose 5% or more on 2x usual volume, and today's close holds at or above the close after the report", hold: 20, engine: "catalyst" },
  { id: "F11", n: 11, name: "Short squeeze with confirmation", rule: "5 or more days to cover on the newest published FINRA report with short interest not falling, a close above the 20-day high on 1.5x usual volume, and a catalyst (a report within the last 10 sessions or a 3% gap up today)", hold: 10, engine: "catalyst" },
  { id: "FLAG", n: 0, name: "The combination: contraction, accumulation, strength and a catalyst ahead", rule: "Bands in their narrowest fifth of the year, ATR lower than 20 sessions ago, Chaikin Money Flow above 0, on-balance volume rising, beating SPY over 63 sessions, above the 50-day average, and earnings due within 14 days", hold: 20, engine: "breakout" },
];
export const family2Of = (id: string): Family2 | undefined => FAMILIES2.find((f) => f.id === id);

/** Cross-sectional readings a caller supplies for F5: the sector's rank by sec_rs63 among the sector funds (1 = strongest) and the stock's percentile by 63-session return among its sector's stocks that day. */
export type CrossSection = { sectorRank: number | null; stockPct: number | null };

const g = (f: Float64Array, id: string): number => f[FI[id]];
const minOver = (s: readonly Num[], from: number, to: number): number | null => {
  let m: number | null = null;
  for (let k = Math.max(0, from); k <= to; k++) {
    const x = s[k];
    if (ok(x) && (m == null || x < m)) m = x;
  }
  return m;
};

/**
 * Whether a family's rule holds at t. `f` is featuresAt(p, t, ext); `fPrev` is featuresAt(p, t - 1, ext) (F7 reads
 * yesterday's set-up). A reading that is missing makes the rule false.
 */
export function fires(id: Family2Id, p: Prepared, t: number, f: Float64Array, fPrev: Float64Array | null, xs: CrossSection | null): boolean {
  const { high: h, close: c, volume: v } = p.bars;
  const volX = g(f, "vol_ratio");
  switch (id) {
    case "F1":
      return g(f, "c_sma20") > 0 && g(f, "sma20_50") > 0 && g(f, "rsi14") >= 0.5 && g(f, "rsi14") <= 0.7 && g(f, "vol_trend") > 0 && g(f, "hh_hl") === 1 && g(f, "macd_cross") === 1 && g(f, "rs63") > 0;
    case "F2": {
      const hp = win(h, t - 50, t - 1);
      const tight = minOver(p.bbwPct, t - 5, t - 1);
      return hp != null && c[t] > hp.max && g(f, "touches") >= 2 && volX >= 1.5 && tight != null && tight <= 0.2;
    }
    case "F3": {
      const s20 = at(p.sma20, t), s50 = at(p.sma50, t), lo = at(p.bars.low, t);
      if (s20 == null || s50 == null || lo == null) return false;
      const near = lo <= s20 * 1.01 || lo <= s50 * 1.01;
      return g(f, "sma50_200") > 0 && g(f, "c_sma200") > 0 && near && c[t] >= s50 * 0.98 && g(f, "rsi14") >= 0.4 && g(f, "rsi14") <= 0.5 && g(f, "dn_vol") < 0 && g(f, "rev_bar") === 1;
    }
    case "F4": {
      const rNow = at(p.rsi14, t), rPrev = at(p.rsi14, t - 1), lb = at(p.bbLower, t - 1), s20 = at(p.sma20, t - 1);
      if (rNow == null || rPrev == null || lb == null || s20 == null) return false;
      return g(f, "rev_bar") === 1 && Math.min(rNow, rPrev) < 30 && (c[t - 1] < lb || c[t - 1] / s20 - 1 <= -0.1);
    }
    case "F5":
      return xs != null && xs.sectorRank != null && xs.sectorRank <= 3 && g(f, "sec_rs63") > 0 && xs.stockPct != null && xs.stockPct >= 0.9 && ratioPos(c[t], at(p.sma50, t));
    case "F6":
      return g(f, "cmf20") > 0 && g(f, "obv_slope") > 0 && g(f, "ad_slope") > 0 && g(f, "updown_vol") > 0 && Math.abs(g(f, "roc20")) <= 0.05;
    case "F7": {
      if (!fPrev) return false;
      const tight = minOver(p.bbwPct, t - 5, t - 1);
      const hp = win(h, t - 10, t - 1);
      const setUp = g(fPrev, "nr_seq") >= 2 && g(fPrev, "atr_ratio") < 0 && tight != null && tight <= 0.2 && g(fPrev, "vol_trend") < 0 && ratioPos(c[t - 1], at(p.sma50, t - 1)) && g(fPrev, "rs63") > 0;
      return setUp && hp != null && c[t] > hp.max && volX >= 1.5;
    }
    case "F10": {
      const since = Math.round(g(f, "earn_since") * 63);
      if (!(since >= 1 && since <= 3)) return false;
      const d = t - since;
      return g(f, "earn_react") >= 0.05 && g(f, "earn_vol") >= 2 && c[t] >= c[d + 1];
    }
    case "F11": {
      const hp = win(h, t - 20, t - 1);
      const dtc = Math.exp(g(f, "dtc")) - 1;
      const since = Math.round(g(f, "earn_since") * 63);
      const catalyst = since <= 10 || g(f, "gap") >= 0.03;
      return dtc >= 5 && g(f, "si_chg") >= 0 && hp != null && c[t] > hp.max && volX >= 1.5 && catalyst;
    }
    case "FLAG":
      return g(f, "bbw_pct") <= 0.2 && g(f, "atr_ratio") < 0 && g(f, "cmf20") > 0 && g(f, "obv_slope") > 0 && g(f, "rs63") > 0 && ratioPos(c[t], at(p.sma50, t)) && g(f, "earn_next") === 1;
  }
  void v;
  return false;
}
const ratioPos = (a: number | null, b: number | null) => a != null && b != null && a > b;

/**
 * The confirmation layer (family 12, institutional accumulation): not a tested signal. True when the stock held up on
 * SPY's down days and traded more volume on up days than down days over 20 sessions. 13F changes and the dark-pool
 * share have no point-in-time history on file, so they are not part of it.
 */
export const confirmation = (f: Float64Array): boolean => g(f, "down_day_hold") > 0 && g(f, "updown_vol") > 0;

// ------------------------------------------------------------------ the fixed-weight checklist (not fitted)

export type ChecklistPart = { id: string; name: string; max: number; got: number; items: Array<{ text: string; ok: boolean; pts: number }> };
export const CHECKLIST_BANDS = [{ min: 80, name: "80 or more" }, { min: 65, name: "65 to 79" }, { min: 0, name: "under 65" }] as const;

/** The owner's illustrative 100-point score: fixed weights, every item 5 points, nothing fitted. Derivatives (5) has no per-stock options history on file and scores 0 for every stock, so the most a stock can get is 95. */
export function checklist(f: Float64Array): { score: number; parts: ChecklistPart[] } {
  const part = (id: string, name: string, items: Array<[string, boolean]>, max = items.length * 5): ChecklistPart => {
    const it = items.map(([text, okk]) => ({ text, ok: okk, pts: okk ? 5 : 0 }));
    return { id, name, max, got: it.reduce((s, x) => s + x.pts, 0), items: it };
  };
  const parts: ChecklistPart[] = [
    part("trend", "Trend", [["Close above the 20-day average", g(f, "c_sma20") > 0], ["20-day above the 50-day", g(f, "sma20_50") > 0], ["50-day above the 200-day", g(f, "sma50_200") > 0], ["Close above the 200-day average", g(f, "c_sma200") > 0]]),
    part("momentum", "Momentum", [["RSI(14) between 50 and 70", g(f, "rsi14") >= 0.5 && g(f, "rsi14") <= 0.7], ["MACD above its signal", g(f, "macd_hist") > 0], ["Up over 20 sessions", g(f, "roc20") > 0]]),
    part("volume", "Volume accumulation", [["Chaikin Money Flow above 0", g(f, "cmf20") > 0], ["On-balance volume rising", g(f, "obv_slope") > 0], ["More volume on up days", g(f, "updown_vol") > 0]]),
    part("breakout", "Breakout potential", [["Bands in their narrowest fifth of the year", g(f, "bbw_pct") <= 0.2], ["Within 2 ATR of its 20-day high", g(f, "don20") >= -2], ["ATR lower than 20 sessions ago", g(f, "atr_ratio") < 0]]),
    part("rs", "Relative strength", [["Beating SPY over 63 sessions", g(f, "rs63") > 0], ["Beating its sector, and the sector beating SPY", g(f, "stk_sec63") > 0 && g(f, "sec_rs63") > 0]]),
    part("catalyst", "Catalyst", [["Earnings due within 14 days", g(f, "earn_next") === 1], ["Rose 3% or more on a report in the last 20 sessions", g(f, "earn_react") >= 0.03]]),
    part("market", "Market conditions", [["SPY above its 200-day average", g(f, "spy_200") > 0], ["VIX under 20", g(f, "vix_ln") < Math.log(20)]]),
    part("derivatives", "Derivatives", [["Options readings (no per-stock history on file: not scored)", false]], 5),
  ];
  return { score: parts.reduce((s, x) => s + x.got, 0), parts };
}
export const checklistBand = (score: number): string => (score >= 80 ? "80 or more" : score >= 65 ? "65 to 79" : "under 65");

// ------------------------------------------------------------------ logistic regression (typed arrays)

export type Logit = { names: string[]; mu: number[]; sd: number[]; beta: number[] };
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
export const logitOf = (p: number) => {
  const q = Math.min(1 - 1e-9, Math.max(1e-9, p));
  return Math.log(q / (1 - q));
};

/** Solve A x = b (Gaussian elimination with partial pivoting); null when singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (!(Math.abs(M[piv][c]) > 1e-12)) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

/**
 * Logistic regression, the same method as model-eval.ts logisticModel (features standardised on the training rows, a
 * missing value entered as the training mean, L2 = `l2` on the slopes, Newton-Raphson), on a row-major matrix; a
 * standardised value is clipped to +/- `clip` so one extreme bar cannot dominate. `rows` picks the training rows.
 */
export function fitLogit(names: readonly string[], X: ArrayLike<number>, k: number, y: ArrayLike<number>, rows: ArrayLike<number>, opts: { l2?: number; clip?: number; iters?: number } = {}): Logit | null {
  const l2 = opts.l2 ?? R2.l2;
  const clip = opts.clip ?? R2.clipZ;
  const n = rows.length;
  if (n < k + 2) return null;
  const mu = new Array<number>(k).fill(0);
  const sd = new Array<number>(k).fill(1);
  for (let j = 0; j < k; j++) {
    let s = 0, m = 0;
    for (let r = 0; r < n; r++) {
      const x = X[rows[r] * k + j];
      if (Number.isFinite(x)) {
        s += x;
        m++;
      }
    }
    const mean = m ? s / m : 0;
    let ss = 0;
    for (let r = 0; r < n; r++) {
      const x = X[rows[r] * k + j];
      if (Number.isFinite(x)) ss += (x - mean) * (x - mean);
    }
    mu[j] = mean;
    const sdev = m > 1 ? Math.sqrt(ss / (m - 1)) : 0;
    sd[j] = sdev > 0 ? sdev : 1;
  }
  const Z = new Float64Array(n * k);
  let ybar = 0;
  for (let r = 0; r < n; r++) {
    ybar += y[rows[r]] ? 1 : 0;
    for (let j = 0; j < k; j++) {
      const x = X[rows[r] * k + j];
      Z[r * k + j] = Number.isFinite(x) ? Math.max(-clip, Math.min(clip, (x - mu[j]) / sd[j])) : 0;
    }
  }
  ybar /= n;
  const d = k + 1;
  const beta = new Array<number>(d).fill(0);
  beta[0] = logitOf(ybar);
  for (let it = 0; it < (opts.iters ?? 50); it++) {
    const grad = new Array<number>(d).fill(0);
    const H = Array.from({ length: d }, () => new Array<number>(d).fill(0));
    for (let j = 1; j < d; j++) {
      grad[j] -= l2 * beta[j];
      H[j][j] += l2;
    }
    for (let r = 0; r < n; r++) {
      let eta = beta[0];
      for (let j = 0; j < k; j++) eta += beta[j + 1] * Z[r * k + j];
      const p = sigmoid(eta);
      const res = (y[rows[r]] ? 1 : 0) - p;
      const w = p * (1 - p);
      grad[0] += res;
      H[0][0] += w;
      for (let a = 0; a < k; a++) {
        const za = Z[r * k + a];
        if (za === 0) continue;
        grad[a + 1] += res * za;
        H[0][a + 1] += w * za;
        const wz = w * za;
        for (let b = a; b < k; b++) H[a + 1][b + 1] += wz * Z[r * k + b];
      }
    }
    for (let a = 0; a < d; a++) for (let b = 0; b < a; b++) H[a][b] = H[b][a];
    const step = solve(H, grad);
    if (!step) break;
    let big = 0;
    for (let j = 0; j < d; j++) {
      beta[j] += step[j];
      big = Math.max(big, Math.abs(step[j]));
    }
    if (big < 1e-9) break;
  }
  return { names: [...names], mu, sd, beta };
}

/** Log-odds of one row (values in the model's own feature order). */
export function logitScore(m: Logit, x: ArrayLike<number>, offset = 0, clip: number = R2.clipZ): number {
  let eta = m.beta[0];
  for (let j = 0; j < m.names.length; j++) {
    const v = x[offset + j];
    if (Number.isFinite(v)) eta += m.beta[j + 1] * Math.max(-clip, Math.min(clip, (v - m.mu[j]) / m.sd[j]));
  }
  return eta;
}
export const logitP = (m: Logit, x: ArrayLike<number>, offset = 0) => sigmoid(logitScore(m, x, offset));

/** A step function fitted by isotonic regression (harness.ts isotonicFit), kept as plain numbers. */
export type Iso = { knots: number[]; values: number[] };
export function isoApply(iso: Iso | null, p: number): number {
  if (!iso || !iso.knots.length) return p;
  const { knots, values } = iso;
  let lo = 0, hi = knots.length - 1;
  if (p >= knots[hi]) return values[hi];
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (knots[m] >= p) hi = m;
    else lo = m + 1;
  }
  return values[lo];
}

// ------------------------------------------------------------------ the frozen model the live step scores with

export type EngineModel = { id: EngineId; names: string[]; logit: Logit; gbt: GbtModel | null; use: "logit" | "gbt" };
export type HorizonModel = { id: string; label: string; logit: Logit; iso: Iso | null; baseRate: number };
export type FrozenModel = {
  trainedThrough: string;
  rows: number;
  baseline: Logit;
  baselineIso: Iso | null;
  engines: EngineModel[];
  /** Inputs: the five engines' log-odds (ENGINES order), then STACK_CONTEXT. */
  stack: Logit;
  iso: Iso | null;
  horizons: HorizonModel[];
  /** Expected 20-session return: ridge weights on standardised HORIZON_FEATURES (intercept first), and the 10% / 90% points of training residuals in units of ATR% x sqrt(20). */
  ret: { mu: number[]; sd: number[]; w: number[]; q10: number; q90: number } | null;
  /** HAR: ln(RV20 ahead) = b0 + b1 ln RV1 + b2 ln RV5 + b3 ln RV22. */
  har: number[] | null;
};

const pick = (f: ArrayLike<number>, names: readonly string[]) => names.map((nm) => f[FI[nm]]);

/** The baseline (close-only) chance. */
export function baselineP(m: FrozenModel, f: ArrayLike<number>): number {
  return isoApply(m.baselineIso, logitP(m.baseline, pick(f, BASELINE)));
}

/** Each engine's log-odds for one feature vector. */
export function engineLogits(m: FrozenModel, f: ArrayLike<number>): number[] {
  return m.engines.map((e) => {
    const x = pick(f, e.names);
    if (e.use === "gbt" && e.gbt) return gbtPredict(e.gbt, x, 1, x.length)[0];
    return logitScore(e.logit, x);
  });
}

export type Scored = { p: number; raw: number; engines: Array<{ id: EngineId; p: number }>; reasons: string[]; against: string[] };

/** The ensemble's chance for one feature vector, each engine's own chance and the three inputs pushing it most (plain words). */
export function score(m: FrozenModel, f: ArrayLike<number>): Scored {
  const el = engineLogits(m, f);
  const x = [...el, ...pick(f, STACK_CONTEXT)];
  const raw = logitP(m.stack, x);
  // Contributions to the ensemble's log-odds: stack weight on the engine x the engine's own weight x the feature's z.
  const contrib: Array<{ id: string; c: number; z: number }> = [];
  m.engines.forEach((e, k) => {
    const wStack = m.stack.beta[k + 1] / m.stack.sd[k];
    e.names.forEach((nm, j) => {
      const v = f[FI[nm]];
      if (!Number.isFinite(v)) return;
      const z = Math.max(-R2.clipZ, Math.min(R2.clipZ, (v - e.logit.mu[j]) / e.logit.sd[j]));
      contrib.push({ id: nm, c: wStack * e.logit.beta[j + 1] * z, z });
    });
  });
  // Market-wide readings move every stock's chance the same way on a day, so they are not a reason for one stock:
  // only the stock's own context readings (its swing size and liquidity) can be named.
  STACK_CONTEXT.forEach((nm, j) => {
    if (!OWN_CONTEXT.includes(nm)) return;
    const k = m.engines.length + j;
    const v = f[FI[nm]];
    if (!Number.isFinite(v)) return;
    const z = Math.max(-R2.clipZ, Math.min(R2.clipZ, (v - m.stack.mu[k]) / m.stack.sd[k]));
    contrib.push({ id: nm, c: m.stack.beta[k + 1] * z, z });
  });
  const words = (x2: { id: string; z: number }) => (x2.z >= 0 ? FEATURES[FI[x2.id]].hi : FEATURES[FI[x2.id]].lo);
  const sorted = contrib.filter((x2) => Math.abs(x2.c) > 1e-6).sort((a, b) => b.c - a.c);
  return {
    p: isoApply(m.iso, raw),
    raw,
    engines: m.engines.map((e, k) => ({ id: e.id, p: sigmoid(el[k]) })),
    reasons: sorted.filter((x2) => x2.c > 0).slice(0, 3).map(words),
    against: sorted.filter((x2) => x2.c < 0).slice(-2).reverse().map(words),
  };
}

// ------------------------------------------------------------------ labels (grading only)

/** The trade every swing2 figure is scored as: entry at the next close, 2 ATR stop, 3 ATR target on closes, `hold` sessions, 0.5% round trip (swing-rules.ts tradeAt with ATR(14, Wilder) at t). */
export const trade2 = (days: readonly string[], close: readonly number[], t: number, atrValue: number, hold: number = R2.hold): Trade | null => tradeAt(days, close, t, atrValue, hold);

export const HORIZON_TARGETS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "up1", label: "Higher 1 session on" },
  { id: "up3", label: "Higher 3 sessions on" },
  { id: "up5", label: "Higher 5 sessions on" },
  { id: "up10", label: "Higher 10 sessions on" },
  { id: "up20", label: "Higher 20 sessions on" },
  { id: "hit3", label: "Closes 3% or more higher within 20 sessions" },
  { id: "hit5", label: "Closes 5% or more higher within 20 sessions" },
  { id: "hit10", label: "Closes 10% or more higher within 20 sessions" },
  { id: "dd3", label: "Closes 3% or more lower within 20 sessions" },
  { id: "dd5", label: "Closes 5% or more lower within 20 sessions" },
  { id: "dd10", label: "Closes 10% or more lower within 20 sessions" },
];

/** Outcomes after a decision at t, all from the entry close(t+1): null when the 20-session window is not covered. */
export function horizonLabels(close: readonly number[], t: number): { y: Record<string, 0 | 1>; r20: number; rv20: number; toTarget: Record<string, number | null> } | null {
  const e = t + 1;
  const last = e + 20;
  if (last > close.length - 1 || !(close[e] > 0)) return null;
  const E = close[e];
  let hi = -Infinity, lo = Infinity, rv = 0;
  const first: Record<string, number | null> = { hit3: null, hit5: null, hit10: null };
  for (let k = e + 1; k <= last; k++) {
    hi = Math.max(hi, close[k]);
    lo = Math.min(lo, close[k]);
    const lr = Math.log(close[k] / close[k - 1]);
    rv += lr * lr;
    for (const [id, x] of [["hit3", 0.03], ["hit5", 0.05], ["hit10", 0.1]] as const) if (first[id] == null && close[k] >= E * (1 + x)) first[id] = k - e;
  }
  const b = (x: boolean): 0 | 1 => (x ? 1 : 0);
  return {
    y: {
      up1: b(close[e + 1] > E), up3: b(close[e + 3] > E), up5: b(close[e + 5] > E), up10: b(close[e + 10] > E), up20: b(close[e + 20] > E),
      hit3: b(hi >= E * 1.03), hit5: b(hi >= E * 1.05), hit10: b(hi >= E * 1.1),
      dd3: b(lo <= E * 0.97), dd5: b(lo <= E * 0.95), dd10: b(lo <= E * 0.9),
    },
    r20: close[last] / E - 1,
    rv20: rv,
    toTarget: first,
  };
}

/** ln RV over the last n sessions' squared log returns ending at t (HAR inputs); null without n returns. */
export function lnRv(close: readonly number[], t: number, n: number): number | null {
  if (t - n < 0) return null;
  let s = 0;
  for (let k = t - n + 1; k <= t; k++) {
    if (!(close[k] > 0) || !(close[k - 1] > 0)) return null;
    const lr = Math.log(close[k] / close[k - 1]);
    s += lr * lr;
  }
  return Math.log(s / n + 1e-10);
}

/** The SPDR sector fund for a Nasdaq-screener sector name (the site's universe files), or null. */
export function sectorFund(sector: string | null | undefined): string | null {
  switch ((sector ?? "").trim()) {
    case "Technology": return "XLK";
    case "Health Care": return "XLV";
    case "Finance": return "XLF";
    case "Consumer Discretionary": return "XLY";
    case "Consumer Staples": return "XLP";
    case "Industrials": return "XLI";
    case "Energy": return "XLE";
    case "Utilities": return "XLU";
    case "Real Estate": return "XLRE";
    case "Basic Materials": return "XLB";
    case "Telecommunications": return "XLC";
    default: return null;
  }
}
export const SECTOR_FUNDS = ["XLK", "XLV", "XLF", "XLY", "XLP", "XLI", "XLE", "XLU", "XLRE", "XLB", "XLC"] as const;

/** Market context of every day from SPY, VIX, HYG, IEF and 10-year yield closes (each a day -> close map) and the day's breadth. */
export function marketDays(src: { spy: ReadonlyArray<readonly [string, number]>; vix: ReadonlyMap<string, number>; hyg: ReadonlyMap<string, number>; ief: ReadonlyMap<string, number>; tnx: ReadonlyMap<string, number>; breadth: ReadonlyMap<string, number> }): Map<string, MarketDay> {
  const out = new Map<string, MarketDay>();
  const days = src.spy.map((x) => x[0]);
  const c = src.spy.map((x) => x[1]);
  const s200 = I.sma(c, 200);
  const back = (m: ReadonlyMap<string, number>, i: number, k: number): [number, number] | null => {
    if (i - k < 0) return null;
    const a = m.get(days[i - k]);
    const b = m.get(days[i]);
    return ok(a) && ok(b) && a > 0 ? [a, b] : null;
  };
  for (let i = 0; i < days.length; i++) {
    const vx = src.vix.get(days[i]);
    const v5 = back(src.vix, i, 5);
    const hy = back(src.hyg, i, 20);
    const ie = back(src.ief, i, 20);
    const tn = back(src.tnx, i, 20);
    out.set(days[i], {
      spy200: s200[i] != null ? c[i] / (s200[i] as number) - 1 : null,
      spy20: i >= 20 ? c[i] / c[i - 20] - 1 : null,
      vixLn: ok(vx) && vx > 0 ? Math.log(vx) : null,
      vix5: v5 ? v5[1] / v5[0] - 1 : null,
      credit20: hy && ie ? hy[1] / hy[0] - ie[1] / ie[0] : null,
      rates20: tn ? tn[1] - tn[0] : null,
      breadth50: src.breadth.get(days[i]) ?? null,
    });
  }
  return out;
}
