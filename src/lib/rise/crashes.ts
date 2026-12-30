// rise5 item 27 (2026-12-30-rise5-crash-rebounds): the market's falls of 10% or more, the day each turned as one could
// have seen it, and what was known about a stock that day. The stock page reads the same falls (in-falls.ts). Pure.
import * as L from "./like.ts";

export const CRASH = { fall: 0.1, turn: 0.07, high: 252, top: 0.2, carry: 0.03, picks: 3, horizons: [21, 63] } as const;
/** One fall by closes: the last day at its high, the first close 10% under it, the lowest close, the first close back at the high. */
export type Fall = { high: number; crossed: number; low: number; back: number | null; turns: number[]; depth: number };

/**
 * The falls of a series. The high is the highest close of the 252 sessions to the day it stands 10% lower. A turn is the
 * first close 7% or more over the lowest close so far; the next one needs a new lowest close first. `turns` and
 * `crossed` can be known that day; `low` and `depth` only later.
 */
export function fallsOf(c: ArrayLike<number>): Fall[] {
  const out: Fall[] = [];
  let f: Fall | null = null, armed = false;
  for (let t = 0; t < c.length; t++) {
    if (!(c[t] > 0)) continue;
    if (!f) {
      let h = t;
      for (let k = t; k >= Math.max(0, t - CRASH.high + 1); k--) if (c[k] > c[h]) h = k;
      if (c[t] > (1 - CRASH.fall) * c[h] + 1e-12) continue;
      f = { high: h, crossed: t, low: t, back: null, turns: [], depth: c[t] / c[h] - 1 };
      armed = true;
      out.push(f);
      continue;
    }
    if (c[t] >= c[f.high]) { f.back = t; f = null; continue; }
    if (c[t] < c[f.low]) { f.low = t; f.depth = c[t] / c[f.high] - 1; armed = true; }
    else if (armed && c[t] >= c[f.low] * (1 + CRASH.turn)) { f.turns.push(t); armed = false; }
  }
  return out;
}

export type Trait = "fell" | "bounced" | "wild" | "traded" | "price" | "ranBefore" | "ownLow" | "ledLast";
export const TRAITS: Readonly<Record<Trait, { what: string; high: string; low: string }>> = {
  fell: { what: "Change from the market's high day to its lowest close so far", high: "had fallen least", low: "had fallen most" },
  bounced: { what: "Change from the market's lowest close so far to the turn", high: "had bounced most", low: "had bounced least" },
  wild: { what: "Usual daily move in the 60 sessions to the high", high: "swung most before the fall", low: "swung least before the fall" },
  traded: { what: "Dollars traded a day at the turn", high: "traded most", low: "traded least" },
  price: { what: "Price of a share at the turn", high: "highest price", low: "lowest price" },
  ranBefore: { what: "Gain in the 252 sessions to the high", high: "had risen most before", low: "had risen least before" },
  ownLow: { what: "Sessions from its own lowest close to the turn", high: "stopped falling first", low: "stopped falling last" },
  ledLast: { what: "Gain in the 63 sessions from the lowest close of the fall before", high: "led the last way back", low: "trailed the last way back" },
};
export const TRAIT_IDS = Object.keys(TRAITS) as Trait[];

/** The lowest close the market had made by day a. */
export function lowBy(c: ArrayLike<number>, f: Fall, a: number): number { let k = f.high; for (let t = f.high; t <= a; t++) if (c[t] > 0 && c[t] < c[k]) k = t; return k; }
const ratio = (c: ArrayLike<number>, a: number, t: number): number => (c[a] > 0 && c[t] > 0 ? c[t] / c[a] - 1 : Number.NaN);

/** What was known of stock i at the close of the turn a. NaN where the stock's own days do not reach. `last`: the low of the fall before, if 63 sessions had passed since. */
export function traitsAt(b: L.Board, spy: ArrayLike<number>, i: number, f: Fall, a: number, last: number | null): Record<Trait, number> {
  const c = b.C[i], low = lowBy(spy, f, a);
  let own = -1;
  if (c[f.high] > 0) for (let t = f.high; t <= a; t++) if (c[t] > 0 && (own < 0 || c[t] < c[own])) own = t;
  return {
    fell: ratio(c, f.high, low), bounced: ratio(c, low, a), wild: L.swingAt(c as Float64Array, f.high), traded: b.D[i][a], price: b.P[i][a],
    ranBefore: f.high >= CRASH.high ? ratio(c, f.high - CRASH.high, f.high) : Number.NaN, ownLow: own < 0 ? Number.NaN : a - own,
    ledLast: last == null || last + 63 > a ? Number.NaN : ratio(c, last, last + 63),
  };
}

/** Places of the values from 0 to 1, ties sharing their middle place. */
export function places(x: readonly number[]): number[] {
  const o = x.map((v, i) => [v, i] as const).sort((p, q) => p[0] - q[0]), out = new Array<number>(x.length);
  for (let i = 0; i < o.length;) { let j = i; while (j + 1 < o.length && o[j + 1][0] === o[i][0]) j++; for (let k = i; k <= j; k++) out[o[k][1]] = (i + j) / 2; i = j + 1; }
  return out;
}
/** Correlation of places (Spearman), of the pairs where both are numbers; null under 30 pairs. */
export function together(x: readonly number[], y: readonly number[]): { n: number; r: number } | null {
  const k = x.flatMap((v, i) => (Number.isFinite(v) && Number.isFinite(y[i]) ? [i] : []));
  if (k.length < 30) return null;
  const p = places(k.map((i) => x[i])), q = places(k.map((i) => y[i])), m = (k.length - 1) / 2;
  let a = 0, u = 0, v = 0;
  for (let i = 0; i < k.length; i++) { a += (p[i] - m) * (q[i] - m); u += (p[i] - m) ** 2; v += (q[i] - m) ** 2; }
  return u > 0 && v > 0 ? { n: k.length, r: a / Math.sqrt(u * v) } : null;
}

export type Pick = { trait: Trait; side: "high" | "low"; mean: number };
/** The registered choice from the earlier falls: the same direction in each fall that could be read (two at least), 0.03 or more on average, the three strongest. */
export function choose(perFall: ReadonlyArray<Partial<Record<Trait, number>>>): Pick[] {
  const out: Pick[] = [];
  for (const t of TRAIT_IDS) {
    const r = perFall.map((x) => x[t]).filter((x): x is number => x != null && Number.isFinite(x));
    if (r.length < 2 || !(r.every((x) => x > 0) || r.every((x) => x < 0))) continue;
    const mean = r.reduce((p, q) => p + q, 0) / r.length;
    if (Math.abs(mean) >= CRASH.carry) out.push({ trait: t, side: mean > 0 ? "high" : "low", mean });
  }
  return out.sort((p, q) => Math.abs(q.mean) - Math.abs(p.mean)).slice(0, CRASH.picks);
}
/** The fifth of the stocks at one end of a trait; names break ties so that the choice is always the same. */
export function fifth(ids: readonly number[], value: (i: number) => number, name: (i: number) => string, side: Pick["side"]): number[] {
  const k = ids.filter((i) => Number.isFinite(value(i))).sort((p, q) => (side === "high" ? value(q) - value(p) : value(p) - value(q)) || (name(p) < name(q) ? -1 : 1));
  return k.slice(0, Math.floor(k.length * CRASH.top));
}
