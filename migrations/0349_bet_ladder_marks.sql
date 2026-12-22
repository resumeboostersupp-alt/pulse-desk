-- outside1 2026-12-22: the forward record of the outside-view ladder against the market, for registered test
-- 2026-12-22-outside1-ladder-forward (research/register.json). Additive only: one new table, nothing existing changes.
--
--   bet_ladder_marks  one row per exchange, open event and UTC day, written once at the first bets run at or after
--                     12:00 UTC and never edited (src/lib/outside1/ladder.server.ts writeLadderMarks), for every open
--                     event with a ladder figure: the focus outcome (the stored outside view's outcome when one prices
--                     it, else the event's first listed outcome), its stored price, bid, ask and fee rate, its family,
--                     the best rung's id and chance, the stored outside view's chance and source count, the base rate's
--                     chance, sides and class, and the even split where shown. Graded from bet_results. Figures only.
create table if not exists bet_ladder_marks (
  venue text not null,
  event_id text not null,
  day date not null,
  at timestamptz not null default now(),
  version integer not null,
  family text not null default 'other',
  closes_at timestamptz,
  outcome_id text not null,
  price double precision,
  bid double precision,
  ask double precision,
  fee_rate double precision,
  best text not null,
  best_chance double precision,
  view_chance double precision,
  view_n integer,
  base_chance double precision,
  base_n integer,
  base_class text,
  even_chance double precision,
  primary key (venue, event_id, day)
);
create index if not exists bet_ladder_marks_day on bet_ladder_marks (day);
create index if not exists bet_ladder_marks_outcome on bet_ladder_marks (venue, outcome_id);
revoke all on bet_ladder_marks from public;
