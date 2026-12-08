/**
 * The five swing setup families of register entries 2026-12-08-swing-setups-history and -forward, as exact rules
 * (swing round, 2026-12-08). The history script (scripts/backtest-swing.mjs), the nightly collector step
 * (swing.server.ts) and the forward grader all import these functions; none copies them, so the list a visitor sees is
 * the rule that was tested.
 *
 * A setup is a rule with an entry, a holding window, a reference stop and a reference target, so its history can be
 * scored as trades. The stop and target are DESCRIPTIVE levels (owner D5: risk lines), never orders.
 *
 * Pure: no database, no network, no clock. Every function reads bars up to and including session t only; the trade
 * functions read the closes after t and are used only for grading.
 */

export type FamilyId = "P" | "V" | "G" | "M" | "RS";

export type Family = {
  id: FamilyId;
  /** The family's name on the page. */
  name: string;
  /** What the rule asks for, in plain words. */
  rule: string;
  /** Holding window in sessions after the entry close. */
  hold: number;
  /** Which parts the rule reads (the live step reads open/high/low/volume only for stocks whose closes already trigger). */
  needsOhlcv: boolean;
};

export const FAMILIES: readonly Family[] = [
  { id: "P", name: "Pullback in an uptrend", rule: "Above its 200-day average, 50-day above 200-day, and a 2-day dip: RSI(2) under 10, from simple 2-day means rather than Wilder's smoothing, so any two down closes in a row meet it", hold: 5, needsOhlcv: false },
  { id: "V", name: "Breakout from a tight range", rule: "The 20-day Bollinger band width was among its narrowest fifth of the past 250 sessions on a day of the last week, and today closed above the upper band on 1.5x usual volume", hold: 15, needsOhlcv: true },
  { id: "G", name: "Gap and hold", rule: "Opened 3%+ above yesterday's close, held the gap into the close (top 30% of the day's range), on 2x usual volume", hold: 10, needsOhlcv: true },
  { id: "M", name: "Rebound after an extreme fall", rule: "Fell 15%+ more than SPY over 5 sessions (liquid names only)", hold: 5, needsOhlcv: false },
  { id: "RS", name: "Relative-strength leader", rule: "Up 30%+ more than SPY over 63 sessions, at a 20-day closing high, above its 50-day average", hold: 20, needsOhlcv: false },
];
export const FAMILY_IDS: readonly FamilyId[] = FAMILIES.map((f) => f.id);
export const familyOf = (id: string): Family | undefined => FAMILIES.find((f) => f.id === id);

/** Fixed in the register entry. */
export const RULES = {
  minPrice: 5,
  minDollarVolume: 20e6,
  minBars: 252,
  atrBars: 14,
  stopAtr: 2,
  targetAtr: 3,
  cost: 0.005,
  /** P */
  rsiMax: 10,
  /** V */
  bwBars: 20,
  bwHistory: 250,
  bwPct: 0.2,
  bwRecent: 5,
  vVolume: 1.5,
  /** G */
  gapMin: 0.03,
  gTopRange: 0.7,
  gVolume: 2,
  /** M */
  mExcess: -0.15,
  /** RS */
  rsExcess: 0.3,
  rsHigh: 20,
} as const;

export type Bars = { days: string[]; open: number[]; high: number[]; low: number[]; close: number[]; volume: number[] };

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Simple mean of xs[from..to] inclusive; null when out of range. */
export function meanOf(xs: readonly number[], from: number, to: number): number | null {
  if (from < 0 || to >= xs.length || to < from) return null;
  let s = 0;
  for (let i = from; i <= to; i++) s += xs[i];
  return s / (to - from + 1);
}

/** The n-session simple average of closes ending at t. */
export const sma = (close: readonly number[], t: number, n: number): number | null => meanOf(close, t - n + 1, t);

/** Population standard deviation of xs[t-n+1..t]. */
export function sdPop(xs: readonly number[], t: number, n: number): number | null {
  const m = meanOf(xs, t - n + 1, t);
  if (m == null) return null;
  let s = 0;
  for (let i = t - n + 1; i <= t; i++) s += (xs[i] - m) ** 2;
  return Math.sqrt(s / n);
}

/** RSI(2) with simple means of the last 2 close-to-close gains and losses; 50 when both are 0 (register text). */
export function rsi2(close: readonly number[], t: number): number | null {
  if (t < 2) return null;
  let gain = 0;
  let loss = 0;
  for (let i = t - 1; i <= t; i++) {
    const d = close[i] - close[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  if (gain + loss === 0) return 50;
  return (100 * gain) / (gain + loss);
}

/** ATR: the simple mean of the true range over t-13..t (needs a close before t-13). */
export function atr(bars: Pick<Bars, "high" | "low" | "close">, t: number, n: number = RULES.atrBars): number | null {
  if (t - n < 0) return null;
  let s = 0;
  for (let i = t - n + 1; i <= t; i++) {
    const pc = bars.close[i - 1];
    s += Math.max(bars.high[i] - bars.low[i], Math.abs(bars.high[i] - pc), Math.abs(bars.low[i] - pc));
  }
  return s / n;
}

/** Mean of close x volume over t-19..t. */
export function dollarVolume(bars: Pick<Bars, "close" | "volume">, t: number): number | null {
  if (t - 19 < 0) return null;
  let s = 0;
  for (let i = t - 19; i <= t; i++) s += bars.close[i] * bars.volume[i];
  return s / 20;
}

/** Bollinger width 4 x sd / mean of the 20 closes ending at t. */
export function bandWidth(close: readonly number[], t: number): number | null {
  const m = sma(close, t, RULES.bwBars);
  const sd = sdPop(close, t, RULES.bwBars);
  return m == null || sd == null || !(m > 0) ? null : (4 * sd) / m;
}

/** The q-quantile (type 7, linear) of finite xs. */
export function quantile(xs: readonly number[], q: number): number | null {
  const v = xs.filter(fin).slice().sort((a, b) => a - b);
  if (!v.length) return null;
  const h = (v.length - 1) * q;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return v[lo] + (v[hi] - v[lo]) * (h - lo);
}

/** Return over k sessions to t. */
const retK = (close: readonly number[], t: number, k: number): number | null => (t - k < 0 || !(close[t - k] > 0) ? null : close[t] / close[t - k] - 1);

/** SPY's return between two of the stock's own days (looked up by date); null when either day is missing. */
export function spyReturn(spy: ReadonlyMap<string, number>, fromDay: string, toDay: string): number | null {
  const a = spy.get(fromDay);
  const b = spy.get(toDay);
  return fin(a) && fin(b) && a > 0 ? b / a - 1 : null;
}

/** Bars needed to read each family's close-only part at t. */
export const CLOSE_BARS: Readonly<Record<FamilyId, number>> = { P: 200, V: RULES.bwHistory + RULES.bwBars, G: 2, M: 6, RS: 64 };

/**
 * The part of each family's rule that reads closes only (and SPY's closes for M and RS). The live step runs this on
 * the stored scan's closes to find which stocks to read open/high/low/volume for; the full rule (triggers) then decides.
 * For G the close-only part is "closed 3%+ above yesterday" (a gap of 3% that held to the close implies it).
 */
export function closeTrigger(id: FamilyId, close: readonly number[], days: readonly string[], t: number, spy: ReadonlyMap<string, number> | null): boolean {
  if (t + 1 < CLOSE_BARS[id] || !(close[t] > 0)) return false;
  switch (id) {
    case "P": {
      const r = rsi2(close, t);
      if (r == null || !(r < RULES.rsiMax)) return false;
      const s200 = sma(close, t, 200);
      const s50 = sma(close, t, 50);
      return s200 != null && s50 != null && close[t] > s200 && s50 > s200;
    }
    case "V": {
      const m = sma(close, t, RULES.bwBars);
      const sd = sdPop(close, t, RULES.bwBars);
      if (m == null || sd == null || !(close[t] > m + 2 * sd)) return false;
      const hist: number[] = [];
      for (let i = t - RULES.bwHistory; i <= t - 1; i++) {
        const w = bandWidth(close, i);
        if (w != null) hist.push(w);
      }
      if (hist.length < RULES.bwHistory) return false;
      const cut = quantile(hist, RULES.bwPct);
      let recent = Infinity;
      for (let i = t - RULES.bwRecent; i <= t - 1; i++) recent = Math.min(recent, bandWidth(close, i) ?? Infinity);
      return cut != null && recent <= cut;
    }
    case "G":
      return close[t] >= close[t - 1] * (1 + RULES.gapMin);
    case "M": {
      const r = retK(close, t, 5);
      const s = spy ? spyReturn(spy, days[t - 5], days[t]) : null;
      return r != null && s != null && r - s <= RULES.mExcess;
    }
    case "RS": {
      const r = retK(close, t, 63);
      const s = spy ? spyReturn(spy, days[t - 63], days[t]) : null;
      if (r == null || s == null || r - s < RULES.rsExcess) return false;
      let hi = -Infinity;
      for (let i = t - RULES.rsHigh + 1; i <= t; i++) hi = Math.max(hi, close[i]);
      const s50 = sma(close, t, 50);
      return close[t] >= hi && s50 != null && close[t] > s50;
    }
  }
}

export type Qualify = { ok: boolean; atr: number | null; dollarVolume: number | null; why: string | null };

/**
 * Whether a stock qualifies on session t (every family): close >= $5, $20M a day over 20 sessions, `minBars` bars to t,
 * and an ATR above 0. The live step passes minBars = 64 (its 3-month read): the close-only part already needed the
 * longer history from the scan.
 */
export function qualifies(bars: Bars, t: number, minBars: number = RULES.minBars): Qualify {
  const a = atr(bars, t);
  const dv = dollarVolume(bars, t);
  if (t + 1 < minBars) return { ok: false, atr: a, dollarVolume: dv, why: "too little history" };
  if (!(bars.close[t] >= RULES.minPrice)) return { ok: false, atr: a, dollarVolume: dv, why: "under $5" };
  if (dv == null || dv < RULES.minDollarVolume) return { ok: false, atr: a, dollarVolume: dv, why: "under $20M a day" };
  if (a == null || !(a > 0)) return { ok: false, atr: a, dollarVolume: dv, why: "no ATR" };
  return { ok: true, atr: a, dollarVolume: dv, why: null };
}

/** The volume, open and range parts of V and G (the parts closes cannot show). True for the close-only families. */
export function ohlcvPart(id: FamilyId, bars: Bars, t: number): boolean {
  if (id === "V") {
    const v = meanOf(bars.volume, t - 50, t - 1);
    return v != null && v > 0 && bars.volume[t] >= RULES.vVolume * v;
  }
  if (id === "G") {
    if (t < 51) return false;
    const v = meanOf(bars.volume, t - 50, t - 1);
    const o = bars.open[t];
    const c = bars.close[t];
    const range = bars.high[t] - bars.low[t];
    const inTop = range > 0 ? c - bars.low[t] >= RULES.gTopRange * range : true;
    return o >= bars.close[t - 1] * (1 + RULES.gapMin) && c >= o && inTop && v != null && v > 0 && bars.volume[t] >= RULES.gVolume * v;
  }
  return true;
}

/** The whole rule of a family at t on full bars (history): close-only part AND the OHLCV part. Qualification is separate. */
export function triggers(id: FamilyId, bars: Bars, t: number, spy: ReadonlyMap<string, number> | null): boolean {
  return closeTrigger(id, bars.close, bars.days, t, spy) && ohlcvPart(id, bars, t);
}

/** The reference levels a candidate is shown with: from the last close (the trade's own levels come from its entry close). */
export function levels(entry: number, atrValue: number): { stop: number; target: number; rr: number } {
  return { stop: entry - RULES.stopAtr * atrValue, target: entry + RULES.targetAtr * atrValue, rr: RULES.targetAtr / RULES.stopAtr };
}

export type ExitReason = "target" | "stop" | "time";
export type Trade = {
  /** Signal session t, entry session t+1 and exit session. */
  signal: string;
  entryDay: string;
  exitDay: string;
  entry: number;
  exit: number;
  atr: number;
  reason: ExitReason;
  /** exit / entry - 1, before costs. */
  gross: number;
  /** After the 0.5% round trip. */
  net: number;
  /** (exit - entry) / (2 ATR), and after costs. */
  r: number;
  netR: number;
};

/**
 * The trade a signal at index t makes on a close series: entry close(t+1); stop and target from the entry and ATR(t);
 * the first close of t+2..t+1+H at or beyond either ends it, else close(t+1+H). Null when the window is not covered.
 */
export function tradeAt(days: readonly string[], close: readonly number[], t: number, atrValue: number, hold: number): Trade | null {
  const ei = t + 1;
  const last = t + 1 + hold;
  if (last > close.length - 1 || !(close[ei] > 0) || !(atrValue > 0)) return null;
  const entry = close[ei];
  const { stop, target } = levels(entry, atrValue);
  let xi = last;
  let reason: ExitReason = "time";
  for (let k = ei + 1; k <= last; k++) {
    if (close[k] <= stop) {
      xi = k;
      reason = "stop";
      break;
    }
    if (close[k] >= target) {
      xi = k;
      reason = "target";
      break;
    }
  }
  const exit = close[xi];
  const gross = exit / entry - 1;
  const risk = RULES.stopAtr * atrValue;
  return {
    signal: days[t],
    entryDay: days[ei],
    exitDay: days[xi],
    entry,
    exit,
    atr: atrValue,
    reason,
    gross,
    net: gross - RULES.cost,
    r: (exit - entry) / risk,
    netR: (exit - entry - RULES.cost * entry) / risk,
  };
}

/** ISO week of a YYYY-MM-DD day, as "YYYY-Www". */
export function isoWeek(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow + 3);
  const firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThu.getTime()) / 86400_000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Newey-West lag for a family: ceil(H / 5) (weekly cohorts of trades that last H sessions overlap that many weeks). */
export const nwLag = (hold: number): number => Math.ceil(hold / 5);

/** Each ISO week's mean of `x` over the trades entered that week, in week order. */
export function weeklyMeans<T extends { entryDay: string }>(trades: readonly T[], x: (t: T) => number): Array<{ week: string; mean: number; n: number }> {
  const by = new Map<string, { s: number; n: number }>();
  for (const tr of trades) {
    const v = x(tr);
    if (!fin(v)) continue;
    const w = isoWeek(tr.entryDay);
    const cur = by.get(w) ?? { s: 0, n: 0 };
    cur.s += v;
    cur.n++;
    by.set(w, cur);
  }
  return [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([week, { s, n }]) => ({ week, mean: s / n, n }));
}

/** The worst fall of the running sum of a series (a negative number, or 0). */
export function worstFall(xs: readonly number[]): number {
  let sum = 0;
  let peak = 0;
  let worst = 0;
  for (const x of xs) {
    sum += x;
    peak = Math.max(peak, sum);
    worst = Math.min(worst, sum - peak);
  }
  return worst;
}
