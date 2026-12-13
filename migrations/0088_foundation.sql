-- The data foundation, stage B (datafound, 2026-12-13; research/datafound-plan.md stage B and
-- research/datafound-feature-table.md). Additive only: nothing existing is changed or rewritten.
--
-- securities          one row per US-listed security the site has seen, under an id of the site's own that never
--                     changes when the ticker does (src/lib/security-master/). Built once a day from the listing master
--                     (kv "feed:listed-directory"), the SEC's ticker list (kv "sec-tickers") and Marketstack's queue.
--   security_id       "US-<first ticker seen>", with "-2", "-3" when a later security takes a ticker that was used before
--   kind              the listing master's kind code: s stock, a ADR, f fund, p preferred, w warrant, u unit, r right, n note
--   active            false once its ticker has left the listing master
--   first_seen, last_seen   the first and last day the master listed it
-- security_ids        dated identifiers: one row per (scheme, value) for the span it named the security. valid_to null
--                     while it still does. Schemes: ticker (the exchange's spelling, BRK.B), yahoo (BRK-B), sec (BRK-B),
--                     alpaca (BRK.B, only where Alpaca can take it), marketstack (from Marketstack's queue), cik. A ticker
--                     change closes the old ticker row and opens the new one under the same security_id.
-- snapshots           point-in-time copies of stores that are otherwise overwritten (src/lib/snapshots.server.ts): a new
--                     row only when the content changed, so each row is what the site knew from known_at on.
-- asset_features_daily  the shared per-asset feature table, version f1 (src/lib/features/; columns as published in
--                     research/datafound-feature-table.md). Written once a session when switched on (/api/jobs?mode=
--                     features-on); the switch is an owner decision because of its size (about 50,000 rows a session).
create table if not exists securities (
  security_id text primary key,
  kind text not null default '',
  name text not null default '',
  exchange text not null default '',
  cik text,
  figi text,
  active boolean not null default true,
  first_seen date not null,
  last_seen date not null,
  updated_at timestamptz not null default now()
);
create table if not exists security_ids (
  security_id text not null,
  scheme text not null,
  value text not null,
  valid_from date not null,
  valid_to date,
  source text not null default '',
  primary key (scheme, value, valid_from)
);
create index if not exists security_ids_security on security_ids (security_id);
create index if not exists security_ids_open on security_ids (scheme, value) where valid_to is null;
create table if not exists snapshots (
  dataset text not null,
  key text not null,
  known_at timestamptz not null default now(),
  body_hash text not null,
  bytes integer not null,
  body jsonb not null,
  primary key (dataset, key, known_at)
);
create index if not exists snapshots_latest on snapshots (dataset, key, known_at desc);
create table if not exists asset_features_daily (
  security_id text not null,
  symbol text not null,
  day date not null,
  feature text not null,
  value double precision,
  basis text not null default 'split',
  input_store text not null,
  n integer not null default 0,
  known_at timestamptz not null,
  version text not null,
  written_at timestamptz not null default now(),
  primary key (security_id, day, feature, version)
);
create index if not exists asset_features_daily_day on asset_features_daily (day, feature);
revoke all on securities from public;
revoke all on security_ids from public;
revoke all on snapshots from public;
revoke all on asset_features_daily from public;
