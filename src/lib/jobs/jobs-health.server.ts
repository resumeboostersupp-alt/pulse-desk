// Reads the rows behind the health page's "jobs" block (jobs-health.ts judges them). Seven queries on job_runs (its
// lane/slot index) and host_state, none over more than seven days. Never throws: null when the tables are missing.
import type { Sql } from "../db.ts";
import { judgeJobs, SINCE_ON_TAKEOVERS_SQL, type HostLockRow, type JobsBlock, type LaneLastRow, type LaneWeekRow, type PausedRow, type RefusingRow, type ShadowRow, type StepTimeRow, type UndeclaredRow } from "./jobs-health.ts";
import { LIST_KEY, waitFor, type Wait } from "../ingest/stored-pauses.ts";
import { readJobsMode } from "./run-lane.server.ts";

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS"Z"'`;

/** audit17: each lane's windows since `$1` (the lanes' switch-on time): runs, failures, killed runs, runs that skipped a step. */
export const SINCE_ON_WEEK_SQL = `select lane, count(*)::int as runs, percentile_cont(0.5) within group (order by ms) as p50, percentile_cont(0.9) within group (order by ms) as p90,
     count(*) filter (where status = 'failed')::int as failed, count(*) filter (where status = 'claimed' and lease_until <= now())::int as killed,
     count(*) filter (where note like '%skipped:%')::int as "withSkips"
   from job_runs where job like 'lane:%' and slot >= $1::timestamptz - interval '30 minutes' and started_at >= $1::timestamptz group by lane`;
/** audit17: hosts a step reached that jobs/lanes.ts does not list for it, from step rows started since `$1` only. */
export const SINCE_ON_UNDECLARED_SQL = `select j.job, h.key as host, sum(coalesce((h.value->>'requests')::int, 0))::int as requests
   from job_runs j, jsonb_each(j.hosts) h
   where j.hosts is not null and j.slot >= $1::timestamptz - interval '30 minutes' and j.started_at >= $1::timestamptz and h.value ? 'undeclared'
   group by j.job, h.key order by requests desc limit 40`;

export async function jobsBlock(sql: Sql, now = Date.now()): Promise<JobsBlock | null> {
  try {
    const mode = await readJobsMode(sql);
    const last = await sql.query<LaneLastRow>(
      `select distinct on (lane) lane, status, to_char(slot at time zone 'UTC', ${ISO}) as slot, ms, note,
         (status = 'claimed' and lease_until > now()) as running, (status = 'claimed' and lease_until <= now()) as killed,
         extract(epoch from (now() - started_at)) / 60 as "ageMin"
       from job_runs where job like 'lane:%' order by lane, slot desc`,
    );
    const week = await sql.query<LaneWeekRow>(
      `select lane, count(*)::int as runs, percentile_cont(0.5) within group (order by ms) as p50, percentile_cont(0.9) within group (order by ms) as p90,
         count(*) filter (where status = 'failed')::int as failed, count(*) filter (where status = 'claimed' and lease_until <= now())::int as killed,
         count(*) filter (where note like '%skipped:%')::int as "withSkips"
       from job_runs where job like 'lane:%' and slot > now() - interval '7 days' group by lane`,
    );
    const grading = await sql.query<StepTimeRow>(
      `select job, count(*)::int as runs, count(*) filter (where note ~ 'out of time')::int as starved,
         percentile_cont(0.9) within group (order by ms) as p90, max(ms) as max
       from job_runs where job ~ '^(grade|settle) ' and slot > now() - interval '7 days' group by job`,
    );
    const [shadow] = await sql.query<ShadowRow>(
      `select count(*)::int as windows, count(*) filter (where status = 'degraded')::int as "wouldSkip", to_char(min(slot) at time zone 'UTC', ${ISO}) as "firstSlot",
         (select substring(r.note from 'host lock: .*$') from job_runs r where r.job = 'shadow:grading' and r.note like '%host lock:%' order by r.slot desc limit 1) as "lastLock"
       from job_runs where job = 'shadow:grading' and slot > now() - interval '14 days'`,
    );
    const undeclared = await sql.query<UndeclaredRow>(
      `select j.job, h.key as host, sum(coalesce((h.value->>'requests')::int, 0))::int as requests
       from job_runs j, jsonb_each(j.hosts) h
       where j.hosts is not null and j.slot > now() - interval '7 days' and h.value ? 'undeclared'
       group by j.job, h.key order by requests desc limit 40`,
    );
    const paused = await sql.query<PausedRow>(`select host, paused_until::text as until, last_status as "lastStatus" from host_state where paused_until > now() order by paused_until desc limit 40`);
    // weak47: the public data hosts that are refusing in a row, with the next ask (none when the list cannot be read).
    const [list] = await sql.query<{ waits: Record<string, Wait | null> | null }>(`select value->'waits' as waits from kv where key = $1`, [LIST_KEY]).catch(() => []);
    const refusing: RefusingRow[] = Object.entries(list?.waits ?? {}).flatMap(([host, w]) => (w && Number.isFinite(w.at) ? [{ host, n: w.n, since: new Date(w.at).toISOString(), next: new Date(w.at + waitFor(w.n)).toISOString() }] : []));
    // ownerdec1: the shared hosts' lease rows (null when migration 0352 is not applied yet).
    const locks = await sql
      .query<HostLockRow>(
        `select host, holder, (not released and until > now()) as held, requests::int as requests, waited_ms::float8 as "waitedMs", max_wait_ms as "maxWaitMs", timeouts, takeovers,
           to_char(since at time zone 'UTC', ${ISO}) as since, to_char(last_start at time zone 'UTC', ${ISO}) as "lastStart"
         from host_lease order by requests desc limit 60`,
      )
      .catch(() => null);
    // audit17: the same week and undeclared reads over the windows since the lanes were last switched on (mode.at).
    const onAt = mode.lanes && mode.at && Number.isFinite(Date.parse(mode.at)) ? new Date(mode.at).toISOString() : null;
    const sinceOn = onAt
      ? {
          at: onAt,
          week: await sql.query<LaneWeekRow>(SINCE_ON_WEEK_SQL, [onAt]),
          undeclared: await sql.query<UndeclaredRow>(SINCE_ON_UNDECLARED_SQL, [onAt]),
          // null when migration 0353 is not applied: health then counts host_lease.takeovers as before.
          takeovers: await sql
            .query<{ real: number; stale: number }>(SINCE_ON_TAKEOVERS_SQL, [onAt])
            .then(([r]) => (r ? { real: Number(r.real) || 0, stale: Number(r.stale) || 0 } : null))
            .catch(() => null),
        }
      : null;
    return judgeJobs({ mode, last, week, grading, shadow: shadow ?? { windows: 0, wouldSkip: 0, firstSlot: null }, undeclared, paused, refusing, locks, sinceOn }, now);
  } catch {
    return null;
  }
}
