-- nextlevel bets 2, 3, 8 (reach, 2026-12-14; owner YES the same day): a private server copy of each family member's
-- watchlist and hand-entered tracked bets, their alert settings, their browser push subscriptions and their alerts
-- outbox (src/lib/reach/). Every row belongs to one person on the family list (the name the family gate signs in).
-- Nothing here is ever in the repository. No exchange account, order or size: a tracked bet is the person's own note
-- of a bet they hold, entered by hand. Additive only.

-- The person's watchlist, as their browser last sent it (the browser list is the source).
create table if not exists person_watch (
  person text not null,
  symbol text not null,
  added_at timestamptz not null default now(),
  primary key (person, symbol)
);
revoke all on person_watch from public;

-- Bets the person holds, entered by hand. `side` is the outcome they hold ('yes' or 'no'); `paid` their own entry price
-- for that side (0 to 1), `contracts` optional. `closes_at`, `event` and `outcome` are copied from the stored list when
-- the bet is added, so the tracker can still name a bet after it leaves the list.
create table if not exists tracked_bets (
  person text not null,
  venue text not null,
  id text not null,
  side text not null check (side in ('yes', 'no')),
  paid double precision check (paid is null or (paid >= 0 and paid <= 1)),
  contracts double precision check (contracts is null or contracts >= 0),
  note text not null default '',
  event text not null default '',
  outcome text not null default '',
  closes_at timestamptz,
  added_at timestamptz not null default now(),
  primary key (person, venue, id, side)
);
create index if not exists tracked_bets_bet on tracked_bets (venue, id);
revoke all on tracked_bets from public;

-- Alert settings. `immediate` lists the alert kinds sent at once (push and the content-free e-mail); every other kind
-- goes to the private feed and My day only. Quiet hours are minutes after midnight in `tz`. `feed_hash` is the
-- SHA-256 of the private feed's token (the token itself is shown once and never kept).
create table if not exists alert_prefs (
  person text primary key,
  immediate jsonb not null default '["range-break","bet-settled"]'::jsonb,
  quiet_from integer not null default 1320 check (quiet_from between 0 and 1439),
  quiet_to integer not null default 420 check (quiet_to between 0 and 1439),
  tz text not null default 'America/New_York',
  feed_hash text,
  feed_made_at timestamptz,
  updated_at timestamptz not null default now()
);
create unique index if not exists alert_prefs_feed on alert_prefs (feed_hash) where feed_hash is not null;
revoke all on alert_prefs from public;

-- Browser push subscriptions. Pushes carry no payload, so the subscription's encryption keys are not kept: only the
-- push service's address for this browser. A subscription the push service says is gone (404/410) is deleted.
create table if not exists push_subs (
  endpoint text primary key,
  person text not null,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fails integer not null default 0
);
create index if not exists push_subs_person on push_subs (person);
revoke all on push_subs from public;

-- One row per alert event per person. `immediate` is fixed when the row is written (from the person's settings);
-- `released_at` is when it was pushed or e-mailed (null while it waits for quiet hours to end, and always null for
-- feed-only events). Rows older than 60 days are removed by the sender.
create table if not exists alert_outbox (
  person text not null,
  id text not null,
  kind text not null,
  symbol text not null default '',
  title text not null,
  body text not null default '',
  immediate boolean not null default false,
  made_at timestamptz not null default now(),
  released_at timestamptz,
  primary key (person, id)
);
create index if not exists alert_outbox_made on alert_outbox (person, made_at desc);
revoke all on alert_outbox from public;
