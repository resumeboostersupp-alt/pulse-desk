-- The data foundation, stage C (datafound, 2026-12-13; research/datafound-plan.md stage C). Additive only.
-- History stores for data the site reads today and then loses or never keeps, and two joined views.
--
-- sec_filings       one row per filing from the SEC's per-company filing list (data.sec.gov/submissions), as the site
--                   already reads it (cheap context, insider filings) plus a paced backfill for the scan's companies
--                   (src/lib/history/sec-filings.server.ts). Selected forms only (8-K, 4, 10-Q, 10-K, 6-K, 20-F, S-1,
--                   S-3, 424B, SC 13D/G and their amendments), filed since 2019. accepted_at is the SEC's acceptance
--                   time: the moment the filing became public, which is what a price-reaction join needs.
-- insider_trades    every Form 4 transaction the site has parsed, one row each, kept (the per-company kv copy holds
--                   only the 12 newest filings).
-- halts             every trading halt the Nasdaq Trader feed showed, copied from the estimates rows (which are
--                   deleted 60 days after they are first seen) into a store that keeps them.
-- short_interest_reports  every FINRA short-interest report the site read, one row per settlement date and symbol,
--                   copied from kv (which keeps the newest six reports) before a report is dropped.
-- fails_to_deliver  the SEC's twice-monthly fails-to-deliver files, the scan's stocks only.
-- filing_reactions  J1 (register 2026-12-13-datafound-j1-filing-reaction): each 8-K item 2.02 (results) filing with
--                   its reaction session and that session's return and SPY's.
-- insider_short_join (view)  J2: each open-market insider buy or sell with the latest short-interest report settled
--                   on or before the trade day.
create table if not exists sec_filings (
  cik text not null,
  accession text not null,
  form text not null,
  filed date not null,
  accepted_at timestamptz,
  accepted_raw text,
  report_date date,
  items text not null default '',
  primary_doc text not null default '',
  first_seen timestamptz not null default now(),
  primary key (accession)
);
create index if not exists sec_filings_cik on sec_filings (cik, filed desc);
create index if not exists sec_filings_form on sec_filings (form, filed);
create table if not exists insider_trades (
  accession text not null,
  seq integer not null,
  symbol text not null,
  cik text,
  filed date,
  owner text not null default '',
  role text not null default '',
  trade_day date,
  code text not null,
  acquired boolean,
  shares double precision,
  price double precision,
  owned_after double precision,
  direct boolean,
  plan boolean,
  first_seen timestamptz not null default now(),
  primary key (accession, seq)
);
create index if not exists insider_trades_symbol on insider_trades (symbol, trade_day);
create table if not exists halts (
  symbol text not null,
  halt_at text not null,
  code text not null default '',
  market text not null default '',
  name text not null default '',
  resume_quote text,
  resume_trade text,
  first_seen timestamptz not null,
  copied_at timestamptz not null default now(),
  primary key (symbol, halt_at)
);
create index if not exists halts_day on halts (halt_at);
create table if not exists short_interest_reports (
  settle_date date not null,
  symbol text not null,
  short_shares double precision,
  previous_shares double precision,
  avg_daily_volume double precision,
  days_to_cover double precision,
  first_seen timestamptz,
  primary key (settle_date, symbol)
);
create index if not exists short_interest_reports_symbol on short_interest_reports (symbol, settle_date);
create table if not exists fails_to_deliver (
  settle_day date not null,
  symbol text not null,
  cusip text not null default '',
  quantity double precision not null,
  price double precision,
  file text not null,
  primary key (settle_day, symbol, cusip)
);
create index if not exists fails_to_deliver_symbol on fails_to_deliver (symbol, settle_day);
create table if not exists filing_reactions (
  accession text primary key,
  symbol text not null,
  accepted_at timestamptz not null,
  session date not null,
  ret double precision,
  spy_ret double precision,
  computed_at timestamptz not null default now()
);
create or replace view insider_short_join as
  select t.accession, t.seq, t.symbol, t.trade_day, t.code, t.shares, t.price, t.role,
         s.settle_date, s.short_shares, s.days_to_cover
  from insider_trades t
  left join lateral (
    select r.settle_date, r.short_shares, r.days_to_cover from short_interest_reports r
    where r.symbol = t.symbol and r.settle_date <= t.trade_day order by r.settle_date desc limit 1
  ) s on true
  where t.code in ('P', 'S');
revoke all on sec_filings from public;
revoke all on insider_trades from public;
revoke all on halts from public;
revoke all on short_interest_reports from public;
revoke all on fails_to_deliver from public;
revoke all on filing_reactions from public;
revoke all on insider_short_join from public;
