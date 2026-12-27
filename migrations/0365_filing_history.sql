-- buys2 (2026-12-27): each company's figures as they were known on every day it filed, from June 2009 on (register
-- 2026-12-27-buys2-history-source-addendum). Additive only: one new table, nothing existing changes.
--
--   filing_history  one row a company. rows: [[day, period end, [values]], ...] oldest first, the values in the order of
--                   HISTORY_KEYS (src/lib/filings/history.ts, version fh1). day is the day the figures were FILED; a
--                   restated figure appears from the day it was filed and never earlier. Computed in GitHub Actions
--                   (scripts/filings-features.mjs) from the same companyfacts file the filings reader already reads.
-- Written only while the owner's switch is on (/api/jobs?mode=filings-history-on). Size cap in code: 150 MB.
create table if not exists filing_history (
  cik text primary key,
  version text not null,
  days integer not null,
  first_day date,
  last_day date,
  rows jsonb not null default '[]'::jsonb,
  read_at timestamptz not null default now()
);
revoke all on filing_history from public;
