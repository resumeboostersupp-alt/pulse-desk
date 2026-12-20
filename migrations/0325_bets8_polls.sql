-- bets8 (2026-12-20; owner: "keep upgrading kalshi and polymarket to give us the best edges on bets"). Additive only:
-- two new tables, no change to an existing one. Both are append-only (on conflict nothing is rewritten), so a politics
-- calibration (poll average against approval and generic-ballot ladders) can later be registered on what the site
-- actually held each day, not on a list re-read after the fact.
--
-- poll_reads   each poll the kept VoteHub read (kv feed:votehub-polls: the newest poll per pollster in the last 30
--              days, approval and generic ballot, partisan and internal polls left out) held, once, with first_seen =
--              the time of the read it first appeared in (when the site could first have known it).
-- poll_daily   per UTC day of a read, poll type, subject and answer: the plain mean of those polls' percentages, how
--              many, and their newest and oldest end dates. The first read of a day is kept.
-- Written by the bets5-verdicts job (/api/jobs?mode=bets5-verdicts, inside the write window) from kv only: no request.
create table if not exists poll_reads (
  source text not null,
  poll_type text not null,
  subject text not null default '',
  pollster text not null,
  end_date date not null,
  population text not null default '',
  answers jsonb not null,
  sample integer,
  first_seen timestamptz not null,
  primary key (source, poll_type, subject, pollster, end_date, population)
);
revoke all on poll_reads from public;

create table if not exists poll_daily (
  day date not null,
  source text not null,
  poll_type text not null,
  subject text not null default '',
  choice text not null,
  pct double precision not null,
  polls integer not null,
  newest date not null,
  oldest date not null,
  read_at timestamptz not null,
  method text not null,
  primary key (day, source, poll_type, subject, choice)
);
revoke all on poll_daily from public;
