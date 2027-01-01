// kpm196: the forward record of version 3 of the outside view, and its one judgement (register
// 2027-01-01-kpm196-outside-view-v3-forward; every figure below is that entry's). Pure.
import { feePerShare, groupedMean } from "../bet-value.ts";
import type { Sort } from "../audit34/held.ts";
import { V3_ID, type Known } from "./range.ts";

export const RECORD3 = Object.freeze({ from: "2027-01-03", fromHourUtc: 14, judgeOn: "2027-12-31", closesBy: "2027-12-15", resultsBy: "2027-12-30", z: 2.5, minQuestions: 100, minDates: 30 });
/** The sorts read on the day; everything else is a coin, the weather, a prop or a game, which other tests hold longer. */
export const READ_SORTS: ReadonlySet<Sort> = new Set<Sort>(["any"]);
export type Side = "yes" | "no";
/** Why the two versions differ on an outcome. */
export type Why = "lowest or highest price" | "another question" | "both" | "other";
export type Mark3 = {
  venue: string; eventId: string; day: string; outcomeId: string; label: string; sort: Sort; closesAt: string | null;
  two: number | null; low: number | null; high: number | null; bid: number | null; ask: number | null; quoteAt: string | null; feeRate: number | null;
  leanTwo: Side | null; leanThree: Side | null; why: Why | null;
  sources: Array<{ source: string; kind: string; asOf: string | null; low: number; high: number; known: Known | null }>;
};

/** When version 3 starts: the later of its day and the moment its switch was turned on; null while it is off. */
export function startOf(sw: { on: boolean; since: string | null }): number | null {
  const t = Date.parse(sw.since ?? "");
  return sw.on && Number.isFinite(t) ? Math.max(t, Date.parse(RECORD3.from)) : null;
}
/** The day to write, or null: once a day, from 14:00 UTC, never before the start. */
export function day3Due(now: number, start: number | null, done: string | null): string | null {
  const at = new Date(now), day = at.toISOString().slice(0, 10);
  return start != null && now >= start && at.getUTCHours() >= RECORD3.fromHourUtc && done !== day ? day : null;
}
const q = (m: { venue: string; eventId: string }) => `${m.venue}|${m.eventId}`;
/** A question is written the first day either version leans on it, and once more the first later day version 3 does if none of its rows had that. */
export function toWrite3(marks: readonly Mark3[], had: ReadonlyMap<string, { leaned: boolean }>): Mark3[] {
  const leans = new Set(marks.filter((m) => m.leanThree).map(q));
  return marks.filter((m) => { const h = had.get(q(m)); return (m.leanTwo || m.leanThree) && (!h || (!h.leaned && leans.has(q(m)))); });
}

/** What a side paid per share bought at the moment it was written: 1 if it won, less the price and the fee. */
export function paid3(m: Pick<Mark3, "venue" | "bid" | "ask" | "feeRate">, side: Side | null, yes: boolean): number | null {
  const price = side === "yes" ? m.ask : side === "no" && m.bid != null ? 1 - m.bid : null;
  return price == null ? null : Number((side === "yes") === yes) - price - feePerShare(m.venue, price, m.feeRate);
}
export type Cell3 = { verdict: "passed" | "no" | "too few to tell"; questions: number; dates: number; mean: number | null; se: number | null; halves: [number | null, number | null] };
type Unit = { v: number; date: string };
const avg = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const r5 = (x: number | null) => (x == null ? null : Math.round(x * 1e5) / 1e5);
export function cell3(units: readonly Unit[]): Cell3 {
  const g = groupedMean(units.map((u) => ({ v: u.v, q: u.date }))), dates = units.map((u) => u.date).sort(), mid = dates[Math.floor(dates.length / 2)] ?? "";
  const halves: [number | null, number | null] = [avg(units.filter((u) => u.date < mid).map((u) => u.v)), avg(units.filter((u) => u.date >= mid).map((u) => u.v))];
  const enough = units.length >= RECORD3.minQuestions && g.groups >= RECORD3.minDates, ok = g.se > 0 && g.mean > RECORD3.z * g.se && halves.every((h) => h != null && h > 0);
  return { verdict: !enough ? "too few to tell" : ok ? "passed" : "no", questions: units.length, dates: g.groups, mean: units.length ? r5(g.mean) : null, se: units.length ? r5(g.se) : null, halves: [r5(halves[0]), r5(halves[1])] };
}

type Described = Omit<Cell3, "verdict">;
export type Grade3 = {
  registerId: string; rows: number; questions: number; noResult: number; leftOut: Record<string, number>;
  /** The one tested cell. */
  leans: Cell3;
  /** Described only: the leans version 2 had and version 3 has not; version 3's by exchange, by kind of source and by what was known of the words. */
  gone: Described; by: Record<string, Described>;
};
/** `results`: "venue|id" to how it ended, stored by resultsBy; a listing not in it has none. */
export function gradeMarks3(all: readonly Mark3[], results: ReadonlyMap<string, boolean>): Grade3 {
  const inTime = all.filter((m) => m.closesAt != null && m.closesAt.slice(0, 10) <= RECORD3.closesBy), mine = inTime.filter((m) => READ_SORTS.has(m.sort));
  const leftOut: Record<string, number> = {};
  for (const m of inTime) if (!READ_SORTS.has(m.sort)) leftOut[m.sort] = (leftOut[m.sort] ?? 0) + 1;
  const yes = (m: Mark3) => results.get(`${m.venue}|${m.outcomeId}`);
  /** One unit a question: the first day it has such a lean, whether a result is stored or not, and the plain mean of that day's. */
  const units = (side: (m: Mark3) => Side | null): Unit[] => {
    const by = new Map<string, Mark3[]>(), out: Unit[] = [];
    for (const m of mine) if (side(m)) by.set(q(m), [...(by.get(q(m)) ?? []), m]);
    for (const rows of by.values()) {
      const day = rows.map((m) => m.day).sort()[0], on = rows.filter((m) => m.day === day);
      const vs = on.flatMap((m) => { const y = yes(m), v = y === undefined ? null : paid3(m, side(m), y); return v == null ? [] : [v]; });
      if (vs.length) out.push({ v: avg(vs)!, date: on.map((m) => m.closesAt!.slice(0, 10)).sort().at(-1)! });
    }
    return out;
  };
  const described = (side: (m: Mark3) => Side | null): Described => { const { verdict: _v, ...d } = cell3(units(side)); return d; };
  const by: Grade3["by"] = {};
  const cut = (name: string, is: (m: Mark3) => boolean) => void (by[name] = described((m) => (is(m) ? m.leanThree : null)));
  for (const v of new Set(mine.map((m) => m.venue))) cut(v, (m) => m.venue === v);
  for (const k of new Set(mine.flatMap((m) => m.sources.map((s) => s.kind)))) cut(`source: ${k}`, (m) => m.sources.some((s) => s.kind === k));
  for (const k of new Set(mine.flatMap((m) => m.sources.flatMap((s) => (s.known ? [s.known] : []))))) cut(`words: ${k}`, (m) => m.sources.some((s) => s.known === k));
  return { registerId: V3_ID, rows: mine.length, questions: new Set(mine.map(q)).size, noResult: mine.filter((m) => yes(m) === undefined).length, leftOut, leans: cell3(units((m) => m.leanThree)), gone: described((m) => (m.leanThree ? null : m.leanTwo)), by };
}
