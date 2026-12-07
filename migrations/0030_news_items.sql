-- Media round 2 (2026-12-07): one normalised store for every headline the news pipeline reads (news-pipeline.ts,
-- news-pipeline.server.ts). Additive only: a new table and its indexes, nothing else changes.
--   id          FNV hash of the item's link (host + path), so a re-read of the same item is a no-op
--   source      the NEWS_SOURCES id; lane its group (press, regulator, markets, crypto)
--   title       the headline; snippet at most 300 characters of the item's own summary (never the article)
--   title_norm  the headline's words, for grouping syndicated copies (same words within 24 hours share a cluster)
--   published   the feed's time when believable, else null; fetched when this site first saw it
--   tickers     tagged listings; tags the same with confidence (high/medium) and how; coins, sectors, kinds (event rules)
--   dilutive    an offering that adds shares
-- Rows older than 180 days are removed by the collector step. Read by the News tab, the asset panel and the forward
-- record 2026-12-07-news-press-events-forward (which keeps its own rows in kv, so pruning here never changes it).
create table if not exists news_items (
  id text primary key,
  source text not null,
  lane text not null,
  url text not null,
  title text not null,
  title_norm text not null,
  snippet text not null default '',
  published timestamptz,
  fetched timestamptz not null default now(),
  tickers text[] not null default '{}',
  tags jsonb not null default '[]'::jsonb,
  coins text[] not null default '{}',
  sectors text[] not null default '{}',
  kinds text[] not null default '{}',
  dilutive boolean not null default false,
  cluster text not null
);
create index if not exists news_items_fetched on news_items (fetched desc);
create index if not exists news_items_tickers on news_items using gin (tickers);
create index if not exists news_items_coins on news_items using gin (coins);
create index if not exists news_items_cluster on news_items (cluster);
create index if not exists news_items_title_norm on news_items (title_norm, fetched);
