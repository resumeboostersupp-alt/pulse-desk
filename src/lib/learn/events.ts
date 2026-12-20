// learn3 stage C items 2-3: the event family (register 2026-12-20-learn3-event-family) and the combined score
// (2026-12-20-learn3-combined-score), fixed at those entries. Reads the indicator workbench (workbench.ts). Pure: no I/O.
import { asOf, relAt, type Series, type Stamp } from "./workbench.ts";
import { costRT, nw } from "./learn2.ts";

export const FAMILY_ID = "2026-12-20-learn3-event-family";
export const COMBINED_ID = "2026-12-20-learn3-combined-score";
export const EV = {
  earnMin: 0.05,
  insiderMin: 2,
  siMax: -0.25,
  siPrevMin: 1,
  horizons: [20, 60] as const,
  minClose: 1,
  minDollarVolume: 1e6,
  minMonthEvents: 5,
  heldFrom: "2019-01",
  minMonths: 36,
  bhQ: 0.1,
  placeboPaths: 100,
  placeboSeed: 20261220,
  placeboVoid: 0.1,
  combined: { fresh: { earnGap: 60, insiderBuys30: 60, siChange: 30 }, placeboPaths: 200, placeboSeed: 20261221, placeboMax: 0.05, tMin: 2 },
} as const;

export type Cell = "EARN" | "INSIDER" | "SHORT";
export const CELLS: readonly Cell[] = ["EARN", "INSIDER", "SHORT"];

/** Does a stamp fire the cell's event. SHORT's stamp carries the earlier report's days to cover in `prev`. */
export function fires(cell: Cell, x: Stamp & { prev?: number }): boolean {
  if (cell === "EARN") return x.v >= EV.earnMin;
  if (cell === "INSIDER") return x.v >= EV.insiderMin;
  return x.v <= EV.siMax && (x.prev ?? 0) >= EV.siPrevMin;
}

export type Panel = { s: Series & { v: ArrayLike<number> }; spy: ArrayLike<number> };

/** Median dollar volume of the 20 sessions of the stock up to master session m (its own sessions). */
export function dollarVolume(s: Series & { v: ArrayLike<number> }, m: number): number {
  const i = s.at[m];
  if (i < 0) return Number.NaN;
  const xs: number[] = [];
  for (let j = Math.max(0, i - 19); j <= i; j++) xs.push(s.c[j] * s.v[j]);
  xs.sort((a, b) => a - b);
  return xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2;
}

export function eligible(s: Series & { v: ArrayLike<number> }, m: number): { ok: boolean; close: number; dv: number } {
  const i = s.at[m];
  if (i < 0) return { ok: false, close: Number.NaN, dv: Number.NaN };
  const close = s.c[i], dv = dollarVolume(s, m);
  return { ok: close >= EV.minClose && dv >= EV.minDollarVolume, close, dv };
}

/** Net excess return of an entry at the close of m held h sessions, after its round trip; NaN without a close at m+h. */
export function netOf(s: Series, spy: ArrayLike<number>, m: number, h: number, cost: number, n: number): { net: number; gross: number } | null {
  if (m + h >= n) return null;
  const i = s.at[m], j = s.at[m + h];
  if (i < 0 || j < 0 || !(s.c[i] > 0) || !(spy[m] > 0)) return null;
  const gross = s.c[j] / s.c[i] - 1 - (spy[m + h] / spy[m] - 1);
  return { net: gross - cost, gross };
}

/** The entry sessions of one stock in one cell: each firing stamp's k, skipping one while the last entry is still held. */
export function entries(cell: Cell, stamps: ReadonlyArray<Stamp & { prev?: number }>, h: number): number[] {
  const out: number[] = [];
  let last = -Infinity;
  for (const x of stamps) {
    if (!fires(cell, x)) continue;
    if (x.k - last < h) continue;
    out.push(x.k);
    last = x.k;
  }
  return out;
}

export type MonthStat = { months: number; mean: number | null; t: number | null; p: number | null; firstHalf: number | null; secondHalf: number | null };

/** One-sided p of a t (normal). */
export function pOf(t: number): number {
  const z = t / Math.SQRT2;
  // Abramowitz-Stegun 7.1.26 erfc
  const a = Math.abs(z), u = 1 / (1 + 0.3275911 * a);
  const e = u * (0.254829592 + u * (-0.284496736 + u * (1.421413741 + u * (-1.453152027 + u * 1.061405429)))) * Math.exp(-a * a);
  const erfc = z >= 0 ? e : 2 - e;
  return erfc / 2;
}

export function monthStats(xs: readonly number[], lag: number): MonthStat {
  if (xs.length < 3) return { months: xs.length, mean: null, t: null, p: null, firstHalf: null, secondHalf: null };
  const r = nw(xs, lag);
  const h = Math.floor(xs.length / 2);
  const mean = (a: readonly number[]) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null);
  return { months: xs.length, mean: r.mean, t: r.t, p: Number.isFinite(r.t) ? pOf(r.t) : null, firstHalf: mean(xs.slice(0, h)), secondHalf: mean(xs.slice(h)) };
}

/** Benjamini-Hochberg: which p values pass at q, and the bar (largest passing p, or the first rank's bar when none). */
export function bh(ps: ReadonlyArray<number | null>, q: number): { pass: boolean[]; bar: number } {
  const idx = ps.map((p, i) => [p ?? 1, i] as const).sort((a, b) => a[0] - b[0]);
  const m = ps.length;
  let k = -1;
  idx.forEach(([p], r) => { if (p <= ((r + 1) / m) * q) k = r; });
  const pass = new Array<boolean>(m).fill(false);
  for (let r = 0; r <= k; r++) pass[idx[r][1]] = true;
  return { pass, bar: k >= 0 ? idx[k][0] : q / m };
}

/** Events grouped by entry month (YYYY-MM): each month's mean net; months with fewer than minMonthEvents left out. */
export function byMonth(ev: ReadonlyArray<{ month: string; net: number }>): { months: string[]; means: number[]; thin: number } {
  const g = new Map<string, number[]>();
  for (const e of ev) { const a = g.get(e.month); if (a) a.push(e.net); else g.set(e.month, [e.net]); }
  const months: string[] = [], means: number[] = [];
  let thin = 0;
  for (const k of [...g.keys()].sort()) {
    const a = g.get(k) as number[];
    if (a.length < EV.minMonthEvents) { thin++; continue; }
    months.push(k);
    means.push(a.reduce((p, q) => p + q, 0) / a.length);
  }
  return { months, means, thin };
}

export const lagOf = (h: number) => (h <= 20 ? 2 : 4);

export function cellPasses(st: MonthStat, bhPass: boolean, placeboShare: number | null): boolean {
  return st.mean != null && st.mean > 0 && st.months >= EV.minMonths && bhPass && (st.firstHalf ?? 0) > 0 && (st.secondHalf ?? 0) > 0 && placeboShare != null && placeboShare < EV.placeboVoid;
}

/** Ranks 0..1 (ties averaged) of the finite values; NaN stays NaN. */
export function ranks01(xs: readonly number[]): number[] {
  const idx = xs.map((x, i) => [x, i] as const).filter(([x]) => Number.isFinite(x)).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(xs.length).fill(Number.NaN);
  const n = idx.length;
  for (let a = 0; a < n; ) {
    let b = a;
    while (b + 1 < n && idx[b + 1][0] === idx[a][0]) b++;
    const r = n > 1 ? (a + b) / 2 / (n - 1) : 0.5;
    for (let q = a; q <= b; q++) out[idx[q][1]] = r;
    a = b + 1;
  }
  return out;
}

/** The combined score of each stock at check m (NaN when it has no event component): the mean of its component ranks. */
export function combinedScores(
  stocks: ReadonlyArray<{ s: Series; earn: readonly Stamp[]; ins: readonly Stamp[]; si: readonly Stamp[] }>,
  spy: ArrayLike<number>,
  m: number,
): number[] {
  const F = EV.combined.fresh;
  const a = stocks.map((x) => asOf(x.earn, m, F.earnGap)?.v ?? Number.NaN);
  const b = stocks.map((x) => asOf(x.ins, m, F.insiderBuys30)?.v ?? Number.NaN);
  const c = stocks.map((x) => { const v = asOf(x.si, m, F.siChange)?.v; return v == null ? Number.NaN : -v; });
  const d = stocks.map((x) => relAt(x.s, spy, m));
  const ra = ranks01(a), rb = ranks01(b), rc = ranks01(c), rd = ranks01(d);
  return stocks.map((_, i) => {
    if (!Number.isFinite(rd[i])) return Number.NaN;
    const parts = [ra[i], rb[i], rc[i]].filter(Number.isFinite);
    if (!parts.length) return Number.NaN;
    return (parts.reduce((p, q) => p + q, 0) + rd[i]) / (parts.length + 1);
  });
}

export { costRT };
