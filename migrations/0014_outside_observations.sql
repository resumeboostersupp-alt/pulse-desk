-- A track record for every outside source, kept apart from the forward record (outside_marks, registered as
-- 2026-12-02-outside-forward), which it never touches. Every figure a reader states that can later be checked
-- against how the bet settled is written here beside the exchange's live quote of that moment:
--   kind 'chance': the source's chance (0 to 1) that this outcome comes true, either set by the reader itself
--                  (how 'stated'), carried in a machine-readable list (how 'implied'), or read from the figures the
--                  reader shows (how 'text');
--   kind 'pick':   a single figure or leader that lands in this outcome (for example a corrected forecast high of
--                  61 degrees F that falls in the "60-61" range), with the figure and its unit.
-- One row per bet, source and day; rows are never edited. This is descriptive measurement, not a registered test.
create table if not exists outside_observations (
  venue text not null,
  id text not null,
  source text not null,
  day date not null default current_date,
  at timestamptz not null default now(),
  event_id text not null,
  event text not null,
  outcome text not null,
  source_name text not null default '',
  kind text not null,
  how text not null,
  chance double precision,
  figure double precision,
  unit text,
  bid double precision,
  ask double precision,
  mid double precision,
  price double precision,
  closes_at timestamptz,
  method text not null default '',
  source_as_of text not null default '',
  primary key (venue, id, source, day)
);
create index if not exists outside_observations_at on outside_observations (at);
create index if not exists outside_observations_source on outside_observations (source, at);
