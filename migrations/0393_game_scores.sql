-- algo29 (2026-12-30; register 2026-12-30-algo29-score-buys-nhl-forward and -nfl-forward): the score of running NFL and NHL
-- games as the site read it, and beside each open winner, spread or total bet the chance worked out from it. Additive only:
-- two new tables. Written by src/lib/algo29/live.server.ts, which is OFF until switched on (/api/jobs?mode=algo29-on).
--   game_states   one row a read. source 'nhl': the NHL's own answer; 'poly': what a Polymarket event the site already reads
--                 says of its score, as written (said). players: NHL goals and assists so far. Kept 200 days (nhl), 430 (poly).
--   score_chances one row a bet and run: chances for "yes" of the bet, the score, when score and price were read, and whether
--                 'score-v1' writes it as a BUY (buy_side; why not otherwise). final_*: the game's final score, never a price or
--                 a settlement. phase 'before': written in the last 35 minutes before the start, at 0:0, with the plain share of
--                 past games beside it (p_plain) and no score time. early: the game started before the record's first day. Kept 60 days after its judge's day.
create table if not exists game_states (
  game text not null,
  source text not null check (source in ('nhl', 'poly')),
  read_at timestamptz not null,
  phase text,
  period smallint,
  left_s smallint,
  home smallint,
  away smallint,
  starts_at timestamptz,
  said jsonb,
  players jsonb,
  primary key (game, source, read_at)
);
create table if not exists score_chances (
  venue text not null,
  id text not null,
  at timestamptz not null,
  version text not null,
  league text not null check (league in ('NFL', 'NHL')),
  game text not null,
  starts_at timestamptz not null,
  early boolean not null,
  phase text not null check (phase in ('before', 'during')),
  kind text not null check (kind in ('winner', 'spread', 'total')),
  side text not null check (side in ('home', 'away', 'over')),
  line real not null,
  played real not null,
  home smallint not null,
  away smallint not null,
  source text,
  score_at timestamptz,
  price_at timestamptz,
  p real not null,
  p_before real,
  p_pace real,
  p_plain real,
  bid real,
  ask real,
  buy_side text check (buy_side in ('yes', 'no')),
  cost real,
  fee real,
  edge real,
  why text,
  final_home smallint,
  final_away smallint,
  primary key (venue, id, at)
);
create index if not exists score_chances_game on score_chances (game);
revoke all on game_states from public;
revoke all on score_chances from public;
