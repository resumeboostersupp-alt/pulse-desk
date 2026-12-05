// Statistics for the breakout tests (register 2026-12-05-breakout-rules-history and -forward). Pure.
//
// Everything is aggregated by calendar month first, then standard errors come from resampling whole months (flagged
// rows and the base drawn together), so overlapping 60-session windows inside a month do not pass for independent
// evidence. The same functions grade history and the forward record.

/** Seeded generator (mulberry32, as the cheap-stock and exploder studies use). */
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

export function sd(xs: readonly number[]): number {
  const n = xs.length;
  if (n < 2) return NaN;
  let m = 0;
  for (const x of xs) m += x;
  m /= n;
  let s = 0;
  for (const x of xs) s += (x - m) ** 2;
  return Math.sqrt(s / (n - 1));
}

export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * One month's sums. Flagged rows: n, hits (sharp rises), expected hits from the swing-matched base, collapses, and
 * the sum of excess returns (row's 60-session return minus its date's average) less cost. Base: every eligible row.
 */
export type MonthCell = { n: number; hits: number; expected: number; collapses: number; excess: number; baseN: number; baseHits: number; baseCollapses: number };

export const emptyCell = (): MonthCell => ({ n: 0, hits: 0, expected: 0, collapses: 0, excess: 0, baseN: 0, baseHits: 0, baseCollapses: 0 });

export type Compare = {
  n: number;
  months: number;
  rate: number | null;
  baseRate: number | null;
  lift: number | null;
  excess: number | null;
  se: number | null;
  z: number | null;
  /** Against the swing-matched base (same date, same fifth of 20-session daily swing). */
  matchedRate: number | null;
  matchedLift: number | null;
  matchedExcess: number | null;
  matchedSe: number | null;
  matchedZ: number | null;
  collapseRate: number | null;
  baseCollapseRate: number | null;
  /** Mean 60-session return above the same-date average, after cost, and its standard error. */
  meanExcessReturn: number | null;
  returnSe: number | null;
  returnZ: number | null;
};

/** Compares flagged rows with the base over the given months. `draws` month-block resamples (0: no standard errors). */
export function compareMonths(cells: readonly MonthCell[], rng: () => number, draws: number): Compare {
  const months = cells.filter((c) => c.baseN > 0);
  const tot = emptyCell();
  let flaggedMonths = 0;
  for (const c of months) {
    tot.n += c.n;
    tot.hits += c.hits;
    tot.expected += c.expected;
    tot.collapses += c.collapses;
    tot.excess += c.excess;
    tot.baseN += c.baseN;
    tot.baseHits += c.baseHits;
    tot.baseCollapses += c.baseCollapses;
    if (c.n > 0) flaggedMonths++;
  }
  const rate = tot.n ? tot.hits / tot.n : null;
  const baseRate = tot.baseN ? tot.baseHits / tot.baseN : null;
  const matchedRate = tot.n ? tot.expected / tot.n : null;
  const excess = rate != null && baseRate != null ? rate - baseRate : null;
  const matchedExcess = rate != null && matchedRate != null ? rate - matchedRate : null;
  const meanExcessReturn = tot.n ? tot.excess / tot.n : null;
  let se: number | null = null;
  let matchedSe: number | null = null;
  let returnSe: number | null = null;
  if (draws > 0 && tot.n && flaggedMonths >= 2 && months.length >= 2) {
    const ex: number[] = [];
    const mx: number[] = [];
    const rx: number[] = [];
    for (let d = 0; d < draws; d++) {
      let n = 0;
      let h = 0;
      let e = 0;
      let r = 0;
      let bn = 0;
      let bh = 0;
      for (let j = 0; j < months.length; j++) {
        const c = months[Math.floor(rng() * months.length)];
        n += c.n;
        h += c.hits;
        e += c.expected;
        r += c.excess;
        bn += c.baseN;
        bh += c.baseHits;
      }
      if (n && bn) {
        ex.push(h / n - bh / bn);
        mx.push((h - e) / n);
        rx.push(r / n);
      }
    }
    const f = (xs: number[]) => {
      const s = sd(xs);
      return Number.isFinite(s) && s > 1e-12 ? s : null;
    };
    se = f(ex);
    matchedSe = f(mx);
    returnSe = f(rx);
  }
  const zOf = (x: number | null, s: number | null) => (x != null && s != null && s > 0 ? x / s : null);
  return {
    n: tot.n,
    months: flaggedMonths,
    rate,
    baseRate,
    lift: rate != null && baseRate ? rate / baseRate : null,
    excess,
    se,
    z: zOf(excess, se),
    matchedRate,
    matchedLift: rate != null && matchedRate ? rate / matchedRate : null,
    matchedExcess,
    matchedSe,
    matchedZ: zOf(matchedExcess, matchedSe),
    collapseRate: tot.n ? tot.collapses / tot.n : null,
    baseCollapseRate: tot.baseN ? tot.baseCollapses / tot.baseN : null,
    meanExcessReturn,
    returnSe,
    returnZ: zOf(meanExcessReturn, returnSe),
  };
}

/** The value at quantile q (0..1) of the numbers, nulls left out; null when none. */
export function quantile(xs: ReadonlyArray<number | null>, q: number): number | null {
  const s = xs.filter((x): x is number => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const i = Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1));
  return s[i];
}

/** Whether one half clears the registered sharp-rise bar (history test). */
export type Bar = { lift: number; z: number; matchedLift: number; matchedZ: number; minN: number; minMonths: number };

export const STOCK_BAR: Bar = { lift: 1.5, z: 3, matchedLift: 1.25, matchedZ: 2, minN: 300, minMonths: 12 };
export const ASSET_BAR: Bar = { lift: 1.5, z: 2, matchedLift: 1.25, matchedZ: 2, minN: 40, minMonths: 12 };

export function clearsBar(c: Compare, bar: Bar): boolean {
  return (
    c.n >= bar.minN &&
    c.months >= bar.minMonths &&
    c.lift != null &&
    c.lift >= bar.lift &&
    c.z != null &&
    c.z >= bar.z &&
    c.matchedLift != null &&
    c.matchedLift >= bar.matchedLift &&
    c.matchedZ != null &&
    c.matchedZ >= bar.matchedZ
  );
}

/** Return leg: mean excess return after cost at least 2 standard errors above zero. The median check is applied by the caller. */
export const returnClears = (c: Compare): boolean => c.returnZ != null && c.returnZ >= 2;
