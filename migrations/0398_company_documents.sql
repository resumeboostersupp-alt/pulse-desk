-- earn6 (2026-12-30; register 2026-12-30-earn6-company-trends and 2026-12-30-earn6-document-words): trends in company documents.
-- Additive only: two new tables, both empty until their switch is on.
-- company_figures   one row a company: the first-filed figures of its quarters since the end of 2019, taken from the SEC file the
--                   site already downloads for its stock page. No request of its own. Written by src/lib/trends/store.server.ts.
--   rows    [filed day, period end, twelve-month sales by heading, values in FIGURE_KEYS order (src/lib/trends/figures.ts)]
-- report_words      one row a yearly or quarterly report read for its words: counts, shares and short passages, never a whole
--                   text. Written by src/lib/trends/words.server.ts.
--   n       sentences by section, how many are new against the last four reports, how many of the newest one's are gone, and
--           sentences by subject ("happened" and "could happen" apart)
--   passages  at most 12, each at most 300 characters: [section, subject or null, "new" | "said", sentence]
--   hashes  the sentences of the two compared sections, four bytes each; kept for a company's newest four reports only
create table if not exists company_figures (
  cik text primary key,
  symbol text not null,
  version smallint not null,
  quarters smallint not null,
  last_end date not null,
  rows jsonb not null,
  read_at timestamptz not null default now()
);
create table if not exists report_words (
  accession text primary key,
  cik text not null,
  form text not null,
  filed date not null,
  version smallint not null,
  status text not null check (status in ('done', 'aside')),
  why text,
  compared smallint,
  n jsonb,
  passages jsonb,
  hashes bytea,
  read_at timestamptz not null default now()
);
create index if not exists report_words_cik on report_words (cik, filed desc);
revoke all on company_figures from public;
revoke all on report_words from public;
