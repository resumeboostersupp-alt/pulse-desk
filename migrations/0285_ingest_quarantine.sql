-- pipeline2 (2026-12-19, owner: "upgrading the way we handle data from end to end"). Additive only: one new table.
--
-- ingest_quarantine   rows a collector received and did NOT store, because they broke the live store's declared shape
--                     (src/lib/ingest/door.ts: types, units, plausible ranges, required fields). One row per write
--                     call, dataset and reason: how many rows broke it (n) and up to five of them as received
--                     (samples), the source that sent them, the collector's build (collector) and when (at). The live
--                     tables never hold these rows; Data status counts them by source over the last 7 days.
--                     Kept like the rest of the store (owner 2026-11-21 rule: keep data); one row per call and reason,
--                     so a feed that sends nothing but bad rows adds one small row a run, not one a bad row.
create table if not exists ingest_quarantine (
  id bigserial primary key,
  dataset text not null,
  source text not null,
  reason text not null,
  n integer not null,
  samples jsonb not null default '[]'::jsonb,
  collector text,
  at timestamptz not null default now()
);
create index if not exists ingest_quarantine_at on ingest_quarantine (at desc);
revoke all on ingest_quarantine from public;
