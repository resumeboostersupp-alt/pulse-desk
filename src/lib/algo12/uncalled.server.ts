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
import { JUDGE_AT as PDUFA_AT, JUDGE_END as PDUFA_BY, PDUFA_FORWARD_ID, PDUFA_FORWARD_KIND, TOO_FEW as PDUFA_LEAST } from "../media7/pdufa-forward.ts";
import { nyTallyDay } from "../squeeze-day.ts";
import { pdufaTally } from "../media7/pdufa-forward.server.ts";
import { JUDGE_AT as ROLL_AT, JUDGE_BY as ROLL_BY, readRollCleanTally, ROLL_ID, ROLL_KIND, TOO_FEW as ROLL_LEAST } from "../roll-clean-direction.server.ts";
import { pricedInVerdict, S3_DAY_KIND, S3_RULE, type S3Tally } from "../sentiment3-day.ts";
import { S3_TALLY_KEY } from "../sentiment3-day.server.ts";

export const PRICED_IN_ID = "2026-12-13-sentiment3-priced-in-forward";
const day = (now: number) => new Date(now).toISOString().slice(0, 10);

function pdufa(sql: Sql, now: number): OnceEntry {
  return {
    id: PDUFA_FORWARD_ID, date: PDUFA_BY, bar: "own",
    counts: async () => {
      const [r] = await sql<{ units: number; graded: number }>`select count(*)::int as units, count(*) filter (where jsonb_typeof(outcome->'net') = 'number')::int as graded from estimates where kind = ${PDUFA_FORWARD_KIND}`;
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
    // The count that opens it is of calls that do not overlap, which only the tally works out; nothing else of it is shown.
    counts: async () => {
      const [r] = await sql<{ units: number }>`select count(*)::int as units from estimates where kind = ${ROLL_KIND}`;
      const t = await tally();
      return { units: Number(r?.units ?? 0), graded: t.calls, dueDays: t.graded };
    },
    early: (c) => c.graded >= ROLL_AT,
    // The entry's day is New York's, which starts hours after the route's; "running" is never a kept word.
    waits: async () => ((await tally()).judged ? null : "waits for the day to begin in New York"),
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
