-- Small-company deals, the forward test's entries (smalldeals-4, 2026-12-14; register 2026-12-14-smalldeals-forward).
-- Additive only.
--
-- small_deal_entries  one row per stored deal looked at by the forward test: its arm (S strategic firm, F financing,
--                     S-possible strategic possible, reported only), the entry session (the first close after the filing
--                     became public), the entry close and where it came from, the benchmark fund's close that session,
--                     the session's dollar volume (for the cost), the classifier rules version, and when a deal does not
--                     enter, why (status). Written by the "small deal prices" step from the site's own stores (no outside
--                     request). Insert-only: a row is never rewritten.
-- Numbered 0128: integrator head's newest is 0126 and the dividends patch in flight holds 0127; renumber at merge if needed.
create table if not exists small_deal_entries (
  accession text primary key,
  symbol text not null,
  arm text,
  status text not null,
  entry_day date not null,
  entry_close double precision,
  entry_source text,
  benchmark text not null,
  bench_close double precision,
  dollar_volume double precision,
  cls text not null,
  confidence text not null,
  accepted_at timestamptz,
  rules text not null,
  first_seen timestamptz not null default now()
);
create index if not exists small_deal_entries_day on small_deal_entries (entry_day, status);
revoke all on small_deal_entries from public;
