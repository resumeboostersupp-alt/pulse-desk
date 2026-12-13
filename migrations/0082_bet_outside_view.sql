-- betsmedia3 2026-12-12: the outside view against the market, stored per event so the Kalshi and Polymarket boards can
-- sort and filter by it across every page (src/lib/bet-outside/view.server.ts). Additive only: one new table, nothing
-- existing changes.
--
--   bet_outside_view   one row per exchange and open event that has ANY outside evidence: a same-question source, a
--                      labelled proxy, or matched media coverage. The focus outcome, the market's stored chance, the
--                      outside-view chance, the gap, the cost to act, the sources' spread and count, the fixed wording,
--                      whether the gap is larger than fees and spread, and the media side: stories in 7 days and the
--                      stance counts toward the focus outcome. Rewritten by the bets run's step; an event with no
--                      outside evidence has no row, which the board reads as "no outside evidence". A page view only
--                      reads it. Figures only: no headline text is stored here.
create table if not exists bet_outside_view (
  venue text not null,
  event_id text not null,
  at timestamptz not null default now(),
  version integer not null default 1,
  outcome_id text not null,
  label text not null default '',
  market double precision,
  chance double precision,
  gap double precision,
  cost double precision,
  spread double precision,
  sources integer not null default 0,
  proxies integer not null default 0,
  weight double precision not null default 0,
  verdict text not null default 'thin',
  beyond boolean not null default false,
  stale integer not null default 0,
  coverage7 integer not null default 0,
  stance_yes integer not null default 0,
  stance_no integer not null default 0,
  stance_neutral integer not null default 0,
  stance_word text not null default 'none',
  primary key (venue, event_id)
);
create index if not exists bet_outside_view_at on bet_outside_view (at);
revoke all on bet_outside_view from public;
