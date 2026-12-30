-- algo28 (2026-12-30; register 2026-12-30-algo28-starts-still-not-known). Additive only; nothing else changes and no row is removed.
--
-- game_start_facts: which ticker or game the source spoke of, and when it last said that start after having said another.
-- So a game put off can be told from two sources that disagree. Rows kept before have neither until they are said again.
alter table game_start_facts add column if not exists said_of text;
alter table game_start_facts add column if not exists said_at timestamptz;

-- game_time_says: other times an exchange gives for a game, kept because they go when the bet leaves the list. NONE OF THEM IS
-- A START. They are only measured beside starts known from elsewhere.
--   game       the game as in game_start_facts; series: the Kalshi series that said it ('' for Polymarket).
--   field      'due' (when Kalshi expects the result), 'occurrence' (Kalshi) or 'game start' (Polymarket).
create table if not exists game_time_says (
  game text not null,
  series text not null default '',
  field text not null,
  says_at timestamptz not null,
  first_seen timestamptz not null default now(),
  primary key (game, series, field, says_at)
);

-- When each price behind a BUY row was read. New rows only; the older ones stay empty.
alter table bet_verdicts add column if not exists quote_at timestamptz;
alter table bet_verdicts add column if not exists other_quote_at timestamptz;
