// Breakout detectors: the chart conditions breakout traders watch (Weinstein stages, Minervini's trend template and
// volatility contraction, O'Neil's bases, pocket pivots, relative volume, episodic pivots, Donchian channels and
// the rest), written as plain arithmetic on daily bars. Pure: no network, no database, no clock.
//
// The registered history test (research/register.json 2026-12-05-breakout-rules-history, scripts/backtest-breakout.mjs)
// and the forward test (2026-12-05-breakout-rules-forward, breakout-forward.server.ts) both call THESE functions, so
// what is shown on a page is what was tested. Every threshold below was fixed on 2026-12-05 before any outcome was
// computed and is quoted in the register entry; changing one makes a different rule that needs its own entry.
//
// Simplified versions. The published descriptions of these patterns are partly visual and vary by author; each
// detector below is one fixed, mechanical reading of the idea, named "simplified" where it departs from the book.
// None is a prediction. Each is a condition; its record (how often a sharp rise followed, and how often it did not)
// is in breakout-results.ts.
//
// Index convention: a reading at index t uses bars 0..t only. "Event" rules fire on one day (a breakout); "state"
// rules describe the day. Events need the base measured on the days BEFORE t, and the close on t above its top.

import { signedMinus } from "./signed-text.ts";
import { fmtSignedPct } from "../components/ui/format.ts";
export type BreakoutBars = {
  days: string[];
  open: number[];
  high: number[];
  low: number[];
  close: number[];
  /** Share (or contract) volume per bar; null where volume is not meaningful for the asset (see VOLUME_KINDS). */
  volume: number[] | null;
};

export type AssetKind = "equity" | "crypto" | "futures" | "fx";

/**
 * Volume rules run on stocks only. Coin volume on Yahoo is a sum over some exchanges and not others; futures volume is
 * the front contract's and drops at every roll; currency pairs have none. Registered 2026-12-05.
 */
export const VOLUME_KINDS: ReadonlySet<AssetKind> = new Set(["equity"]);

// ------------------------------------------------------------------ the fixed thresholds (registered 2026-12-05)

export const RULE = {
  stageMa: 150, // sessions in Weinstein's 30-week average
  stageSlope: 20, // sessions the slope is measured over
  stageFlat: 0.01, // |slope| under 1% over 20 sessions is flat
  stageMemory: 100, // flat stage: the average against 100 sessions ago decides basing (1) or topping (3)
  stage2Lookback: 40, // a Stage 2 start: at most 5 of the prior 40 sessions in Stage 2
  stage2MaxPrior: 5,
  rsWeights: [
    [63, 0.4],
    [126, 0.2],
    [189, 0.2],
    [252, 0.2],
  ] as Array<[number, number]>,
  rsMin: 70, // trend template: relative-strength percentile of at least 70
  lowLift: 1.3, // at least 30% above the 252-session low
  highNear: 0.75, // within 25% of the 252-session high
  vcpWindows: 20, // three 20-session windows over the 60 sessions before t
  vcpFirstMin: 0.12,
  vcpLastMax: 0.1,
  vcpDryUp: 0.75, // average volume of the last 10 sessions at most 0.75x the 60-session average
  flatLen: 25,
  flatDepth: 0.15,
  flatAdvance: 1.2, // 20% advance into the base
  flatAdvanceLookback: 65,
  cupFrom: 150,
  cupTo: 35,
  cupDepthMin: 0.12,
  cupDepthMax: 0.35,
  cupWidthMin: 15,
  handleLen: 10,
  handleNearLip: 0.9,
  handleOverLip: 1.03,
  handleDepthMax: 0.15,
  cupPrior: 120,
  cupPriorRise: 1.25,
  htfFrom: 25,
  htfTo: 3,
  htfRun: 40,
  htfRise: 1.9,
  htfFlagMax: 0.25,
  pocketLookback: 10,
  rvolAvg: 50,
  rvolMin: 2,
  accLen: 25,
  accUp: 0.002,
  accNetMin: 5,
  epGap: 0.1,
  epVolume: 3,
  donchianFast: 20,
  donchianSlow: 55,
  triLen: 40,
  triTouch: 0.98,
  triTouchGap: 10,
  triLowRise: 1.03,
  triDepthMax: 0.25,
  atrLen: 20,
  atrMultiple: 2,
  atrCloseAt: 0.75,
  watchPrice: 10,
  watchVolume: 400_000,
  watchTopShare: 0.15, // 3- or 6-month return in the top 15% of the day's list
  watchNearHigh: 0.85,
  fakeoutSessions: 5,
  eventWindow: 5, // events are counted when they fired on any of the last 5 sessions (a weekly look)
  canslimEps: 0.25,
  canslimSales: 0.2,
  crowdedShortDays: 5,
} as const;

// ------------------------------------------------------------------ helpers

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

// Running sums, kept per array (and rebuilt if the array grows), so an average over any length is one subtraction.
const prefixes = new WeakMap<readonly number[], Float64Array>();
function prefixOf(x: readonly number[]): Float64Array {
  let p = prefixes.get(x);
  if (!p || p.length !== x.length + 1) {
    p = new Float64Array(x.length + 1);
    for (let i = 0; i < x.length; i++) p[i + 1] = p[i] + x[i];
    prefixes.set(x, p);
  }
  return p;
}

/** Plain average of the n values ending at t; null when there are fewer than n. */
export function sma(x: readonly number[], t: number, n: number): number | null {
  if (t < n - 1 || t >= x.length) return null;
  const p = prefixOf(x);
  return (p[t + 1] - p[t - n + 1]) / n;
}

/** Highest value over [a, b] inclusive, or null when the window falls off the series. */
export function maxOver(x: readonly number[], a: number, b: number): number | null {
  if (a < 0 || b >= x.length || a > b) return null;
  let m = -Infinity;
  for (let i = a; i <= b; i++) if (x[i] > m) m = x[i];
  return m;
}

export function minOver(x: readonly number[], a: number, b: number): number | null {
  if (a < 0 || b >= x.length || a > b) return null;
  let m = Infinity;
  for (let i = a; i <= b; i++) if (x[i] < m) m = x[i];
  return m;
}

/** First index of the highest value over [a, b]. */
function argMax(x: readonly number[], a: number, b: number): number {
  let k = a;
  for (let i = a + 1; i <= b; i++) if (x[i] > x[k]) k = i;
  return k;
}

function argMin(x: readonly number[], a: number, b: number): number {
  let k = a;
  for (let i = a + 1; i <= b; i++) if (x[i] < x[k]) k = i;
  return k;
}

export function trueRange(b: BreakoutBars, i: number): number | null {
  if (i < 1) return null;
  const prev = b.close[i - 1];
  return Math.max(b.high[i], prev) - Math.min(b.low[i], prev);
}

/** Average true range over the n bars ending at t (a plain average, not Wilder's smoothing). */
export function atr(b: BreakoutBars, t: number, n: number): number | null {
  if (t - n + 1 < 1) return null;
  let s = 0;
  for (let i = t - n + 1; i <= t; i++) s += trueRange(b, i) as number;
  return s / n;
}

const ret = (c: readonly number[], t: number, n: number): number | null => (t - n >= 0 && c[t - n] > 0 ? c[t] / c[t - n] - 1 : null);

/** True when the bars carry real highs and lows (not every high equal to its close). */
export function hasRange(b: BreakoutBars, t: number, n = 20): boolean {
  for (let i = Math.max(0, t - n + 1); i <= t; i++) if (b.high[i] > b.close[i] || b.low[i] < b.close[i]) return true;
  return false;
}

// ------------------------------------------------------------------ Weinstein stage (state)

export type Stage = 1 | 2 | 3 | 4;

/**
 * Weinstein stage from the 150-session (30-week) average M and its change over 20 sessions:
 * rising (>= +1%) and close above M: 2; rising and close at or below M: 3; falling (<= -1%) and close below M: 4;
 * falling and close at or above M: 1; flat: 1 when M is at or below where it was 100 sessions ago (a base after a
 * fall), else 3 (a top after a rise). Null with fewer than 250 bars.
 */
export function stageAt(b: BreakoutBars, t: number): Stage | null {
  const m = sma(b.close, t, RULE.stageMa);
  const mPrev = sma(b.close, t - RULE.stageSlope, RULE.stageMa);
  const mOld = sma(b.close, t - RULE.stageMemory, RULE.stageMa);
  if (m == null || mPrev == null || mOld == null || !(mPrev > 0)) return null;
  const slope = m / mPrev - 1;
  const c = b.close[t];
  if (slope >= RULE.stageFlat) return c > m ? 2 : 3;
  if (slope <= -RULE.stageFlat) return c < m ? 4 : 1;
  return m <= mOld ? 1 : 3;
}

/** A Stage 2 start (event): Stage 2 today, not yesterday, and at most 5 of the 40 sessions before in Stage 2. */
export function stage2Start(b: BreakoutBars, t: number): boolean | null {
  const now = stageAt(b, t);
  const before = stageAt(b, t - RULE.stage2Lookback);
  if (now == null || before == null) return null;
  if (now !== 2 || stageAt(b, t - 1) === 2) return false;
  let n = 0;
  for (let i = t - RULE.stage2Lookback; i < t; i++) if (stageAt(b, i) === 2) n++;
  return n <= RULE.stage2MaxPrior;
}

// ------------------------------------------------------------------ Minervini trend template (state)

/** Relative-strength raw score: 0.4 x 3-month + 0.2 x 6-, 9- and 12-month returns. Ranked by the caller. */
export function rsRaw(b: BreakoutBars, t: number): number | null {
  let s = 0;
  for (const [n, w] of RULE.rsWeights) {
    const r = ret(b.close, t, n);
    if (r == null) return null;
    s += w * r;
  }
  return s;
}

/** The trend template's price part (everything but the relative-strength rank). */
export function trendTemplatePrice(b: BreakoutBars, t: number): boolean | null {
  const c = b.close[t];
  const s50 = sma(b.close, t, 50);
  const s150 = sma(b.close, t, 150);
  const s200 = sma(b.close, t, 200);
  const s200Before = sma(b.close, t - 21, 200);
  const lo = minOver(b.low, t - 251, t);
  const hi = maxOver(b.high, t - 251, t);
  if (s50 == null || s150 == null || s200 == null || s200Before == null || lo == null || hi == null) return null;
  return c > s50 && s50 > s150 && s150 > s200 && s200 > s200Before && c >= RULE.lowLift * lo && c >= RULE.highNear * hi;
}

/** Percentile ranks (0-100, ties share the lower rank's percentile) of the values, nulls left null. */
export function percentiles(values: ReadonlyArray<number | null>): Array<number | null> {
  const idx = values.map((v, i) => [v, i] as const).filter((p): p is readonly [number, number] => fin(p[0])).sort((a, b) => a[0] - b[0]);
  const out: Array<number | null> = values.map(() => null);
  const n = idx.length;
  if (!n) return out;
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
    const pct = n === 1 ? 100 : (i / (n - 1)) * 100;
    for (let k = i; k <= j; k++) out[idx[k][1]] = pct;
    i = j + 1;
  }
  return out;
}

// ------------------------------------------------------------------ bases and their breakouts (events)

export type BaseRead = { setup: boolean; breakout: boolean; pivot: number } | null;

/**
 * Volatility contraction (simplified): three 20-session windows over the 60 sessions before t, each window's depth
 * (1 - lowest low / highest high) smaller than the one before, the first at least 12% and the last at most 10%; close
 * above the 50-session average and that above the 200; for stocks, the last 10 sessions' average volume at most
 * 0.75x the 60-session average (dry-up). Breakout: close above the last window's high.
 */
export function vcp(b: BreakoutBars, t: number, useVolume: boolean): BaseRead {
  const L = RULE.vcpWindows;
  if (t - 3 * L < 0) return null;
  const depth = (a: number, z: number) => 1 - (minOver(b.low, a, z) as number) / (maxOver(b.high, a, z) as number);
  const d1 = depth(t - 3 * L, t - 2 * L - 1);
  const d2 = depth(t - 2 * L, t - L - 1);
  const d3 = depth(t - L, t - 1);
  const s50 = sma(b.close, t - 1, 50);
  const s200 = sma(b.close, t - 1, 200);
  if (s50 == null || s200 == null || !fin(d1) || !fin(d2) || !fin(d3)) return null;
  let dry = true;
  if (useVolume) {
    if (!b.volume) return null;
    const v10 = sma(b.volume, t - 1, 10);
    const v60 = sma(b.volume, t - 1, 60);
    if (v10 == null || v60 == null || !(v60 > 0)) return null;
    dry = v10 <= RULE.vcpDryUp * v60;
  }
  const pivot = maxOver(b.high, t - L, t - 1) as number;
  const setup = d1 >= RULE.vcpFirstMin && d1 > d2 && d2 > d3 && d3 <= RULE.vcpLastMax && b.close[t - 1] > s50 && s50 > s200 && dry;
  return { setup, breakout: setup && b.close[t] > pivot, pivot };
}

/** Flat base: 25 sessions before t within 15% top to bottom, after a 20% advance into it; breakout above its high. */
export function flatBase(b: BreakoutBars, t: number): BaseRead {
  const a = t - RULE.flatLen;
  const lead = minOver(b.low, a - 1 - RULE.flatAdvanceLookback, a - 1);
  if (a < 1 || lead == null) return null;
  const hi = maxOver(b.high, a, t - 1) as number;
  const lo = minOver(b.low, a, t - 1) as number;
  const setup = 1 - lo / hi <= RULE.flatDepth && b.close[a - 1] >= RULE.flatAdvance * lead;
  return { setup, breakout: setup && b.close[t] > hi, pivot: hi };
}

/**
 * Cup with handle (simplified): the left lip is the highest high 35 to 150 sessions back (after a 25% rise over the
 * 120 sessions before it); the cup's low after it, at least 15 sessions later and before the handle, 12% to 35%
 * under the lip; the handle is the 10 sessions before t, its high within 90% to 103% of the lip, its low in the upper
 * half of the cup and no more than 15% under the handle's high. Breakout: close above the handle's high.
 */
export function cupHandle(b: BreakoutBars, t: number): BaseRead {
  const from = t - RULE.cupFrom;
  if (from - RULE.cupPrior < 0) return null;
  const p = argMax(b.high, from, t - RULE.cupTo);
  const lip = b.high[p];
  const priorLow = minOver(b.low, p - RULE.cupPrior, p - 1) as number;
  const hEnd = t - 1;
  const hStart = t - RULE.handleLen;
  if (p + 1 > hStart - 1) return null;
  const bIdx = argMin(b.low, p + 1, hStart - 1);
  const bottom = b.low[bIdx];
  const depth = 1 - bottom / lip;
  const hHigh = maxOver(b.high, hStart, hEnd) as number;
  const hLow = minOver(b.low, hStart, hEnd) as number;
  const setup =
    lip >= RULE.cupPriorRise * priorLow &&
    depth >= RULE.cupDepthMin &&
    depth <= RULE.cupDepthMax &&
    bIdx - p >= RULE.cupWidthMin &&
    hHigh >= RULE.handleNearLip * lip &&
    hHigh <= RULE.handleOverLip * lip &&
    hLow >= bottom + 0.5 * (lip - bottom) &&
    1 - hLow / hHigh <= RULE.handleDepthMax;
  return { setup, breakout: setup && b.close[t] > hHigh, pivot: hHigh };
}

/**
 * High tight flag: the highest high 3 to 25 sessions back is at least 1.9x the lowest low of the 40 sessions before
 * it and the highest of everything since; the flag since then has given back at most 25%. Breakout: close above
 * that high.
 */
export function highTightFlag(b: BreakoutBars, t: number): BaseRead {
  const a = t - RULE.htfFrom;
  if (a - RULE.htfRun < 0) return null;
  const p = argMax(b.high, a, t - RULE.htfTo);
  const top = b.high[p];
  const runLow = minOver(b.low, p - RULE.htfRun, p - 1) as number;
  const before = maxOver(b.high, p - RULE.htfRun, p - 1) as number;
  const flagLow = minOver(b.low, p + 1, t - 1) as number;
  const since = maxOver(b.high, p + 1, t - 1) as number;
  const setup = top >= RULE.htfRise * runLow && top >= before && top >= since && 1 - flagLow / top <= RULE.htfFlagMax;
  return { setup, breakout: setup && b.close[t] > top, pivot: top };
}

/**
 * Ascending triangle (simplified): over the 40 sessions before t, the highest high R is touched (a high within 2%
 * of R) at least twice, the first and last touch at least 10 sessions apart; the lowest low of the later 20 sessions
 * is at least 3% above the lowest low of the earlier 20; the whole pattern no more than 25% deep. Breakout: close
 * above R.
 */
export function ascTriangle(b: BreakoutBars, t: number): BaseRead {
  const a = t - RULE.triLen;
  if (a < 0) return null;
  const R = maxOver(b.high, a, t - 1) as number;
  let first = -1;
  let last = -1;
  for (let i = a; i < t; i++) {
    if (b.high[i] >= RULE.triTouch * R) {
      if (first < 0) first = i;
      last = i;
    }
  }
  const half = a + RULE.triLen / 2;
  const lowEarly = minOver(b.low, a, half - 1) as number;
  const lowLate = minOver(b.low, half, t - 1) as number;
  const setup = last - first >= RULE.triTouchGap && lowLate >= RULE.triLowRise * lowEarly && 1 - Math.min(lowEarly, lowLate) / R <= RULE.triDepthMax;
  return { setup, breakout: setup && b.close[t] > R, pivot: R };
}

/** Donchian channel breakout: close above the highest high of the n sessions before. */
export function donchian(b: BreakoutBars, t: number, n: number): BaseRead {
  const hi = maxOver(b.high, t - n, t - 1);
  if (hi == null) return null;
  return { setup: true, breakout: b.close[t] > hi, pivot: hi };
}

// ------------------------------------------------------------------ day rules

/** Volatility expansion: today's true range at least 2x the 20-session average before it, closing up, in the top quarter of the day's range. */
export function atrExpansion(b: BreakoutBars, t: number): boolean | null {
  const avg = atr(b, t - 1, RULE.atrLen);
  const tr = trueRange(b, t);
  if (avg == null || tr == null || !(avg > 0) || !hasRange(b, t)) return null;
  const range = b.high[t] - b.low[t];
  const at = range > 0 ? (b.close[t] - b.low[t]) / range : 0;
  return tr >= RULE.atrMultiple * avg && b.close[t] > b.close[t - 1] && at >= RULE.atrCloseAt;
}

/** Relative volume: today's volume over the average of the 50 sessions before. */
export function rvol(b: BreakoutBars, t: number): number | null {
  if (!b.volume) return null;
  const avg = sma(b.volume, t - 1, RULE.rvolAvg);
  return avg != null && avg > 0 ? b.volume[t] / avg : null;
}

/**
 * Pocket pivot: an up close on volume above the largest volume of any down day in the 10 sessions before, with the
 * close at or above its 10- and 50-session averages. Null without volume or without a down day in the 10.
 */
export function pocketPivot(b: BreakoutBars, t: number): boolean | null {
  if (!b.volume) return null;
  const s10 = sma(b.close, t, 10);
  const s50 = sma(b.close, t, 50);
  if (s10 == null || s50 == null || t - RULE.pocketLookback < 1) return null;
  let maxDown = -1;
  for (let i = t - RULE.pocketLookback; i < t; i++) if (b.close[i] < b.close[i - 1] && b.volume[i] > maxDown) maxDown = b.volume[i];
  if (maxDown < 0) return null;
  return b.close[t] > b.close[t - 1] && b.volume[t] > maxDown && b.close[t] >= s10 && b.close[t] >= s50;
}

/**
 * Accumulation and distribution over 25 sessions: an accumulation day closes up 0.2% or more on more volume than
 * the day before; a distribution day closes down 0.2% or more on more volume. Returns both counts.
 */
export function accDist(b: BreakoutBars, t: number): { acc: number; dist: number; net: number } | null {
  if (!b.volume || t - RULE.accLen < 0) return null;
  let acc = 0;
  let dist = 0;
  for (let i = t - RULE.accLen + 1; i <= t; i++) {
    const r = b.close[i] / b.close[i - 1] - 1;
    if (!(b.volume[i] > b.volume[i - 1])) continue;
    if (r >= RULE.accUp) acc++;
    else if (r <= -RULE.accUp) dist++;
  }
  return { acc, dist, net: acc - dist };
}

/** A gap of 10% or more at the open on at least 3x the 50-session average volume. */
export function gapOnVolume(b: BreakoutBars, t: number): boolean | null {
  const rv = rvol(b, t);
  if (rv == null || t < 1 || !(b.close[t - 1] > 0) || !(b.open[t] > 0)) return null;
  return b.open[t] >= (1 + RULE.epGap) * b.close[t - 1] && rv >= RULE.epVolume;
}

// ------------------------------------------------------------------ the rule list

export type RuleId =
  | "stage2Start"
  | "trendTemplate"
  | "vcp"
  | "flatBase"
  | "cupHandle"
  | "highTightFlag"
  | "pocketPivot"
  | "rvol2"
  | "accumulation"
  | "episodicPivot"
  | "gapOnVolume"
  | "donchian20"
  | "donchian55"
  | "ascTriangle"
  | "atrExpansion"
  | "watchlist";

export type RuleDef = {
  id: RuleId;
  label: string;
  /** Plain words of the fixed definition. */
  words: string;
  kind: "event" | "state";
  /** Needs share volume: stocks only. */
  volume: boolean;
  /** Needs the day's cross-section (a rank among that day's list). */
  ranked: boolean;
  /** Needs an earnings calendar: stocks only. */
  earnings: boolean;
  /** A base with a pivot level, so a fakeout can be measured. */
  pivot: boolean;
  /** Earlier tests on a close claim, quoted on the page. */
  overlaps: string | null;
};

export const RULES: RuleDef[] = [
  { id: "stage2Start", label: "Stage 2 start (Weinstein)", words: "Moved into Stage 2: the close is above a rising 150-session (30-week) average, after at most 5 of the 40 sessions before were in Stage 2.", kind: "event", volume: false, ranked: false, earnings: false, pivot: false, overlaps: "Close to TrendFactor (price against its averages): no edge seen since 2001 (register 2026-12-01-short-horizon-signals)." },
  { id: "trendTemplate", label: "Trend template (Minervini)", words: "Close above the 50-session average, that above the 150, that above the 200; the 200 higher than 21 sessions ago; at least 30% above the year's low and within 25% of its high; relative strength in the top 30% of the day's list.", kind: "state", volume: false, ranked: true, earnings: false, pivot: false, overlaps: "Close to High52 and TrendFactor (no edge seen, 2026-12-01-short-horizon-signals) and to rule-sweep B4/B7/B10 (NO EDGE, 2026-12-02-rule-sweep)." },
  { id: "vcp", label: "Volatility contraction breakout (simplified)", words: "Three 20-session swings, each shallower than the last (first at least 12%, last at most 10%), above the 50- and 200-session averages, volume drying up (stocks), then a close above the last swing's high.", kind: "event", volume: false, ranked: false, earnings: false, pivot: true, overlaps: null },
  { id: "flatBase", label: "Flat base breakout", words: "25 sessions within 15% top to bottom after a 20% advance, then a close above the base's high.", kind: "event", volume: false, ranked: false, earnings: false, pivot: true, overlaps: null },
  { id: "cupHandle", label: "Cup with handle breakout (simplified)", words: "A 12-35% deep cup at least 15 sessions wide after a 25% rise, a 10-session handle in the cup's upper half no more than 15% deep, then a close above the handle's high.", kind: "event", volume: false, ranked: false, earnings: false, pivot: true, overlaps: null },
  { id: "highTightFlag", label: "High tight flag breakout", words: "Up at least 90% within 40 sessions, a flag of at most 25% since, then a close above the high.", kind: "event", volume: false, ranked: false, earnings: false, pivot: true, overlaps: null },
  { id: "pocketPivot", label: "Pocket pivot", words: "An up close on more volume than any down day of the 10 sessions before, at or above the 10- and 50-session averages.", kind: "event", volume: true, ranked: false, earnings: false, pivot: false, overlaps: null },
  { id: "rvol2", label: "Relative volume 2x", words: "Volume at least twice the 50-session average.", kind: "event", volume: true, ranked: false, earnings: false, pivot: false, overlaps: "Close to the volume-spike study (jumps on 3x volume: no pattern in later returns, Volume spikes tab)." },
  { id: "accumulation", label: "Accumulation outweighs distribution", words: "Over 25 sessions, at least 5 more up-on-rising-volume days than down-on-rising-volume days.", kind: "state", volume: true, ranked: false, earnings: false, pivot: false, overlaps: null },
  { id: "episodicPivot", label: "Episodic pivot (earnings gap)", words: "Opened at least 10% above the prior close on at least 3x average volume, on or the session after an earnings date.", kind: "event", volume: true, ranked: false, earnings: true, pivot: false, overlaps: "Close to the after-earnings gap entry study (2026-12-02-entry-after-earnings-gap)." },
  { id: "gapOnVolume", label: "Gap on volume (any day)", words: "Opened at least 10% above the prior close on at least 3x average volume.", kind: "event", volume: true, ranked: false, earnings: false, pivot: false, overlaps: null },
  { id: "donchian20", label: "20-session channel breakout (Donchian)", words: "Close above the highest high of the 20 sessions before.", kind: "event", volume: false, ranked: false, earnings: false, pivot: true, overlaps: "A monthly 12-month high was tested: rule-sweep B8 NO EDGE (2026-12-02-rule-sweep)." },
  { id: "donchian55", label: "55-session channel breakout (Donchian)", words: "Close above the highest high of the 55 sessions before.", kind: "event", volume: false, ranked: false, earnings: false, pivot: true, overlaps: "A monthly 12-month high was tested: rule-sweep B8 NO EDGE (2026-12-02-rule-sweep)." },
  { id: "ascTriangle", label: "Ascending triangle breakout (simplified)", words: "Over 40 sessions, a flat top touched twice at least 10 sessions apart with rising lows (3% or more), then a close above the top.", kind: "event", volume: false, ranked: false, earnings: false, pivot: true, overlaps: null },
  { id: "atrExpansion", label: "Volatility expansion day", words: "A day's true range at least 2x its 20-session average, closing up and in the top quarter of the day's range.", kind: "event", volume: false, ranked: false, earnings: false, pivot: false, overlaps: null },
  { id: "watchlist", label: "Breakout watchlist (price part)", words: "Price over $10, 50-session average volume over 400,000 shares, close above the 50-session average and that above the 200, 3- or 6-month return in the top 15% of the day's list, within 15% of the year's high.", kind: "state", volume: true, ranked: true, earnings: false, pivot: false, overlaps: "Its growth leg (sales up 20% or EPS up 25%) has no free history here and is shown untested." },
];

export const RULE_BY_ID: Record<RuleId, RuleDef> = Object.fromEntries(RULES.map((r) => [r.id, r])) as Record<RuleId, RuleDef>;

/** Whether a rule can be read for this kind of asset at all. */
export function ruleApplies(rule: RuleDef, kind: AssetKind, hasEarnings: boolean): boolean {
  if (kind === "fx") return false;
  if (rule.volume && !VOLUME_KINDS.has(kind)) return false;
  if (rule.earnings && !hasEarnings) return false;
  return true;
}

// ------------------------------------------------------------------ one day's raw reading

/** Everything read for one asset on one day before any cross-section rank is applied. */
export type DayRaw = {
  t: number;
  day: string;
  close: number;
  stage: Stage | null;
  /** Event rules fired on day t itself (with the pivot); null when the rule could not be read. */
  today: Partial<Record<RuleId, boolean | null>>;
  pivots: Partial<Record<RuleId, number>>;
  /** Setups forming (the base is there, no breakout yet), for the checklist. */
  setups: Partial<Record<"vcp" | "flatBase" | "cupHandle" | "highTightFlag" | "ascTriangle", boolean | null>>;
  trendPrice: boolean | null;
  rsRaw: number | null;
  r63: number | null;
  r126: number | null;
  rvol: number | null;
  acc: { acc: number; dist: number; net: number } | null;
  /** Watchlist price part without the rank: price, volume, averages, near high. */
  watchBase: boolean | null;
  high252: number | null;
  low252: number | null;
  avgVolume50: number | null;
  atrPct: number | null;
};

const EVENT_IDS = ["stage2Start", "vcp", "flatBase", "cupHandle", "highTightFlag", "pocketPivot", "rvol2", "episodicPivot", "gapOnVolume", "donchian20", "donchian55", "ascTriangle", "atrExpansion"] as const;
export type EventId = (typeof EVENT_IDS)[number];
export const EVENTS: readonly EventId[] = EVENT_IDS;

/**
 * Reads every rule for one asset on day t. `earningsOn(t)` says whether an earnings date falls on session t or the
 * session before (null: no calendar for this asset). Rank-based rules are completed by `finishDay`.
 */
export function readDay(b: BreakoutBars, t: number, kind: AssetKind, earningsOn: ((t: number) => boolean) | null): DayRaw {
  const useVol = VOLUME_KINDS.has(kind) && !!b.volume;
  const today: DayRaw["today"] = {};
  const pivots: DayRaw["pivots"] = {};
  const setups: DayRaw["setups"] = {};
  const base = (id: "vcp" | "flatBase" | "cupHandle" | "highTightFlag" | "ascTriangle" | "donchian20" | "donchian55", r: BaseRead) => {
    today[id] = r ? r.breakout : null;
    if (r) pivots[id] = r.pivot;
    if (id !== "donchian20" && id !== "donchian55") setups[id] = r ? r.setup && !r.breakout : null;
  };
  today.stage2Start = stage2Start(b, t);
  base("vcp", vcp(b, t, useVol));
  base("flatBase", flatBase(b, t));
  base("cupHandle", cupHandle(b, t));
  base("highTightFlag", highTightFlag(b, t));
  base("ascTriangle", ascTriangle(b, t));
  base("donchian20", donchian(b, t, RULE.donchianFast));
  base("donchian55", donchian(b, t, RULE.donchianSlow));
  today.atrExpansion = atrExpansion(b, t);
  const rv = useVol ? rvol(b, t) : null;
  if (useVol) {
    today.pocketPivot = pocketPivot(b, t);
    today.rvol2 = rv == null ? null : rv >= RULE.rvolMin;
    const gap = gapOnVolume(b, t);
    today.gapOnVolume = gap;
    today.episodicPivot = earningsOn == null || gap == null ? null : gap && earningsOn(t);
  }
  const s50 = sma(b.close, t, 50);
  const s200 = sma(b.close, t, 200);
  const hi = maxOver(b.high, t - 251, t);
  const lo = minOver(b.low, t - 251, t);
  const v50 = useVol ? sma(b.volume as number[], t, 50) : null;
  const c = b.close[t];
  const watchBase = !useVol || s50 == null || s200 == null || hi == null || v50 == null ? null : c > RULE.watchPrice && v50 > RULE.watchVolume && c > s50 && s50 > s200 && c >= RULE.watchNearHigh * hi;
  const a14 = atr(b, t, 14);
  return {
    t,
    day: b.days[t],
    close: c,
    stage: stageAt(b, t),
    today,
    pivots,
    setups,
    trendPrice: trendTemplatePrice(b, t),
    rsRaw: rsRaw(b, t),
    r63: ret(b.close, t, 63),
    r126: ret(b.close, t, 126),
    rvol: rv,
    acc: useVol ? accDist(b, t) : null,
    watchBase,
    high252: hi,
    low252: lo,
    avgVolume50: v50,
    atrPct: a14 != null && c > 0 && hasRange(b, t) ? a14 / c : null,
  };
}

/** The day's cross-section: relative-strength percentile and 3-/6-month return percentiles, per asset. */
export type Ranks = { rs: number | null; r63: number | null; r126: number | null };

export function rankDay(rows: ReadonlyArray<Pick<DayRaw, "rsRaw" | "r63" | "r126">>): Ranks[] {
  const rs = percentiles(rows.map((r) => r.rsRaw));
  const a = percentiles(rows.map((r) => r.r63));
  const b = percentiles(rows.map((r) => r.r126));
  return rows.map((_, i) => ({ rs: rs[i], r63: a[i], r126: b[i] }));
}

/** Each rule's reading on the day: true, false, or null (could not be read). Events look back `eventWindow` days. */
export type RuleRead = Record<RuleId, boolean | null>;

/**
 * Completes a day: rank rules from `ranks`, events from the last `eventWindow` days' raw readings (oldest first,
 * ending with day t). An event counts when it fired on any of those days; it is null only when it could not be read
 * on any of them.
 */
export function finishDay(window: ReadonlyArray<DayRaw>, ranks: Ranks, kind: AssetKind, hasEarnings: boolean): RuleRead {
  const last = window[window.length - 1];
  const out = {} as RuleRead;
  for (const rule of RULES) {
    if (!ruleApplies(rule, kind, hasEarnings)) {
      out[rule.id] = null;
      continue;
    }
    if (rule.kind === "event") {
      let any: boolean | null = null;
      for (const d of window) {
        const v = d.today[rule.id as EventId];
        if (v === true) {
          any = true;
          break;
        }
        if (v === false) any = false;
      }
      out[rule.id] = any;
    }
  }
  out.trendTemplate = last.trendPrice == null || ranks.rs == null ? null : last.trendPrice && ranks.rs >= RULE.rsMin;
  out.accumulation = ruleApplies(RULE_BY_ID.accumulation, kind, hasEarnings) && last.acc ? last.acc.net >= RULE.accNetMin : null;
  const top = 100 * (1 - RULE.watchTopShare);
  out.watchlist =
    !ruleApplies(RULE_BY_ID.watchlist, kind, hasEarnings) || last.watchBase == null || (ranks.r63 == null && ranks.r126 == null)
      ? null
      : last.watchBase && ((ranks.r63 ?? -1) >= top || (ranks.r126 ?? -1) >= top);
  return out;
}

/** The most recent event day in the window and its pivot, for the fakeout measure and the page. */
export function lastFire(window: ReadonlyArray<DayRaw>, id: EventId): { t: number; day: string; pivot: number | null } | null {
  for (let k = window.length - 1; k >= 0; k--) if (window[k].today[id] === true) return { t: window[k].t, day: window[k].day, pivot: window[k].pivots[id as keyof DayRaw["pivots"]] ?? null };
  return null;
}

/** A fakeout: some close in the 5 sessions after the breakout day back under the pivot. Null when 5 sessions are not yet there. */
export function fakeout(close: readonly number[], e: number, pivot: number): boolean | null {
  if (e + RULE.fakeoutSessions >= close.length) return null;
  for (let i = e + 1; i <= e + RULE.fakeoutSessions; i++) if (close[i] < pivot) return true;
  return false;
}

// ------------------------------------------------------------------ outcomes (history and forward grading)

/** Stocks: EXPLODE, a close at least 50% above within 60 sessions; COLLAPSE, at least 40% below (2026-12-02-exploder-anatomy). */
export const OUTCOME = { horizon: 60, short: 20, explode: 0.5, collapse: 0.4, sigmaMultiple: 2, sigmaLookback: 250 } as const;

/**
 * The asset's own "sharp rise" bar for coins and futures: a rise of 2 x its typical 60-session move, from the
 * standard deviation of daily log returns over the 250 bars to t, times the square root of 60.
 */
export function sharpBar(close: readonly number[], t: number): number | null {
  if (t - OUTCOME.sigmaLookback < 0) return null;
  let s = 0;
  let s2 = 0;
  const n = OUTCOME.sigmaLookback;
  for (let i = t - n + 1; i <= t; i++) {
    const r = Math.log(close[i] / close[i - 1]);
    s += r;
    s2 += r * r;
  }
  const v = s2 / n - (s / n) ** 2;
  if (!(v > 0)) return null;
  return Math.exp(OUTCOME.sigmaMultiple * Math.sqrt(v) * Math.sqrt(OUTCOME.horizon)) - 1;
}

export type Outcome = { up: boolean; collapse: boolean; ret20: number; ret60: number; maxRise: number };

/** The outcome after t over the next 60 bars: `rise` is the bar (0.5 for stocks, sharpBar for coins and futures). Null without 60 later bars. */
export function outcomeAfter(close: readonly number[], t: number, rise: number): Outcome | null {
  const H = OUTCOME.horizon;
  if (t + H >= close.length || !(close[t] > 0)) return null;
  let mx = -Infinity;
  let mn = Infinity;
  for (let i = t + 1; i <= t + H; i++) {
    if (close[i] > mx) mx = close[i];
    if (close[i] < mn) mn = close[i];
  }
  const c = close[t];
  return { up: mx >= c * (1 + rise), collapse: mn <= c * (1 - OUTCOME.collapse), ret20: close[t + OUTCOME.short] / c - 1, ret60: close[t + H] / c - 1, maxRise: mx / c - 1 };
}

// ------------------------------------------------------------------ growth (SEC quarters): untested context

export type GrowthQuarter = { end: string; eps: number | null; revenue: number | null };
export type Growth = {
  /** Year-on-year growth of the newest quarter and the two before it (newest first); null where the year-ago figure is missing or not positive. */
  epsYoy: Array<number | null>;
  salesYoy: Array<number | null>;
  epsAccelerating: boolean | null;
  salesAccelerating: boolean | null;
  /** CAN SLIM's growth filter: newest quarter EPS up 25% or more, or sales up 20% or more. */
  canslim: boolean | null;
  newestEnd: string | null;
};

function yoy(cur: number | null | undefined, ago: number | null | undefined): number | null {
  return fin(cur) && fin(ago) && ago > 0 ? cur / ago - 1 : null;
}

/** Quarters oldest first (as company-fundamentals gives them); a year-ago quarter is the one ending 350-380 days earlier. */
export function growthOf(quarters: readonly GrowthQuarter[]): Growth {
  const q = [...quarters].filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.end)).sort((a, b) => a.end.localeCompare(b.end));
  const agoOf = (i: number): GrowthQuarter | null => {
    const end = Date.parse(q[i].end);
    for (let k = i - 1; k >= 0; k--) {
      const d = (end - Date.parse(q[k].end)) / 86400_000;
      if (d >= 350 && d <= 380) return q[k];
      if (d > 380) break;
    }
    return null;
  };
  const epsYoy: Array<number | null> = [];
  const salesYoy: Array<number | null> = [];
  for (let k = 0; k < 3; k++) {
    const i = q.length - 1 - k;
    if (i < 0) {
      epsYoy.push(null);
      salesYoy.push(null);
      continue;
    }
    const ago = agoOf(i);
    epsYoy.push(ago ? yoy(q[i].eps, ago.eps) : null);
    salesYoy.push(ago ? yoy(q[i].revenue, ago.revenue) : null);
  }
  const accel = (g: Array<number | null>) => (g.every(fin) ? (g[0] as number) > (g[1] as number) && (g[1] as number) > (g[2] as number) : null);
  const e0 = epsYoy[0];
  const s0 = salesYoy[0];
  const canslim = e0 == null && s0 == null ? null : (e0 != null && e0 > RULE.canslimEps) || (s0 != null && s0 > RULE.canslimSales);
  return { epsYoy, salesYoy, epsAccelerating: accel(epsYoy), salesAccelerating: accel(salesYoy), canslim, newestEnd: q.length ? q[q.length - 1].end : null };
}

// ------------------------------------------------------------------ parsing Yahoo's daily chart

/**
 * Yahoo v8 chart JSON to bars, oldest first. A bar needs a positive close; a missing or bad high/low takes the close
 * (so range rules read nothing from it); a high under the close or a low over it is bounded by the close. A missing
 * open takes the prior close. Volume: kept for stocks, null otherwise. A repeated day keeps the later copy.
 * `through` drops bars dated after it (an unfinished session).
 */
export function parseYahooBars(json: unknown, kind: AssetKind, through?: string): BreakoutBars | null {
  const r = (json as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<Record<string, Array<number | null> | undefined>> } }> } })?.chart?.result?.[0];
  const ts = r?.timestamp ?? [];
  const q = r?.indicators?.quote?.[0] ?? {};
  const out: BreakoutBars = { days: [], open: [], high: [], low: [], close: [], volume: VOLUME_KINDS.has(kind) ? [] : null };
  ts.forEach((stamp, k) => {
    const c = q.close?.[k];
    if (!fin(c) || !(c > 0)) return;
    const day = new Date(stamp * 1000).toISOString().slice(0, 10);
    if (through && day > through) return;
    const v = q.volume?.[k];
    if (out.volume && (!fin(v) || v < 0)) return;
    const hRaw = q.high?.[k];
    const lRaw = q.low?.[k];
    const oRaw = q.open?.[k];
    const h = fin(hRaw) && hRaw > 0 ? Math.max(hRaw, c) : c;
    const l = fin(lRaw) && lRaw > 0 ? Math.min(lRaw, c) : c;
    const prev = out.close.length ? out.close[out.close.length - 1] : c;
    const o = fin(oRaw) && oRaw > 0 ? oRaw : prev;
    if (out.days.length && out.days[out.days.length - 1] === day) {
      const i = out.days.length - 1;
      out.open[i] = o;
      out.high[i] = h;
      out.low[i] = l;
      out.close[i] = c;
      if (out.volume) out.volume[i] = v as number;
      return;
    }
    out.days.push(day);
    out.open.push(o);
    out.high.push(h);
    out.low.push(l);
    out.close.push(c);
    if (out.volume) out.volume.push(v as number);
  });
  return out.days.length ? out : null;
}

// ------------------------------------------------------------------ display words

/** Missing values show as "–", never NaN, undefined or 0.00. */
export const dash = "–";
export const pctText = (x: number | null | undefined, digits = 1): string => (x == null || !Number.isFinite(x) ? dash : `${signedMinus(x * 100, digits, { plus: false })}%`);
// The shared signed percent: true minus, no sign on a figure that rounds to zero (it could read "-0.0%").
export const signedPct = (x: number | null | undefined, digits = 1): string => fmtSignedPct(x, digits, dash);
export const timesText = (x: number | null | undefined, digits = 1): string => (x == null || !Number.isFinite(x) ? dash : `${x.toFixed(digits)}x`);
export const STAGE_WORDS: Record<Stage, string> = {
  1: "Stage 1: basing (flat 30-week average)",
  2: "Stage 2: advancing (above a rising 30-week average)",
  3: "Stage 3: topping (average flattening or price slipping under a rising one)",
  4: "Stage 4: declining (below a falling 30-week average)",
};
export const UNTESTED = "Untested — shown as context, not used in any score.";
export const NOT_A_FORECAST =
  "These are conditions that were seen before past sharp rises, shown with how often a sharp rise followed and how often it did not. They are not predictions, and nothing here says to buy, sell or how much.";
