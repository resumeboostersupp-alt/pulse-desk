// audit36: the sums this round's judges share, pure. Each judge works its figures out twice: once with the repo's own
// functions, once with the ones marked "again" here, which reach the same number another way. Where the two part, nothing
// is kept (`same`).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { addDays, isSession } from "../nyse-calendar.ts";

export const mean = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const halves = (xs: readonly number[]): [number | null, number | null] => { const cut = Math.floor(xs.length / 2); return [mean(xs.slice(0, cut)), mean(xs.slice(cut))]; };
export const bothAbove = (h: readonly (number | null)[]) => h.every((x) => x != null && x > 0);

/** Newey-West t again: the Bartlett variance is the mean square of every run of lag + 1 neighbours, short runs at the ends included. */
export function nwAgain(xs: readonly number[], lag: number): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const m = mean(xs)!, w = Math.min(lag, n - 1) + 1;
  let run = 0, sq = 0;
  for (let i = 0; i < n + w - 1; i++) {
    if (i < n) run += xs[i]! - m;
    if (i >= w) run -= xs[i - w]! - m;
    sq += run * run;
  }
  const v = sq / w;
  return v > 1e-24 ? (m * n) / Math.sqrt(v) : null;
}
/** A rank correlation again: a rank is half the values below less half the values above. */
export function rankAgain(x: readonly number[], y: readonly number[]): number | null {
  const place = (v: readonly number[]) => {
    const sorted = [...v].sort((a, b) => a - b), below = new Map<number, number>(), upTo = new Map<number, number>();
    sorted.forEach((s, i) => { if (!below.has(s)) below.set(s, i); upTo.set(s, i + 1); });
    return v.map((s) => (below.get(s)! - (v.length - upTo.get(s)!)) / 2);
  };
  const a = place(x), b = place(y), dot = (p: number[], q: number[]) => p.reduce((s, v, i) => s + v * q[i]!, 0), size = Math.sqrt(dot(a, a) * dot(b, b));
  return size > 0 ? dot(a, b) / size : null;
}
/** One-sided adjusted p: Holm (every smaller p counts) and Benjamini-Hochberg. */
export const holm = (ps: readonly number[]): number[] => ps.map((p) => Math.min(1, Math.max(...ps.filter((q) => q <= p).map((q) => q * ps.filter((r) => r >= q).length))));
export const bh = (ps: readonly number[]): number[] => ps.map((p) => Math.min(1, ...ps.filter((q) => q >= p).map((q) => (q * ps.length) / ps.filter((r) => r <= q).length)));

/** Throws unless the two hold the same words and, within a rounding error, the same numbers. */
export function same(a: unknown, b: unknown, at = ""): void {
  const no = (): never => { throw new Error(`the two programs do not agree${at ? ` (${at})` : ""}`); };
  if (typeof a === "number" && typeof b === "number") { if (!(Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a), Math.abs(b)))) no(); return; }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>], keys = Object.keys(x);
    if (keys.length !== Object.keys(y).length) no();
    for (const k of keys) { if (!Object.hasOwn(y, k)) no(); same(x[k], y[k], at ? `${at}, ${k}` : k); }
    return;
  }
  if (a !== b) no();
}

/** Every stock's closes on one list of days; NaN where none is stored. */
export type Closes = { days: readonly string[]; at: ReadonlyMap<string, number>; of: ReadonlyMap<string, Float64Array> };
export function closesOf(days: readonly string[], rows: Iterable<{ symbol: string; d: readonly string[]; c: readonly number[] }>): Closes {
  const at = new Map(days.map((d, i) => [d, i])), of = new Map<string, Float64Array>();
  for (const r of rows) {
    const v = of.get(r.symbol) ?? new Float64Array(days.length).fill(NaN);
    r.d.forEach((d, i) => { const k = at.get(String(d).slice(0, 10)), c = Number(r.c[i]); if (k != null && c > 0) v[k] = c; });
    of.set(r.symbol, v);
  }
  return { days, at, of };
}
export const closeOn = (c: Closes, symbol: string, day: string): number | null => { const v = c.of.get(symbol)?.[c.at.get(day) ?? -1]; return v != null && v > 0 ? v : null; };
/** The change between two days' closes, or null when either is missing. */
export const moveOf = (c: Closes, symbol: string, from: string, to: string): number | null => { const [a, b] = [closeOn(c, symbol, from), closeOn(c, symbol, to)]; return a == null || b == null ? null : b / a - 1; };
/** The sessions of the exchange's own count from one day to another, both included. */
export const sessionsIn = (from: string, to: string): string[] => { const out: string[] = []; for (let d = from; d <= to; d = addDays(d, 1)) if (isSession(d)) out.push(d); return out; };
export const r6 = (x: number | null | undefined, k = 6) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** k) / 10 ** k);
