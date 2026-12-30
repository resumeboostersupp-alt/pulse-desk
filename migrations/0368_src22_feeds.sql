-- src22 (2026-12-30): two stored inputs that nothing on the site reads yet. Additive only.
-- station_forecasts: the German weather service's daily highs and lows for six airports, run by run. The service keeps
-- about two days of files, so a run not stored is lost. futures_positions: the CFTC's weekly count of who holds
-- currency, coin and interest-rate futures; published_at is null where the moment is not known; a changed figure is a
-- new row (a later read_at) beside the old one.
create table if not exists station_forecasts (
  station text not null,
  run_at timestamptz not null,
  day date not null,
  high_f real not null,
  low_f real not null,
  high_miss_f real,
  low_miss_f real,
  published_at timestamptz not null,
  read_at timestamptz not null,
  primary key (station, run_at, day)
);
revoke all on station_forecasts from public;
create table if not exists futures_positions (
  code text not null,
  day date not null,
  read_at timestamptz not null,
  published_at timestamptz,
  open_interest integer not null,
  dealer_long integer not null,
  dealer_short integer not null,
  manager_long integer not null,
  manager_short integer not null,
  fund_long integer not null,
  fund_short integer not null,
  primary key (code, day, read_at)
);
revoke all on futures_positions from public;
