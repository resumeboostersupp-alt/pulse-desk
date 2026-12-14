-- IPOs and lock-ups for the Catalysts tab (catalysts6, owner 2026-12-14: "Let's upgrade our catalysts tabs ...").
-- Additive only. Written by the collector step "catalysts6 ipos" (src/lib/catalysts6/ipos.server.ts) from the SEC's
-- daily form index and each filer's own filing list (data.sec.gov submissions); nothing else writes them.
--   ipo_filings    one row per filing the daily index lists under an IPO form (424B4, EFFECT, S-1, F-1, amendments),
--                  for every filer, kept as the index gave it.
--   ipo_companies  one row per filer that filed a 424B4 or an EFFECT notice: whether its first final prospectus was an
--                  IPO (classifyIpo: an S-1/F-1 on file, no earlier 424B4, no earlier annual report), the ticker the
--                  SEC lists for it, the pricing day and the day its registration was declared effective.
create table if not exists ipo_filings (
  accession text primary key,
  cik text not null,
  company text not null,
  form text not null,
  filed date not null,
  first_seen timestamptz not null default now()
);
create index if not exists ipo_filings_cik on ipo_filings (cik, filed desc);
create index if not exists ipo_filings_form_day on ipo_filings (form, filed desc);
revoke all on ipo_filings from public;
create table if not exists ipo_companies (
  cik text primary key,
  company text not null,
  ticker text,
  exchange text,
  priced date,
  effective date,
  accession text,
  ipo boolean,
  why text,
  checked_at timestamptz,
  first_seen timestamptz not null default now()
);
create index if not exists ipo_companies_priced on ipo_companies (priced);
revoke all on ipo_companies from public;
