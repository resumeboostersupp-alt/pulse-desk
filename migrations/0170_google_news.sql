-- media5 (2026-12-14): the site's one Google News reader keeps each search's answer here, shared by every caller (bet
-- questions, the commodity supply watch, NFL role news, the question page). Compact: at most 40 items of title, link,
-- outlet and time per search; rows older than 72 hours are dropped by the reader. The budget lives in api_quota (id
-- 'google-news' and 'google-news:<caller>'); the pause in kv 'google-news-state'. Additive only.
create table if not exists google_news_cache (
  query_key text primary key,
  query text not null,
  asked_at timestamptz not null default now(),
  caller text not null default '',
  status integer not null,
  items jsonb not null default '[]'::jsonb
);
create index if not exists google_news_cache_asked on google_news_cache (asked_at);
revoke all on google_news_cache from public;
