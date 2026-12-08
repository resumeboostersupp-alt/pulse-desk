-- Feeds round 3 / backend plan phase 3 (2026-12-08): quotas counted in the database, shared by every server instance
-- and lane (src/lib/ingest/quota.server.ts; apiaudit OD1, owner D5 and D7). One row per keyed source, window and period:
--   win      'day' (UTC day) or 'month' (UTC month)
--   period   the day or month it counts, '2026-12-08' or '2026-12'
--   used     requests the site made in that period (taken BEFORE each request, so two instances cannot both spend the
--            last one); cap is the ceiling the site allows itself (80% of a provider's limit where the owner said so)
-- plus, per source, the provider's own report of its use (provider_used of provider_limit, from answer headers such as
-- The Odds API's x-requests-used), so a quota spent elsewhere still stops the readers. Additive only.
create table if not exists api_quota (
  id text not null,
  win text not null,
  period text not null,
  used integer not null default 0,
  cap integer not null,
  updated_at timestamptz not null default now(),
  primary key (id, win, period)
);
create table if not exists api_quota_provider (
  id text primary key,
  provider_used integer,
  provider_limit integer,
  provider_remaining integer,
  reported_at timestamptz not null default now()
);
revoke all on api_quota from public;
revoke all on api_quota_provider from public;
