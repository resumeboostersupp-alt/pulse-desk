-- learn7 (2026-12-21; learn7-brief.md item 3): analysts' EPS estimates kept point in time, so estimate revisions can be
-- tested later. No source the site may use gives a revision history (SEC filings carry no estimates; Finnhub's free
-- calendar gives only the current consensus, and its terms bar sharing derived results on a public page; Alpha
-- Vantage's EARNINGS_ESTIMATES has revisions but costs one request a company against the owner's 25 a day). But the
-- collector already reads Alpha Vantage's whole-market EARNINGS_CALENDAR (one request, at most once every 20 hours),
-- which carries each company's current consensus EPS estimate for its next report, and kept only the newest copy.
-- From now on each read also writes, for every US-dollar row, the estimate when it differs from the last one kept for
-- that company and fiscal quarter (the first one too). A revision is a new row, never an overwrite: the series of
-- estimates a company's quarter had, each with the time it was first seen. Additive only: a new table.
create table if not exists eps_estimates (
  symbol text not null,
  fiscal_end date not null,
  seen_at timestamptz not null,
  report_date date not null,
  estimate double precision not null,
  source text not null default 'alpha-vantage-calendar',
  primary key (symbol, fiscal_end, seen_at)
);
revoke all on eps_estimates from public;
