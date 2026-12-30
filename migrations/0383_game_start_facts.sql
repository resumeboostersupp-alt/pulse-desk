-- algo27 (2026-12-30; register 2026-12-30-algo27-prices-during-games): every start of a game the site has been told, kept by
-- game. The places it comes from do not keep it: a listing's rules go when the bet leaves the list, a schedule covers one
-- week. Additive only; nothing else changes. Written by the bets run from what is already stored; no outside request.
--   game        league or series, day and teams as Kalshi writes them ('NHL|26DEC30BOSFLA'), or 'polymarket|<bet id>'.
--   source      who said it: a bookmaker's reader, 'rules', 'ticker', 'nfl' or 'nhl'.
--   starts_at   the start they gave. A second, different start is a second row: starts that disagree are not known.
create table if not exists game_start_facts (
  game text not null,
  source text not null,
  starts_at timestamptz not null,
  first_seen timestamptz not null default now(),
  primary key (game, source, starts_at)
);
