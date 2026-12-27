// algo2 (register 2026-12-27-algo2-learning-rule-forward, version algo-rule-v1; Wave A T1.1): the registered nightly
// learning rule, pure. Per group, exponential weights over a fixed menu of price-free forecasters (ours, the 28-day base
// rate, ours tempered, ours sharpened, ours recalibrated on the 28-day window), updated once a night on rows graded since
// the last update. The price never enters: no function here takes it. The blend is stored beside our chance and never
// shown until the entry passes at its judge date (2027-02-20) and the owner is asked.
//
// IMPORTS: relative ".ts" paths only, so the node test runs this file.
import { learningRule as R } from "./params.ts";

export type RuleRow = { subject: string; made: string; due: string; graded: string | null; ours: number; y: 0 | 1 | null };
/** One stored update: the weights after it, and the base rate and recal fit the members use until the next one. */
export type RuleState = { group: string; night: string; at: string; weights: number[]; base: number; recal: [number, number] | null; rowsUsed: number; gradedThrough: string | null };

const clip = (p: number) => Math.min(R.clip[1], Math.max(R.clip[0], p));
const logit = (p: number) => Math.log(p / (1 - p));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** The five members' chances for one row, in R.members order. */
export function members(ours: number, base: number, recal: [number, number] | null): number[] {
  const o = clip(ours);
  const x = logit(o);
  return [o, clip(base), clip(sigmoid(R.temper * x)), clip(sigmoid(R.sharpen * x)), recal ? clip(sigmoid(recal[0] + recal[1] * x)) : o];
}

/** The base rate of the window's graded rows (0.5 under baseMinRows). */
export function baseRate(window: Array<{ y: 0 | 1 }>): number {
  return window.length >= R.baseMinRows ? window.reduce((a, r) => a + r.y, 0) / window.length : 0.5;
}

/** Logistic fit y ~ a + b logit(ours), Newton with a ridge toward (0, 1); null under recalMinRows. */
export function recalFit(window: Array<{ ours: number; y: 0 | 1 }>): [number, number] | null {
  if (window.length < R.recalMinRows) return null;
  let a = 0;
  let b = 1;
  for (let it = 0; it < 50; it++) {
    let ga = R.ridge * a, gb = R.ridge * (b - 1), haa = R.ridge, hab = 0, hbb = R.ridge;
    for (const r of window) {
      const x = logit(clip(r.ours));
      const p = sigmoid(a + b * x);
      const e = p - r.y;
      const v = p * (1 - p);
      ga += e; gb += e * x; haa += v; hab += v * x; hbb += v * x * x;
    }
    const det = haa * hbb - hab * hab;
    if (!(Math.abs(det) > 1e-12)) break;
    const da = (hbb * ga - hab * gb) / det;
    const db = (haa * gb - hab * ga) / det;
    a -= da;
    b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  return Number.isFinite(a) && Number.isFinite(b) ? [a, b] : null;
}

/** Normalise, floor every weight, normalise again. */
export function floored(w: number[]): number[] {
  const s = w.reduce((a, x) => a + x, 0);
  const n = w.map((x) => x / s).map((x) => Math.max(R.floor, x));
  const t = n.reduce((a, x) => a + x, 0);
  return n.map((x) => x / t);
}

/** Weights after one night: log w_k -= eta x sum of (p_k - y)^2 over the night's rows, members from the previous state. */
export function updateWeights(prev: Pick<RuleState, "weights" | "base" | "recal">, rows: Array<{ ours: number; y: 0 | 1 }>): number[] {
  const lw = prev.weights.map((w) => Math.log(w));
  for (const r of rows) {
    const p = members(r.ours, prev.base, prev.recal);
    for (let k = 0; k < lw.length; k++) lw[k] -= R.eta * (p[k] - r.y) ** 2;
  }
  const m = Math.max(...lw);
  return floored(lw.map((x) => Math.exp(x - m)));
}

const DAY = 86_400_000;

/**
 * Tonight's update for one group. `first` = the group's first crowd rows per subject (ours a number), with their grade
 * and graded_at; `prev` = the newest stored state before tonight (null: the first update, which stores the start weights
 * and uses no rows). Rows used: graded yes/no with graded_at after prev.gradedThrough and at or before `at`.
 */
export function nightUpdate(group: string, night: string, at: string, first: RuleRow[], prev: RuleState | null): RuleState {
  const atMs = Date.parse(at);
  const graded = first.filter((r) => r.y != null && r.graded != null && Date.parse(r.graded) <= atMs) as Array<RuleRow & { y: 0 | 1; graded: string }>;
  // The 28 UTC days before the update: due on or after that day's date, and before the update itself.
  const fromDay = new Date(atMs - R.windowDays * DAY).toISOString().slice(0, 10);
  const window = graded.filter((r) => r.due.slice(0, 10) >= fromDay && Date.parse(r.due) < atMs);
  const base = baseRate(window);
  const recal = recalFit(window);
  if (!prev) return { group, night, at, weights: floored([...R.start]), base, recal, rowsUsed: 0, gradedThrough: at };
  const fromMs = prev.gradedThrough ? Date.parse(prev.gradedThrough) : -Infinity;
  const used = graded.filter((r) => Date.parse(r.graded) > fromMs);
  const weights = updateWeights(prev, used);
  const through = used.reduce((m, r) => (r.graded > m ? r.graded : m), prev.gradedThrough ?? "");
  return { group, night, at, weights, base, recal, rowsUsed: used.length, gradedThrough: through || prev.gradedThrough };
}

/** The blend for a row from the newest state strictly before its write (null: none yet, or the row is before blendFrom). */
export function blendFor(row: Pick<RuleRow, "made" | "ours">, states: RuleState[]): { blend: number; night: string } | null {
  if (Date.parse(row.made) < Date.parse(R.blendFrom)) return null;
  let s: RuleState | null = null;
  for (const x of states) if (Date.parse(x.at) < Date.parse(row.made) && (!s || x.at > s.at)) s = x;
  if (!s) return null;
  const p = members(row.ours, s.base, s.recal);
  return { blend: p.reduce((a, pk, k) => a + s!.weights[k] * pk, 0), night: s.night };
}
