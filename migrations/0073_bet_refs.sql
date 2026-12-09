-- betsmodel 2026-12-08: a reference chance for Kalshi and Polymarket bets from sources outside the two exchanges, and
-- the mismatches it flags (src/lib/bet-models/*). Additive only: two new tables, nothing existing changes.
-- Registered as 2026-12-08-bm-flags-{crypto,fed,econ,weather,sports}-forward before either table existed.
--
--   bet_refs       one row per bet, family and UTC day (the day's first reference): the reference chance for Yes with
--                  its range, how it was made, each source's own chance (arms), the inputs in plain words, the source's
--                  as-of time, and the exchange's bid and ask of the same moment. Never edited.
--   bet_ref_flags  the FIRST flag ever written for a bet in a family: the side, the price paid, the fee, the cost, the
--                  reference and its range at that moment. Never edited; graded from bet_results.
create table if not exists bet_refs (
  venue text not null,
  id text not null,
  family text not null,
  day date not null,
  at timestamptz not null default now(),
  event_id text not null default '',
  event text not null default '',
  outcome text not null default '',
  url text not null default '',
  p double precision not null,
  low double precision not null,
  high double precision not null,
  arms jsonb not null default '[]'::jsonb,
  inputs jsonb not null default '[]'::jsonb,
  source_as_of text not null default '',
  bid double precision,
  ask double precision,
  fee_rate double precision,
  quote_at timestamptz,
  closes_at timestamptz,
  test_id text not null default '',
  primary key (venue, id, family, day)
);
create index if not exists bet_refs_at on bet_refs (at);
revoke all on bet_refs from public;

create table if not exists bet_ref_flags (
  venue text not null,
  id text not null,
  family text not null,
  at timestamptz not null default now(),
  event_id text not null default '',
  event text not null default '',
  outcome text not null default '',
  url text not null default '',
  side text not null,
  price double precision not null,
  fee double precision not null,
  cost double precision not null,
  p double precision not null,
  low double precision not null,
  high double precision not null,
  edge double precision not null,
  edge_near double precision not null,
  bid double precision,
  ask double precision,
  closes_at timestamptz,
  test_id text not null default '',
  primary key (venue, id, family)
);
create index if not exists bet_ref_flags_closes on bet_ref_flags (closes_at);
revoke all on bet_ref_flags from public;
