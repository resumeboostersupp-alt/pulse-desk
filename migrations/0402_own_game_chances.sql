-- card7 (2026-12-31; register 2026-12-31-card7-nba-before-start-forward): our own chance for a game, written down before it starts,
-- with the exchange's price at that time. Additive only: one new table, made for any league, so the next league needs none.
-- Written by src/lib/card7/live.server.ts, which is OFF until switched on (/api/jobs?mode=nba-chance-on&what=record).
-- One row a bet, never changed after it is written but for final_home and final_away: the game's final score, never a price or a
-- settlement. p: our chance of "yes"; p_plain: the share of recent games in which the same thing happened. At most 200 rows a New
-- York day and 40,000 in all, about 100 a day in the season (under 1 MB a month); kept until 90 days after its judge's day.
create table if not exists own_game_chances (
  version text not null,
  venue text not null,
  id text not null,
  at timestamptz not null,
  day date not null,
  league text not null,
  game text not null,
  game_day date not null,
  starts_at timestamptz not null,
  kind text not null check (kind in ('winner', 'spread', 'total')),
  side text not null check (side in ('home', 'away', 'over')),
  line real not null,
  p real not null,
  p_plain real not null,
  bid real,
  ask real,
  price_at timestamptz,
  final_home smallint,
  final_away smallint,
  primary key (version, venue, id)
);
create index if not exists own_game_chances_game on own_game_chances (game);
revoke all on own_game_chances from public;
