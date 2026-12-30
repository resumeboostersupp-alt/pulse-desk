-- rise3-a (2026-12-30): the days and kinds of each company's SEC filings from 2011 to 2018, one packed row a company, so
-- sec_filings (near its size cap) does not grow. Additive only. Written by the collector step "filings before 2019",
-- which is off until the owner switches it on (src/lib/rise/early.server.ts). A row whose `why` is not null is a company
-- not read in full: its body is empty and it must never be shown as a company with no filings.
create table if not exists early_filings (
  cik text primary key,
  pages_listed integer,
  pages_read integer not null default 0,
  tries integer not null default 1,
  why text,
  whole_2019 boolean not null default false,
  n integer not null default 0,
  body text not null default '',
  read_at timestamptz not null default now()
);
revoke all on early_filings from public;
