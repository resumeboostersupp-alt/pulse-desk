-- infra-b 2026-12-14: who made each outside request (src/lib/net-meter.ts callerOf). One row per UTC hour, outside
-- host and caller (the route the server instance was answering: "tick", "jobs:universe=run", "page fn <id>", ...):
-- requests that left the site and how many were refused. Written with api_tally by flushNetMeter, added to, never
-- edited otherwise. Additive only.
create table if not exists api_tally_callers (
  hour timestamptz not null,
  host text not null,
  caller text not null,
  requests integer not null default 0,
  refusals integer not null default 0,
  primary key (hour, host, caller)
);
revoke all on api_tally_callers from public;
