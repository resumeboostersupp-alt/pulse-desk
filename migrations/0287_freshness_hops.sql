-- pipeline3 (2026-12-20). Additive only: one new table.
--
-- freshness_hops   the measured lag of the source-to-store hop, one row per collector write: how old the source's
--                  own newest figure was when it was stored (a price's quote time, a session's close, a list read's
--                  start). With the store's age (tab-freshness.ts) and each page's declared cache ceiling
--                  (freshness-chain.ts) it makes Data status's "Freshness, source to page" per tab. About 150 rows a day.
create table if not exists freshness_hops (
  at timestamptz not null default now(),
  source text not null,
  lag_ms bigint not null,
  max_ms bigint not null,
  n integer not null
);
create index if not exists freshness_hops_source_at on freshness_hops (source, at desc);
revoke all on freshness_hops from public;
