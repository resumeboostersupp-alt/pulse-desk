-- card13 (2026-12-31; register 2026-12-31-card13-weather-high-forward): our new chance for a day's highest temperature in seven
-- cities, written down once the evening before, with the exchange's prices at that time. Additive only: one new table.
-- Written by src/lib/card13/live.server.ts, which is OFF until switched on (/api/jobs?mode=weather-card-on&what=record).
-- One row a city and day, never changed. inputs: the figures it was made from; ranges: for each open question its degrees, our
-- chance (p), the plain chance (q), the stored bid and ask and their time. No result is ever written here. At most 7 rows a day of
-- about 2 kB each (about 5 MB a year); kept until 90 days after its judge's day.
create table if not exists weather_chances (
  version text not null,
  station text not null,
  day date not null,
  city text not null,
  at timestamptz not null,
  forecast_at timestamptz not null,
  misses_at timestamptz not null,
  inputs jsonb not null,
  middle real not null,
  width real not null,
  plain_middle real not null,
  plain_width real not null,
  ranges jsonb not null,
  primary key (version, station, day)
);
revoke all on weather_chances from public;
