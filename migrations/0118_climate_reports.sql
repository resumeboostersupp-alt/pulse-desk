-- weather (2026-12-14, owner: "yes switch the weather desk"): the settlement stations' finished days, kept in this
-- site's own store instead of read each time from a third-party copy. Additive only: three new tables.
--
--   climate_reports   one row per station, day and source ('cli' = the National Weather Service daily climate report
--                     from api.weather.gov; 'ncei' = NOAA's daily summary, only for a day the store lacked and the NWS
--                     no longer listed). For 'cli' the latest issue wins and a preliminary never replaces a final
--                     (climate-days.ts replaces). Kept for good: about 3,000 small rows a year.
--   climate_products  every CLI product id already fetched, so each product is read once, ever.
--   climate_fills     per station, when the CLI list and NCEI were last asked: an atomic claim, so concurrent page
--                     reads cannot multiply requests (CLI list at most every 3 hours, NCEI at most once a day).
create table if not exists climate_reports (
  station text not null,
  day date not null,
  source text not null check (source in ('cli', 'ncei')),
  high integer,
  low integer,
  precip real,
  precip_trace boolean not null default false,
  precip_month real,
  precip_month_trace boolean not null default false,
  final boolean not null default false,
  issued_at timestamptz,
  product_id text,
  read_at timestamptz not null default now(),
  primary key (station, day, source)
);
create index if not exists climate_reports_read on climate_reports (read_at);

create table if not exists climate_products (
  product_id text primary key,
  station text not null,
  issued_at timestamptz,
  parsed boolean not null default false,
  read_at timestamptz not null default now()
);

create table if not exists climate_fills (
  station text primary key,
  cli_at timestamptz,
  ncei_at timestamptz,
  note text
);
