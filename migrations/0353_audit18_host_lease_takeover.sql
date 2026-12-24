-- audit18 (audit17's next round, 0b): one row per lease takeover, so a takeover names both holders. host_lease keeps
-- only the latest holder and a running count: at 05:09Z on 2026-12-24 a Yahoo lease ran out unreleased and was taken
-- over once, and whose lease it was could not be read from the database. Written by the taker in the same moment it
-- takes the lease (src/lib/jobs/host-lease.server.ts tryLeaseFrom), and also when it takes a STALE lease (stale = true);
-- read by the lanes check (`leases.log`).
-- Additive only: one new table, nothing else changes. Takeovers should stay rare (the lane guard and the 8 s margin),
-- so the table stays small; nothing deletes from it.
create table if not exists host_lease_takeover (
  id bigserial primary key,
  at timestamptz not null default now(),
  host text not null,
  taker text not null,
  taken_from text,
  -- the taken lease as it stood: when it was to end and when its request started
  lease_until timestamptz,
  lease_started timestamptz,
  -- the lease had run out over 30 s before (STALE_LEASE_S): a stopped run's, with no request under it; not counted in
  -- host_lease.takeovers (the 07:30Z window's six "takeovers" were the 05:00Z bets lane's leases, 2.5 hours old)
  stale boolean not null default false
);
create index if not exists host_lease_takeover_at on host_lease_takeover (at desc);
revoke all on host_lease_takeover from public;
