-- The forward record of what outside sources said about a bet at the moment the exchange quoted it.
-- One row per bet, source and day; never edited. Registered as 2026-12-02-outside-forward.
create table if not exists outside_marks (
  venue text not null,
  id text not null,
  source text not null,
  day date not null,
  at timestamptz not null default now(),
  event_id text not null,
  event text not null,
  outcome text not null,
  url text not null default '',
  chance double precision not null,
  bid double precision,
  ask double precision,
  closes_at timestamptz,
  primary key (venue, id, source, day)
);
create index if not exists outside_marks_closes on outside_marks (closes_at);

-- Which questions have been asked about today, so a run moves on to the next ones.
create table if not exists outside_seen (
  venue text not null,
  event_id text not null,
  day date not null,
  primary key (venue, event_id, day)
);
