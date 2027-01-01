// audit38: the judge of 2026-12-14-m9-sw2-ensemble-vol-companion, read by /api/jobs?mode=looks. It waits for the verdict of
// the swing list's second record (2026-12-12-sw2-ensemble-forward-v2), which that record keeps itself. A pass there opens
// it, on the sessions that verdict was given on and no later one; any other verdict ends it without a figure. Two programs;
// where they part nothing is kept. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { obj, once } from "../algo11/eight.server.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import { KEPT_PREFIX } from "../algo12/kept.server.ts";
import type { Counts } from "../algo7/looks.server.ts";
import { r6, same } from "../audit36/sums.ts";
import type { Day2, Outcome2, Tally2 } from "../swing2-live.ts";
import { COMPANION as C, companionAgain, companionRead, type Session } from "./companion.ts";

const KIND = "swing2-top20-day";
type Parent = { verdict: Tally2["verdict"]; sessions: number; at: string };
/** The parent's kept verdict and when it was kept; null while it is running. */
async function parentOf(sql: Sql): Promise<Parent | null> {
  const [r] = await sql<{ value: unknown; at: string | Date }>`select value, at from kv where key = ${`${KEPT_PREFIX}${C.parent}`}`;
  const a = r ? (obj(obj(r.value).answer) as unknown as Tally2) : null;
  return r && a && a.verdict !== "running" ? { verdict: a.verdict, sessions: Number(a.gradedSessions), at: new Date(r.at).toISOString() } : null;
}
async function sessionsOf(sql: Sql, until: string): Promise<Session[]> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${KIND} and slot >= ${C.from} and outcome is not null order by slot`;
  return rows.map((r) => ({ rec: obj(r.detail) as unknown as Day2, out: obj(r.outcome) as unknown as Outcome2 })).filter((s) => s.out.gradedAt <= until);
}

export function companionJudge(sql: Sql, second = companionAgain): OnceEntry[] {
  const parent = once(() => parentOf(sql));
  const read = once(async () => {
    const p = (await parent())!, sessions = await sessionsOf(sql, p.at), a = companionRead(sessions);
    // The parent's own count must come back, or these are not its sessions.
    if (a.sessions !== p.sessions) throw new Error(`the first record was judged on ${p.sessions} sessions and ${a.sessions} are found`);
    same(a, second(sessions));
    return a;
  });
  const passed = async () => (await parent())?.verdict === "passed";
  return [{
    id: C.id, date: C.on, bar: "own",
    counts: async (): Promise<Counts> => {
      const [[c], p] = [await sql<{ n: number; g: number }>`select count(*)::int as n, count(graded_at)::int as g from estimates where kind = ${KIND} and slot >= ${C.from}`, await parent()];
      return { units: Number(c?.n ?? 0), graded: Number(c?.g ?? 0), dueDays: Number(c?.g ?? 0), note: `units are sessions; ${p ? `the record it stands beside has its verdict: ${p.verdict}` : "asked only if the record it stands beside passes, and that one is still running"}` };
    },
    early: async () => (await parent()) != null,
    waits: async () => ((await parent()) ? null : "waits for the verdict of the record it stands beside"),
    cell: async () => {
      if (!(await passed())) return { rows: 0, dueDays: 0, meanD: null, t: null, z: null, halves: [null, null], p: null, enough: false, barsOk: false, own: { verdict: "not asked: the record it stands beside did not pass" } };
      const a = await read();
      return { rows: a.kept, dueDays: a.used, meanD: r6(a.mean), t: r6(a.t, 3), z: null, halves: a.halves.map((h) => r6(h)), p: null, enough: true, barsOk: a.verdict === "passes", own: { verdict: a.verdict } };
    },
    also: async () => {
      if (!(await passed())) return { note: "no figure was worked out" };
      const a = await read();
      return {
        note: "a session's value is the list's mean after costs less the mean of the other stocks in the same fifth by size of swing. The first record's verdict does not change",
        says: a.verdict === "passes" ? "it also beat stocks of the same swing size" : "beat SPY and the other stocks, but not stocks of the same swing size: mostly a bigger-swings result",
        sessions: a.sessions, sessionsWithAValue: a.used, listRowsKept: a.kept, listRowsDropped: a.dropped, shareOfTheListInEachFifth: a.shares.map((x) => r6(x, 4)),
      };
    },
  }];
}
