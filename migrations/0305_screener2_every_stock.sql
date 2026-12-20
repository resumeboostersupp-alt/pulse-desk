-- Every stock in the Screener (screener2, 2026-12-20; owner: "can you add all the stocks we have in the stock screener"
-- and "add as many stock as possible and continue upgrading how we collect and analyze our data"). Additive only: two
-- new tables, no change to an existing one, so no lock on a table the site reads.
--
-- universe_bars   one row a US listing: its daily closes (and the session volumes the free daily read sees) as one
--                 gzipped JSON pack {d: days, c: closes, v: volumes}, at most ~400 calendar days. Written by the
--                 whole-universe Yahoo read (universe-wide.server.ts) from the answers it already receives: the first
--                 read of a listing asks one year in the same request (range=1y, 20 listings a request, the shape the
--                 nightly scan uses), later reads five days; and by the nightly scans' closes and volumes (kv
--                 "day-quotes"), no extra request. long_read: the session a long range was last asked (so it is asked
--                 once, not every day); reseed: a later answer disagreed with the stored closes on the same days (a
--                 split the pack has not seen), so the next read asks the long range again.
-- screener_rows   one row a US listing with a stored close: what the Screener's "Every stock" view lists, filters and
--                 sorts, worked out from the stores above by /api/jobs?screener=build (screener-every.server.ts). Every
--                 figure carries the day of the close it was measured on (day) and where the close came from (source).
--                 Paged reads only: each filter the page offers has an index (all on this new, small table).
create table if not exists universe_bars (
  symbol text primary key,
  first_day date not null,
  last_day date not null,
  n integer not null,
  vols integer not null default 0,
  body bytea not null,
  long_read date,
  reseed boolean not null default false,
  updated_at timestamptz not null default now()
);
revoke all on universe_bars from public;

create table if not exists screener_rows (
  symbol text primary key,
  name text not null default '',
  venue text not null,
  exchange text not null,
  kind text not null,
  cap double precision,
  band text not null,
  close double precision,
  day date,
  source text,
  ret1 double precision,
  ret5 double precision,
  ret20 double precision,
  z double precision,
  rel_vol double precision,
  dollar_vol double precision,
  dv_basis text,
  liquidity text,
  high63 boolean,
  low63 boolean,
  verdict smallint,
  reading text,
  rank double precision,
  bars integer not null default 0,
  why text,
  in_scan boolean not null default false,
  built_at timestamptz not null default now()
);
-- The default view (the newest session, largest first) and its "this week" and "older" neighbours.
create index if not exists screener_rows_day_cap on screener_rows (day desc, cap desc nulls last, dollar_vol desc nulls last);
create index if not exists screener_rows_cap on screener_rows (cap desc nulls last, dollar_vol desc nulls last);
create index if not exists screener_rows_band on screener_rows (band, day);
create index if not exists screener_rows_exchange on screener_rows (exchange, day);
create index if not exists screener_rows_kind on screener_rows (kind, day);
create index if not exists screener_rows_close on screener_rows (close);
create index if not exists screener_rows_rank on screener_rows (rank desc nulls last) where verdict is not null;
create index if not exists screener_rows_z on screener_rows (abs(z) desc nulls last) where z is not null;
create index if not exists screener_rows_ret1 on screener_rows (abs(ret1) desc nulls last) where ret1 is not null;
create index if not exists screener_rows_dv on screener_rows (dollar_vol desc nulls last);
create index if not exists screener_rows_name on screener_rows (lower(name) text_pattern_ops);
create index if not exists screener_rows_sym on screener_rows (symbol text_pattern_ops);
revoke all on screener_rows from public;
