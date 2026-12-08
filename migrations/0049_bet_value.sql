-- Betsvalue 2026-12-08: the Kalshi and Polymarket tabs as a decision page (src/lib/bet-value.ts). Additive only.
-- Everything here is copied from the stored list the bets run has just refreshed: no extra request to either exchange.

-- The listing's fee rate beside each daily mark (Polymarket; Kalshi's fee is its published schedule), so the record and
-- 2026-12-08-favourite-longshot-bands-forward charge the fee the market showed, not one read after the bet has gone.
alter table bet_marks add column if not exists fee_rate double precision;

-- The price path for the event cards' 24-hour line and the "moved in the last hour" list (Kalshi publishes no hour
-- move). One row per stored read of the most traded bets: `at` is the bet's own read time (bets.seen_at), so a bet the
-- refresh did not re-read is not written again. Kept 30 hours (bet-value.server.ts writeValueSnaps).
create table if not exists bet_snaps (
  venue text not null,
  id text not null,
  at timestamptz not null,
  price double precision,
  bid double precision,
  ask double precision,
  primary key (venue, id, at)
);
create index if not exists bet_snaps_at on bet_snaps (at);
revoke all on bet_snaps from public;

-- 2026-12-08-late-favourite-drift-forward: each bet's entry quote (the first stored read 20 to 28 hours before its
-- close) and exit quote (the last stored read 1 to 4 hours before the same close). One row per bet; the entry is never
-- edited, the exit is moved forward while the bet is in its window.
create table if not exists bet_late (
  venue text not null,
  id text not null,
  event_id text not null default '',
  category text not null default '',
  closes_at timestamptz not null,
  entry_at timestamptz not null,
  entry_price double precision not null,
  entry_bid double precision not null,
  entry_ask double precision not null,
  entry_fee_rate double precision,
  exit_at timestamptz,
  exit_price double precision,
  exit_bid double precision,
  exit_ask double precision,
  exit_fee_rate double precision,
  primary key (venue, id)
);
create index if not exists bet_late_closes on bet_late (closes_at);
revoke all on bet_late from public;
