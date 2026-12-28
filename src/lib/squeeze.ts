// The short squeeze engine (owner 2026-12-06: "predict squeezes 1–10 trading days before they happen, rather than
// simply ranking the most heavily shorted stocks"). Pure: the setup score, the 100-point stage weights, the five
// stages as chips, the bands, the outcome labels, the walk-forward statistics and the forward record's arithmetic.
// No I/O, no clock. Used by scripts/backtest-squeeze.mjs (history), src/lib/squeeze.server.ts (the watch, the forward
// record and its grader) and the squeeze panels.
//
// Register entries: 2026-12-07-squeeze-setup-history (history; scored into src/lib/squeeze-results.ts) and
// 2026-12-07-squeeze-watch-forward (written down each session from 2026-12-07). Every definition below is the entry's.
//
// HONEST FRAME. High short interest is fuel, not a buy signal: most heavily shorted stocks do not squeeze and many keep
// falling (H1, 2026-12-06-explosive-h1-days-to-cover, failed as a return signal but raised big moves both ways).
// Nothing here is a forecast unless the history test passed for that target; nothing here is advice, sizing or orders.

import { pctPlace } from "./ordinal.ts";
import { signedFixed } from "./signed-text.ts";
import { isSession, previousSession } from "./nyse-calendar.ts";

export const HISTORY_ID = "2026-12-07-squeeze-setup-history";
export const FORWARD_ID = "2026-12-07-squeeze-watch-forward";
export const VERSION = "squeeze-v1";
export const UNTESTED = "Untested — shown as context, not used in any score.";
export const FRAME = "High short interest is fuel, not a buy signal: most heavily shorted stocks don't squeeze, and many keep falling.";
export const NOT_ADVICE = "Not advice: no buy or sell, no sizing, no orders.";
export const dash = "–";

/** Why the inputs the history could not see are missing (the register entry's words, shortened). */
export const MISSING_WHY = {
  siFloat: "Float: no free source the site reads (SEC shares outstanding are shown instead where read).",
  borrow: "Borrow fee: Interactive Brokers' public file (ftp3.interactivebrokers.com) could not be reached from here (2026-12-06); no other lender is tried.",
  utilization: "Utilization: paid data only (Ortex/S3).",
  options: "Options positioning: only for stocks on the options readers' lists; dealer side unknown from public data.",
  ftd: "Fails to deliver: needs sec.gov, which refuses this site.",
} as const;

// ------------------------------------------------------------------ the score (fixed in the history entry)

export type SetupInputs = {
  /** Short interest as a share of float, ranked 0..1 among the day's stocks. Null: missing (no free float). */
  siFloatRank: number | null;
  /** Days to cover, ranked 0 (lowest) .. 1 (highest) among the day's stocks. */
  dtcRank: number | null;
  /** Shares short above the report before. */
  siRising: boolean | null;
  /** Close above the mean of the last 20 closes (itself included). */
  above20: boolean | null;
  /** Volume at least 2x its 50-session average on any of the last 5 sessions. */
  rvol2: boolean | null;
  /** An earnings date (or other dated company catalyst) in the next 10 sessions. */
  catalyst: boolean | null;
  /** Close at least 10% above the close 5 sessions before. */
  up5: boolean | null;
  /** Borrow fee in the top fifth or rising (missing in history and today: the file is unreachable). */
  borrowHot: boolean | null;
  /** Utilization 80% or more (paid data only: always missing). */
  util80: boolean | null;
  /** Options calls-heavy (top fifth) or a dealer short-gamma estimate. */
  optionsHot: boolean | null;
};

export const NO_INPUTS: SetupInputs = { siFloatRank: null, dtcRank: null, siRising: null, above20: null, rvol2: null, catalyst: null, up5: null, borrowHot: null, util80: null, optionsHot: null };

const b1 = (x: boolean | null | undefined) => (x === true ? 1 : 0);
const n1 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? 0 : Math.max(0, Math.min(1, x)));

/** ARM A, the setup score: siFloatRank + dtcRank + siRising + above20 + rvol2 + catalyst (missing parts score 0). */
export function setupScore(x: SetupInputs): number {
  return n1(x.siFloatRank) + n1(x.dtcRank) + b1(x.siRising) + b1(x.above20) + b1(x.rvol2) + b1(x.catalyst);
}

/** ARM A's parts, for the "missing" list: which were not read. */
export const SETUP_PARTS: ReadonlyArray<{ key: keyof SetupInputs; label: string }> = [
  { key: "siFloatRank", label: "short interest as a share of float (rank)" },
  { key: "dtcRank", label: "days to cover (rank)" },
  { key: "siRising", label: "short interest rising vs the report before" },
  { key: "above20", label: "close above its 20-session average" },
  { key: "rvol2", label: "volume 2x its 50-session average in the last 5 sessions" },
  { key: "catalyst", label: "a dated catalyst within 10 sessions" },
];

export function missingParts(x: SetupInputs): string[] {
  return SETUP_PARTS.filter((p) => x[p.key] == null).map((p) => p.label);
}

/** ARM B, the 100-point stage weights (the builder's table from the owner's five stages; see the register entry). */
export const STAGE_WEIGHTS = Object.freeze({
  accumulation: { siFloatRank: 15, siRising: 10 },
  supply: { dtcRank: 10, borrowHot: 10, util80: 5 },
  catalyst: { catalyst: 15 },
  initiation: { above20: 10, rvol2: 10 },
  acceleration: { optionsHot: 10, up5: 5 },
});

export type StageId = keyof typeof STAGE_WEIGHTS;
export const STAGE_IDS: readonly StageId[] = ["accumulation", "supply", "catalyst", "initiation", "acceleration"];
export const STAGE_WORDS: Record<StageId, string> = {
  accumulation: "Accumulation",
  supply: "Supply constraint",
  catalyst: "Catalyst",
  initiation: "Initiation",
  acceleration: "Acceleration",
};

const partValue = (x: SetupInputs, k: string): number => {
  const v = x[k as keyof SetupInputs];
  return typeof v === "number" ? n1(v) : b1(v as boolean | null);
};

/** Points per stage and in all (0..100); `reachable` counts the points whose inputs were read at all. */
export function stagePoints(x: SetupInputs): { total: number; reachable: number; byStage: Record<StageId, { points: number; max: number; read: number }> } {
  let total = 0;
  let reachable = 0;
  const byStage = {} as Record<StageId, { points: number; max: number; read: number }>;
  for (const id of STAGE_IDS) {
    let points = 0;
    let max = 0;
    let read = 0;
    for (const [k, w] of Object.entries(STAGE_WEIGHTS[id])) {
      max += w;
      if (x[k as keyof SetupInputs] != null) read += w;
      points += w * partValue(x, k);
    }
    byStage[id] = { points, max, read };
    total += points;
    reachable += read;
  }
  return { total, reachable, byStage };
}

// ------------------------------------------------------------------ bands (fixed in the history entry)

export type BandA = "low" | "mid" | "high" | "top";
export const BANDS_A: readonly BandA[] = ["low", "mid", "high", "top"];
export const BAND_A_WORDS: Record<BandA, string> = { low: "below 1.5", mid: "1.5 to 2.5", high: "2.5 to 3.5", top: "3.5 and up" };
export const WATCH_MIN = 2.5;

export function bandA(score: number | null | undefined): BandA | null {
  if (score == null || !Number.isFinite(score)) return null;
  return score < 1.5 ? "low" : score < 2.5 ? "mid" : score < 3.5 ? "high" : "top";
}

export type BandB = "b0" | "b20" | "b40";
export const BANDS_B: readonly BandB[] = ["b0", "b20", "b40"];
export const BAND_B_WORDS: Record<BandB, string> = { b0: "below 20 points", b20: "20 to 40 points", b40: "40 points and up" };

export function bandB(points: number | null | undefined): BandB | null {
  if (points == null || !Number.isFinite(points)) return null;
  return points < 20 ? "b0" : points < 40 ? "b20" : "b40";
}

// ------------------------------------------------------------------ outcome labels

export type TargetId = "UP10_5" | "UP25_10" | "UP50_20" | "DOWN10_5";
export const TARGETS: ReadonlyArray<{ id: TargetId; h: number; move: number; words: string }> = [
  { id: "UP10_5", h: 5, move: 0.1, words: "+10% within 5 sessions" },
  { id: "UP25_10", h: 10, move: 0.25, words: "+25% within 10 sessions" },
  { id: "UP50_20", h: 20, move: 0.5, words: "+50% within 20 sessions" },
  { id: "DOWN10_5", h: 5, move: -0.1, words: "−10% within 5 sessions" },
];
export const MAX_H = 20;

/** Whether some close in i+1..i+h reached the move from close i (up: at least +move; down: at most move). Null when the bars do not reach. */
export function reached(closes: readonly number[], i: number, h: number, move: number): boolean | null {
  if (i < 0 || i + h > closes.length - 1 || !(closes[i] > 0)) return null;
  for (let k = i + 1; k <= i + h; k++) {
    const r = closes[k] / closes[i] - 1;
    if (move >= 0 ? r >= move : r <= move) return true;
  }
  return false;
}

/** The four labels from close i; null for any whose window is not covered. */
export function labelsFrom(closes: readonly number[], i: number): Record<TargetId, boolean | null> {
  const out = {} as Record<TargetId, boolean | null>;
  for (const t of TARGETS) out[t.id] = reached(closes, i, t.h, t.move);
  return out;
}

/** Largest close gain and largest close fall over i+1..i+h against close i. */
export function mfeMae(closes: readonly number[], i: number, h: number): { mfe: number; mae: number } | null {
  if (i < 0 || i + h > closes.length - 1 || !(closes[i] > 0)) return null;
  let mfe = -Infinity;
  let mae = Infinity;
  for (let k = i + 1; k <= i + h; k++) {
    const r = closes[k] / closes[i] - 1;
    if (r > mfe) mfe = r;
    if (r < mae) mae = r;
  }
  return { mfe, mae };
}

// ------------------------------------------------------------------ features from bars

/** Close at t above the mean of closes t-19..t. Null without 20 closes. */
export function above20At(closes: readonly number[], t: number): boolean | null {
  if (t < 19 || t > closes.length - 1) return null;
  let s = 0;
  for (let k = t - 19; k <= t; k++) s += closes[k];
  return closes[t] > s / 20;
}

/** Volume at least 2x the mean of the 50 sessions before, on any of t-4..t. Null without 54 earlier volumes. */
export function rvol2Within5(volume: readonly number[] | null, t: number): boolean | null {
  if (!volume || t - 4 - 50 < 0 || t > volume.length - 1) return null;
  for (let k = t - 4; k <= t; k++) {
    let s = 0;
    for (let j = k - 50; j < k; j++) s += volume[j];
    const avg = s / 50;
    if (avg > 0 && volume[k] >= 2 * avg) return true;
  }
  return false;
}

/** Close at t at least 10% above the close at t-5. */
export function up5At(closes: readonly number[], t: number): boolean | null {
  if (t < 5 || t > closes.length - 1 || !(closes[t - 5] > 0)) return null;
  return closes[t] / closes[t - 5] - 1 >= 0.1;
}

// e2e4 (2026-12-25-e2e4-squeeze-chart-by-session, version s1): the same two parts counted by NYSE session. Recorded
// beside squeeze-v1's record only; above20At and up5At stay the registered records' parts.

/** True when days[t-k..t] are the k+1 NYSE sessions ending at days[t], in order, with no other day between. */
export function heldSessions(days: readonly string[], t: number, k: number): boolean {
  if (t < k || t > days.length - 1 || !isSession(days[t])) return false;
  let want = days[t];
  for (let i = 1; i <= k; i++) {
    want = previousSession(want);
    if (days[t - i] !== want) return false;
  }
  return true;
}

/** ABOVE20_S: above20At over the 20 NYSE sessions ending at days[t]; null unless all 20 are held. */
export function above20BySession(days: readonly string[], closes: readonly number[], t: number): boolean | null {
  return days.length === closes.length && heldSessions(days, t, 19) ? above20At(closes, t) : null;
}

/** UP5_S: up5At against the 5th NYSE session before days[t]; null unless the 6 sessions are held. */
export function up5BySession(days: readonly string[], closes: readonly number[], t: number): boolean | null {
  return days.length === closes.length && heldSessions(days, t, 5) ? up5At(closes, t) : null;
}

// e2e6 (amendment 2026-12-25-e2e6-squeeze-rvol2-by-session of e2e4's s1 record): the volume part counted by NYSE session,
// board chart only (the Under $10 digest keeps no volumes). rvol2Within5 stays the registered records' part.

/** RVOL2_S: rvol2Within5 over the 55 NYSE sessions ending at days[t] (50 before the earliest of the 5); null unless all 55 are held. */
export function rvol2BySession(days: readonly string[], volume: readonly number[] | null, t: number): boolean | null {
  return volume != null && days.length === volume.length && heldSessions(days, t, 54) ? rvol2Within5(volume, t) : null;
}

/** How many of the `n` NYSE sessions ending at days[t] the chart does not hold; null when days[t] is not a session. */
export function sessionsMissed(days: readonly string[], t: number, n = 55): number | null {
  if (t < 0 || t > days.length - 1 || !isSession(days[t])) return null;
  const held = new Set(days.slice(0, t + 1));
  let want = days[t];
  let missed = 0;
  for (let i = 1; i < n; i++) {
    want = previousSession(want);
    if (!held.has(want)) missed++;
  }
  return missed;
}

/** Percentile ranks 0..1 (average rank for ties); a single value ranks 0.5. Non-finite values get null. */
export function percentileRanks(values: ReadonlyArray<number | null>): Array<number | null> {
  const idx = values.map((v, i) => ({ v, i })).filter((x): x is { v: number; i: number } => x.v != null && Number.isFinite(x.v));
  idx.sort((a, b) => a.v - b.v);
  const out: Array<number | null> = values.map(() => null);
  const n = idx.length;
  let k = 0;
  while (k < n) {
    let j = k;
    while (j + 1 < n && idx[j + 1].v === idx[k].v) j++;
    const avg = (k + j) / 2;
    for (let m = k; m <= j; m++) out[idx[m].i] = n > 1 ? avg / (n - 1) : 0.5;
    k = j + 1;
  }
  return out;
}

// ------------------------------------------------------------------ statistics for the walk-forward test

export const sigmoid = (z: number) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

/**
 * Logistic regression y ~ a + b x by Newton-Raphson with a small L2 penalty on b. Takes sufficient statistics
 * grouped by distinct x (counts and successes), so a fit over 100,000 rows with few distinct scores is cheap.
 */
export function fitLogistic(groups: ReadonlyArray<{ x: number; n: number; y: number }>, l2 = 1e-6, iters = 50): { a: number; b: number } {
  const N = groups.reduce((s, g) => s + g.n, 0);
  const Y = groups.reduce((s, g) => s + g.y, 0);
  if (N === 0) return { a: 0, b: 0 };
  const p0 = Math.min(1 - 1e-9, Math.max(1e-9, Y / N));
  let a = Math.log(p0 / (1 - p0));
  let b = 0;
  for (let it = 0; it < iters; it++) {
    let ga = 0;
    let gb = -l2 * b;
    let haa = 0;
    let hab = 0;
    let hbb = l2;
    for (const g of groups) {
      const p = sigmoid(a + b * g.x);
      const w = g.n * p * (1 - p);
      ga += g.y - g.n * p;
      gb += (g.y - g.n * p) * g.x;
      haa += w;
      hab += w * g.x;
      hbb += w * g.x * g.x;
    }
    const det = haa * hbb - hab * hab;
    if (!(Math.abs(det) > 1e-12)) break;
    const da = (hbb * ga - hab * gb) / det;
    const db = (haa * gb - hab * ga) / det;
    a += da;
    b += db;
    if (Math.abs(da) < 1e-10 && Math.abs(db) < 1e-10) break;
  }
  return { a, b };
}

/** Groups (x, y) pairs by x rounded to 1e-6, for fitLogistic. */
export function groupXY(xs: ArrayLike<number>, ys: ArrayLike<number>, keep?: (i: number) => boolean): Array<{ x: number; n: number; y: number }> {
  const m = new Map<number, { x: number; n: number; y: number }>();
  for (let i = 0; i < xs.length; i++) {
    if (keep && !keep(i)) continue;
    const x = Math.round(xs[i] * 1e6) / 1e6;
    const g = m.get(x) ?? { x, n: 0, y: 0 };
    g.n++;
    g.y += ys[i];
    m.set(x, g);
  }
  return [...m.values()];
}

export const clampP = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));
export const brier = (p: number, y: number) => (p - y) * (p - y);
export const logLoss = (p: number, y: number) => -(y ? Math.log(clampP(p)) : Math.log(1 - clampP(p)));

/** Calibration: the logistic fit of y on logit(p) over predictions; slope 1 and intercept 0 are perfect. */
export function calibration(ps: ArrayLike<number>, ys: ArrayLike<number>): { slope: number; intercept: number } {
  const xs = Array.from({ length: ps.length }, (_, i) => {
    const p = clampP(ps[i]);
    return Math.log(p / (1 - p));
  });
  // Bin logits to 1e-3 so grouping stays small.
  const bx = xs.map((x) => Math.round(x * 1000) / 1000);
  const { a, b } = fitLogistic(groupXY(bx, ys), 0);
  return { slope: b, intercept: a };
}

export function meanOf(xs: readonly number[]): number | null {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
}

/** Mean, standard error and t over a series (e.g. monthly means). */
export function tStat(xs: readonly number[]): { n: number; mean: number | null; se: number | null; t: number | null } {
  const n = xs.length;
  if (n < 2) return { n, mean: n ? xs[0] : null, se: null, t: null };
  const m = xs.reduce((s, x) => s + x, 0) / n;
  const v = xs.reduce((s, x) => s + (x - m) * (x - m), 0) / (n - 1);
  const se = Math.sqrt(v / n);
  return { n, mean: m, se, t: se > 0 ? m / se : null };
}

export function normCdf(z: number): number {
  // Abramowitz-Stegun 7.1.26 on erf.
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
export const pTwo = (t: number | null) => (t == null || !Number.isFinite(t) ? null : 2 * (1 - normCdf(Math.abs(t))));

/** Benjamini-Hochberg adjusted p values (nulls stay null and are not counted). */
export function bh(ps: ReadonlyArray<number | null>): Array<number | null> {
  const idx = ps.map((p, i) => ({ p, i })).filter((x): x is { p: number; i: number } => x.p != null);
  const m = idx.length;
  idx.sort((a, b) => a.p - b.p);
  const out: Array<number | null> = ps.map(() => null);
  let min = 1;
  for (let k = m - 1; k >= 0; k--) {
    min = Math.min(min, (idx[k].p * m) / (k + 1));
    out[idx[k].i] = min;
  }
  return out;
}

/** mulberry32: the house's seeded generator (same as explosive-board.ts). */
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

export const SEED = 20261207;

/** The pass rule of one (arm, target) pair. */
export type PairJudge = {
  gainBase: number | null;
  gainDtc: number | null;
  pBh: number | null;
  earlyBase: number | null;
  earlyDtc: number | null;
  lateBase: number | null;
  lateDtc: number | null;
  slope: number | null;
  months: number;
  placeboPass: boolean;
};
export type PairVerdict = "passed" | "did not pass" | "too few to tell" | "void";
export const MIN_MONTHS = 24;
export const SLOPE_RANGE: readonly [number, number] = [0.8, 1.25];

export function pairVerdict(j: PairJudge): PairVerdict {
  if (j.months < MIN_MONTHS) return "too few to tell";
  if (j.placeboPass) return "void";
  const pos = (x: number | null) => x != null && x > 0;
  const ok =
    pos(j.gainBase) && pos(j.gainDtc) && j.pBh != null && j.pBh < 0.05 && pos(j.earlyBase) && pos(j.earlyDtc) && pos(j.lateBase) && pos(j.lateDtc) && j.slope != null && j.slope >= SLOPE_RANGE[0] && j.slope <= SLOPE_RANGE[1];
  return ok ? "passed" : "did not pass";
}

export type FileVerdict = "passed" | "passed in part" | "did not pass" | "too few to tell" | "void";
export function fileVerdict(vs: readonly PairVerdict[]): FileVerdict {
  if (vs.length && vs.every((v) => v === "passed")) return "passed";
  if (vs.some((v) => v === "passed")) return "passed in part";
  if (vs.length && vs.every((v) => v === "too few to tell")) return "too few to tell";
  if (vs.length && vs.every((v) => v === "void")) return "void";
  return "did not pass";
}

// ------------------------------------------------------------------ the five stages (display)

export type LiveFacts = {
  symbol: string;
  /** FINRA consolidated short interest (reported, by settlement date). */
  si: { shares: number; previous: number | null; change: number | null; daysToCover: number | null; settlement: string; firstSeen: string | null } | null;
  /** Shares outstanding (SEC, where read) and its date; float is never read. */
  sharesOut: { value: number; asOf: string | null } | null;
  /** FINRA daily short-sale volume share over the last 5 files: a flow figure, not outstanding shorts. */
  shortVolShare: { share: number; from: string; to: string } | null;
  close: number | null;
  closeDay: string | null;
  inputs: SetupInputs;
  nextCatalyst: { date: string; what: string } | null;
  /** Share count growth over about a year (dilution), and share-offering papers in the last year. */
  dilution: { growth: number | null; offerings365: number | null } | null;
  options: { label: string; topFifth: boolean } | null;
};

export type Stage = { id: StageId; on: boolean | null; why: string };

// One decimal under 1%: a change of +0.4% that lit a stage read "+0%" (dataaudit M29).
const pctTxt = (x: number, d = 0) => `${signedFixed(x * 100, d === 0 && x !== 0 && Math.abs(x) < 0.01 ? 1 : d)}%`;

/** The five stages as on/off chips from the data (null: could not be read). */
export function stagesOf(f: LiveFacts): Stage[] {
  const x = f.inputs;
  const acc: Stage = x.siRising == null ? { id: "accumulation", on: null, why: "no FINRA change on file" } : { id: "accumulation", on: x.siRising, why: x.siRising ? `shares short up ${f.si?.change != null ? pctTxt(f.si.change) : ""} vs the report before`.trim() : "shares short not rising" };
  const dtcHigh = x.dtcRank != null ? x.dtcRank >= 0.8 : null;
  const sup: Stage = dtcHigh == null ? { id: "supply", on: null, why: "days to cover not on file" } : { id: "supply", on: dtcHigh, why: `days to cover ${f.si?.daysToCover != null ? f.si.daysToCover.toFixed(1) : dash} (${pctPlace(x.dtcRank ?? 0)} percentile)${dtcHigh ? "" : ", below the top fifth"}; borrow and utilization not readable` };
  const cat: Stage = x.catalyst == null ? { id: "catalyst", on: null, why: "no catalyst dates read" } : { id: "catalyst", on: x.catalyst, why: x.catalyst && f.nextCatalyst ? `${f.nextCatalyst.what} ${f.nextCatalyst.date}` : "no dated catalyst in the next 10 sessions" };
  const ini: Stage = x.above20 == null && x.rvol2 == null ? { id: "initiation", on: null, why: "no daily chart read" } : { id: "initiation", on: x.above20 === true && x.rvol2 === true, why: `${x.above20 ? "above" : x.above20 === false ? "below" : "?"} its 20-session average; ${x.rvol2 ? "volume 2x+ in the last 5 sessions" : x.rvol2 === false ? "no 2x volume day in the last 5 sessions" : "volume not read"}` };
  const acl: Stage = x.up5 == null && x.optionsHot == null ? { id: "acceleration", on: null, why: "no chart or options read" } : { id: "acceleration", on: x.up5 === true || x.optionsHot === true, why: [x.up5 ? "up 10%+ in 5 sessions" : x.up5 === false ? "not up 10% in 5 sessions" : null, x.optionsHot ? "options calls-heavy" : null].filter(Boolean).join("; ") || "–" };
  return [acc, sup, cat, ini, acl];
}

export type Evidence = { for: string[]; against: string[]; missing: string[]; confirm: string[]; invalidate: string[] };

/** Evidence for and against, what is missing or stale, and what would confirm or invalidate the setup. */
export function evidenceOf(f: LiveFacts, today: string): Evidence {
  const x = f.inputs;
  const out: Evidence = { for: [], against: [], missing: [], confirm: [], invalidate: [] };
  if (f.si) {
    if (f.si.daysToCover != null) (f.si.daysToCover >= 5 ? out.for : out.against).push(`${f.si.daysToCover.toFixed(1)} days to cover (FINRA, settled ${f.si.settlement})`);
    if (f.si.change != null) (f.si.change > 0 ? out.for : out.against).push(`shares short ${pctTxt(f.si.change)} vs the report before`);
    const age = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${f.si.settlement}T00:00:00Z`)) / 86400000);
    if (age > 21) out.missing.push(`short interest is ${age} days old (settled ${f.si.settlement}); FINRA reports twice a month`);
  } else out.missing.push("no FINRA short interest on file for this stock");
  if (x.above20 != null) (x.above20 ? out.for : out.against).push(x.above20 ? "close above its 20-session average" : "close below its 20-session average");
  if (x.rvol2 != null) (x.rvol2 ? out.for : out.against).push(x.rvol2 ? "volume 2x+ its 50-session average in the last 5 sessions" : "no heavy-volume day in the last 5 sessions");
  if (x.catalyst === true && f.nextCatalyst) out.for.push(`dated catalyst: ${f.nextCatalyst.what} ${f.nextCatalyst.date}`);
  if (f.dilution?.offerings365) out.against.push(`${f.dilution.offerings365} share-offering paper(s) in the last year (dilution supplies shares to shorts)`);
  if (f.dilution?.growth != null && f.dilution.growth >= 0.2) out.against.push(`share count up ${pctTxt(f.dilution.growth)} in about a year`);
  out.missing.push(MISSING_WHY.siFloat, MISSING_WHY.borrow, MISSING_WHY.utilization, MISSING_WHY.ftd);
  if (x.optionsHot == null) out.missing.push(MISSING_WHY.options);
  if (x.above20 == null && x.rvol2 == null) out.missing.push("no daily chart stored for this stock today");
  out.confirm.push("a close on 2x+ volume above the recent high", "the next FINRA report showing shares short falling while the price rises (the SQUEEZE label)");
  if (f.nextCatalyst && !x.catalyst) out.confirm.push(`a catalyst landing (next on file: ${f.nextCatalyst.what} ${f.nextCatalyst.date})`);
  out.invalidate.push("a close back below the 20-session average on heavy volume", "a share offering or ATM filing (new supply)", "shares short rising while the price falls (shorts are winning)");
  return out;
}

/** Short-seller pain scenarios: where shorts who entered at each VWAP stand at the close. Scenarios, not positions. */
export function painScenarios(days: ReadonlyArray<{ close: number; volume: number | null }>, close: number): Array<{ window: 20 | 50 | 100; vwap: number | null; shortsPnL: number | null }> {
  const one = (w: 20 | 50 | 100) => {
    const xs = days.slice(-w);
    if (xs.length < w) return { window: w, vwap: null, shortsPnL: null };
    let pv = 0;
    let v = 0;
    for (const d of xs) {
      if (d.volume == null || !(d.volume > 0)) continue;
      pv += d.close * d.volume;
      v += d.volume;
    }
    const vwap = v > 0 ? pv / v : null;
    // A short opened at the VWAP gains (vwap − close) / vwap: the return on the price it was opened at.
    return { window: w, vwap, shortsPnL: vwap != null && vwap > 0 && close > 0 ? 1 - close / vwap : null };
  };
  return [one(20), one(50), one(100)];
}

// ------------------------------------------------------------------ the watch row (both tabs, the stock page)

export type SqueezeRow = {
  s: string;
  name: string | null;
  price: number | null;
  day: string | null;
  siPctOut: number | null;
  si: LiveFacts["si"];
  sharesOut: LiveFacts["sharesOut"];
  shortVolShare: LiveFacts["shortVolShare"];
  inputs: SetupInputs;
  score: number | null;
  band: BandA | null;
  points: number;
  pointsReachable: number;
  stages: Stage[];
  missing: string[];
  nextCatalyst: LiveFacts["nextCatalyst"];
  dilution: LiveFacts["dilution"];
  watch: boolean;
};

/** A row is scored only when the chart parts and the FINRA parts were read (the forward entry's rule). */
export function scoredOf(x: SetupInputs): boolean {
  return x.dtcRank != null && x.siRising != null && x.above20 != null && x.rvol2 != null && x.catalyst != null;
}

/**
 * tabs17: a filed share count the short position dwarfs is not this listing's count (FBYD, 2026-12-20: a cover-page
 * count of 10 shares against 2.7 million shares short read "26,529,560.0%" short of shares). Short interest can top
 * 100% of the shares out, rarely; above twice the count the count is wrong, and neither the share count nor the
 * short share of it is shown.
 */
export const SHORT_OVER_COUNT_MAX = 2;
export function usableSharesOut(f: Pick<LiveFacts, "si" | "sharesOut">): LiveFacts["sharesOut"] {
  if (!f.sharesOut || !(f.sharesOut.value > 0)) return null;
  if (f.si && f.si.shares > SHORT_OVER_COUNT_MAX * f.sharesOut.value) return null;
  return f.sharesOut;
}

export function squeezeRow(f: LiveFacts, name: string | null): SqueezeRow {
  const scored = scoredOf(f.inputs);
  const sharesOut = usableSharesOut(f);
  const score = scored ? setupScore(f.inputs) : null;
  const pts = stagePoints(f.inputs);
  return {
    s: f.symbol,
    name,
    price: f.close,
    day: f.closeDay,
    siPctOut: f.si && sharesOut ? f.si.shares / sharesOut.value : null,
    si: f.si,
    sharesOut,
    shortVolShare: f.shortVolShare,
    inputs: f.inputs,
    score,
    band: bandA(score),
    points: pts.total,
    pointsReachable: pts.reachable,
    stages: stagesOf(f),
    missing: missingParts(f.inputs),
    nextCatalyst: f.nextCatalyst,
    dilution: f.dilution,
    watch: score != null && score >= WATCH_MIN,
  };
}

export type SqueezeSort = "score" | "dtc" | "siChange" | "siPct" | "points" | "symbol";
export function sortSqueeze<T extends SqueezeRow>(rows: readonly T[], key: SqueezeSort): T[] {
  const n = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? -Infinity : x);
  const cmp: Record<SqueezeSort, (a: SqueezeRow, b: SqueezeRow) => number> = {
    score: (a, b) => n(b.score) - n(a.score) || n(b.si?.daysToCover) - n(a.si?.daysToCover),
    dtc: (a, b) => n(b.si?.daysToCover) - n(a.si?.daysToCover),
    siChange: (a, b) => n(b.si?.change) - n(a.si?.change),
    siPct: (a, b) => n(b.siPctOut) - n(a.siPctOut),
    points: (a, b) => b.points - a.points,
    symbol: () => 0,
  };
  return [...rows].sort((a, b) => cmp[key](a, b) || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0));
}

// ------------------------------------------------------------------ the forward record

export type WatchDay = {
  day: string;
  version: string;
  writtenAt: string;
  /** [symbol, score, watch 0/1, close on D] for every scored stock. */
  scored: Array<[string, number, 0 | 1, number]>;
  /** Stocks seen but not scored, by reason. */
  notScored: Record<string, number>;
};

/** Labels per symbol: [UP10_5, UP25_10, UP50_20, DOWN10_5] as 1/0. */
export type WatchOutcome = { gradedAt: string; labels: Record<string, [0 | 1, 0 | 1, 0 | 1, 0 | 1]>; missing: number };

export const FWD = Object.freeze({ horizon: MAX_H, minWatch: 3, minOther: 20, nwLags: 5, passT: 2, minWatchStockSessions: 300, minSessions: 60, endDay: "2027-12-31", placeboDraws: 200, placeboVoid: 0.1, giveUpDays: 60 });

export type WatchSession = { day: string; counts: boolean; why: string | null; nWatch: number; nOther: number; diffs: [number | null, number | null, number | null, number | null]; watchHits: [number, number, number, number]; otherHits: [number, number, number, number] };

export function watchSession(rec: WatchDay, out: WatchOutcome): WatchSession {
  const w: Array<[0 | 1, 0 | 1, 0 | 1, 0 | 1]> = [];
  const o: Array<[0 | 1, 0 | 1, 0 | 1, 0 | 1]> = [];
  for (const [s, , isW] of rec.scored) {
    const l = out.labels[s];
    if (!l) continue;
    (isW ? w : o).push(l);
  }
  const sum = (xs: typeof w, k: number) => xs.reduce((a, l) => a + l[k], 0);
  const watchHits = [0, 1, 2, 3].map((k) => sum(w, k)) as WatchSession["watchHits"];
  const otherHits = [0, 1, 2, 3].map((k) => sum(o, k)) as WatchSession["otherHits"];
  const counts = w.length >= FWD.minWatch && o.length >= FWD.minOther;
  const diffs = [0, 1, 2, 3].map((k) => (counts ? watchHits[k] / w.length - otherHits[k] / o.length : null)) as WatchSession["diffs"];
  return { day: rec.day, counts, why: counts ? null : `${w.length} watch and ${o.length} other stocks with outcomes (need ${FWD.minWatch} and ${FWD.minOther})`, nWatch: w.length, nOther: o.length, diffs, watchHits, otherHits };
}

/** Newey-West (Bartlett) standard error of a mean. */
export function nwSe(xs: readonly number[], lags: number): number | null {
  const n = xs.length;
  if (n < 2) return null;
  const m = xs.reduce((a, x) => a + x, 0) / n;
  const e = xs.map((x) => x - m);
  let v = e.reduce((a, x) => a + x * x, 0) / n;
  for (let l = 1; l <= Math.min(lags, n - 1); l++) {
    let c = 0;
    for (let t = l; t < n; t++) c += e[t] * e[t - l];
    v += 2 * (1 - l / (lags + 1)) * (c / n);
  }
  return v > 0 ? Math.sqrt(v / n) : null;
}

export type FwdJudged = { n: number; mean: number | null; t: number | null; firstMean: number | null; secondMean: number | null; pass: boolean };
export function judgeFwd(xs: readonly number[]): FwdJudged {
  const n = xs.length;
  if (!n) return { n, mean: null, t: null, firstMean: null, secondMean: null, pass: false };
  const mean = xs.reduce((a, x) => a + x, 0) / n;
  const se = nwSe(xs, FWD.nwLags);
  const t = se ? mean / se : null;
  const h = Math.floor(n / 2);
  const first = meanOf(xs.slice(0, h));
  const second = meanOf(xs.slice(h));
  return { n, mean, t, firstMean: first, secondMean: second, pass: t != null && t >= FWD.passT && mean > 0 && (first ?? 0) > 0 && (second ?? 0) > 0 };
}

export type WatchTally = {
  registerId: string;
  asOf: string;
  written: number;
  graded: number;
  counted: number;
  watchStockSessions: number;
  rates: Array<{ target: TargetId; watch: number | null; other: number | null; nWatch: number; nOther: number }>;
  judged: FwdJudged;
  verdict: "COLLECTING" | "PASS" | "NO EDGE" | "TOO FEW TO TELL" | "VOID";
  note: string;
  skipped: Array<{ day: string; why: string }>;
};

export function watchTally(days: ReadonlyArray<{ rec: WatchDay; out: WatchOutcome | null }>, today: string, withPlacebo = true): WatchTally {
  const graded = days.filter((d) => d.out != null) as Array<{ rec: WatchDay; out: WatchOutcome }>;
  const series: number[] = [];
  const skipped: WatchTally["skipped"] = [];
  const tot = { w: [0, 0, 0, 0], o: [0, 0, 0, 0], nw: 0, no: 0 };
  let watchStockSessions = 0;
  for (const { rec, out } of graded) {
    const s = watchSession(rec, out);
    if (!s.counts) {
      skipped.push({ day: rec.day, why: s.why ?? "not counted" });
      continue;
    }
    series.push(s.diffs[0] as number);
    watchStockSessions += s.nWatch;
    tot.nw += s.nWatch;
    tot.no += s.nOther;
    for (let k = 0; k < 4; k++) {
      tot.w[k] += s.watchHits[k];
      tot.o[k] += s.otherHits[k];
    }
  }
  const judged = judgeFwd(series);
  const barMet = watchStockSessions >= FWD.minWatchStockSessions && series.length >= FWD.minSessions;
  const due = barMet || today >= FWD.endDay;
  let verdict: WatchTally["verdict"] = "COLLECTING";
  let note = `Filling in: ${watchStockSessions} watch stock-sessions of ${FWD.minWatchStockSessions} and ${series.length} counted sessions of ${FWD.minSessions} needed; judged then or on ${FWD.endDay}.`;
  if (due) {
    const p = withPlacebo ? watchPlacebo(graded) : { draws: 0, passed: 0, void: false };
    // algo12: too few comes first, as the entry words its end date; a placebo over too few sessions decides nothing.
    if (!barMet) {
      verdict = "TOO FEW TO TELL";
      note = `Too few to tell on ${FWD.endDay}: ${watchStockSessions} watch stock-sessions over ${series.length} counted sessions.`;
    } else if (p.void) {
      verdict = "VOID";
      note = `Void: ${p.passed} of ${p.draws} placebo draws passed.`;
    } else {
      verdict = judged.pass ? "PASS" : "NO EDGE";
      note = judged.pass ? "Passed forward: watch-list stocks reached +10% within 5 sessions more often than the other scored stocks." : "No edge: watch-list stocks did not reach +10% within 5 sessions more often by the registered margin.";
    }
  }
  return {
    registerId: FORWARD_ID,
    asOf: today,
    written: days.length,
    graded: graded.length,
    counted: series.length,
    watchStockSessions,
    rates: TARGETS.map((t, k) => ({ target: t.id, watch: tot.nw ? tot.w[k] / tot.nw : null, other: tot.no ? tot.o[k] / tot.no : null, nWatch: tot.nw, nOther: tot.no })),
    judged,
    verdict,
    note,
    skipped: skipped.slice(-20),
  };
}

export function watchPlacebo(sessions: ReadonlyArray<{ rec: WatchDay; out: WatchOutcome }>, draws: number = FWD.placeboDraws, seed: number = SEED): { draws: number; passed: number; void: boolean } {
  const rnd = mulberry32(seed);
  let passed = 0;
  for (let d = 0; d < draws; d++) {
    const series: number[] = [];
    for (const { rec, out } of sessions) {
      if (!watchSession(rec, out).counts) continue;
      const marks = rec.scored.map((r) => r[2]);
      for (let i = marks.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [marks[i], marks[j]] = [marks[j], marks[i]];
      }
      const fake: WatchDay = { ...rec, scored: rec.scored.map((r, i) => [r[0], r[1], marks[i], r[3]]) };
      const s = watchSession(fake, out);
      if (s.counts && s.diffs[0] != null) series.push(s.diffs[0]);
    }
    if (judgeFwd(series).pass) passed++;
  }
  return { draws, passed, void: draws > 0 && passed / draws > FWD.placeboVoid };
}

// ------------------------------------------------------------------ the history results file's shape

export type PairResult = {
  arm: "A" | "B";
  target: TargetId;
  predictions: number;
  months: number;
  baseRate: number | null;
  brier: { arm: number | null; base: number | null; dtc: number | null };
  logLoss: { arm: number | null; base: number | null; dtc: number | null };
  gainBase: { mean: number | null; t: number | null; p: number | null };
  gainDtc: { mean: number | null; t: number | null; p: number | null };
  primaryP: number | null;
  bhP: number | null;
  early: { from: string | null; to: string | null; months: number; gainBase: number | null; gainDtc: number | null };
  late: { from: string | null; to: string | null; months: number; gainBase: number | null; gainDtc: number | null };
  calibration: { slope: number | null; intercept: number | null };
  placebo: { gainBase: number | null; t: number | null; early: number | null; late: number | null; passes: boolean };
  /** The newest fit (the coefficients the site may use if this pair passed): p = 1/(1+exp(-(a + b x score))). */
  lastFit: { month: string; a: number; b: number } | null;
  verdict: PairVerdict;
  why: string;
};

export type BandRow = {
  arm: "A" | "B";
  band: string;
  words: string;
  n: number;
  /** Share with each target ("came true N in 100"), in TARGETS order. */
  rates: Array<number | null>;
  /** "This band or higher" as the flag: precision, recall and false positive rate per target. */
  atOrAbove: Array<{ precision: number | null; recall: number | null; fpr: number | null }>;
  explode1d10: number | null;
  squeeze10: number | null;
  squeezeN: number;
  mfe: { mean: number | null; median: number | null };
  mae: { mean: number | null; median: number | null };
  excessAfterCost: { mean: number | null; t: number | null; months: number };
};

export type SqueezeHistory = {
  registerId: string;
  status: "scored";
  generatedAt: string;
  entrySha256: string;
  verdict: FileVerdict;
  headline: string;
  answer: string;
  coverage: { reports: string; formations: number; stockDates: number; distinct: number; from: string | null; to: string | null; predictedFrom: string | null; predictedTo: string | null };
  baseRates: Record<TargetId, number | null>;
  pairs: PairResult[];
  bands: BandRow[];
  missing: string[];
  caveats: string[];
};

// ------------------------------------------------------------------ what a panel may show for a score

export type ScoreReading = {
  target: TargetId;
  words: string;
  /** "forecast": ARM A passed for this target, so its newest walk-forward fit is shown as a probability. "history": it did not, so only the band's past rate is shown, as description. */
  kind: "forecast" | "history";
  /** The calibrated probability (forecast) or the band's past rate (history). */
  p: number | null;
  /** The band's past rate, always (descriptive). */
  bandRate: number | null;
  verdict: PairVerdict | null;
};

/**
 * For a live ARM A score: per target, the passed pair's calibrated probability, else the band's history only. ARM B is
 * never used for a live probability: its live points can include options, which its history never saw (always 0).
 */
export function readingsFor(score: number | null, h: Pick<SqueezeHistory, "pairs" | "bands"> | null): ScoreReading[] {
  const band = bandA(score);
  return TARGETS.map((t, k) => {
    const pair = h?.pairs.find((p) => p.arm === "A" && p.target === t.id) ?? null;
    const row = band ? h?.bands.find((b) => b.arm === "A" && b.band === band) ?? null : null;
    const bandRate = row?.rates[k] ?? null;
    if (pair?.verdict === "passed" && pair.lastFit && score != null) return { target: t.id, words: t.words, kind: "forecast", p: sigmoid(pair.lastFit.a + pair.lastFit.b * score), bandRate, verdict: pair.verdict };
    return { target: t.id, words: t.words, kind: "history", p: bandRate, bandRate, verdict: pair?.verdict ?? null };
  });
}

/** "came true N in 100" */
export const inHundred = (p: number | null | undefined) => (p == null || !Number.isFinite(p) ? dash : `${Math.round(p * 100)} in 100`);

/**
 * The Next catalyst cell (dataaudit8 A4): the next dated company event on file, else why there is none. `read` is the
 * row's catalyst input: null when the catalyst store never read the stock (not covered), false or true when it did (so
 * an empty cell means nothing is on file in the store's 45-day window). Pure.
 */
export function nextCatalystText(next: { date: string; what: string } | null | undefined, read: boolean | null | undefined): string {
  if (next) return `${next.what} ${next.date}`;
  return read == null ? "not covered" : "none on file";
}
