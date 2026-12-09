-- Tiingo, research only (tiingo round, 2026-12-09). Additive only; nothing existing reads or writes these tables.
--
-- LICENCE: every Tiingo plan without a signed redistribution licence is "Internal Use Only" (research/tiingo-terms.md).
-- These tables are therefore NEVER read by a page, an API route or any server function a page calls. They are written
-- by the collector step "tiingo history" (src/lib/tiingo-research.server.ts) and read only by the registered tests'
-- scorer (register family tiingo-2026-12-09) and, as counts, by /api/health?detail=1.
--
-- tiingo_frame   the sample frame: US common stocks from Tiingo's public supported-tickers file, including those that
--                no longer trade, in a fixed pseudo-random order (pos). Any prefix is a simple random sample.
--                status: 'todo', 'stored', 'empty' (Tiingo holds the ticker without prices), 'failed' (three tries).
-- tiingo_bars    one row a ticker: its daily bars since 2000 (open, high, low, close, volume, adjusted close,
--                dividends, splits) as one gzipped JSON pack. About 50 to 150 KB a ticker.
-- tiingo_asked   which symbols were asked for in which UTC month: the plan counts DIFFERENT symbols a month.
-- The request counts themselves live in api_quota (migration 0052): ids 'tiingo' (hour, day), 'tiingo-symbols' and
-- 'tiingo-kb' (month).
create table if not exists tiingo_frame (
  pos integer primary key,
  ticker text not null unique,
  exchange text not null,
  venue text not null,
  start_day date not null,
  end_day date not null,
  delisted boolean not null,
  status text not null default 'todo',
  tries integer not null default 0,
  at timestamptz not null default now()
);
create index if not exists tiingo_frame_todo on tiingo_frame (pos) where status = 'todo';
create table if not exists tiingo_bars (
  ticker text primary key,
  first_day date not null,
  last_day date not null,
  n integer not null,
  body bytea not null,
  bytes integer not null default 0,
  fetched_at timestamptz not null default now()
);
create table if not exists tiingo_asked (
  month text not null,
  ticker text not null,
  at timestamptz not null default now(),
  primary key (month, ticker)
);
revoke all on tiingo_frame from public;
revoke all on tiingo_bars from public;
revoke all on tiingo_asked from public;
