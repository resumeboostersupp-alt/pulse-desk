-- Small-company deals (smalldeals stage B, 2026-12-13; owner: strategic investments in small companies, perks and cons
-- of each deal, stocks from $0.01 to $5). Additive only: nothing existing is changed.
--
-- small_deals        one row per SEC filing read as a possible deal in a band company (8-K with item 1.01 or 3.02, a
--                    foreign issuer's 6-K, Form D, Schedule 13D), with its class (strategic, financing, insider,
--                    commercial, other), the reasons, the terms read from the paper (each with its quoted sentence), the
--                    company's figures and Under $10 risk flags as they stood when it was read, and the close before the
--                    filing. Written only by the "small deals" step, OFF until the owner switches it on
--                    (/api/jobs?mode=smalldeals-on). Insert-only, keyed by the SEC accession number. No raw filing text.
-- small_deal_prices  the close of each recorded deal's stock and of the benchmark funds, one row per symbol and session,
--                    from the site's own stores (the Under $10 wide list, closes_daily): the forward test's prices.
-- Numbered 0091: main's newest is 0090; renumber at merge if another patch took it.
create table if not exists small_deals (
  accession text primary key,
  symbol text not null,
  cik text not null,
  form text not null,
  filed date not null,
  accepted_at timestamptz,
  items text not null default '',
  cls text not null,
  confidence text not null,
  reasons jsonb not null default '[]'::jsonb,
  counterparty text,
  terms jsonb not null default '{}'::jsonb,
  numbers jsonb not null default '{}'::jsonb,
  company jsonb not null default '{}'::jsonb,
  docs jsonb not null default '[]'::jsonb,
  prior_close double precision,
  prior_close_day date,
  sector text,
  benchmark text not null default 'IWM',
  rules text not null,
  first_seen timestamptz not null default now()
);
create index if not exists small_deals_filed on small_deals (filed desc, cls);
create index if not exists small_deals_symbol on small_deals (symbol, filed desc);
create table if not exists small_deal_prices (
  symbol text not null,
  day date not null,
  close double precision not null,
  source text not null default '',
  first_seen timestamptz not null default now(),
  primary key (symbol, day)
);
revoke all on small_deals from public;
revoke all on small_deal_prices from public;
