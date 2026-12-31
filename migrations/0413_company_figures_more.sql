-- earn8 (2026-12-31; register 2026-12-31-earn8-number-trends): six more figures of each quarter, for the trends of a company's own
-- numbers. Additive only: one new table, empty until its switch (number-figures) is on.
-- company_figures_more   one row a company, taken from the SEC file the site already downloads for its stock page. No request of its
--                        own. Written by src/lib/trends/numbers.server.ts, which stops at 12 MB.
--   rows    [filed day, period end, values in MORE_KEYS order (src/lib/trends/figures-more.ts)]
create table if not exists company_figures_more (
  cik text primary key,
  symbol text not null,
  version smallint not null,
  rows jsonb not null,
  read_at timestamptz not null default now()
);
revoke all on company_figures_more from public;
