-- buys8 (2026-12-28): what the site keeps of a stock, ADR or fund after it leaves the US listing files. Additive only:
-- one new table, nothing existing changes.
--
-- The daily stores hold one series a ticker, so when a ticker is given to another company the new company's closes take
-- the old one's place (universe_bars, universe_names, marketstack_bars) or join them (closes_daily). A copy made when
-- the listing left is the only one that lasts.
--
--   stopped_listings  one row a listing and the day it was gone from the listing files (listing_events, delisted).
--     symbol      the exchange's spelling, as in listing_events; page_symbol the spelling the price stores use
--     last_day, last_close   the last stored close of this company (never one of a later holder of the ticker)
--     stopped_on  the day of the last close once no later one has come for 45 days or another company took the ticker;
--                 null while it still trades somewhere (OTC) or is still being watched
--     closes      {d, c, v, basis, store}: its stored closes and volumes, as the store held them
--     flag        the listing files' status letters when last seen (D deficient, E delinquent, Q bankrupt)
--     filings     [[form, filed, items, accession], ...]: the few SEC forms that say why (src/lib/buys8/stopped.ts)
--     ending      why, by the registered rule endings-v1 (2026-12-28-buys8-stopped-company-endings)
--     settled     true once nothing more is looked for
-- Written by the collector's "security master" step (no outside request). Never deleted; backed up weekly.
create table if not exists stopped_listings (
  symbol text not null,
  left_on date not null,
  page_symbol text not null,
  name text not null default '',
  exchange text not null default '',
  kind text not null default '',
  cik text,
  flag text not null default '',
  last_day date,
  last_close double precision,
  stopped_on date,
  closes jsonb,
  filings jsonb not null default '[]'::jsonb,
  filings_reads smallint not null default 0,
  filings_at timestamptz,
  ending text not null default 'none',
  ending_form text,
  ending_filed date,
  back_on date,
  settled boolean not null default false,
  first_seen timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (symbol, left_on)
);
create index if not exists stopped_listings_page on stopped_listings (page_symbol, left_on);
create index if not exists stopped_listings_open on stopped_listings (left_on) where not settled;
revoke all on stopped_listings from public;
