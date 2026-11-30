-- Every open bet the collector has seen on the prediction markets, one row per
-- outcome that can be bought. Refreshed a few times a day; a row not seen for
-- two days has closed and is removed. Prices are for "yes", from 0 to 1.
create table if not exists bets (
  venue text not null,
  id text not null,
  event_id text not null,
  event text not null,
  outcome text not null,
  category text not null default '',
  price double precision,
  bid double precision,
  ask double precision,
  volume_day double precision not null default 0,
  volume double precision not null default 0,
  closes_at timestamptz,
  url text not null default '',
  seen_at timestamptz not null default now(),
  primary key (venue, id)
);
create index if not exists bets_volume on bets (volume_day desc);
create index if not exists bets_closes on bets (closes_at);
create index if not exists bets_category on bets (venue, category);
