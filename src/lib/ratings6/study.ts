// ratings6: the pure parts of the round's two history studies (registered before this file existed, in
// research/ratings6/register-entries.json): the attack on ratings5's nearest miss (2026-12-22-ratings6-lag-short-attack)
// and the dividend family (2026-12-22-ratings6-dividend-family). Every number here is fixed by those entries. Pure: no
// I/O. The attack's code after the laggard model's chances is written anew here on purpose: it imports nothing from
// src/lib/ratings5/edge.ts, src/lib/learn/events.ts or the ratings5 and learn8 scripts, so a bug there cannot repeat here.
import { JUMP_TIMES } from "../ratings4/newest-jump.ts";

export const IDS6 = {
  forward: "2026-12-22-ratings6-lag-short-forward",
  attack: "2026-12-22-ratings6-lag-short-attack",
  dividends: "2026-12-22-ratings6-dividend-family",
  graders: "2026-12-22-ratings6-forward-graders",
} as const;

export const R6 = {
  h: 120,
  lag: 23,
  laggardShare: 0.1,
  eligible: { minClose: 1, minDollarVolume: 1e6 },
  borrowable: { minClose: 5, minDollarVolume: 5e6 },
  borrowYear: 0.03,
  minNames: 10,
  jump: JUMP_TIMES,
  seed: 20261222,
  bootReps: 10_000,
  bootBlocks: [24, 48] as const,
  bootBar: 0.0228,
  rollSessions: 60,
  impact: 0.001,
  finraLagSessions: 8,
  preDates: 100,
  checkRows: 2000,
  tMin: 2,
  alpha: 0.05,
  placeboPaths: 200,
  placeboVoid: 0.1,
  capacityMin: 5e6,
} as const;

/** The attack's ten checks, each counted as one cell at p = 1 in the whole-register family. */
export const ATTACK_CHECKS = ["A1", "A2", "A3", "A4", "A5a", "A5b", "A5c", "A6", "A7", "A2-alignment"] as const;

// ------------------------------------------------------------------ small arithmetic, written anew
/** The round-trip cost of the registered entries: the larger of 0.5%, 1% under $5, 1% under $5M, 0.75% under $20M. */
export function cost6(close: number, dv: number): number {
  let c = 0.005;
  if (!(close >= 5)) c = Math.max(c, 0.01);
  if (!(dv >= 5e6)) c = Math.max(c, 0.01);
  else if (dv < 2e7) c = Math.max(c, 0.0075);
  return c;
}

/** Median of close x volume over the 20 sessions ending at own index i (fewer at the start of a series). */
export function medDv(c: ArrayLike<number>, v: ArrayLike<number>, i: number): number {
  const xs: number[] = [];
  for (let j = Math.max(0, i - 19); j <= i; j++) xs.push(c[j] * (v[j] ?? 0));
  xs.sort((a, b) => a - b);
  if (!xs.length) return Number.NaN;
  const k = xs.length >> 1;
  return xs.length % 2 ? xs[k] : (xs[k - 1] + xs[k]) / 2;
}

/** False when any close in c[i..j] is more than `jump` times, or under 1/jump of, the close before it (the one jump rule). */
export function jumpOK(c: ArrayLike<number>, i: number, j: number, jump: number = R6.jump): boolean {
  for (let q = Math.max(1, i + 1); q <= j && q < c.length; q++) {
    const a = c[q - 1], b = c[q];
    if (!(a > 0) || !(b > 0) || b / a > jump || b / a < 1 / jump) return false;
  }
  return true;
}

export const mean6 = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Newey-West (Bartlett) t of the mean. */
export function nw6(xs: readonly number[], lag: number): { mean: number | null; t: number | null } {
  const n = xs.length;
  if (n < 3) return { mean: mean6(xs), t: null };
  const mu = xs.reduce((a, b) => a + b, 0) / n;
  let s = 0;
  for (const x of xs) s += (x - mu) ** 2;
  s /= n;
  for (let L = 1; L <= Math.min(lag, n - 1); L++) {
    let c = 0;
    for (let i = L; i < n; i++) c += (xs[i] - mu) * (xs[i - L] - mu);
    s += 2 * (1 - L / (lag + 1)) * (c / n);
  }
  const se = Math.sqrt(Math.max(s, 0) / n);
  return { mean: mu, t: se > 0 ? mu / se : null };
}

/** One-sided p of a z (upper tail), by a continued-fraction-free erfc (Abramowitz-Stegun 7.1.26). */
export function pUpper(z: number): number {
  const x = Math.abs(z) / Math.SQRT2, u = 1 / (1 + 0.3275911 * x);
  const e = u * (0.254829592 + u * (-0.284496736 + u * (1.421413741 + u * (-1.453152027 + u * 1.061405429)))) * Math.exp(-x * x);
  return z >= 0 ? e / 2 : 1 - e / 2;
}

export type Stat6 = { n: number; mean: number | null; t: number | null; p: number | null; firstHalf: number | null; secondHalf: number | null; newest: number | null };
export function stat6(xs: readonly number[], lag: number, newestN: number): Stat6 {
  const r = nw6(xs, lag);
  const h = Math.floor(xs.length / 2);
  return { n: xs.length, mean: r.mean, t: r.t, p: r.t == null ? null : pUpper(r.t), firstHalf: xs.length >= 2 ? mean6(xs.slice(0, h)) : null, secondHalf: xs.length >= 2 ? mean6(xs.slice(h)) : null, newest: xs.length ? mean6(xs.slice(-Math.max(1, newestN))) : null };
}

export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function quantile6(xs: readonly number[], q: number): number | null {
  const a = xs.filter(Number.isFinite).slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}

// ------------------------------------------------------------------ the attack's own parts
/** Roll's spread from the `n` log returns ending at own index i: 2 sqrt(-cov(r_t, r_t-1)) when that covariance is negative, else 0. */
export function rollSpread(c: ArrayLike<number>, i: number, n: number = R6.rollSessions): number | null {
  if (i - n < 1) return null;
  const r: number[] = [];
  for (let t = i - n + 1; t <= i; t++) { if (!(c[t] > 0) || !(c[t - 1] > 0)) return null; r.push(Math.log(c[t] / c[t - 1])); }
  const a = r.slice(1), b = r.slice(0, -1);
  const ma = mean6(a) as number, mb = mean6(b) as number;
  let cov = 0;
  for (let k = 0; k < a.length; k++) cov += (a[k] - ma) * (b[k] - mb);
  cov /= a.length - 1;
  return cov < 0 ? 2 * Math.sqrt(-cov) : 0;
}

/** A4's borrow a year: by dollar-volume tier, plus 15% at days to cover of 5 or more, 30% at 10 or more (when known). */
export function borrowHarsh(dv: number, dtc: number | null): number {
  let b = dv >= 5e7 ? 0.03 : dv >= 2e7 ? 0.06 : 0.12;
  if (dtc != null && Number.isFinite(dtc)) b += dtc >= 10 ? 0.3 : dtc >= 5 ? 0.15 : 0;
  return b;
}

/** A short's net over h sessions: the stock trailed SPY by -gross, less the round trip and the borrow. */
export const shortNet6 = (gross: number, cost: number, borrowYear: number, h: number): number => -gross - cost - (borrowYear * h) / 252;

/** Circular block bootstrap: the share of resampled means at or below 0. */
export function blockBootShare(xs: readonly number[], block: number, reps: number, R: () => number): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const nb = Math.ceil(n / block);
  let low = 0;
  for (let r = 0; r < reps; r++) {
    let s = 0, k = 0;
    for (let b = 0; b < nb && k < n; b++) {
      const start = Math.floor(R() * n);
      for (let q = 0; q < block && k < n; q++, k++) s += xs[(start + q) % n];
    }
    if (s / n <= 0) low++;
  }
  return low / reps;
}

export type DateObs = { day: string; nets: Array<{ q: number; v: number }> };

/** The dates' means (dates with fewer than `min` names left out). */
export const dateMeans = (ds: readonly DateObs[], min: number = R6.minNames): Array<{ day: string; v: number }> =>
  ds.filter((d) => d.nets.length >= min).map((d) => ({ day: d.day, v: d.nets.reduce((a, b) => a + b.v, 0) / d.nets.length }));

/** A5a: the one stock whose removal from every date lowers the mean of the date means most. */
export function worstStock(ds: readonly DateObs[], min: number = R6.minNames): { q: number | null; mean: number | null } {
  const kept = ds.filter((d) => d.nets.length >= min);
  if (!kept.length) return { q: null, mean: null };
  const delta = new Map<number, number>();
  for (const d of kept) {
    const s = d.nets.reduce((a, b) => a + b.v, 0), n = d.nets.length, m0 = s / n;
    for (const x of d.nets) delta.set(x.q, (delta.get(x.q) ?? 0) + ((s - x.v) / (n - 1) - m0));
  }
  let best: number | null = null, bv = Infinity;
  for (const [q, v] of delta) if (v < bv) { bv = v; best = q; }
  return { q: best, mean: best == null ? null : bv / kept.length };
}

/** A5b: the calendar month whose dates, removed, leave the lowest mean of the date means. */
export function worstMonth(xs: ReadonlyArray<{ day: string; v: number }>): string | null {
  const months = [...new Set(xs.map((x) => x.day.slice(0, 7)))];
  let best: string | null = null, bv = Infinity;
  for (const m of months) {
    const rest = xs.filter((x) => x.day.slice(0, 7) !== m).map((x) => x.v);
    const v = mean6(rest);
    if (v != null && v < bv) { bv = v; best = m; }
  }
  return best;
}

/** A5c: each date's names clipped at that date's 1st and 99th percentiles. */
export function clipDates(ds: readonly DateObs[]): DateObs[] {
  return ds.map((d) => {
    const vs = d.nets.map((x) => x.v);
    const lo = quantile6(vs, 0.01) ?? -Infinity, hi = quantile6(vs, 0.99) ?? Infinity;
    return { day: d.day, nets: d.nets.map((x) => ({ q: x.q, v: Math.min(hi, Math.max(lo, x.v)) })) };
  });
}

/** Tercile cut points of a date's values (the 1/3 and 2/3 quantiles). */
export function terciles(vs: readonly number[]): [number, number] | null {
  const a = quantile6(vs, 1 / 3), b = quantile6(vs, 2 / 3);
  return a == null || b == null ? null : [a, b];
}

/** The laggard tenth: chances strictly under the date's 10th-percentile chance, among all the date's rows. */
export function laggardMask(chances: readonly number[], share: number = R6.laggardShare): boolean[] {
  const sorted = chances.filter(Number.isFinite).slice().sort((a, b) => a - b);
  const cut = sorted[Math.floor(sorted.length * share)] ?? -Infinity;
  return chances.map((c) => Number.isFinite(c) && c < cut);
}

export type BreakRow = { check: (typeof ATTACK_CHECKS)[number]; rule: string; value: number | null; broke: boolean; note?: string };

/** "t under 2.0 or mean 0 or less" (also when either is missing). */
export const weak = (s: { mean: number | null; t: number | null }): boolean => s.mean == null || !(s.mean > 0) || s.t == null || s.t < R6.tMin;

// ------------------------------------------------------------------ the dividend family
export type DivCell = {
  id: "DIV-INIT-120" | "DIV-INIT-250" | "DIV-RAISE-60" | "DIV-RAISE-120";
  idea: "INIT" | "RAISE";
  h: number;
  lag: number;
  unit: "quarter" | "month";
  minPer: number;
  minLater: number;
};
export const DIV = {
  earlier: ["1995-01", "2009-12"] as const,
  later: ["2010-01", "9999-12"] as const,
  initGapDays: 730,
  raiseMin: 1.1,
  raiseMax: 2.0,
  prevGap: [20, 200] as const,
  nearDays: 10,
  placeboSeed: 20261222 + 7,
} as const;
export const CELLS6: readonly DivCell[] = [
  { id: "DIV-INIT-120", idea: "INIT", h: 120, lag: 1, unit: "quarter", minPer: 2, minLater: 16 },
  { id: "DIV-INIT-250", idea: "INIT", h: 250, lag: 3, unit: "quarter", minPer: 2, minLater: 16 },
  { id: "DIV-RAISE-60", idea: "RAISE", h: 60, lag: 2, unit: "month", minPer: 5, minLater: 36 },
  { id: "DIV-RAISE-120", idea: "RAISE", h: 120, lag: 5, unit: "month", minPer: 5, minLater: 36 },
];

const dayN = (d: string): number => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);

/** Initiations: ex-days with no dividend in the 730 days before, when both the price series and Yahoo's start that early. */
export function initiations(div: ReadonlyArray<readonly [string, number]>, seriesFirst: string, yahooFirst: string | null): string[] {
  const out: string[] = [];
  const firstOk = Math.max(dayN(seriesFirst), yahooFirst ? dayN(yahooFirst) : Infinity);
  for (let i = 0; i < div.length; i++) {
    const d = dayN(div[i][0]);
    if (d - firstOk < DIV.initGapDays) continue;
    const prev = i > 0 ? dayN(div[i - 1][0]) : -Infinity;
    if (d - prev > DIV.initGapDays) out.push(div[i][0]);
  }
  return out;
}

/** Raises: amount 1.10 to 2.00 times the previous, the previous 20-200 days before, and the one before it 20-200 days earlier. */
export function raises(div: ReadonlyArray<readonly [string, number]>): Array<{ day: string; ratio: number }> {
  const out: Array<{ day: string; ratio: number }> = [];
  const [g0, g1] = DIV.prevGap;
  for (let i = 2; i < div.length; i++) {
    const d = dayN(div[i][0]), p = dayN(div[i - 1][0]), pp = dayN(div[i - 2][0]);
    if (d - p < g0 || d - p > g1 || p - pp < g0 || p - pp > g1) continue;
    if (d - p < DIV.nearDays) continue;
    const a = div[i][1], b = div[i - 1][1];
    if (!(a > 0) || !(b > 0)) continue;
    const r = a / b;
    if (r >= DIV.raiseMin && r <= DIV.raiseMax) out.push({ day: div[i][0], ratio: r });
  }
  return out;
}

export const quarterKey = (day: string): string => `${day.slice(0, 4)}Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`;
export const unitOf = (day: string, unit: DivCell["unit"]): string => (unit === "quarter" ? quarterKey(day) : day.slice(0, 7));
export const partOf = (day: string): "earlier" | "later" | null => {
  const m = day.slice(0, 7);
  return m >= DIV.earlier[0] && m <= DIV.earlier[1] ? "earlier" : m >= DIV.later[0] ? "later" : null;
};

/** Group values by period key (sorted); periods with fewer than `min` values are left out and counted. */
export function periodMeans(xs: ReadonlyArray<{ key: string; v: number }>, min: number): { keys: string[]; means: number[]; thin: number } {
  const g = new Map<string, number[]>();
  for (const x of xs) if (Number.isFinite(x.v)) { const a = g.get(x.key); if (a) a.push(x.v); else g.set(x.key, [x.v]); }
  const keys: string[] = [], means: number[] = [];
  let thin = 0;
  for (const k of [...g.keys()].sort()) { const a = g.get(k)!; if (a.length < min) { thin++; continue; } keys.push(k); means.push(a.reduce((p, q) => p + q, 0) / a.length); }
  return { keys, means, thin };
}

/** Benjamini-Hochberg adjusted p-values (same order as given). */
export function bh6(ps: readonly number[]): number[] {
  const m = ps.length;
  const idx = ps.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(m);
  let run = 1;
  for (let r = m - 1; r >= 0; r--) { const [p, i] = idx[r]; run = Math.min(run, (p * m) / (r + 1)); out[i] = Math.min(1, run); }
  return out;
}

export type DivVerdict = { verdict: "survives" | "did not survive" | "too few to tell" | "void"; why: string };
export function divVerdict(c: { cell: DivCell; earlier: Stat6; later: Stat6; gap: Stat6; newest12: number | null; bhAdjusted: number; placebo: number | null; medianDollarVolume: number | null }): DivVerdict {
  if (c.later.n < c.cell.minLater) return { verdict: "too few to tell", why: `${c.later.n} later ${c.cell.unit}s, ${c.cell.minLater} needed` };
  if (c.placebo == null || c.placebo >= R6.placeboVoid) return { verdict: "void", why: c.placebo == null ? "the placebo could not be read" : `${Math.round(c.placebo * 100)}% of shuffled-date paths reached the later t` };
  const fails: string[] = [];
  if (!(c.earlier.mean != null && c.earlier.mean > 0)) fails.push("the earlier period was not above zero");
  if (weak(c.later)) fails.push("the later period was not 2 standard errors above zero after costs");
  if (weak(c.gap)) fails.push("it did not beat buying any stock of the same universe that session by 2 standard errors");
  if (!(c.bhAdjusted <= R6.alpha)) fails.push("not clear of chance once every idea in the register is counted");
  if (!((c.later.firstHalf ?? 0) > 0 && (c.later.secondHalf ?? 0) > 0)) fails.push("not above zero in both later halves");
  if (!((c.newest12 ?? 0) > 0)) fails.push("not above zero in the newest 12 months");
  if (!((c.medianDollarVolume ?? 0) >= R6.capacityMin)) fails.push("too thin to trade in size");
  return fails.length ? { verdict: "did not survive", why: fails.join("; ") } : { verdict: "survives", why: "every registered condition held" };
}
