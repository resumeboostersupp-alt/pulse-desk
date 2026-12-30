-- kpm156 (register 2026-12-30-kpm156-outside-view-v2-forward). Additive only: one new table, nothing existing changes.
--
-- outside_view2_marks: the forward record of version 2 of the outside view (newest chance beside newest price). One row per
-- outcome of a question on the day the question is written, never edited. chance_one is version 1's chance at the same
-- moment from its own inputs (null where it has none); lean_one and lean_two are the side each version leans to against
-- the same bid and ask. The table holds no result.
create table if not exists outside_view2_marks (
  venue text not null,
  event_id text not null,
  day date not null,
  outcome_id text not null,
  at timestamptz not null default now(),
  label text not null default '',
  closes_at timestamptz,
  chance_one double precision,
  chance_two double precision not null,
  bid double precision,
  ask double precision,
  quote_at timestamptz,
  fee_rate double precision,
  lean_one text,
  lean_two text,
  sources jsonb not null default '[]'::jsonb,
  primary key (venue, event_id, day, outcome_id)
);
create index if not exists outside_view2_marks_outcome on outside_view2_marks (venue, outcome_id);
revoke all on outside_view2_marks from public;
