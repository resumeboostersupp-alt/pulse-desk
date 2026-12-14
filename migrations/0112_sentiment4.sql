-- sentiment4 (2026-12-14): stance of every matched story toward each bet outcome, read by a language model in GitHub
-- Actions (sentiment-score.yml), kept point in time. Additive only: five new tables, nothing existing changes.
-- Registered first as 2026-12-14-sentiment4-bet-stance-model, -bet-leadlag, -bet-gap and -mood-calibration.
--
--   sent_links       when this site FIRST saw a story linked to an event (the scoring job's pending read stamps it;
--                    never updated). A backtest uses first_seen, never the story's own date, so nothing is known early.
--   sent_bet_stance  one row per (event, outcome, story, model version, claim version): the model's probabilities and
--                    the stance it implies. Append-only: a new model or claim version writes new rows beside the old.
--   sent_runs        lineage: each scoring run's model, pairs asked, scored, failed, time taken, and publish-to-score
--                    latency; Data status and the health alert read it.
--   bet_mood         the current mood of an event (rewritten after each store); a page view only reads it.
--   bet_mood_marks   the forward record: once per event, outcome and UTC day, the mood as it stood at that moment
--                    (written once, never edited). Prices are joined at grading time from bet_ticks / bet_marks with a
--                    time strictly after the mark, so the record cannot see the future.
create table if not exists sent_links (
  venue text not null,
  event_id text not null,
  news_id text not null,
  first_seen timestamptz not null default now(),
  published timestamptz,
  outlet text not null default '',
  matcher text not null default '',
  primary key (venue, event_id, news_id)
);
create index if not exists sent_links_seen on sent_links (first_seen);

create table if not exists sent_bet_stance (
  venue text not null,
  event_id text not null,
  outcome_id text not null default '',
  news_id text not null,
  model text not null,
  claim_version integer not null,
  e_pro real,
  e_con real,
  c_pro real,
  stance text not null check (stance in ('yes', 'no', 'neutral')),
  run_id text not null,
  scored_at timestamptz not null default now(),
  primary key (venue, event_id, outcome_id, news_id, model, claim_version)
);
create index if not exists sent_bet_stance_event on sent_bet_stance (venue, event_id, scored_at);

create table if not exists sent_runs (
  run_id text primary key,
  at timestamptz not null default now(),
  model text not null,
  pairs integer not null default 0,
  scored integer not null default 0,
  failed integer not null default 0,
  ms integer,
  latency_p50_h double precision,
  latency_p90_h double precision,
  note text not null default ''
);

create table if not exists bet_mood (
  venue text not null,
  event_id text not null,
  at timestamptz not null default now(),
  mood jsonb not null,
  primary key (venue, event_id)
);

create table if not exists bet_mood_marks (
  venue text not null,
  event_id text not null,
  outcome_id text not null default '',
  day date not null,
  at timestamptz not null default now(),
  category text not null default '',
  mood jsonb not null,
  versions text not null default '',
  primary key (venue, event_id, outcome_id, day)
);
create index if not exists bet_mood_marks_day on bet_mood_marks (day);

revoke all on sent_links from public;
revoke all on sent_bet_stance from public;
revoke all on sent_runs from public;
revoke all on bet_mood from public;
revoke all on bet_mood_marks from public;
