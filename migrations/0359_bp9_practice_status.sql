-- bp9 (beat the price, round 9 of 40, 2026-12-27): the practice status on nflverse's injury report, kept as read.
-- Additive only: one new table, nothing else changes. The NFL injury step (src/lib/nfl-injury.server.ts ->
-- src/lib/bp9/practice.server.ts) writes here from the report copy the site already stores (kv nfl-desk-core); no new
-- host and no new request. Store only: no page, card, pick or chance reads this table.
--
-- One row per state of a player's listing in a season week: practice (Full, Limited, DNP = did not participate, or ''
-- when the report gives none) and the game status (Out, Doubtful, Questionable or ''). A new row is added when either
-- word differs from the player's newest row; otherwise that row's last_read_at moves. So the state known at a time t is
-- the player's row with the greatest first_read_at at or before t (nothing later is ever written over an earlier row).
create table if not exists nfl_practice_status (
  season integer not null,
  week integer not null,
  team text not null,
  player_key text not null,
  name text not null,
  pos text not null,
  practice text not null check (practice in ('Full', 'Limited', 'DNP', '')),
  status text not null check (status in ('Out', 'Doubtful', 'Questionable', '')),
  first_read_at timestamptz not null,
  last_read_at timestamptz not null,
  primary key (season, week, team, player_key, first_read_at)
);
