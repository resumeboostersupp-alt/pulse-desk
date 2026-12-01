-- How far a bet's price has moved over the last day, as the exchange itself reports it
-- (Kalshi gives the quote a day ago; Polymarket gives the change). null when it gives neither.
alter table bets add column if not exists change_day float8;
