-- algo1 (the learning engine, round 1 of 75, 2026-12-26; register 2026-12-26-algo1-learning-engine-read). Additive
-- only: three new tables, nothing else changes. The engine reads the store and writes here only; it changes no chance,
-- pick, page, verdict or register entry, and it commits nothing (src/lib/algo1/).
--   algo_nightly    one row per UTC night the engine ran (mode=algo1-run; no workflow calls it yet; only when kv algo-engine is
--                   on): the gap table, calibration curves, top-10 weakness cells, drift flags and the night's tries.
--                   tries_p keeps every try's p so the next night's Benjamini-Hochberg runs over everything ever tried.
--   algo_proposals  one row per candidate rule the search found worth a look (held-out gain over ours, t >= 2):
--                   its rule, history evidence and a pre-written expected answer. status starts 'proposed' and the
--                   engine never changes it; a builder round that registers a proposal writes registered_as by hand
--                   in its own patch. A proposal changes nothing until its registered forward test passes.
--   algo_track      the engine's record of its own proposals (owner 12-26 night, self-awareness (a)): one row per
--                   proposal per night, its FROZEN parameters scored on rows due after the night it was first made
--                   (rows, due days, gain over ours with its 95% interval, status 'too few since' | 'holding' |
--                   'fading'). verdict and judged_on stay null until a builder round copies a registered entry's
--                   verdict at its judge date; the engine never writes them.
create table if not exists algo_nightly (
  night date primary key,
  version text not null,
  written_at timestamptz not null default now(),
  tries integer not null default 0,
  tries_p double precision[] not null default '{}',
  summary jsonb not null
);
create table if not exists algo_proposals (
  key text primary key,
  family text not null,
  grp text not null,
  dim text not null,
  cell text not null,
  rule text not null,
  params jsonb not null,
  evidence jsonb not null,
  expected text not null,
  covered_by text,
  status text not null default 'proposed' check (status in ('proposed', 'registered', 'dropped')),
  registered_as text,
  first_night date not null,
  last_night date not null,
  nights integer not null default 1,
  written_at timestamptz not null default now()
);
create table if not exists algo_track (
  key text not null,
  night date not null,
  first_night date not null,
  rows integer not null,
  days integer not null,
  gain double precision,
  t double precision,
  ci_lo double precision,
  ci_hi double precision,
  status text not null,
  registered_as text,
  verdict text,
  judged_on date,
  written_at timestamptz not null default now(),
  primary key (key, night)
);
create index if not exists algo_proposals_status on algo_proposals (status, last_night desc);
revoke all on algo_nightly from public;
revoke all on algo_proposals from public;
revoke all on algo_track from public;
