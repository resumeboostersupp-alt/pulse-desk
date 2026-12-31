-- kpm166 (2026-12-31; register 2026-12-31-kpm166-listed-games-matched and 2026-12-31-kpm166-game-lines-forward): the bookmakers'
-- line on every game of the lists the site reads anyway, and once a question that line beside the exchange's price. Additive
-- only: two new tables. Written by src/lib/kpm166/lines.server.ts, which is OFF until switched on
-- (/api/jobs?mode=kpm166-on&what=record). No request is added.
-- game_lines: the newest line of each listed game, one row a game and source, written over when a newer list is read; p, low and
-- high are chances with the bookmaker's margin taken out (home, draw, away; the draw empty in a two-way line). said: when the
-- line stood; read_at: when the list was read. Rows go 3 days after the start; at most 5,000 rows, about 2 MB, not growing.
-- game_line_marks: one row a question, written once in the 24 hours before the start and never edited. side/cost: the flag of
-- the registered rule, empty where there is none. early: a game before the record's first day, never judged. About 50 to 200
-- rows a day, 1 to 2 MB a month with its index; the writer stops at 20,000 rows (about 8 MB). Rows go 60 days after the last
-- look. How a contract ended is never written here.
create table if not exists game_lines (
  source text not null check (source in ('the-odds-api', 'football-data', 'bovada')),
  game text not null,
  sport text not null,
  league text,
  names text not null,
  women boolean not null,
  home text not null,
  away text not null,
  starts_at timestamptz not null,
  books integer not null,
  p double precision[] not null,
  low double precision[] not null,
  high double precision[] not null,
  said timestamptz not null,
  read_at timestamptz not null,
  primary key (source, game)
);
create table if not exists game_line_marks (
  venue text not null check (venue in ('kalshi', 'polymarket')),
  id text not null,
  at timestamptz not null,
  version text not null,
  source text not null,
  sport text not null,
  books integer not null,
  said timestamptz not null,
  starts_at timestamptz not null,
  closes_at timestamptz,
  early boolean not null,
  p double precision not null,
  low double precision not null,
  high double precision not null,
  bid double precision not null,
  ask double precision not null,
  quote_at timestamptz not null,
  fee_rate double precision,
  side text check (side in ('yes', 'no')),
  cost double precision,
  primary key (venue, id)
);
revoke all on game_lines from public;
revoke all on game_line_marks from public;
