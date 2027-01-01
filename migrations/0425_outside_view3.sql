-- kpm196 (register 2027-01-01-kpm196-outside-view-v3-forward). Additive only: one new table, nothing existing changes.
--
-- outside_view3_marks: the forward record of version 3 of the outside view, which reads a source's lowest price as "this or less" and
-- its highest as "this or more". One row per outcome version 2 or version 3 leans on, on the day its question is written, never
-- edited. chance_two is version 2's chance at the same moment; low and high are version 3's two ends (null where version 3 counts no
-- source); lean_two and lean_three are the side each leans to against the same bid and ask; why says what made the two differ; sort is
-- the kind of bet, so that kinds other tests hold stay unread. The table holds no result.
create table if not exists outside_view3_marks (
  venue text not null,
  event_id text not null,
  day date not null,
  outcome_id text not null,
  at timestamptz not null default now(),
  label text not null default '',
  sort text not null,
  closes_at timestamptz,
  chance_two double precision,
  low double precision,
  high double precision,
  bid double precision,
  ask double precision,
  quote_at timestamptz,
  fee_rate double precision,
  lean_two text,
  lean_three text,
  why text,
  sources jsonb not null default '[]'::jsonb,
  primary key (venue, event_id, day, outcome_id)
);
create index if not exists outside_view3_marks_outcome on outside_view3_marks (venue, outcome_id);
revoke all on outside_view3_marks from public;
