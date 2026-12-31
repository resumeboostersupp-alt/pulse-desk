-- earn13 (2026-12-31; register 2026-12-31-earn13-who-names-whom): the few sentences of a company's report that name another listed company.
-- Additive only: one new table, empty until its switch (report-names) is on.
-- report_names   one row a company for its newest yearly (K) and one for its newest quarterly report (Q), from the text the filings reader
--                reads anyway. No request of its own. Written by src/lib/trends/report-names.server.ts, which stops at 20 MB; a row goes
--                400 days after its report was filed.
--   found   how many sentences of the report name another listed company
--   said    at most five (K) or two (Q): [the name as written, the tickers named, the sentence, at most 400 characters]
create table if not exists report_names (
  cik text not null,
  kind text not null check (kind in ('K', 'Q')),
  accession text not null,
  form text not null,
  filed date not null,
  found integer not null,
  said jsonb not null,
  at timestamptz not null default now(),
  primary key (cik, kind)
);
revoke all on report_names from public;
