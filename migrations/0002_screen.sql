-- One row per market per session from the nightly scan. The record of every
-- screen is read straight from this table: a flag on one day is compared with
-- the same market's close five sessions later.
create table if not exists screen_days (
  symbol text not null,
  day date not null,
  close double precision not null,
  ret1 double precision not null,
  ret5 double precision not null,
  ret20 double precision not null,
  z double precision,
  surge boolean not null,
  plunge boolean not null,
  high63 boolean not null,
  low63 boolean not null,
  primary key (symbol, day)
);
create index if not exists screen_days_day on screen_days (day);
