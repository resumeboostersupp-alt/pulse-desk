-- Kalshi and Polymarket tabs upgrade 2026-12-07. Additive only: three nullable columns on bets, no new index, no row
-- changes. They are filled by the half-hourly refresh from fields the two listings already send:
--  listed_at     when the market opened for trading (Kalshi open_time; Polymarket startDate, else createdAt), for the
--                "newly listed" list on each tab;
--  change_hour   the price now less the price an hour ago (Polymarket oneHourPriceChange; Kalshi gives none);
--  open_interest contracts held open (Kalshi open_interest); Polymarket's per-market figure is read on demand instead.
-- The board that reads them reads the stored list once per server instance every five minutes, in volume order on the
-- existing bets_volume index, so no new index is needed.
alter table bets add column if not exists listed_at timestamptz;
alter table bets add column if not exists change_hour double precision;
alter table bets add column if not exists open_interest double precision;
