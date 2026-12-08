-- models4 / backend plan phase 4 (2026-12-08): the point-in-time store (src/lib/store/*, research/models4-design.md §2).
-- Every number is kept with when it was true (period), when anyone could have known it (known_at) and when we read it
-- (fetched_at). A revision is a NEW row, never an overwrite, so a backtest can replay any past moment.
--
--   series          one row per stored series: source, unit, frequency, plain description, publication lag, reader
--   observations    vintages. revision 0 = the value at publication; each later revision is a new row with its own
--                   known_at and the value it replaced (prev_value). known_basis says how known_at was set:
--                     release   the source's own release time
--                     alfred    FRED/ALFRED real-time period start (realtime_end kept beside it)
--                     fetched   the time we read it (never earlier than that)
--                     lag-rule  history from a backfill: period end plus the series' stated publication lag
--                   linked holds the prices of linked assets or markets at publication when the writer has them.
--                   A reading that does not change the value writes nothing (growth = real changes only).
--   facts           per stock, coin or question facts with as_of and known_at (latest view: distinct on)
--   features_daily  long-format features (src/lib/store/features.ts), known_at = the newest known_at of their inputs
-- Additive only; nothing existing reads or writes these tables. Never deleted (data is kept): an entity that stops
-- trading keeps its rows, so delisted names stay in every replay.
create table if not exists series (
  series_id text primary key,
  source text not null,
  unit text not null default '',
  frequency text not null default '',
  description text not null default '',
  publication_lag text not null default '',
  reader_id text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists observations (
  series_id text not null,
  period_start date not null,
  period_end date not null,
  revision integer not null default 0,
  value double precision,
  prev_value double precision,
  known_at timestamptz not null,
  known_basis text not null default 'fetched',
  fetched_at timestamptz not null default now(),
  realtime_end timestamptz,
  linked jsonb,
  reader_id text not null default '',
  primary key (series_id, period_start, revision)
);
create index if not exists observations_known on observations (series_id, known_at);

create table if not exists facts (
  entity text not null,
  fact text not null,
  value jsonb,
  as_of date not null,
  known_at timestamptz not null,
  fetched_at timestamptz not null default now(),
  primary key (entity, fact, as_of, known_at)
);

create table if not exists features_daily (
  entity text not null,
  day date not null,
  feature text not null,
  value double precision,
  known_at timestamptz not null,
  job_version text not null,
  written_at timestamptz not null default now(),
  primary key (entity, day, feature, job_version)
);
create index if not exists features_daily_feature on features_daily (feature, day);

revoke all on series from public;
revoke all on observations from public;
revoke all on facts from public;
revoke all on features_daily from public;
