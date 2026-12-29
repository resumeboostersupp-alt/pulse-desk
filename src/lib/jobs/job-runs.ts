// The lanes' run records and refusal memory (backend plan phase 1; tables job_runs, migration 0047, and host_state,
// migration 0048). Every function takes the database handle, so job-runs.test.ts runs them against PGlite.
//
//   claimJob      takes a job's slot in ONE statement (the run-lock.ts pattern): a new slot, or a claim whose lease
//                 passed (the host stopped that run). A finished slot is never run twice.
//   finishJob     writes the outcome, only for the holder of the claim.
//   recentFailures how many thrown runs in a row a step had before this slot, and the slot of the last one (backoff).
//   readCursor    where a walk stopped, for jobs that keep a cursor (none of today's steps: they keep their own).
//   noteRefusals  host_state: one row per host, paused a day after a 403/451/challenge and an hour after a 429/418.
//   pausedHosts   the hosts host_state holds paused now (read beside the old refusal memories for its first week).
import type { Sql } from "../db.ts";
import { shortWait } from "../ingest/stored-pauses.ts";
import { backoffWindows } from "./lanes.ts";

export type JobStatus = "claimed" | "ok" | "degraded" | "failed" | "skipped";
/** Requests a run was seen to send to a host; `undeclared` when jobs/lanes.ts does not list the host for that step. */
export type HostUse = { requests: number; refusals: number; undeclared?: true };

/** A lane's own lease: its 270 s, the host's 30 s margin and a minute more. A claim older than this was stopped. */
export const LANE_LEASE_MS = 360_000;

export async function claimJob(sql: Sql, c: { job: string; slot: string; lane: string; holder: string; leaseMs: number }): Promise<boolean> {
  const rows = await sql.query<{ job: string }>(
    `insert into job_runs (job, slot, lane, status, claimed_by, lease_until, started_at)
     values ($1, $2::timestamptz, $3, 'claimed', $4, now() + make_interval(secs => $5::double precision), now())
     on conflict (job, slot) do update set status = 'claimed', claimed_by = excluded.claimed_by, lease_until = excluded.lease_until,
       started_at = excluded.started_at, finished_at = null, ms = null, note = null
     where job_runs.status = 'claimed' and job_runs.lease_until < now()
     returning job`,
    [c.job, c.slot, c.lane, c.holder, Math.max(1, Math.round(c.leaseMs / 1000))],
  );
  return rows.length > 0;
}

export async function finishJob(
  sql: Sql,
  f: { job: string; slot: string; holder: string; status: JobStatus; ms: number; note: string; attempt?: number; rows?: number | null; hosts?: Record<string, HostUse> | null; cursor?: unknown; detail?: unknown },
): Promise<void> {
  await sql.query(
    `update job_runs set status = $4, ms = $5, note = $6, attempt = $7, rows = $8, hosts = $9::jsonb,
       cursor = coalesce($10::jsonb, cursor), detail = $11::jsonb, finished_at = now(), lease_until = null
     where job = $1 and slot = $2::timestamptz and claimed_by = $3`,
    [f.job, f.slot, f.holder, f.status, Math.max(0, Math.round(f.ms)), f.note.slice(0, 2000), f.attempt ?? 0, f.rows ?? null, f.hosts && Object.keys(f.hosts).length ? JSON.stringify(f.hosts) : null, f.cursor === undefined ? null : JSON.stringify(f.cursor), f.detail === undefined ? null : JSON.stringify(f.detail)],
  );
}

/** A skipped job's row, written whole (no claim needed: nothing ran). Does nothing when the slot already has a row. */
export async function skipJob(sql: Sql, s: { job: string; slot: string; lane: string; note: string; attempt?: number }): Promise<void> {
  await sql.query(
    `insert into job_runs (job, slot, lane, status, note, attempt, ms, finished_at) values ($1, $2::timestamptz, $3, 'skipped', $4, $5, 0, now())
     on conflict (job, slot) do nothing`,
    [s.job, s.slot, s.lane, s.note.slice(0, 2000), s.attempt ?? 0],
  );
}

/** For each job, its last run before `slot` that was not skipped: its attempt count and slot. */
export async function recentFailures(sql: Sql, jobs: readonly string[], slot: string): Promise<Map<string, { attempt: number; slot: string }>> {
  if (!jobs.length) return new Map();
  const rows = await sql.query<{ job: string; attempt: number; slot: string }>(
    `select distinct on (job) job, attempt, to_char(slot at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as slot from job_runs
     where job = any($1::text[]) and slot < $2::timestamptz and status <> 'skipped' and status <> 'claimed'
     order by job, slot desc`,
    [jobs, slot],
  );
  return new Map(rows.map((r) => [r.job, { attempt: Number(r.attempt) || 0, slot: r.slot }]));
}

/**
 * Whether a step sits this window out after thrown runs: retried the next window after one, then waits 1 and 3 windows
 * after two and three in a row (backoffWindows). Grading steps never wait (the runner does not ask for them).
 */
export function inBackoff(last: { attempt: number; slot: string } | undefined, slot: string): boolean {
  if (!last || last.attempt <= 0) return false;
  const gap = Math.round((Date.parse(slot) - Date.parse(last.slot)) / 1_800_000) - 1;
  return gap < backoffWindows(last.attempt);
}

export async function readCursor(sql: Sql, job: string): Promise<unknown> {
  const [row] = await sql.query<{ cursor: unknown }>(`select cursor from job_runs where job = $1 and cursor is not null order by slot desc limit 1`, [job]);
  return row ? (typeof row.cursor === "string" ? JSON.parse(row.cursor) : row.cursor) : null;
}

/** How long host_state pauses a host after a refusal: a day for a ban or a challenge, an hour for a rate limit. */
export const pauseMsFor = (status: number | null, challenge: boolean): number => (challenge || status === 403 || status === 451 || status == null ? 86_400_000 : 3_600_000);

export async function noteRefusals(sql: Sql, refusals: ReadonlyArray<{ host: string; owner: string | null; status: number | null; challenge: boolean; count: number; /** weak47: the pause's end the gate already holds (a Retry-After, or the hour). */ until?: number | null }>): Promise<void> {
  for (const r of refusals) {
    if (!r.host || !(r.count > 0)) continue;
    await sql.query(
      `insert into host_state (host, owner_lane, paused_until, last_status, last_challenge, last_refusal_at, refusals_day, day, updated_at)
       values ($1, $2, now() + make_interval(secs => $3::double precision), $4, $5, now(), $6, (now() at time zone 'UTC')::date, now())
       on conflict (host) do update set owner_lane = excluded.owner_lane, last_status = excluded.last_status, last_challenge = excluded.last_challenge,
         last_refusal_at = excluded.last_refusal_at, updated_at = excluded.updated_at,
         paused_until = case when $7::boolean then excluded.paused_until else greatest(coalesce(host_state.paused_until, excluded.paused_until), excluded.paused_until) end,
         refusals_day = case when host_state.day = excluded.day then host_state.refusals_day + excluded.refusals_day else excluded.refusals_day end,
         day = excluded.day`,
      [r.host.toLowerCase(), r.owner, Math.max(0, Math.round((r.until != null ? r.until - Date.now() : pauseMsFor(r.status, r.challenge)) / 1000)), r.status, r.challenge, r.count, r.until != null && r.status === 403 && !r.challenge && shortWait(r.host)],
    );
  }
}

export async function pausedHosts(sql: Sql): Promise<Map<string, string>> {
  const rows = await sql.query<{ host: string; until: string }>(`select host, paused_until::text as until from host_state where paused_until > now()`);
  return new Map(rows.map((r) => [r.host, r.until]));
}
