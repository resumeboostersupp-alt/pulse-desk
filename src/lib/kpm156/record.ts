// kpm156: the forward record of version 2 of the outside view, and its one judgement (register
// 2026-12-30-kpm156-outside-view-v2-forward; every figure below is that entry's). Pure.
import { feePerShare, groupedMean } from "../bet-value.ts";
import { V2_ID } from "./newest.ts";

export const RECORD_RULE = Object.freeze({ fromHourUtc: 14, judgeOn: "2027-06-30", closesBy: "2027-06-15", resultsBy: "2027-06-29", z: 2.24, minA: 300, minB: 150, minDates: 30 });
export type Side = "yes" | "no";
export type Mark = {
  venue: string; eventId: string; day: string; outcomeId: string; label: string; closesAt: string | null;
  one: number | null; two: number; bid: number | null; ask: number | null; quoteAt: string | null; feeRate: number | null;
  leanOne: Side | null; leanTwo: Side | null; sources: Array<{ source: string; kind: string; asOf: string | null; chance: number }>;
};

/** The day to write, or null: once a day, from 14:00 UTC. */
export function dayDue(now: number, done: string | null): string | null {
  const day = new Date(now).toISOString().slice(0, 10);
  return new Date(now).getUTCHours() >= RECORD_RULE.fromHourUtc && done !== day ? day : null;
}
const q = (m: { venue: string; eventId: string }) => `${m.venue}|${m.eventId}`;
/** A question is written the first day it has an outcome with a fresh chance, and once more the first later day one leans if none of its rows had. */
export function toWrite(marks: readonly Mark[], had: ReadonlyMap<string, { leaned: boolean }>): Mark[] {
  const leans = new Set(marks.filter((m) => m.leanTwo).map(q));
  return marks.filter((m) => { const h = had.get(q(m)); return !h || (!h.leaned && leans.has(q(m))); });
}

export type Cell = { verdict: "passed" | "no" | "too few to tell"; questions: number; dates: number; mean: number | null; se: number | null; halves: [number | null, number | null] };
type Unit = { v: number; date: string };
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const r5 = (x: number | null) => (x == null ? null : Math.round(x * 1e5) / 1e5);

export function cellOf(units: readonly Unit[], least: number): Cell {
  const g = groupedMean(units.map((u) => ({ v: u.v, q: u.date })));
  const dates = units.map((u) => u.date).sort();
  // The median close date sits in the later half.
  const mid = dates[Math.floor(dates.length / 2)] ?? "";
  const halves: [number | null, number | null] = [avg(units.filter((u) => u.date < mid).map((u) => u.v)), avg(units.filter((u) => u.date >= mid).map((u) => u.v))];
  const enough = units.length >= least && g.groups >= RECORD_RULE.minDates;
  const ok = g.se > 0 && g.mean > RECORD_RULE.z * g.se && halves.every((h) => h != null && h > 0);
  return { verdict: !enough ? "too few to tell" : ok ? "passed" : "no", questions: units.length, dates: g.groups, mean: units.length ? r5(g.mean) : null, se: units.length ? r5(g.se) : null, halves: [r5(halves[0]), r5(halves[1])] };
}

/** What a lean paid per share bought at the moment it was written: 1 if it won, less the price and the fee. */
export function paid(m: Pick<Mark, "venue" | "bid" | "ask" | "feeRate">, side: Side | null, yes: boolean): number | null {
  const price = side === "yes" ? m.ask : side === "no" && m.bid != null ? 1 - m.bid : null;
  return price == null ? null : Number((side === "yes") === yes) - price - feePerShare(m.venue, price, m.feeRate);
}

export type Grade = {
  registerId: string; rows: number; questions: number; noVersionOne: number; noResult: number;
  A: Cell; B: Cell;
  /** Described only: version 1's leans at the same prices; A and B by exchange and by kind of source; the three Brier scores. */
  versionOneLeans: Cell; by: Record<string, { A: Cell; B: Cell }>; brier: { one: number | null; two: number | null; price: number | null; rows: number };
};

/** `results`: "venue|id" to how it ended, stored by resultsBy; a listing not in it has none. */
export function gradeMarks(all: readonly Mark[], results: ReadonlyMap<string, boolean>): Grade {
  const inTime = all.filter((m) => m.closesAt != null && m.closesAt.slice(0, 10) <= RECORD_RULE.closesBy);
  const yes = (m: Mark) => results.get(`${m.venue}|${m.outcomeId}`);
  const graded = inTime.filter((m) => yes(m) !== undefined);
  /** One unit a question: its first day with a value, the plain mean of that day's values. */
  const units = (value: (m: Mark) => number | null, keep: (m: Mark) => boolean = () => true, firstDayOnly = false): Unit[] => {
    const by = new Map<string, Mark[]>();
    for (const m of inTime) by.set(q(m), [...(by.get(q(m)) ?? []), m]);
    const out: Unit[] = [];
    for (const rows of by.values()) {
      const days = [...new Set(rows.map((m) => m.day))].sort();
      // A reads the question's first day; B the first day it leans at all, with or without a result, so a missing result never moves a question to another day.
      const day = firstDayOnly ? days[0] : days.find((d) => rows.some((m) => m.day === d && keep(m) && value(m) != null) || rows.some((m) => m.day === d && keep(m) && leanWaits(m)));
      const mine = rows.filter((m) => m.day === day && keep(m)), vs = mine.map(value).filter((v): v is number => v != null);
      if (vs.length) out.push({ v: avg(vs)!, date: mine.map((m) => m.closesAt!.slice(0, 10)).sort().at(-1)! });
    }
    return out;
  };
  const leanWaits = (m: Mark) => m.leanTwo != null;
  const a = (m: Mark) => { const y = yes(m); return y === undefined || m.one == null ? null : (m.one - Number(y)) ** 2 - (m.two - Number(y)) ** 2; };
  const b = (which: "leanOne" | "leanTwo") => (m: Mark) => { const y = yes(m); return y === undefined ? null : paid(m, m[which], y); };
  const A = (keep?: (m: Mark) => boolean) => cellOf(units(a, keep, true), RECORD_RULE.minA);
  const B = (keep?: (m: Mark) => boolean) => cellOf(units(b("leanTwo"), keep), RECORD_RULE.minB);
  const by: Grade["by"] = {};
  for (const v of new Set(inTime.map((m) => m.venue))) by[v] = { A: A((m) => m.venue === v), B: B((m) => m.venue === v) };
  for (const k of new Set(inTime.flatMap((m) => m.sources.map((s) => s.kind)))) by[k] = { A: A((m) => m.sources.some((s) => s.kind === k)), B: B((m) => m.sources.some((s) => s.kind === k)) };
  const both = graded.filter((m) => m.one != null && m.bid != null && m.ask != null);
  const score = (p: (m: Mark) => number) => r5(avg(both.map((m) => (p(m) - Number(yes(m))) ** 2)));
  return {
    registerId: V2_ID, rows: inTime.length, questions: new Set(inTime.map(q)).size, noVersionOne: inTime.filter((m) => m.one == null).length, noResult: inTime.length - graded.length,
    A: A(), B: B(), versionOneLeans: cellOf(units(b("leanOne"), undefined, true), RECORD_RULE.minB), by,
    brier: { one: score((m) => m.one!), two: score((m) => m.two), price: score((m) => (m.bid! + m.ask!) / 2), rows: both.length },
  };
}
