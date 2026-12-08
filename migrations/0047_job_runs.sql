-- Backend plan phase 1 (2026-12-08): the collector's lanes and jobs (src/lib/jobs/*). One row per job and window slot:
-- a lane's own run ("lane:<name>"), each collector step the lane ran ("<step>"), and the shadow week's grading
-- comparison ("shadow:grading"). Claimed in one statement (insert ... on conflict do update ... where the lease is free
-- returning), the same pattern as run-lock.ts, so two callers can never run the same job in the same slot.
--   slot         the start of the half-hour window the run belongs to
--   status       claimed | ok | degraded | failed | skipped
--   lease_until  a claimed row whose lease has passed was stopped by the host and may be claimed again
--   attempt      thrown runs in a row ending with this one (0 after a run that did not throw); the backoff reads it
--   hosts        the outside hosts this run was seen to reach, with request and refusal counts (net-meter.ts)
--   cursor       where a walk resumes next window (for jobs that keep one)
--   detail       a job's own structured result (the shadow comparison's step-by-step replay)
-- Additive only; nothing else reads or writes it.
create table if not exists job_runs (
  job text not null,
  slot timestamptz not null,
  lane text not null,
  status text not null default 'claimed',
  claimed_by text,
  lease_until timestamptz,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ms integer,
  rows integer,
  note text,
  attempt integer not null default 0,
  hosts jsonb,
  cursor jsonb,
  detail jsonb,
  primary key (job, slot)
);
create index if not exists job_runs_slot_idx on job_runs (slot desc);
create index if not exists job_runs_lane_slot_idx on job_runs (lane, slot desc);
revoke all on job_runs from public;
