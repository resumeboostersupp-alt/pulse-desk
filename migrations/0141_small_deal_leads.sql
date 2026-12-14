-- Small-company deals, keyword discovery (owneryes, owner 2026-12-14: "There must be deals use strategic investments and
-- partnerships as example key words"). Additive only.
--   small_deal_leads   candidates found by a deal phrase: a filing from the SEC's full-text search whose filer is a band
--                      company (kind 'filing'), or a stored headline naming one (kind 'news'). The phrase finds the
--                      filing; the reader reads it and the classifier decides the class, as for every other filing.
--   small_deals.found_by   'keyword' when the reader read the filing because a phrase found it; null for the reader's
--                      own walk (the daily index and each company's filing list). Register 2026-12-14-smalldeals-keyword-
--                      discovery: the forward test reports both populations apart.
create table if not exists small_deal_leads (
  id text primary key,
  kind text not null check (kind in ('filing', 'news')),
  symbol text not null,
  cik text,
  accession text,
  form text,
  day date not null,
  phrase text not null,
  url text not null,
  title text,
  source text not null,
  items text,
  joined_by text,
  first_seen timestamptz not null default now()
);
create index if not exists small_deal_leads_kind_day on small_deal_leads (kind, day desc);
create index if not exists small_deal_leads_symbol on small_deal_leads (symbol, day desc);
create index if not exists small_deal_leads_accession on small_deal_leads (accession);
revoke all on small_deal_leads from public;
alter table small_deals add column if not exists found_by text;
