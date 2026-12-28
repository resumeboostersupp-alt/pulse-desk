// algo12: three entries whose rule was written in code that nothing called, so their day would have passed in silence:
// media7's run-up before an FDA date, the commodity direction record with contract rolls taken out, and sentiment3's
// "already in the price" reading. Each keeps its own judge; this only gives it a place on the one looks route, judged at
// its own count or date and kept once. Before that only counts are read. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { rd, type OnceCell } from "../algo11/cells.ts";
import { num, obj } from "../algo11/eight.server.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import { sessionsAfter } from "../explosive-direction-forward.server.ts";
import { JUDGE_AT as PDUFA_AT, JUDGE_END as PDUFA_BY, PDUFA_FORWARD_ID, PDUFA_FORWARD_KIND, TOO_FEW as PDUFA_LEAST } from "../media7/pdufa-forward.ts";
import { nyTallyDay } from "../squeeze-day.ts";
import { pdufaTally } from "../media7/pdufa-forward.server.ts";
import { JUDGE_AT as ROLL_AT, H as ROLL_SESSIONS, JUDGE_BY as ROLL_BY, readRollCleanTally, ROLL_ID, ROLL_KIND, TOO_FEW as ROLL_LEAST, type RollDay } from "../roll-clean-direction.server.ts";
import { pricedInVerdict, S3_DAY_KIND, S3_RULE, type S3Tally } from "../sentiment3-day.ts";
import { S3_TALLY_KEY } from "../sentiment3-day.server.ts";

export const PRICED_IN_ID = "2026-12-13-sentiment3-priced-in-forward";
const day = (now: number) => new Date(now).toISOString().slice(0, 10);

function pdufa(sql: Sql, now: number): OnceEntry {
  return {
    id: PDUFA_FORWARD_ID, date: PDUFA_BY, bar: "own",
    counts: async () => {
      const [r] = await sql<{ units: number; graded: number }>`select count(*)::int as units, count(*) filter (where hit is not null)::int as graded from estimates where kind = ${PDUFA_FORWARD_KIND}`;
      return { units: Number(r?.units ?? 0), graded: Number(r?.graded ?? 0), dueDays: 0 };
    },
    early: (c) => c.graded >= PDUFA_AT,
    cell: async (): Promise<OnceCell> => {
      const { a, state, holmA } = (await pdufaTally(sql, day(now))).judgement;
      return { rows: a.n, dueDays: 0, meanD: rd(a.mean, 6), t: rd(a.t, 3), z: null, halves: [], p: holmA, enough: a.n >= PDUFA_LEAST, barsOk: state === "passed", own: { "the run-up before an FDA date": state === "failed" ? "did not pass" : state === "too few" ? "too few to tell" : state } };
    },
  };
}

function rollClean(sql: Sql, now: number): OnceEntry {
  let read: ReturnType<typeof readRollCleanTally> | null = null;
  const tally = () => (read ??= readRollCleanTally(sql, nyTallyDay(new Date(now))));
  return {
    id: ROLL_ID, date: ROLL_BY, bar: "own",
    counts: async () => {
      // Calls of graded days that do not overlap, from the day's own rows: how they went is not read. A call whose closes
      // could not be chained is still in it, so this is close to the tally's own count and not equal to it: from 96 on the
      // tally is asked (waits) whether it has its 120.
      const rows = await sql<{ slot: string; detail: unknown; done: boolean }>`select slot, detail, graded_at is not null as done from estimates where kind = ${ROLL_KIND} order by slot`;
      const last = new Map<string, string>(), days = rows.filter((r) => r.done);
      let calls = 0;
      for (const r of days) for (const x of (obj(r.detail) as unknown as RollDay).rows ?? []) {
        const before = last.get(x.id);
        if (!x.call || (before && sessionsAfter(before, ROLL_SESSIONS) > r.slot)) continue;
        last.set(x.id, r.slot);
        calls++;
      }
      return { units: rows.length, graded: calls, dueDays: days.length };
    },
    early: (c) => c.graded >= ROLL_AT * 0.8,
    // The entry's day is New York's, which starts hours after the route's; "running" is never a kept word.
    waits: async () => ((await tally()).judged ? null : `waits for ${ROLL_AT} calls it could follow, or the last day in New York`),
    cell: async (): Promise<OnceCell> => {
      const t = await tally();
      return { rows: t.calls, dueDays: t.graded, meanD: rd(t.diff, 6), t: t.diff != null && t.diffSe ? rd(t.diff / t.diffSe, 3) : null, z: null, halves: [], p: t.p, enough: t.calls >= ROLL_LEAST, barsOk: t.verdict === "PASSED", own: { "the direction calls": t.verdict.toLowerCase() } };
    },
  };
}

function pricedIn(sql: Sql): OnceEntry {
  const kept = async (): Promise<S3Tally | null> => {
    const [r] = await sql<{ value: unknown }>`select value from kv where key = ${S3_TALLY_KEY}`;
    return r ? (obj(r.value) as unknown as S3Tally) : null;
  };
  return {
    id: PRICED_IN_ID, date: S3_RULE.judgeOn, bar: "own",
    counts: async () => {
      const [r] = await sql<{ units: number; graded: number }>`select count(*)::int as units, count(*) filter (where graded_at is not null)::int as graded from estimates where kind = ${S3_DAY_KIND}`;
      return { units: Number(r?.units ?? 0), graded: Number(r?.graded ?? 0), dueDays: 0 };
    },
    waits: async () => ((await kept())?.status === "judged" ? null : "waits for the record's own tally to be judged"),
    cell: async (): Promise<OnceCell> => {
      const t = (await kept()) as S3Tally, after = t.cells["P-after"], word = pricedInVerdict(t);
      return { rows: num(after?.sessions) ?? 0, dueDays: num(after?.sessions) ?? 0, meanD: rd(after?.mean ?? null, 6), t: rd(after?.t ?? null, 3), z: null, halves: (after?.halves ?? []).map((h) => rd(h, 6)), p: null, enough: word !== "TOO FEW TO TELL", barsOk: word === "AHEAD OF THE PRICE", own: { "the opinion and the price": word.toLowerCase() } };
    },
  };
}

export const uncalledJudges = (sql: Sql, now: number): OnceEntry[] => [pdufa(sql, now), rollClean(sql, now), pricedIn(sql)];
export const uncalledIds = [PDUFA_FORWARD_ID, ROLL_ID, PRICED_IN_ID] as const;
