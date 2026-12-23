-- bets14 (2026-12-23): the forward record of 2026-12-23-bets14-stance-first-seen-forward. A paper row is a stored row
-- only: nothing here or in the code that writes it can place an order on any venue. Additive only: one new table.
--   bet_stance_paper  one row per (venue, event, outcome, UTC day of T), T = the later of when the site first saw the
--                     story linked to the event and when its stance was scored. Written once with the unit's side and
--                     its entry quote (the first stored two-sided quote within 24 hours of T), or with the reason it has
--                     none; its exit quote (or the market's settlement) and net are filled once, when known. state:
--                     'open' (entered, exit not known yet), 'graded', 'no entry quote', 'no exit'.
create table if not exists bet_stance_paper (
  venue text not null,
  event_id text not null,
  outcome_id text not null,
  day date not null,
  known_at timestamptz not null,
  news_id text not null,
  side text not null check (side in ('yes', 'no')),
  category text not null default '',
  state text not null check (state in ('open', 'graded', 'no entry quote', 'no exit')),
  entry_at timestamptz,
  entry_from text,
  entry_bid double precision,
  entry_ask double precision,
  entry_bid_size double precision,
  entry_ask_size double precision,
  exit_at timestamptz,
  exit_bid double precision,
  exit_ask double precision,
  settled_yes boolean,
  net double precision,
  written_at timestamptz not null default now(),
  graded_at timestamptz,
  primary key (venue, event_id, outcome_id, day)
);
create index if not exists bet_stance_paper_state on bet_stance_paper (state);
revoke all on bet_stance_paper from public;
