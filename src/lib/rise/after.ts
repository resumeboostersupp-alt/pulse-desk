// rise3 item b (2026-12-30-rise3-after-results): what a stock did after its results were public, from the first open a
// person could surely get, for ALL results days held, not only those with a rise. Pure: sessions and prices in, one row an
// event and the registered tests out. Nothing after the entry's open is used to choose, group or match.
import { bhAdjust } from "../multiple-testing.ts";
import { costRT } from "../learn/learn2.ts";
import * as L from "./like.ts";
import { touchesHeldBack } from "./rises.ts";

export const AFTER = { horizons: [1, 5, 21, 63], judged: [21, 63], near: 10, repeat: 20, prior: 63, big: 0.2, clip: 0.005, q: 0.05, events: 500, months: 24, half: "2019-01-01", lastDay: "2026-12-14", lag: { 1: 1, 5: 1, 21: 2, 63: 4 } as Record<number, number> } as const;

export type When = "after the close" | "before or during the day" | "not known";
/** One results event: `base` the last close before anyone could know, `entry` the session whose open is surely after it. */
export type Results = { base: number; entry: number; from: "calendar" | "filing" | "both"; when: When };

/** Calendar days and results filings (the session each could first move) of one stock, as one list of events. */
export function mergeResults(calendar: readonly number[], filings: readonly number[]): Results[] {
  const used = new Set<number>(), all: Results[] = [];
  for (const d of calendar) {
    let e = -1;
    for (const x of filings) if (Math.abs(x - d) <= AFTER.near && (e < 0 || Math.abs(x - d) < Math.abs(e - d))) e = x;
    if (e < 0) { all.push({ base: d - 1, entry: d + 1, from: "calendar", when: "not known" }); continue; }
    used.add(e);
    // Reported on day d, filed for session d+1: public after the close of d.
    if (e === d + 1) all.push({ base: d, entry: d + 1, from: "both", when: "after the close" });
    else all.push({ base: e - 1, entry: e + 1, from: "both", when: e === d ? "before or during the day" : "not known" });
  }
  for (const e of filings) if (!used.has(e)) all.push({ base: e - 1, entry: e + 1, from: "filing", when: "not known" });
  all.sort((p, q) => p.base - q.base || p.entry - q.entry);
  const out: Results[] = [];
  for (const x of all) if (x.base >= 0 && (!out.length || x.base - out[out.length - 1].base > AFTER.repeat)) out.push(x);
  return out;
}

export type Market = L.Board & { O: ArrayLike<number>[]; spy: ArrayLike<number>; spyO: ArrayLike<number> };
export type Facts = { move: number; prior: number | null; price: number; dollars: number };
/** What is known at the entry's open. `move`: from the last close before the results to that open, over SPY. */
export function factsAt(m: Market, i: number, x: Results): Facts | null {
  const { base: a, entry: e } = x, move = (m.O[i][e] / m.C[i][a]) / (m.spyO[e] / m.spy[a]) - 1, p = a - AFTER.prior;
  if (!Number.isFinite(move)) return null;
  const prior = p >= 0 ? (m.C[i][a] / m.C[i][p]) / (m.spy[a] / m.spy[p]) - 1 : Number.NaN;
  return { move, prior: Number.isFinite(prior) ? prior : null, price: m.P[i][a], dollars: m.D[i][a] };
}

/** The splits named in the entry, and no other. */
export const GROUPS: ReadonlyArray<{ id: string; what: string; in: (f: Facts) => boolean }> = [
  { id: "all", what: "All results", in: () => true },
  { id: "down10", what: "Had fallen 10% or more by that open", in: (f) => f.move <= -0.1 },
  { id: "down3", what: "Had fallen 3% to 10%", in: (f) => f.move > -0.1 && f.move <= -0.03 },
  { id: "flat", what: "Had moved less than 3%", in: (f) => Math.abs(f.move) < 0.03 },
  { id: "up3", what: "Had risen 3% to 10%", in: (f) => f.move >= 0.03 && f.move < 0.1 },
  { id: "up10", what: "Had risen 10% or more", in: (f) => f.move >= 0.1 },
  { id: "small", what: "Trades $1M to $10M a day", in: (f) => f.dollars < 1e7 },
  { id: "middle", what: "Trades $10M to $100M a day", in: (f) => f.dollars >= 1e7 && f.dollars < 1e8 },
  { id: "large", what: "Trades $100M a day or more", in: (f) => f.dollars >= 1e8 },
  { id: "under10", what: "Price $5 to $10", in: (f) => f.price < 10 },
  { id: "over10", what: "Price $10 or more", in: (f) => f.price >= 10 },
  { id: "ranUp", what: "Up 20% or more on SPY in the 63 sessions before", in: (f) => f.prior != null && f.prior >= 0.2 },
  { id: "ranFlat", what: "Within 20% of SPY in the 63 sessions before", in: (f) => f.prior != null && Math.abs(f.prior) < 0.2 },
  { id: "ranDown", what: "Down 20% or more on SPY in the 63 sessions before", in: (f) => f.prior != null && f.prior <= -0.2 },
];

/** Growth less one from the entry's open to the close of the h-th session, the entry's own counted first. */
export const gainFrom = (O: ArrayLike<number>, C: ArrayLike<number>, e: number, h: number): number => C[e + h - 1] / O[e] - 1;
export type Out = { r: number; spy: number; like: number | null; likeUp: number; likeDown: number };
/** What came after, h sessions on; null with the reason counted by `why`. `ids`: the like stocks; `bad`: a stored doubt in a window. */
export function outAt(m: Market, i: number, x: Results, h: number, ids: readonly number[] | null, bad: (j: number, a: number, t: number) => boolean, why: (w: string) => void): Out | null {
  const e = x.entry, t = e + h - 1;
  if (t >= m.days.length || m.days[t] > AFTER.lastDay) { why("not over yet"); return null; }
  if (touchesHeldBack(m.days[x.base], m.days[t])) { why("held-back years"); return null; }
  const r = gainFrom(m.O[i], m.C[i], e, h), spy = gainFrom(m.spyO, m.spy, e, h);
  if (!Number.isFinite(r) || !Number.isFinite(spy)) { why("no price that day"); return null; }
  if (bad(i, x.base, t)) { why("a doubtful price in the window"); return null; }
  const g = (ids ?? []).filter((j) => !bad(j, x.base, t)).map((j) => gainFrom(m.O[j], m.C[j], e, h)).filter(Number.isFinite), over = (q: number) => (1 + q) / (1 + spy) - 1, share = (f: (q: number) => boolean) => g.filter(f).length / g.length;
  return g.length < L.LIKE.least ? { r, spy, like: null, likeUp: 0, likeDown: 0 } : { r, spy, like: g.reduce((p, q) => p + q, 0) / g.length, likeUp: share((q) => over(q) >= AFTER.big), likeDown: share((q) => over(q) <= -AFTER.big) };
}

/** A mean of events with its t: whole months move together, and months `lag` apart may too (Bartlett weights). */
export function monthlyT(rows: ReadonlyArray<{ month: number; x: number }>, lag: number): { n: number; months: number; mean: number; t: number } {
  const n = rows.length, mean = rows.reduce((p, q) => p + q.x, 0) / n, u = new Map<number, number>();
  for (const q of rows) u.set(q.month, (u.get(q.month) ?? 0) + q.x - mean);
  let v = 0;
  for (const [k, a] of u) { v += a * a; for (let l = 1; l <= lag; l++) v += 2 * (1 - l / (lag + 1)) * a * (u.get(k + l) ?? 0); }
  const G = u.size, se = v > 0 && G > 1 ? Math.sqrt((v * G) / (G - 1)) / n : Number.NaN;
  return { n, months: G, mean, t: mean / se };
}
/** Upper tail of the normal curve (Abramowitz and Stegun 26.2.17 through erfc's continued form, good to 1e-7). */
export function tail(t: number): number {
  if (!Number.isFinite(t)) return 1;
  const z = Math.abs(t) / Math.SQRT2, k = 1 / (1 + 0.5 * z);
  const e = k * Math.exp(-z * z - 1.26551223 + k * (1.00002368 + k * (0.37409196 + k * (0.09678418 + k * (-0.18628806 + k * (0.27886807 + k * (-1.13520398 + k * (1.48851587 + k * (-0.82215223 + k * 0.17087277)))))))));
  return t >= 0 ? e / 2 : 1 - e / 2;
}

export type Row = Facts & { month: number; day: string; r: number; spy: number; like: number; likeUp: number; likeDown: number };
export const costOf = (f: Facts): number => costRT(f.price, f.dollars);
export type Half = { n: number; months: number; overLike: number; overSpy: number };
export type Cell = { group: string; h: number; n: number; months: number; overLike: number; overSpy: number; rawOverLike: number; cost: number; tBuy: number; pBuy: number; tAvoid: number; pAvoid: number; halves: [Half, Half] };
const mean = (a: readonly number[]) => a.reduce((p, q) => p + q, 0) / a.length;
/** The two cut points of one horizon: every gain over like stocks (and over SPY) is held inside its own. */
export function clipOf(x: readonly number[]): (v: number) => number {
  const s = [...x].sort((p, q) => p - q), lo = s[Math.floor(s.length * AFTER.clip)], hi = s[Math.ceil(s.length * (1 - AFTER.clip)) - 1];
  return (v) => Math.min(hi, Math.max(lo, v));
}
/** One group at one horizon. Buying pays its round trip and the like stocks pay nothing; staying away costs nothing. */
export function cellOf(group: string, h: number, rows: readonly Row[], cutLike: (v: number) => number, cutSpy: (v: number) => number, half: string = AFTER.half): Cell {
  const lag = AFTER.lag[h], like = rows.map((q) => cutLike(q.r - q.like)), spy = rows.map((q) => cutSpy(q.r - q.spy)), cost = rows.map(costOf);
  const buy = monthlyT(rows.map((q, k) => ({ month: q.month, x: like[k] - cost[k] })), lag), stay = monthlyT(rows.map((q, k) => ({ month: q.month, x: like[k] })), lag);
  const part = (f: (q: Row) => boolean): Half => { const k = rows.flatMap((q, z) => (f(q) ? [z] : [])); return { n: k.length, months: new Set(k.map((z) => rows[z].month)).size, overLike: mean(k.map((z) => like[z])), overSpy: mean(k.map((z) => spy[z])) }; };
  return { group, h, n: rows.length, months: buy.months, overLike: stay.mean, overSpy: mean(spy), rawOverLike: mean(rows.map((q) => q.r - q.like)), cost: mean(cost), tBuy: buy.t, pBuy: tail(buy.t), tAvoid: stay.t, pAvoid: tail(-stay.t), halves: [part((q) => q.day < half), part((q) => q.day >= half)] };
}

export type Word = "holds up as a rise" | "holds up as a fall" | "too few to tell" | "did not hold up";
/** The registered line. `buy` and `avoid`: p corrected over the register. */
export function wordOf(c: Cell, buy: number, avoid: number): Word {
  if (c.halves.some((z) => z.n < AFTER.events || z.months < AFTER.months)) return "too few to tell";
  const up = buy <= AFTER.q && c.rawOverLike > c.cost && c.halves.every((z) => z.overLike > c.cost && z.overSpy > c.cost);
  const down = avoid <= AFTER.q && c.rawOverLike < 0 && c.halves.every((z) => z.overLike < 0 && z.overSpy < 0);
  return up ? "holds up as a rise" : down ? "holds up as a fall" : "did not hold up";
}
/** Every judged cell with its corrected p's; `others`: a p for every other cell tried on the register. */
export function judge(cells: readonly Cell[], others: readonly number[]): Array<Cell & { buy: number; avoid: number; word: Word }> {
  const adj = bhAdjust([...cells.flatMap((c) => [c.pBuy, c.pAvoid]), ...others]);
  return cells.map((c, k) => ({ ...c, buy: adj[2 * k], avoid: adj[2 * k + 1], word: wordOf(c, adj[2 * k], adj[2 * k + 1]) }));
}

/**
 * What the missing companies could do to a mean gain. `perYear`: results days of stocks held, and the ratio of gone to
 * held stocks that year; `left`: how many companies left in all. Of those, a share x fell to nothing in the window after
 * their last results; every other results day of a gone company is taken to have gone like those we hold.
 */
export function withGone(mean: number, held: number, goneDays: number, left: number, x: number): number {
  const all = held + goneDays, lost = Math.min(goneDays, left * x);
  return ((all - lost) * mean - lost) / all;
}
