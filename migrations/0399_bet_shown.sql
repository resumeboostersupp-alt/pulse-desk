-- kpm157 and kpm159 (register 2026-12-31-kpm157-shown-buys-forward, 2026-12-31-kpm159-practice-cards-forward). Additive only:
-- one new table, nothing existing changes.
--
-- bet_shown: what a visitor was shown, at its first showing and never edited after: a BUY on the Kalshi and Polymarket boards
-- ('buy'), a card of "What to bet on" ('card'), a lean of Best bets from place 21 on ('lean'). Only last_at and times move,
-- and got_price / got_at are filled once with the first price stored 1 to 60 minutes after the first showing. The table holds
-- no result: how a bet ended is read from bet_results by the judge, on its day. At most 200 new rows a New York day.
create table if not exists bet_shown (
  what text not null,
  venue text not null,
  id text not null,
  side text not null,
  kind text not null,
  rule text not null,
  day date not null,
  first_at timestamptz not null,
  last_at timestamptz not null,
  times integer not null default 1,
  unit text not null,
  unit_day date,
  subject text not null default '',
  question text not null default '',
  held_until date,
  closes_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  start_state text,
  price double precision not null,
  fee double precision not null,
  fee_rate double precision,
  price_at timestamptz,
  chance double precision,
  low double precision,
  high double precision,
  chance_at timestamptz,
  sources jsonb not null default '[]'::jsonb,
  size double precision,
  limit_price double precision,
  shares integer,
  cost double precision,
  words jsonb not null default '{}'::jsonb,
  edges jsonb not null default '[]'::jsonb,
  got_price double precision,
  got_at timestamptz,
  primary key (what, venue, id, side, kind)
);
create index if not exists bet_shown_day on bet_shown (day);
create index if not exists bet_shown_first on bet_shown (first_at);
revoke all on bet_shown from public;
