// The six-stage lifecycle of an explosive move (owner's research, 2026-12-07), register entry
// 2026-12-07-explosive-lifecycle-history. Pure: closes and volumes at t or before only. Descriptive: no stage enters any
// score or ranking.
import { bbWidths } from "./explosive-v2.ts";

export const LIFECYCLE_ID = "2026-12-07-explosive-lifecycle-history";

export type Stage6 = 1 | 2 | 3 | 4 | 5 | 6;
export const STAGE6_WORDS: Record<Stage6, { chip: string; line: string }> = {
  1: { chip: "Dormant", line: "None of the stages below" },
  2: { chip: "Accumulation", line: "Volume on up days at least 1.3x volume on down days over 20 sessions while the price moved under 10%" },
  3: { chip: "Pre-breakout", line: "Within 3% under its 60-session high with a narrow range (Bollinger width in its own bottom quarter of the year)" },
  4: { chip: "Ignition", line: "A move is under way today: a 3-sigma day, or a close above the 20-session high on 2x volume" },
  5: { chip: "Expansion", line: "Already 25%+ above its 10-session low: late, shown greyed with how far it went" },
  6: { chip: "Exhaustion", line: "Up 50%+ from its 20-session low and already 10%+ off its 5-session high: reversal risk" },
};

export const LIFE = Object.freeze({ exhaustRise: 1.5, exhaustOff: 0.9, expandRise: 1.25, preNear: 0.97, preLookback: 60, prePct: 0.25, accRatio: 1.3, accMove: 0.1, ignitionVol: 2 });

/** Share of the last 250 widths (i included) at or below width i; null without 250 finite widths. */
export function widthPct(w: ArrayLike<number>, i: number): number | null {
  if (i - 249 < 0 || !Number.isFinite(w[i]) || !Number.isFinite(w[i - 249])) return null;
  let below = 0;
  for (let k = i - 249; k <= i; k++) if (w[k] <= w[i]) below++;
  return below / 250;
}

/** The stage at i (first match from 6 down). `ex1d` is EXPLODE_1D on i; `w` the Bollinger widths of the series. */
export function stage6At(c: readonly number[], v: readonly number[], i: number, ex1d: boolean, w: ArrayLike<number>): { stage: Stage6; ranBy: number | null } {
  const lo = (n: number) => {
    let m = Infinity;
    for (let k = Math.max(0, i - n); k <= i; k++) m = Math.min(m, c[k]);
    return m;
  };
  const hi = (from: number, to: number) => {
    let m = -Infinity;
    for (let k = Math.max(0, from); k <= to; k++) m = Math.max(m, c[k]);
    return m;
  };
  const lo10 = lo(10);
  const ranBy = lo10 > 0 ? c[i] / lo10 - 1 : null;
  if (c[i] >= LIFE.exhaustRise * lo(20) && c[i] <= LIFE.exhaustOff * hi(i - 5, i)) return { stage: 6, ranBy };
  if (ranBy != null && c[i] >= LIFE.expandRise * lo10) return { stage: 5, ranBy };
  if (i >= 50) {
    let vm = 0;
    for (let k = i - 50; k < i; k++) vm += v[k];
    const brk = c[i] > hi(i - 20, i - 1);
    if (ex1d || (brk && v[i] >= (LIFE.ignitionVol * vm) / 50)) return { stage: 4, ranBy };
  }
  if (i >= LIFE.preLookback) {
    const h = hi(i - LIFE.preLookback, i - 1);
    const p = widthPct(w, i);
    if (c[i] >= LIFE.preNear * h && c[i] <= h && p != null && p <= LIFE.prePct) return { stage: 3, ranBy };
  }
  if (i >= 20) {
    let up = 0;
    let dn = 0;
    for (let k = i - 19; k <= i; k++) {
      if (c[k] > c[k - 1]) up += v[k];
      else if (c[k] < c[k - 1]) dn += v[k];
    }
    if (up >= LIFE.accRatio * dn && dn > 0 && Math.abs(c[i] / c[i - 20] - 1) < LIFE.accMove) return { stage: 2, ranBy };
  }
  return { stage: 1, ranBy };
}

/** Every session's stage for a whole series. */
export function stages6(c: readonly number[], v: readonly number[], ex: ReadonlyArray<boolean | null>): Int8Array {
  const w = bbWidths(c);
  const out = new Int8Array(c.length);
  for (let i = 0; i < c.length; i++) out[i] = stage6At(c, v, i, ex[i] === true, w).stage;
  return out;
}

/** Move starts (close at least 1.25x the close 10 before, none in the 20 sessions before) and each one's lead in stages 2-3. */
export function leadTimes(c: readonly number[], st: ArrayLike<number>): Array<{ start: number; lead: number }> {
  const out: Array<{ start: number; lead: number }> = [];
  let last = -Infinity;
  for (let s = 10; s < c.length; s++) {
    if (!(c[s] >= 1.25 * c[s - 10])) continue;
    const fresh = s - last > 20;
    last = s;
    if (!fresh) continue;
    let lead = 0;
    for (let k = s - 10; k >= 0 && (st[k] === 2 || st[k] === 3); k--) lead++;
    out.push({ start: s, lead });
  }
  return out;
}

/** Average precision (PR-AUC) of scores against 0/1 outcomes. */
export function averagePrecision(scores: ArrayLike<number>, ys: ArrayLike<number>): number | null {
  const idx = Array.from({ length: scores.length }, (_, i) => i).sort((a, b) => scores[b] - scores[a]);
  const pos = Array.from(ys).reduce((a, b) => a + b, 0);
  if (!pos) return null;
  let tp = 0;
  let ap = 0;
  idx.forEach((i, k) => {
    if (ys[i]) {
      tp++;
      ap += tp / (k + 1);
    }
  });
  return ap / pos;
}

/** A display ranking 0-100 from a rank among n (100 = first). A ranking, not a probability. */
export const rankScore = (rank: number, n: number): number => (n <= 1 ? 100 : Math.round(100 * (1 - (rank - 1) / (n - 1))));
