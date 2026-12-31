-- kpm171 (2026-12-31; register 2026-12-31-kpm171-listings-that-leave): which listings left the stored list of open bets, when and by
-- which door. Additive only: one new table. Written by src/lib/kpm171/gone.server.ts, which is OFF until switched on
-- (/api/jobs?mode=prices-missing-on&what=log). Only listings traded in the last day, one row a listing, written over if it leaves
-- again (times). No price and no result is kept. Rows go after three days: an estimate is 5,000 to 20,000 rows, 2 to 6 MB, not growing.
create table if not exists listings_gone (
  venue text not null check (venue in ('kalshi', 'polymarket')),
  id text not null,
  event_id text not null,
  subject text not null,
  closes_at timestamptz,
  seen_at timestamptz not null,
  left_at timestamptz not null,
  door text not null check (door in ('event read again', 'end of a pass', 'exchange says closed', 'two days unread')),
  times integer not null default 1,
  primary key (venue, id)
);
create index if not exists listings_gone_left on listings_gone (left_at);
revoke all on listings_gone from public;
