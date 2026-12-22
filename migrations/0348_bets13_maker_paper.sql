-- bets13 (2026-12-22): the recorder of 2026-12-08-kalshi-dear-maker-tapes-forward, under the rules fixed before its
-- first paper order by 2026-12-22-bets13-kalshi-dear-maker-recorder-rules. A paper order is a stored row only: nothing
-- here or in the code that writes it can place an order on any venue. Additive only: four new tables.
--   maker_orders       one paper resting buy of 'yes' at the best yes bid (91-99 cents), one per market per New York day
--   maker_markets      each market with an order: its close and the state of its trade-tape read (read once, after the close)
--   maker_tape         the market's public trades from its first order to its close, as Kalshi gives them
--   maker_series_fees  each series' published fee schedule, kept by New York day (the fee in force at a fill)
create table if not exists maker_orders (
  ticker text not null,
  ny_day date not null,
  series text not null,
  event text not null,
  category text not null,
  placed_at timestamptz not null,
  price double precision not null check (price >= 0.91 and price <= 0.99),
  close_at timestamptz not null,
  primary key (ticker, ny_day)
);
create index if not exists maker_orders_placed on maker_orders (placed_at);

create table if not exists maker_markets (
  ticker text primary key,
  series text not null,
  event text not null,
  first_placed timestamptz not null,
  close_at timestamptz not null,
  -- 'waiting' until the close has passed and Kalshi says the market is closed; 'reading' while its tape is paged;
  -- 'done' once read in full; 'incomplete' when it could not be read in full within 14 days of the close.
  tape_state text not null default 'waiting',
  cursor text not null default '',
  trades integer not null default 0,
  read_at timestamptz
);
create index if not exists maker_markets_state on maker_markets (tape_state, close_at);

create table if not exists maker_tape (
  ticker text not null,
  trade_id text not null,
  at timestamptz not null,
  yes_price double precision not null,
  size double precision not null,
  taker_side text not null,
  primary key (ticker, trade_id)
);
create index if not exists maker_tape_ticker_at on maker_tape (ticker, at);

create table if not exists maker_series_fees (
  series text not null,
  ny_day date not null,
  fee_type text not null,
  multiplier double precision,
  read_at timestamptz not null default now(),
  primary key (series, ny_day)
);

revoke all on maker_orders from public;
revoke all on maker_markets from public;
revoke all on maker_tape from public;
revoke all on maker_series_fees from public;
