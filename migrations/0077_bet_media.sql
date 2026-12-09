-- betsmedia 2026-12-08: "What the media is saying" and "Market sentiment" on every Kalshi and Polymarket event card
-- (src/lib/bet-media/*). Additive only: three new tables, nothing existing changes.
-- Registered as 2026-12-08-bet-media-forward before any of these tables existed.
--
--   bet_news         general-news headlines read for the event cards from the sources in bet-media/sources.ts (official
--                    feeds; outlets' public RSS only where their terms allow, off until then). Headline, outlet, time and
--                    link ONLY: no summary and no article text is kept. id is a hash of the link, so a re-read is a
--                    no-op. Rows older than 90 days are removed by the step.
--   bet_media        the current media reading of an event (one row per exchange and event that has any matched,
--                    good-enough story): counts, tone, the headlines to show with their match reasons. Rewritten by the
--                    bets run; a page view only reads it.
--   bet_media_marks  the forward record: one row per event and UTC day, written once and never edited, with the
--                    leading outcome's stored quote and the media reading of that moment (and the day's dollars traded
--                    and open interest, which is what "against the last record" on the card is read from).
create table if not exists bet_news (
  id text primary key,
  source text not null,
  outlet text not null,
  url text not null,
  title text not null,
  published timestamptz,
  fetched timestamptz not null default now()
);
create index if not exists bet_news_fetched on bet_news (fetched desc);

create table if not exists bet_media (
  venue text not null,
  event_id text not null,
  at timestamptz not null default now(),
  read jsonb not null,
  primary key (venue, event_id)
);

create table if not exists bet_media_marks (
  venue text not null,
  event_id text not null,
  day date not null,
  subject text not null default '',
  outcome_id text not null,
  price double precision,
  bid double precision,
  ask double precision,
  fee_rate double precision,
  dollars_day double precision,
  open_interest double precision,
  n1 integer not null default 0,
  n7 integer not null default 0,
  n14 integer not null default 0,
  usual double precision,
  tone double precision,
  tone_n integer not null default 0,
  tiers jsonb not null default '{}'::jsonb,
  versions text not null default '',
  at timestamptz not null default now(),
  primary key (venue, event_id, day)
);
create index if not exists bet_media_marks_day on bet_media_marks (day);
