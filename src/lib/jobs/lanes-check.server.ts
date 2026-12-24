// The lanes check (audit16): the stored lane windows of the last day replayed through today's verdict rule
// (lane-verdict.ts), for the integrator's re-enable check. Read-only: two selects on job_runs (its slot index), no write,
// no outside request. Reached through the secret-guarded /api/collect?only=lanes-check.
import type { Sql } from "../db.ts";
import { reEnableAnswer, replayLaneRows, type StoredLaneRow } from "./lane-verdict.ts";

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS"Z"'`;

export async function lanesCheck(sql: Sql, opts: { windows?: number; since?: string | null; takeovers?: number | null } = {}): Promise<Record<string, unknown>> {
  const windows = Math.min(48, Math.max(1, Math.floor(opts.windows ?? 4)));
  const slots = await sql.query<{ slot: string }>(
    `select distinct to_char(slot at time zone 'UTC', ${ISO}) as slot from job_runs where job like 'lane:%' and slot > now() - interval '7 days' order by 1 desc limit $1`,
    [windows],
  );
  if (!slots.length) return { windows: 0, checks: [], reEnable: reEnableAnswer([]) };
  const rows = await sql.query<StoredLaneRow>(
    `select job, lane, to_char(slot at time zone 'UTC', ${ISO}) as slot, status, ms, note, attempt, (status = 'claimed' and lease_until <= now()) as killed, to_char(started_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "startedAt" from job_runs
     where slot = any($1::timestamptz[]) and lane is not null order by slot desc, lane, job`,
    [slots.map((s) => s.slot)],
  );
  const checks = replayLaneRows(rows);
  // audit17: the shared hosts' lease counts (cumulative since each row's `since`): a takeover is a lease that ran out
  // under its holder, the integrator's switch-off signal. Windows from 2026-12-24 name their own takeovers in their note.
  const leases = await sql
    .query<{ host: string; holder: string | null; takeovers: number; timeouts: number; since: string; lastStart: string | null }>(
      `select host, holder, takeovers::int as takeovers, timeouts::int as timeouts, to_char(since at time zone 'UTC', ${ISO}) as since, to_char(last_start at time zone 'UTC', ${ISO}) as "lastStart"
       from host_lease where takeovers > 0 or timeouts > 0 order by takeovers desc, timeouts desc limit 20`,
    )
    .catch(() => null);
  const takeovers = leases == null ? null : leases.reduce((a, r) => a + Number(r.takeovers || 0), 0);
  const baseline = opts.takeovers != null && Number.isFinite(opts.takeovers) && opts.takeovers >= 0 ? Math.floor(opts.takeovers) : null;
  const guardSince = opts.since && Number.isFinite(Date.parse(opts.since)) ? opts.since : null;
  return {
    windows: slots.length,
    reEnable: reEnableAnswer(checks, { guardSince, leases: takeovers == null ? null : { takeovers, baseline } }),
    leases: leases == null ? null : { takeovers, timeouts: leases.reduce((a, r) => a + Number(r.timeouts || 0), 0), baseline, guardSince, hosts: leases },
    checks: checks.map((c) => ({ ...c, stored: { ...c.stored, note: c.stored.note.slice(0, 400) } })),
  };
}
