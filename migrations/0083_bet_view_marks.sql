-- betsmedia3 stage C 2026-12-13: the forward record of the outside view against the market, for registered test
-- 2026-12-12-bet-outside-view-forward (research/register.json). Additive only: one new table, nothing existing changes.
--
--   bet_view_marks   one row per exchange, open event and UTC day, written once at the first bets run at or after
--                    12:00 UTC and never edited (src/lib/bet-outside/view.server.ts writeViewMarks), for every event
--                    that has at least one same-question outside source. The focus outcome, its stored price, bid, ask
--                    and fee rate, and the outside view as computed at that moment (OUTSIDE_VIEW_VERSION): the
--                    consensus chance, the number of independent sources, their spread, the total weight, each
--                    source's chance, weight and age, the cost to act, the gap and the fixed wording. Graded from
--                    bet_results by src/lib/bet-outside/view-grade.ts. Figures only: no headline text.
create table if not exists bet_view_marks (
  venue text not null,
  event_id text not null,
  day date not null,
  at timestamptz not null default now(),
  version integer not null,
  subject text not null default '',
  closes_at timestamptz,
  outcome_id text not null,
  label text not null default '',
  price double precision,
  bid double precision,
  ask double precision,
  fee_rate double precision,
  chance double precision,
  n integer not null default 0,
  spread double precision,
  weight double precision not null default 0,
  cost double precision,
  gap double precision,
  verdict text not null,
  sources jsonb not null default '[]'::jsonb,
  primary key (venue, event_id, day)
);
create index if not exists bet_view_marks_day on bet_view_marks (day);
create index if not exists bet_view_marks_outcome on bet_view_marks (venue, outcome_id);
revoke all on bet_view_marks from public;
