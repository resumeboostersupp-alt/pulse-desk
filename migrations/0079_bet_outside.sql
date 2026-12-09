-- betsmedia2 2026-12-09: "What outside sources say" and a fuller "What the media is saying" on every Kalshi and
-- Polymarket event (src/lib/bet-outside/*, src/lib/bet-media/*). Additive only: four new tables and two new columns,
-- nothing existing changes.
--
--   crowd_markets    the other crowds' open markets (Manifold's public lists, PredictIt's feed): wording, link, chance,
--                    answers with their chances, traders, close and as-of times. Rewritten by the bets run's step; rows
--                    not seen for three days are removed. Question wording and prices only.
--   bet_outside      the current outside reading of an event that has a same-question figure or a labelled proxy (one
--                    row per exchange and event). Rewritten by the step; a page view only reads it.
--   bet_media_log    the nightly review sample: a few shown (event, headline) and (event, outside market) pairs a day,
--                    written once, for a person to label later. This is the matcher's out-of-sample record.
--   bet_news_asks    one row per per-event news search sent to a rationed search API (GNews): the day, the event and
--                    the query, so the daily allowance is counted in the database and an event is not searched twice
--                    inside its interval.
--   bet_news.lane    which kind of source a stored headline came from ('feed', 'official', 'search', 'markets').
--   bet_media.background  whether the stored reading holds only labelled background (no on-question story).
create table if not exists crowd_markets (
  source text not null,
  id text not null,
  question text not null,
  url text not null,
  type text not null default 'binary',
  chance double precision,
  answers jsonb,
  answers_at timestamptz,
  traders integer,
  closes_at timestamptz,
  as_of timestamptz,
  fetched timestamptz not null default now(),
  primary key (source, id)
);
create index if not exists crowd_markets_fetched on crowd_markets (fetched);
revoke all on crowd_markets from public;

create table if not exists bet_outside (
  venue text not null,
  event_id text not null,
  at timestamptz not null default now(),
  read jsonb not null,
  primary key (venue, event_id)
);
revoke all on bet_outside from public;

create table if not exists bet_media_log (
  day date not null,
  kind text not null,
  venue text not null,
  event_id text not null,
  item text not null,
  subject text not null default '',
  family text not null default '',
  payload jsonb not null,
  versions text not null default '',
  at timestamptz not null default now(),
  primary key (day, kind, venue, event_id, item)
);
revoke all on bet_media_log from public;

create table if not exists bet_news_asks (
  source text not null,
  day date not null,
  venue text not null,
  event_id text not null,
  query text not null default '',
  status integer,
  items integer not null default 0,
  at timestamptz not null default now(),
  primary key (source, venue, event_id, day)
);
create index if not exists bet_news_asks_day on bet_news_asks (source, day);
revoke all on bet_news_asks from public;

alter table bet_news add column if not exists lane text not null default 'feed';
alter table bet_media add column if not exists background boolean not null default false;
