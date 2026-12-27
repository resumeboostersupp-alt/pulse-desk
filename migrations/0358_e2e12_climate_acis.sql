-- e2e12 (2026-12-27, register 2026-12-27-e2e12-climate-store-acis-feed): the rain stations' daily figures from ACIS
-- (data.rcc-acis.org, the NOAA Regional Climate Centers' archive) while api.weather.gov stays refused to the climate-report
-- store. One row per station and day (the latest read wins), written only while kv climate-acis-feed is on. Read only by
-- the rain records' month so far (climate-days.server.ts monthRain) and e2e12's check. Additive only: one new table.
create table if not exists climate_acis (
  station text not null,
  day date not null,
  high integer,
  low integer,
  precip real,
  precip_trace boolean not null default false,
  read_at timestamptz not null default now(),
  primary key (station, day)
);
revoke all on climate_acis from public;
