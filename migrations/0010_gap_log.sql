-- Which arithmetic gaps the regular check found open, and for how long. One row per gap: a gap not seen for
-- fifty minutes has closed, and seeing it again starts a new spell on the same row.
create table if not exists gap_log (
  key text primary key,
  kind text not null,
  label text not null,
  url text not null default '',
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  checks int not null default 1,
  spells int not null default 1,
  profit double precision not null,
  outlay double precision not null,
  best_profit double precision not null,
  beats_cash boolean not null default false
);
create index if not exists gap_log_last on gap_log (last_seen);

-- One row per check, so "open in 5 of the last 20 checks" has a denominator.
create table if not exists gap_checks (
  at timestamptz primary key default now(),
  found int not null,
  beat_cash int not null
);
