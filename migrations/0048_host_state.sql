-- Backend plan phase 1 (2026-12-08): one refusal memory per outside host, shared by every lane and instance
-- (src/lib/jobs/host-state.server.ts). Written by the lane runner when a step's requests to a host were refused
-- (403/418/429/451 or a challenge page, as counted by net-meter.ts). For its first week it is read beside the three
-- existing refusal memories (the feed's day pause, the per-prefix host pause, polite-fetch's in-process hold) and only
-- reported: a step still runs on the old rules, and the lane's note says when host_state would have paused it.
--   owner_lane     the one lane that owns the host (jobs/lanes.ts)
--   paused_until   no request to the host before this (a day after a 403/451/challenge, an hour after a 429/418)
--   refusals_day   refusals counted on `day` (UTC)
-- Additive only.
create table if not exists host_state (
  host text primary key,
  owner_lane text,
  paused_until timestamptz,
  last_status integer,
  last_challenge boolean not null default false,
  last_refusal_at timestamptz,
  refusals_day integer not null default 0,
  day date,
  updated_at timestamptz not null default now()
);
revoke all on host_state from public;
