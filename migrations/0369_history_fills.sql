-- sig24 (2026-12-30): the stored long price history (marketstack_bars, marketstack_eod) lacks whole sessions for many
-- listings. Additive only: no stored row is changed.
-- history_fills: a session's close the site already held in another store, in the pack's own terms (as traded, before
-- later splits), with the store it came from and the run that added it. Deleting a run's rows undoes it.
-- A row with old_close stands in for a stored close that is another listing's price (RTX and FTAI from 2026-02-25): the
-- stored row stays in its pack and its close is copied here, so nothing is lost and the undo needs no second read.
-- history_gaps: per listing, the exchange sessions its stored history still lacks between its first and last day.
create table if not exists history_fills (
  symbol text not null,
  day date not null,
  close double precision not null check (close > 0),
  volume double precision,
  split_factor double precision not null default 1 check (split_factor > 0),
  source text not null check (source in ('marketstack_eod', 'closes_daily', 'universe_bars')),
  run text not null,
  old_close double precision,
  old_volume double precision,
  added_at timestamptz not null default now(),
  primary key (symbol, day)
);
create index if not exists history_fills_run on history_fills (run);
revoke all on history_fills from public;
create table if not exists history_gaps (
  symbol text primary key,
  missing date[] not null,
  wrong integer not null default 0,
  wrong_first date,
  wrong_last date,
  refused integer not null default 0,
  checked_at timestamptz not null default now()
);
revoke all on history_gaps from public;
-- The exchange and currency Marketstack sends with each daily row, kept from now on (null on older rows). Nullable, no
-- default: no stored row is rewritten.
alter table marketstack_eod add column if not exists exchange text;
alter table marketstack_eod add column if not exists currency text;
-- universe_fixes: closes in the Screener's packs (universe_bars) that were copied from Marketstack at another price than
-- the site's own daily close, with the old value, so a run can be taken back.
create table if not exists universe_fixes (
  symbol text not null,
  day date not null,
  old_close double precision not null,
  old_volume double precision,
  new_close double precision not null check (new_close > 0),
  source text not null,
  run text not null,
  added_at timestamptz not null default now(),
  primary key (run, symbol, day)
);
revoke all on universe_fixes from public;
