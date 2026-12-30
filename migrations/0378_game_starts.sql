-- algo26 (2026-12-30; register 2026-12-30-algo26-rows-after-the-start): when a game starts, kept with every row that sets a
-- bookmaker's line beside an exchange's price. Additive only: no row is changed, and an older row keeps null.
--   starts_at   the game's start as the bookmaker, the ticker or the listing's rules gave it when the row was written.
--   line_at     when the bookmaker's line in a flag was read.
--   quote_at    when the price in a flag was read (bet_refs already keeps it).
alter table outside_marks add column if not exists starts_at timestamptz;
alter table bet_refs add column if not exists starts_at timestamptz;
alter table bet_ref_flags add column if not exists starts_at timestamptz;
alter table bet_ref_flags add column if not exists line_at timestamptz;
alter table bet_ref_flags add column if not exists quote_at timestamptz;
