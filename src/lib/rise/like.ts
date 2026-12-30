// rise2 item b (2026-12-30-rise2-matched-controls-and-power): stocks like another one, chosen from what was known at one
// close, for looking back from a rise (A) and forward from an event (B); how alike they are; how many events are needed.
// Pure. Nothing after day a is read to choose, except that A leaves out stocks that rose too, as registered.
import { START } from "./rises.ts";

export const LIKE = { dollars: Math.log(3), swing: Math.log(1.5), swingDays: 60, swingLeast: 40, take: 5, least: 3, quiet: 20, present: 0.9 } as const;

/** Today's companies on one calendar: closes, prices then, middle dollar volume; one row a stock. */
export type Board = { days: string[]; syms: string[]; sector: Array<string | null>; C: Float64Array[]; P: ArrayLike<number>[]; D: ArrayLike<number>[]; have: Int32Array[] };

/** Spread of the daily log moves of the 60 sessions to a; NaN with fewer than 40 moves. */
export function swingAt(c: Float64Array, a: number): number {
  let n = 0, s = 0, q = 0;
  for (let t = Math.max(1, a - LIKE.swingDays + 1); t <= a; t++) { if (!(c[t] > 0) || !(c[t - 1] > 0)) continue; const r = Math.log(c[t] / c[t - 1]); n++; s += r; q += r * r; }
  return n >= LIKE.swingLeast ? Math.sqrt(Math.max(0, (q - (s * s) / n) / (n - 1))) : Number.NaN;
}
export const tradeable = (b: Board, i: number, a: number): boolean => b.C[i][a] > 0 && b.P[i][a] >= START.price && b.D[i][a] >= START.dollars;

const swings = new WeakMap<Board, Map<number, Float64Array>>();
/** Spreads of one day, worked out once and kept for the last few days asked for. */
function swingsOf(b: Board, a: number): Float64Array {
  let m = swings.get(b);
  if (!m) swings.set(b, (m = new Map()));
  let x = m.get(a);
  if (!x) { if (m.size >= 40) m.delete(m.keys().next().value as number); x = new Float64Array(b.C.length).fill(-1); m.set(a, x); }
  return x;
}
const swing = (b: Board, i: number, a: number): number => { const x = swingsOf(b, a); if (x[i] === -1) x[i] = swingAt(b.C[i], a); return x[i]; };

export type Match = { ids: number[]; wide: boolean };
/** The nearest stocks like i at the close of day a among those `ok` lets through; null when fewer than three. */
export function likeAt(b: Board, i: number, a: number, ok: (j: number) => boolean): Match | null {
  const sec = b.sector[i], d = Math.log(b.D[i][a]), v = Math.log(swing(b, i, a));
  if (!sec || sec === "not stated" || !tradeable(b, i, a) || !Number.isFinite(v)) return null;
  const near: Array<[number, number, number]> = [];
  for (let j = 0; j < b.C.length; j++) {
    if (j === i || b.sector[j] !== sec || !tradeable(b, j, a)) continue;
    const x = Math.abs(Math.log(b.D[j][a]) - d) / LIKE.dollars;
    if (x > 2) continue;
    const y = Math.abs(Math.log(swing(b, j, a)) - v) / LIKE.swing;
    if (!(y <= 2) || !ok(j)) continue;
    near.push([j, x + y, Math.max(x, y)]);
  }
  near.sort((p, q) => p[1] - q[1] || (b.syms[p[0]] < b.syms[q[0]] ? -1 : 1));
  const tight = near.filter((z) => z[2] <= 1), use = tight.length >= LIKE.least ? tight : near;
  return use.length < LIKE.least ? null : { ids: use.slice(0, LIKE.take).map((z) => z[0]), wide: use !== tight };
}

/** A: may j stand beside a rise from a to t? `spy` is SPY's growth, `line` the window's line, `rose` j's own rises as [from, to]. */
export function quietOver(b: Board, j: number, a: number, t: number, spy: number, line: number, rose: ReadonlyArray<readonly [number, number]>): boolean {
  const c = b.C[j];
  if (!(c[a] > 0) || !(c[t] > 0) || (t - a > 1 && b.have[j][t] - b.have[j][a + 1] < LIKE.present * (t - a - 1))) return false;
  return c[t] / c[a] / spy - 1 < line / 2 && !rose.some(([f, u]) => f <= t && u >= a);
}
/** B: no event of the kind within 20 sessions of e. `events` sorted. */
export const eventFree = (events: ArrayLike<number> | undefined, e: number): boolean => { if (events) for (let k = 0; k < events.length; k++) if (Math.abs(events[k] - e) <= LIKE.quiet) return false; return true; };
/** B: the like stocks of an event of session e, from what was known at the close before it. Outcomes are not looked at. */
export const likeEvent = (b: Board, i: number, e: number, eventsOf: (j: number) => ArrayLike<number> | undefined): Match | null => (e < 1 ? null : likeAt(b, i, e - 1, (j) => eventFree(eventsOf(j), e)));
/** B: where one could first have bought: the open of the session after the filing's session. Null where no open is held. */
export function entryOpen(open: ArrayLike<number> | null, e: number): { session: number; price: number } | null {
  const x = open?.[e + 1];
  return x != null && x > 0 ? { session: e + 1, price: x } : null;
}

export type Balance = { n: number; mean: number; controls: number; apart: number };
/** Two columns beside each other: means and their difference over the pooled spread. */
export function balance(x: readonly number[], y: readonly number[]): Balance {
  const m = (a: readonly number[]) => a.reduce((s, z) => s + z, 0) / a.length, va = (a: readonly number[], q: number) => a.reduce((s, z) => s + (z - q) ** 2, 0) / Math.max(1, a.length - 1);
  const a = m(x), b = m(y), sd = Math.sqrt((va(x, a) + va(y, b)) / 2);
  return { n: x.length, mean: a, controls: b, apart: sd > 0 ? (a - b) / sd : 0 };
}

/** Spread of values and the share of it that lies between groups (one-way layout, unequal groups). */
export function together(groups: ReadonlyArray<readonly number[]>): { n: number; sd: number; share: number } {
  const g = groups.filter((x) => x.length), all = g.flat(), n = all.length, m = all.reduce((a, z) => a + z, 0) / n;
  const means = g.map((x) => x.reduce((a, z) => a + z, 0) / x.length), k = g.length;
  const between = g.reduce((a, x, i) => a + x.length * (means[i] - m) ** 2, 0) / (k - 1), within = g.reduce((a, x, i) => a + x.reduce((s, z) => s + (z - means[i]) ** 2, 0), 0) / (n - k);
  const n0 = (n - g.reduce((a, x) => a + x.length ** 2, 0) / n) / (k - 1), vb = Math.max(0, (between - within) / n0);
  return { n, sd: Math.sqrt(vb + within), share: vb / (vb + within) };
}
/** Upper point of the normal curve (Acklam's formula, good to 1e-9 of its value). */
export function zOf(p: number): number {
  const q = p < 0.5 ? p : 1 - p;
  let x: number;
  if (q < 0.02425) {
    const r = Math.sqrt(-2 * Math.log(q));
    x = (((((-0.007784894002430293 * r - 0.3223964580411365) * r - 2.400758277161838) * r - 2.549732539343734) * r + 4.374664141464968) * r + 2.938163982698783) / ((((0.007784695709041462 * r + 0.3224671290700398) * r + 2.445134137142996) * r + 3.754408661907416) * r + 1);
  } else {
    const r = q - 0.5, s = r * r;
    x = ((((((-39.69683028665376 * s + 220.9460984245205) * s - 275.9285104469687) * s + 138.357751867269) * s - 30.66479806614716) * s + 2.506628277459239) * r) / (((((-54.47609879822406 * s + 161.5858368580409) * s - 155.6989798598866) * s + 66.80131188771972) * s - 13.28068155288572) * s + 1);
  }
  return p < 0.5 ? x : -x;
}
/** Events needed to see a mean difference `edge`, two-sided p, 8 times in 10, with `perMonth` events a month moving together by `share`. */
export function eventsNeeded(sd: number, edge: number, p: number, share = 0, perMonth = 1): number {
  const z = zOf(1 - p / 2) + zOf(0.8);
  return Math.ceil(((z * sd) / edge) ** 2 * (1 + Math.max(0, perMonth - 1) * share));
}
