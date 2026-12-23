-- ownerdec1 (owner 2026-12-23, "Yes on 1 and 2": switch the collector lanes on): one reader per shared host across
-- the lanes (src/lib/jobs/host-lease.server.ts). While a lane (or, with the lanes on, the grading collector or the
-- tail) runs, every request it sends to a host in jobs/lanes.ts SHARED_HOSTS first takes that host's lease here, so at
-- most one such request is in flight to the host across all lanes, and the next starts no sooner than the host's
-- published gap (polite-fetch.ts HOST_MIN_GAP_MS). Waiters queue in arrival order (host_lease_wait), so a busy lane
-- cannot keep a host from the others. Additive only: two new tables.
--   host_lease       one row per shared host: the holder, until when (a request still in flight at that time is
--                    aborted by its sender first), when the last request started, and running counts since `since`
--                    (requests, time spent waiting, the longest wait, turns not got in time, leases taken over after
--                    they ran out unreleased: that last should stay 0).
--   host_lease_wait  one row per (host, waiting holder), refreshed on every try; a row not refreshed for 5 s is ignored.
create table if not exists host_lease (
  host text primary key,
  holder text,
  until timestamptz not null default 'epoch',
  last_start timestamptz not null default 'epoch',
  released boolean not null default true,
  requests bigint not null default 0,
  waited_ms bigint not null default 0,
  max_wait_ms integer not null default 0,
  timeouts integer not null default 0,
  takeovers integer not null default 0,
  since timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
revoke all on host_lease from public;

create table if not exists host_lease_wait (
  host text not null,
  holder text not null,
  since timestamptz not null default now(),
  seen timestamptz not null default now(),
  primary key (host, holder)
);
revoke all on host_lease_wait from public;
