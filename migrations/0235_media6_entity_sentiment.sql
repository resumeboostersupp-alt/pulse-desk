-- media6 (2026-12-14): each asset's news sentiment as model features, with the time each was known (register
-- 2026-12-14-media6-entity-features-forward). One row per kind, asset and as-of time, written once by the media6
-- features job (/api/jobs?mode=media6-features, media6-features.yml) and never rewritten:
--   as_of     the cut-off: only stories the site had stored (news_items.fetched) at or before it count
--   known_at  when the row was written (a model may use a row only after this time)
--   reader    the stance reader used (rules-v3 until 2026-12-14-media6-scorer passes)
--   level     -100..+100, 7 days, reliability- and novelty-weighted, halved every 72 hours (null under 2 stories)
--   level_prev the same 24 hours before as_of, from what was stored by then; change = level - level_prev
--   surprise  the last 24 hours against the asset's own 30 earlier days, in standard deviations
--   buzz      ln((new stories in 24 h + 1) / (usual a day + 1))
--   drivers   the three stories that moved the level most (headline, link, outlet, time, stance, weight)
-- Additive only.
create table if not exists entity_sentiment_features (
  kind text not null,
  entity text not null,
  as_of timestamptz not null,
  known_at timestamptz not null default now(),
  reader text not null,
  version text not null,
  level double precision,
  level_prev double precision,
  change double precision,
  surprise double precision,
  buzz double precision not null,
  novel_24h int not null default 0,
  usual_per_day double precision not null default 0,
  stories_7d int not null default 0,
  sources_7d int not null default 0,
  adverse_8k_30d int,
  drivers jsonb not null default '[]'::jsonb,
  primary key (kind, entity, as_of)
);
create index if not exists entity_sentiment_features_as_of on entity_sentiment_features (as_of desc);
create index if not exists entity_sentiment_features_entity on entity_sentiment_features (kind, entity, as_of desc);
revoke all on entity_sentiment_features from public;
