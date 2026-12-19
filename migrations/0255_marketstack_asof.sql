-- marketstack2 round 2 (2026-12-19; owner: "we need real time data and we should be including all data from
-- marketstack api"): every Marketstack figure the site stores as a time series, one row a figure, with the time it
-- was known. The one table models read (learn1): a model may use a row only when known_at is at or before its own
-- cut-off (/api/jobs?marketstack=asof&before=...).
--   series    what the figure is: 'intraday-1min' / 'intraday-15min' (a stock's bar price, from the realtime pass or a
--             page's read), 'index' (an index level), 'bond' (a 10-year government yield, percent), 'commodity' (a price)
--   id        the stock symbol as the site spells it, the index name, the bond's country or the commodity's name
--   as_of     the figure's own time (the bar's time; the provider's date for an index, bond or commodity)
--   known_at  when the site stored it
--   value     the figure
--   extra     the other fields of the same answer (open, high, low, volume, change), never needed to read value
-- Additive only.
create table if not exists marketstack_asof (
  series text not null,
  id text not null,
  as_of timestamptz not null,
  known_at timestamptz not null default now(),
  value double precision not null,
  extra jsonb,
  primary key (series, id, as_of)
);
create index if not exists marketstack_asof_known on marketstack_asof (known_at desc);
create index if not exists marketstack_asof_id on marketstack_asof (id, series, as_of desc);
revoke all on marketstack_asof from public;
