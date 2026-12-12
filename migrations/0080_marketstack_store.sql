-- Marketstack on the owner's paid plan (marketstack2 round, 2026-12-09). Additive only; nothing existing is changed.
--
-- LICENCE (research/marketstack-terms.md): the Professional plan is "Commercial Use"; figures and charts may be shown
-- on the site's own pages with the source named ("Marketstack, end of day"), and only after the accuracy comparison
-- has passed for that field (src/lib/marketstack.ts gate). No table here is ever offered as a download or an API.
--
-- marketstack_exchanges  the exchanges directory (/v2/exchanges), by MIC.
-- marketstack_tickers    the tickers directory (/v2/tickerslist): one row a ticker and venue, with Marketstack's own
--                        has_eod / has_intraday flags, whether the venue is a US one, and whether the site's listing
--                        master (feeds4) also holds the symbol. first_seen / last_seen: a ticker that leaves the list
--                        keeps its row.
-- marketstack_queue      the work list and its cursors: one row a listing the site asks about. rank: most traded
--                        first (Marketstack's own dollar volume once rows exist; the site's own stocks first before).
--                        eod_day: the newest stored session; eod_asked: the session it was last asked for (so a name
--                        is never asked twice for one session); hist_*: the 15-year history read.
-- marketstack_eod        daily rows as read after each session: unadjusted OHLCV, Marketstack's adjusted close, and
--                        the day's split factor and dividend (the adjustment factors).
-- marketstack_bars       one row a ticker: its 15 years of daily rows as one gzipped JSON pack (marketstack.ts Pack).
-- marketstack_splits / marketstack_dividends   the two event endpoints' rows.
-- marketstack_misc       everything kept for later tabs, one JSON body per kind, id and day: 'index', 'index-list',
--                        'bond', 'bond-list', 'commodity', 'commodity-history', 'etf-holdings', and the accuracy
--                        comparison's per-ticker counts ('accuracy').
-- The request counts live in api_quota (migration 0052): id 'marketstack' (minute, day, month: the hard stop) and
-- 'marketstack:<lane>' (day, month).
create table if not exists marketstack_exchanges (
  mic text primary key,
  name text not null default '',
  acronym text,
  country text,
  country_code text,
  city text,
  website text,
  status text,
  seen_at timestamptz not null default now()
);
create table if not exists marketstack_tickers (
  symbol text not null,
  mic text not null default '',
  name text not null default '',
  country_code text,
  has_eod boolean,
  has_intraday boolean,
  us boolean not null default false,
  in_master boolean not null default false,
  first_seen date not null default current_date,
  last_seen date not null default current_date,
  primary key (symbol, mic)
);
create index if not exists marketstack_tickers_us on marketstack_tickers (symbol) where us;
create table if not exists marketstack_queue (
  symbol text primary key,
  ms_symbol text not null,
  scope text not null default 'us',
  kind text not null default 's',
  etf boolean not null default false,
  site boolean not null default false,
  rank integer not null,
  dollar_volume double precision,
  eod_day date,
  eod_asked date,
  hist_status text not null default 'todo',
  hist_tries integer not null default 0,
  hist_first date,
  hist_at timestamptz,
  holdings_month text
);
create index if not exists marketstack_queue_rank on marketstack_queue (rank);
create index if not exists marketstack_queue_hist on marketstack_queue (rank) where hist_status = 'todo';
create table if not exists marketstack_eod (
  symbol text not null,
  day date not null,
  open double precision,
  high double precision,
  low double precision,
  close double precision not null check (close > 0),
  volume double precision,
  adj_close double precision,
  split_factor double precision not null default 1 check (split_factor > 0),
  dividend double precision not null default 0,
  read_at timestamptz not null default now(),
  primary key (symbol, day)
);
create index if not exists marketstack_eod_day on marketstack_eod (day);
create table if not exists marketstack_bars (
  symbol text primary key,
  first_day date not null,
  last_day date not null,
  n integer not null,
  body bytea not null,
  bytes integer not null default 0,
  fetched_at timestamptz not null default now()
);
create table if not exists marketstack_splits (
  symbol text not null,
  day date not null,
  factor double precision not null check (factor > 0),
  ratio text not null default '',
  read_at timestamptz not null default now(),
  primary key (symbol, day)
);
create table if not exists marketstack_dividends (
  symbol text not null,
  ex_day date not null,
  amount double precision not null check (amount > 0),
  pay_day date,
  record_day date,
  declared_day date,
  frequency text,
  read_at timestamptz not null default now(),
  primary key (symbol, ex_day)
);
create table if not exists marketstack_misc (
  kind text not null,
  id text not null,
  day date not null,
  body jsonb not null,
  read_at timestamptz not null default now(),
  primary key (kind, id, day)
);
revoke all on marketstack_exchanges from public;
revoke all on marketstack_tickers from public;
revoke all on marketstack_queue from public;
revoke all on marketstack_eod from public;
revoke all on marketstack_bars from public;
revoke all on marketstack_splits from public;
revoke all on marketstack_dividends from public;
revoke all on marketstack_misc from public;
