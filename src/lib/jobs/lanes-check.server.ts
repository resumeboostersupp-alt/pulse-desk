// The lanes check (audit16): the stored lane windows of the last day replayed through today's verdict rule
// (lane-verdict.ts), for the integrator's re-enable check. Read-only: two selects on job_runs (its slot index), no write,
// no outside request. Reached through the secret-guarded /api/collect?only=lanes-check.
import type { Sql } from "../db.ts";
import { reEnableAnswer, replayLaneRows, type StoredLaneRow } from "./lane-verdict.ts";

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS"Z"'`;

export async function lanesCheck(sql: Sql, opts: { windows?: number } = {}): Promise<Record<string, unknown>> {
  const windows = Math.min(48, Math.max(1, Math.floor(opts.windows ?? 4)));
  const slots = await sql.query<{ slot: string }>(
    `select distinct to_char(slot at time zone 'UTC', ${ISO}) as slot from job_runs where job like 'lane:%' and slot > now() - interval '7 days' order by 1 desc limit $1`,
    [windows],
  );
  if (!slots.length) return { windows: 0, checks: [], reEnable: reEnableAnswer([]) };
  const rows = await sql.query<StoredLaneRow>(
    `select job, lane, to_char(slot at time zone 'UTC', ${ISO}) as slot, status, ms, note, attempt from job_runs
     where slot = any($1::timestamptz[]) and lane is not null order by slot desc, lane, job`,
    [slots.map((s) => s.slot)],
  );
  const checks = replayLaneRows(rows);
  return {
    windows: slots.length,
    reEnable: reEnableAnswer(checks),
    checks: checks.map((c) => ({ ...c, stored: { ...c.stored, note: c.stored.note.slice(0, 400) } })),
  };
}
