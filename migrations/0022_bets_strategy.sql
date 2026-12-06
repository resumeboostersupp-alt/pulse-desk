-- The prediction-market strategy view (bets-strategy.ts) and the four forward tests registered on 2026-12-06.

-- Market quality from the exchanges' own listings: contracts standing at the best bid and ask (Kalshi publishes
-- them; Polymarket's listing does not), Polymarket's listed taker fee rate, and the settlement source the listing names.
alter table bets add column if not exists bid_size double precision;
alter table bets add column if not exists ask_size double precision;
alter table bets add column if not exists fee_rate double precision;
alter table bets add column if not exists settles text not null default '';

-- 2026-12-06-h10-gap-sightings: one row per spell of a gap that locked in money after fees at live prices.
-- gap_log keeps only each gap's latest spell; this keeps every one. `source` says which check saw it.
create table if not exists arb_sightings (
  key text not null,
  kind text not null,
  source text not null default 'gaps',
  label text not null default '',
  url text not null default '',
  first_seen timestamptz not null,
  last_seen timestamptz not null,
  checks int not null default 1,
  best_profit double precision not null default 0,
  outlay double precision not null default 0,
  primary key (key, first_seen)
);
create index if not exists arb_sightings_last on arb_sightings (last_seen);

-- Every check of the related-question kind (the regular gap check counts its own in gap_checks).
create table if not exists arb_checks (
  id bigserial primary key,
  at timestamptz not null default now(),
  source text not null,
  found int not null
);

-- Quotes read in one run for the strict cross-exchange pairs and the day's tracked markets. `at` is the run's
-- moment, the same for every market read in it; `pair` is the shared match key for a paired market, else ''.
create table if not exists bet_ticks (
  venue text not null,
  id text not null,
  at timestamptz not null,
  bid double precision,
  ask double precision,
  bid_size double precision,
  ask_size double precision,
  pair text not null default '',
  primary key (venue, id, at)
);
create index if not exists bet_ticks_at on bet_ticks (at);
create index if not exists bet_ticks_pair on bet_ticks (pair) where pair <> '';

-- The exchanges' public trade tapes for the tracked markets, in "yes" terms: the taker bought yes or no.
create table if not exists bet_trades (
  venue text not null,
  id text not null,
  trade_id text not null,
  at timestamptz not null,
  yes_price double precision not null,
  size double precision not null,
  taker_side text not null,
  primary key (venue, trade_id)
);
create index if not exists bet_trades_market on bet_trades (venue, id, at);
