-- sig24 (2026-12-30): the stored long price history (marketstack_bars, marketstack_eod) lacks whole sessions for many
-- listings. Additive only: no stored row is changed.
-- history_fills: a session's close the site already held in another store, in the pack's own terms (as traded, before
-- later splits), with the store it came from and the run that added it. Deleting a run's rows undoes it.
-- history_gaps: per listing, the exchange sessions its stored history still lacks between its first and last day.
create table if not exists history_fills (
  symbol text not null,
  day date not null,
  close double precision not null check (close > 0),
  volume double precision,
  split_factor double precision not null default 1 check (split_factor > 0),
  source text not null check (source in ('marketstack_eod', 'closes_daily', 'universe_bars')),
  run text not null,
  added_at timestamptz not null default now(),
  primary key (symbol, day)
);
create index if not exists history_fills_run on history_fills (run);
revoke all on history_fills from public;
create table if not exists history_gaps (
  symbol text primary key,
  missing date[] not null,
  checked_at timestamptz not null default now()
);
revoke all on history_gaps from public;
