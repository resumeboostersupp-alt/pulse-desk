-- Politicians' trades (2026-12-07, House side). Two new tables, nothing else touched.
--
-- congress_filings: one row per Periodic Transaction Report listed in the House Clerk's yearly index, written when
-- the index is read and updated once when its PDF is read. A PDF is read once and never again: `status` says what
-- came of it ("pending" until read; "text" rows parsed; "scanned" a paper filing's scan with no text, shown with its
-- link; "unreadable" text but no table; "locked" needs a password; "missing" 404). `lines` keeps the extracted
-- text lines (a few KB) so a better parser can re-read a report without asking the House again.
-- congress_trades: one row per transaction line of a report; prices at the trade date and at the first session after
-- the disclosure are filled once by the collector (Yahoo spark) and never changed. Committees, overlap and sectors
-- are worked out when the page is built (they depend on the stored seat snapshots and the site's map, which can change).
--
-- Size: about 500 reports and 5,000 rows a year; a few MB a year. Kept indefinitely (the public record).
-- NON-COMMERCIAL: 5 U.S.C. 13107(c) forbids commercial use of these reports other than by news media; see
-- src/lib/congress-trades.ts.
create table if not exists congress_filings (
  doc_id text primary key,
  chamber text not null default 'house',
  year int not null,
  filer_last text not null,
  filer_first text not null,
  state_dst text not null,
  filing_date date not null,
  bioguide text,
  status text not null default 'pending',
  rows int not null default 0,
  lines jsonb,
  read_at timestamptz,
  listed_at timestamptz not null default now()
);
create index if not exists congress_filings_pending on congress_filings (filing_date desc) where status = 'pending';

create table if not exists congress_trades (
  doc_id text not null references congress_filings (doc_id) on delete cascade,
  n int not null,
  chamber text not null default 'house',
  bioguide text,
  filer text not null,
  state_dst text not null,
  filing_date date not null,
  owner text not null,
  asset text not null,
  ticker text,
  ticker_from text,
  code text,
  asset_type text not null,
  tx text not null,
  tx_date date,
  notified_date date,
  amount text not null,
  amount_lo bigint,
  amount_hi bigint,
  cap_gains boolean,
  filing_status text,
  subholding_of text,
  description text,
  comments text,
  px_trade double precision,
  px_disclosed double precision,
  px_disclosed_day date,
  spy_disclosed double precision,
  priced_at timestamptz,
  -- The forward record (register 2026-12-07-congress-trades-forward): { entryDay, entry, spyEntry, exitDay?, exit?, spyExit? }.
  fwd jsonb,
  primary key (doc_id, n)
);
create index if not exists congress_trades_filing on congress_trades (filing_date desc);
create index if not exists congress_trades_ticker on congress_trades (ticker, filing_date desc) where ticker is not null;
