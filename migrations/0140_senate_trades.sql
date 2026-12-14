-- Senate Periodic Transaction Reports from eFD (owneryes, 2026-12-14; owner accepted the eFD agreement). Additive only.
-- Own tables, apart from congress_filings / congress_trades, so the registered House tests
-- (2026-12-07-congress-trades-history / -forward, 2026-12-12-congress-lean-forward) keep the population they were
-- registered on. Written only by senate-trades.server.ts on the deployed server (/api/jobs?mode=senate-ptr).
--
-- senate_filings  one row per report listed by eFD's search (report type 11): its id (the page's uuid), e-filed (ptr)
--                 or paper, the filer as eFD names them, the filed day, and the read status.
-- senate_trades   one row per transaction of an e-filed report, as the report states it.
create table if not exists senate_filings (
  id text primary key,
  kind text not null,
  first_name text not null,
  last_name text not null,
  office text not null,
  filed date not null,
  title text,
  status text not null default 'pending',
  rows integer,
  read_at timestamptz,
  first_seen timestamptz not null default now()
);
create index if not exists senate_filings_status on senate_filings (status, filed desc);

create table if not exists senate_trades (
  id text not null,
  n integer not null,
  filer text not null,
  filed date not null,
  tx_date date,
  owner text not null,
  ticker text,
  asset text not null,
  asset_type text not null,
  tx text,
  amount text,
  amount_lo double precision,
  amount_hi double precision,
  comment text,
  first_seen timestamptz not null default now(),
  primary key (id, n)
);
create index if not exists senate_trades_ticker on senate_trades (ticker, filed desc);
create index if not exists senate_trades_filed on senate_trades (filed desc);
revoke all on senate_filings from public;
revoke all on senate_trades from public;
