// The database side of health_callers (migration 0286, health-callers.ts): each server instance counts in memory and
// adds its counts at most every ten minutes, inside the database's write window, in one statement, so counting never
// costs a write per call.
import { answerKind, callerKind, hourOf } from "./health-callers.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const FLUSH_EVERY_MS = 10 * 60_000;
export const inWriteWindow = (ms: number): boolean => new Date(ms).getUTCMinutes() % 30 < 10;
const counts = new Map<string, number>();
let lastFlush = 0;

/** Counts one call; adds the instance's counts to the table when ten minutes have passed. Never throws. */
export async function countHealthCall(request: Request, sql: () => Promise<Sql>, now: number = Date.now()): Promise<void> {
  try {
    const key = `${hourOf(now)}|${answerKind(new URL(request.url))}|${callerKind(request.headers)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (lastFlush === 0) lastFlush = now;
    // Written only inside the database's write window (the first ten minutes of each half hour), like the collector.
    if (now - lastFlush < FLUSH_EVERY_MS || !inWriteWindow(now)) return;
    await flushHealthCalls(await sql(), now);
  } catch {
    // Counting never fails the health check.
  }
}

export async function flushHealthCalls(sql: Sql, now: number = Date.now()): Promise<number> {
  const rows = [...counts.entries()].map(([k, n]) => {
    const [hour, kind, caller] = k.split("|");
    return { hour, kind, caller, n };
  });
  counts.clear();
  lastFlush = now;
  if (!rows.length) return 0;
  await sql.query(
    `insert into health_callers (hour, kind, caller, n) select r.hour::timestamptz, r.kind, r.caller, r.n from jsonb_to_recordset($1::jsonb) as r(hour text, kind text, caller text, n int)
     on conflict (hour, kind, caller) do update set n = health_callers.n + excluded.n`,
    [JSON.stringify(rows)],
  );
  return rows.length;
}

/** The last day's calls by caller and answer kind, most first (Data status). */
export async function healthCallers(sql: Sql): Promise<Array<{ caller: string; kind: string; n: number }>> {
  const rows = await sql.query<{ caller: string; kind: string; n: number }>(`select caller, kind, sum(n)::int as n from health_callers where hour > now() - interval '24 hours' group by caller, kind order by sum(n) desc limit 30`);
  return rows.map((r) => ({ caller: r.caller, kind: r.kind, n: Number(r.n) }));
}
