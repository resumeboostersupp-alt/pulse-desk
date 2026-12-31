// earn7 (2026-12-31-earn7-do-turns-pay): what a stock did after a turn in its reported figures became known, from the next
// open. Events, windows and tests as registered; the turn itself is rule.ts (earn6), like stocks are rise/like.ts, the
// arithmetic of a cell is rise/after.ts. Pure. Nothing after the entry's open is used to choose, group or match.
// scripts/earn7-second.py is the same written apart from the entry's words.
import * as A from "../rise/after.ts";
import { tradeable } from "../rise/like.ts";
import { touchesHeldBack } from "../rise/rises.ts";
import { LISTED, type Listed } from "./page.ts";
import { MOVE, seriesOf, type Quarter } from "./readings.ts";
import { openYear, runsOf, turnsIn, type Way } from "./rule.ts";

export const PAY = Object.freeze({ id: "2026-12-31-earn7-do-turns-pay", horizons: [21, 63, 126] as const, main: 63, lag: { 21: 2, 63: 4, 126: 7 } as Record<number, number>, apart: 63, late: 130, lastDay: "2026-12-01", bar: 3, events: 250, months: 24, half: "2021-01-01" });
/** The side each turn is on in the published work: more sales growth, more margin, fewer new shares are good. */
export const SIDE: Readonly<Record<Listed, Readonly<Record<Way, 1 | -1>>>> = { sales: { up: 1, down: -1 }, margin: { up: 1, down: -1 }, shares: { up: -1, down: 1 } };
export type Turned = { key: Listed; way: Way; end: string; day: string };
/** Every listed turn of a company outside the held-back years, oldest first; a paper filed more than `late` days after its quarter's end is no news. */
export function turnsOf(quarters: readonly Quarter[], count: (why: string) => void = () => {}): Turned[] {
  const out: Turned[] = [];
  for (const key of LISTED) for (const run of runsOf(seriesOf(key, quarters))) for (const u of turnsIn(run, MOVE[key])) {
    if (!openYear(u.day)) { count("known in a year held back, or before 2012"); continue; }
    if (Date.parse(u.day) - Date.parse(u.end) > PAY.late * 86_400_000) { count("filed very late"); continue; }
    out.push({ key, way: u.way, end: u.end, day: u.day });
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : LISTED.indexOf(a.key) - LISTED.indexOf(b.key)));
}
/** One stock's events by the session it could first be bought or sold at the open: the first session after the day filed. */
export type Event = { i: number; entry: number; day: string; turns: Turned[]; /** 1 good, -1 bad, 0 one of each */ side: -1 | 0 | 1; /** counts for the pooled groups: no other event of the stock in the 63 sessions before */ first: boolean };
export function eventsOf(i: number, turns: readonly Turned[], sessionAfter: (day: string) => number): Event[] {
  const by = new Map<number, Turned[]>();
  for (const t of turns) { const e = sessionAfter(t.day); if (e < 1) continue; const x = by.get(e); if (x) x.push(t); else by.set(e, [t]); }
  const out: Event[] = []; let last = -Infinity;
  for (const [entry, ts] of [...by].sort((a, b) => a[0] - b[0])) {
    const s = new Set(ts.map((t) => SIDE[t.key][t.way])), first = entry - last > PAY.apart;
    if (first) last = entry;
    out.push({ i, entry, day: ts[0].day, turns: ts, side: s.size > 1 ? 0 : ([...s][0] as 1 | -1), first });
  }
  return out;
}
/** Why an event may not be used at horizon h; null when it may. No price after the entry is looked at here. */
export function shut(m: A.Market, e: Event, h: number): string | null {
  const a = e.entry - 1, t = e.entry + h - 1;
  if (t >= m.days.length || m.days[t] > PAY.lastDay) return "not over by the last day";
  if (touchesHeldBack(m.days[a], m.days[t])) return "held-back years";
  if (!(m.C[e.i][a] > 0)) return "no close before";
  if (!tradeable(m, e.i, a)) return "not on the main list that day";
  return null;
}
export const GROUPS: ReadonlyArray<{ id: string; key: Listed | null; what: string; in: (e: Event) => boolean }> = [
  { id: "good", key: null, what: "Good turn", in: (e) => e.first && e.side === 1 },
  { id: "bad", key: null, what: "Bad turn", in: (e) => e.first && e.side === -1 },
  ...LISTED.flatMap((key) => (["up", "down"] as const).map((way) => ({ id: `${key}-${way}`, key, what: `${key} ${way}`, in: (e: Event) => e.turns.some((t) => t.key === key && t.way === way) }))),
];
export type Row = A.Row & { side: -1 | 0 | 1 };
export type Main = { n: number; months: number; mean: number; t: number; halves: Array<{ n: number; months: number; mean: number }>; word: "turns tell something" | "turns tell the opposite" | "nothing clear" | "too few to tell" };
/** The one main question: the gain over like stocks after a good turn, and the loss after a bad one, taken together. */
export function mainOf(rows: readonly Row[], cut: (v: number) => number): Main {
  const x = rows.map((q) => ({ month: q.month, day: q.day, x: q.side * cut(q.r - q.like) })), all = A.monthlyT(x, PAY.lag[PAY.main]);
  const halves = [x.filter((q) => q.day < PAY.half), x.filter((q) => q.day >= PAY.half)].map((h) => ({ n: h.length, months: new Set(h.map((q) => q.month)).size, mean: h.reduce((p, q) => p + q.x, 0) / h.length }));
  const few = halves.some((h) => h.n < PAY.events || h.months < PAY.months), s = Math.sign(all.mean), same = halves.every((h) => Math.sign(h.mean) === s);
  return { ...all, halves, word: few ? "too few to tell" : Math.abs(all.t) >= PAY.bar && same ? (s > 0 ? "turns tell something" : "turns tell the opposite") : "nothing clear" };
}
export type Cell = A.Cell & { buy: number; avoid: number; word: A.Word };
/** Every group at every horizon, each asked twice (does buying pay, does staying away), corrected together with the whole register. */
export function cellsOf(rowsAt: Readonly<Record<number, ReadonlyArray<Row & { e: Event }>>>, adjust: (p: number[]) => number[], others: readonly number[]): Cell[] {
  const cells = PAY.horizons.flatMap((h) => {
    const rows = rowsAt[h], like = A.clipOf(rows.map((q) => q.r - q.like)), spy = A.clipOf(rows.map((q) => q.r - q.spy));
    return GROUPS.flatMap((g) => { const k = rows.filter((q) => g.in(q.e)); return k.length ? [cell(g.id, h, k, like, spy)] : []; });
  });
  const p = adjust([...cells.flatMap((c) => [c.pBuy, c.pAvoid]), ...others]);
  return cells.map((c, k) => ({ ...c, buy: p[2 * k], avoid: p[2 * k + 1], word: wordOf(c, p[2 * k], p[2 * k + 1]) }));
}
const mean = (a: readonly number[]) => a.reduce((p, q) => p + q, 0) / a.length;
/** rise/after.ts's cell, with the months that may move together set for these horizons. */
function cell(group: string, h: number, rows: readonly Row[], cutLike: (v: number) => number, cutSpy: (v: number) => number): A.Cell {
  const like = rows.map((q) => cutLike(q.r - q.like)), spy = rows.map((q) => cutSpy(q.r - q.spy)), cost = rows.map(A.costOf), lag = PAY.lag[h];
  const buy = A.monthlyT(rows.map((q, k) => ({ month: q.month, x: like[k] - cost[k] })), lag), stay = A.monthlyT(rows.map((q, k) => ({ month: q.month, x: like[k] })), lag);
  const part = (f: (q: Row) => boolean): A.Half => { const k = rows.flatMap((q, z) => (f(q) ? [z] : [])); return { n: k.length, months: new Set(k.map((z) => rows[z].month)).size, overLike: mean(k.map((z) => like[z])), overSpy: mean(k.map((z) => spy[z])) }; };
  return { group, h, n: rows.length, months: buy.months, overLike: stay.mean, overSpy: mean(spy), rawOverLike: mean(rows.map((q) => q.r - q.like)), cost: mean(cost), tBuy: buy.t, pBuy: A.tail(buy.t), tAvoid: stay.t, pAvoid: A.tail(-stay.t), halves: [part((q) => q.day < PAY.half), part((q) => q.day >= PAY.half)] };
}
export function wordOf(c: A.Cell, buy: number, avoid: number): A.Word {
  if (c.halves.some((z) => z.n < PAY.events || z.months < PAY.months)) return "too few to tell";
  if (buy <= A.AFTER.q && c.rawOverLike > c.cost && c.halves.every((z) => z.overLike > c.cost && z.overSpy > c.cost)) return "holds up as a rise";
  return avoid <= A.AFTER.q && c.rawOverLike < 0 && c.halves.every((z) => z.overLike < 0 && z.overSpy < 0) ? "holds up as a fall" : "did not hold up";
}
