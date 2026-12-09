-- Feeds round 4 (2026-12-08). Additive only; nothing existing reads or writes these tables.
--
-- listing_events     the US listing master's day-to-day changes (src/lib/listing-history.ts): a symbol listed,
--                    delisted, renamed, moved exchange, or changed ticker (two rows, joined by detail.from / detail.to).
--                    Written by the collector's "listings" step from the two Nasdaq Trader symbol files it already
--                    reads once a day. Never deleted: a delisted name keeps its rows (survivorship-free history).
-- price_adjustments  splits (and other share-count changes) found in the price history a reader already holds
--                    (src/lib/price-adjustments.ts): every stored close before `effective` is multiplied by `factor`
--                    to be on today's share basis. screen_days itself is never rewritten.
-- screen_days_adj    screen_days with `close_adj` = close times every factor that took effect after the row's day.
--                    A reader moves to the adjusted basis by reading this view instead of the table.
-- price_checks       the price-validation layer's disagreements (src/lib/price-consensus.ts): a print that sat outside
--                    the band around the other live sources, kept so a disagreement rate can be shown and audited.
-- feed_latency       tick-to-screen delay samples per live source and hour (src/lib/latency.ts): count, median, p95.
create table if not exists listing_events (
  day date not null,
  symbol text not null,
  event text not null,
  detail jsonb not null default '{}'::jsonb,
  at timestamptz not null default now(),
  primary key (day, symbol, event)
);
create index if not exists listing_events_symbol on listing_events (symbol, day);
revoke all on listing_events from public;

create table if not exists price_adjustments (
  symbol text not null,
  effective date not null,
  factor double precision not null check (factor > 0),
  kind text not null default 'split',
  ratio text not null default '',
  source text not null default '',
  detected_at timestamptz not null default now(),
  primary key (symbol, effective, kind)
);
revoke all on price_adjustments from public;

create or replace view screen_days_adj as
  select s.*,
         s.close * coalesce((select exp(sum(ln(a.factor))) from price_adjustments a where a.symbol = s.symbol and a.effective > s.day), 1) as close_adj
  from screen_days s;

create table if not exists price_checks (
  at timestamptz not null default now(),
  market text not null,
  source text not null,
  price double precision not null,
  consensus double precision not null,
  gap double precision not null,
  band double precision not null,
  verdict text not null,
  others jsonb not null default '[]'::jsonb
);
create index if not exists price_checks_at on price_checks (at);
revoke all on price_checks from public;

create table if not exists feed_latency (
  hour timestamptz not null,
  source text not null,
  samples integer not null default 0,
  p50_ms integer,
  p95_ms integer,
  max_ms integer,
  gaps integer not null default 0,
  backfilled integer not null default 0,
  primary key (hour, source)
);
revoke all on feed_latency from public;
