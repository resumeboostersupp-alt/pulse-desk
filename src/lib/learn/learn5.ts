// learn5 stage b: the pure pieces of scripts/learn5.mjs (registers 2026-12-20-learn5-wl-refit-repaired-history,
// -wl-promotion-rule, -chance-recalibration-history and -best-buy-formula, all written before this file). Every number
// here is fixed in those entries; never tuned after a run.
import { fnv1a } from "../signals/forward.ts";
import * as C from "./wl-challengers.ts";

const mean = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r6 = (x: number | null) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);

export const IDS = {
  refit: "2026-12-20-learn5-wl-refit-repaired-history",
  promotion: "2026-12-20-learn5-wl-promotion-rule",
  recal: "2026-12-20-learn5-chance-recalibration-history",
  formula: "2026-12-20-learn5-best-buy-formula",
};
/** Fixed in the register entries; never tuned after a run. */
export const F = {
  grid: [0, 0.25, 0.5, 1] as readonly number[],
  top: 10,
  minPool: 20,
  minReportDates: 40,
  purgeDates: 12,
  vetoShare: 0.1,
  insiderWindow: 63,
  insiderMin: 2,
  barsForRule: 460,
  placeboSeed: 20261220,
  placeboVoidT: 3,
  horizons: [20, 60] as readonly number[],
  holmAlpha: 0.05,
  clip: 0.001,
};


/** Platt scaling: q = 1 / (1 + exp(-(a + b * logit(p)))), fitted by Newton steps on the log loss (no penalty). */
export type Platt = { a: number; b: number };
export function fitPlatt(p: readonly number[], y: readonly number[], clip: number = F.clip): Platt {
  const z = p.map((x) => { const q = Math.min(1 - clip, Math.max(clip, x)); return Math.log(q / (1 - q)); });
  let a = 0, b = 1;
  for (let it = 0; it < 100; it++) {
    let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
    for (let i = 0; i < z.length; i++) {
      const q = 1 / (1 + Math.exp(-(a + b * z[i])));
      const r = q - y[i], w = q * (1 - q);
      g0 += r; g1 += r * z[i]; h00 += w; h01 += w * z[i]; h11 += w * z[i] * z[i];
    }
    const det = h00 * h11 - h01 * h01;
    if (!(Math.abs(det) > 1e-12)) break;
    const da = (h11 * g0 - h01 * g1) / det, db = (h00 * g1 - h01 * g0) / det;
    a -= da; b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  return { a, b };
}
export const applyPlatt = (m: Platt, p: number, clip: number = F.clip): number => { const q = Math.min(1 - clip, Math.max(clip, p)); return 1 / (1 + Math.exp(-(m.a + m.b * Math.log(q / (1 - q))))); };

/** Expected calibration error, ten equal-width bins weighted by names. */
export function ece(p: readonly number[], y: readonly number[], bins = 10): number {
  const s: number[] = new Array(bins).fill(0), k: number[] = new Array(bins).fill(0), n: number[] = new Array(bins).fill(0);
  p.forEach((x, i) => { const b = Math.min(bins - 1, Math.max(0, Math.floor(x * bins))); s[b] += x; k[b] += y[i]; n[b]++; });
  let e = 0;
  for (let b = 0; b < bins; b++) if (n[b]) e += (n[b] / p.length) * Math.abs(s[b] / n[b] - k[b] / n[b]);
  return e;
}

/** Holm's step-down at alpha: which one-sided p survive. */
export const holm = (ps: readonly number[], alpha: number = F.holmAlpha): boolean[] => C.holm(ps, alpha);

/** The formula's top names on one date: score S = poolRank(chance) + wS * strong + wI * insiders; ties by chance, then symbol. */
export type PoolName = { sym: string; chance: number; strong: number; insiders: number; ex: Record<number, number> };
export type FormulaDate = { day: string; pool: PoolName[] };
export function topOf<T extends PoolName>(pool: readonly T[], wS: number, wI: number, n: number = F.top): Array<T & { S: number }> {
  const byChance = [...pool].sort((a, b) => a.chance - b.chance);
  const rank = new Map<string, number>();
  byChance.forEach((x, i) => rank.set(x.sym, byChance.length > 1 ? i / (byChance.length - 1) : 0.5));
  return [...pool]
    .map((x) => ({ ...x, S: (rank.get(x.sym) ?? 0) + wS * x.strong + wI * x.insiders }))
    .sort((a, b) => b.S - a.S || b.chance - a.chance || (a.sym < b.sym ? -1 : 1))
    .slice(0, n);
}

/** The date's labelled mean of the given names at h (null when none is labelled). */
export const dateMean = (names: readonly PoolName[], h: number): number | null => mean(names.map((x) => x.ex[h]).filter((v) => Number.isFinite(v)));

/** The chosen weight pair on the selection dates (the highest mean top-ten 20-session excess; ties to smaller wS, then wI). */
export function chooseWeights(dates: readonly FormulaDate[], grid: readonly number[] = F.grid): { chosen: { wS: number; wI: number; mean: number | null } | null; tried: Array<{ wS: number; wI: number; dates: number; mean: number | null }> } {
  let best: { wS: number; wI: number; mean: number } | null = null;
  const tried: Array<{ wS: number; wI: number; dates: number; mean: number | null }> = [];
  for (const wS of grid) for (const wI of grid) {
    const per = dates.map((d) => dateMean(topOf(d.pool, wS, wI), 20)).filter((v): v is number => v != null);
    const m = mean(per);
    tried.push({ wS, wI, dates: per.length, mean: r6(m) });
    if (m != null && (best == null || m > best.mean + 1e-12)) best = { wS, wI, mean: m };
  }
  return { chosen: best ? { wS: best.wS, wI: best.wI, mean: r6(best.mean) } : null, tried };
}

/** The placebo's names: the pool's lowest FNV-1a hashes of symbol|day (seed fixed). */
export const placeboOf = <T extends PoolName>(pool: readonly T[], day: string, n: number = F.top): T[] => [...pool].sort((a, b) => fnv1a(`${a.sym}|${day}`, F.placeboSeed) - fnv1a(`${b.sym}|${day}`, F.placeboSeed) || (a.sym < b.sym ? -1 : 1)).slice(0, n);

