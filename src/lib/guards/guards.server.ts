// The database side of the guards (pipeline4): rows a guard turned away go to ingest_quarantine (migration 0285, the
// door's table) with "guard <name>: <why>" as the reason, so Data status counts them by source and by guard. A
// quarantine write never fails the collector.
import { quarantine } from "../ingest/door.server.ts";
import { runGuards, type Guard, type GuardContext } from "./run.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

/** Runs the guards, keeps the turned-away rows, and returns the rows to write. */
export async function guarded<Row>(sql: Sql, dataset: string, source: string, guards: ReadonlyArray<Guard<Row>>, rows: readonly Row[], ctx: GuardContext): Promise<Row[]> {
  const sorted = runGuards(guards, rows, ctx);
  await quarantine(sql, dataset, source, sorted.bad, ctx.now);
  return sorted.good;
}

/** Rows turned away in the last `days` days, by guard (the door's own reasons count as "door"), most first (Data status). */
export async function guardCounts(sql: Sql, days = 7): Promise<Array<{ guard: string; n: number }>> {
  const { countByGuard } = await import("./run.ts");
  const rows = await sql.query<{ reason: string; n: number }>(
    `select reason, sum(n)::int as n from ingest_quarantine where at > now() - make_interval(days => $1::int) group by reason`,
    [days],
  );
  return countByGuard(rows.map((r) => ({ reason: String(r.reason), n: Number(r.n) })));
}
