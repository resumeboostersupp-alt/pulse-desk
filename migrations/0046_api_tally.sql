-- API audit 2026-12-08: the request tally behind /api/health?detail=1 (src/lib/net-meter.ts). One row per UTC hour and
-- outside host: requests that left the site, how many were refused (403/418/429/451 or a challenge page) or failed
-- (no answer or a 5xx), and how many cached reads were answered without a request (hits) or not (misses). Written
-- only by the collector's own calls and the health detail, added to, never edited otherwise. Additive only.
create table if not exists api_tally (
  hour timestamptz not null,
  host text not null,
  requests integer not null default 0,
  refusals integer not null default 0,
  failures integer not null default 0,
  cache_hits integer not null default 0,
  cache_misses integer not null default 0,
  primary key (hour, host)
);
revoke all on api_tally from public;
