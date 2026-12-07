-- Politicians' trades upgrade (2026-12-07): SPY's close on the trade date, so a row can say how the stock did against
-- the market since the trade (which no reader could have known then), next to the change since the disclosure (which
-- a reader could have caught). Filled once by the collector's price step, like px_trade; never changed.
alter table congress_trades add column if not exists spy_trade double precision;
