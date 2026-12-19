-- enterprise1 (2026-12-19). Additive only: one new table.
--
-- slo_samples   one row per service-level sample (src/lib/slo.ts): `good` events of `total`.
--               sli "load" and "errors": one row each per live check (POST /api/jobs?livecheck=store);
--               sli "fresh": at most one row an hour, written by /api/health from the tabs' freshness.
--               Kept like the rest of the store (no trim): about 30 rows a day.
create table if not exists slo_samples (
  id bigserial primary key,
  at timestamptz not null,
  sli text not null,
  good integer not null check (good >= 0),
  total integer not null check (total > 0 and total >= good),
  source text not null
);
create index if not exists slo_samples_sli_at on slo_samples (sli, at);
