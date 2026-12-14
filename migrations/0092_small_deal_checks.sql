-- Small-company deals, round 2 (smalldeals-2, 2026-12-14; owner: "there are always company deals"). Additive only.
--
-- small_deal_checks  one row per SEC filing the "small deals" step read and did NOT store as a deal (a routine press
--                    release, a 6-K with no deal words, a filing whose papers could not be read), with why. It keeps the
--                    12-month backfill from reading a filing twice and gives the tab its "filings checked" count.
-- Numbered 0092: main's newest is 0091; renumber at merge if another patch took it.
create table if not exists small_deal_checks (
  accession text primary key,
  cik text not null,
  form text not null,
  filed date not null,
  why text not null,
  checked_at timestamptz not null default now()
);
create index if not exists small_deal_checks_filed on small_deal_checks (filed desc);
revoke all on small_deal_checks from public;
