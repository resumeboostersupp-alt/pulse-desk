// Reads the rows behind the health page's "jobs" block (jobs-health.ts judges them). Seven queries on job_runs (its
// lane/slot index) and host_state, none over more than seven days. Never throws: null when the tables are missing.
import type { Sql } from "../db.ts";
import { judgeJobs, type HostLockRow, type JobsBlock, type LaneLastRow, type LaneWeekRow, type PausedRow, type ShadowRow, type StepTimeRow, type UndeclaredRow } from "./jobs-health.ts";
import { readJobsMode } from "./run-lane.server.ts";

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS"Z"'`;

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
      `select count(*)::int as windows, count(*) filter (where status = 'degraded')::int as "wouldSkip", to_char(min(slot) at time zone 'UTC', ${ISO}) as "firstSlot"
       from job_runs where job = 'shadow:grading' and slot > now() - interval '14 days'`,
    );
    const undeclared = await sql.query<UndeclaredRow>(
      `select j.job, h.key as host, sum(coalesce((h.value->>'requests')::int, 0))::int as requests
       from job_runs j, jsonb_each(j.hosts) h
       where j.hosts is not null and j.slot > now() - interval '7 days' and h.value ? 'undeclared'
       group by j.job, h.key order by requests desc limit 40`,
    );
    const paused = await sql.query<PausedRow>(`select host, paused_until::text as until, last_status as "lastStatus" from host_state where paused_until > now() order by paused_until desc limit 40`);
    // ownerdec1: the shared hosts' lease rows (null when migration 0352 is not applied yet).
    const locks = await sql
      .query<HostLockRow>(
        `select host, holder, (not released and until > now()) as held, requests::int as requests, waited_ms::float8 as "waitedMs", max_wait_ms as "maxWaitMs", timeouts, takeovers,
           to_char(since at time zone 'UTC', ${ISO}) as since, to_char(last_start at time zone 'UTC', ${ISO}) as "lastStart"
         from host_lease order by requests desc limit 60`,
      )
      .catch(() => null);
    return judgeJobs({ mode, last, week, grading, shadow: shadow ?? { windows: 0, wouldSkip: 0, firstSlot: null }, undeclared, paused, locks }, now);
  } catch {
    return null;
  }
}
