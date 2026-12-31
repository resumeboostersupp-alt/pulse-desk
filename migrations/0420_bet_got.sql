-- audit34 (2026-12-31; register 2026-12-30-kpm151-where-buys-go-wrong): the price one could get after a BUY. Additive only.
-- bet_got   for each written BUY, and for the second leg of a pair, the first bid and ask stored 1 to 60 minutes after it. Taken
--           from bet_snaps, which are dropped after 30 hours, so it cannot be rebuilt later. No request of its own and no
--           result in it. Written by src/lib/audit34/got.server.ts, which stops at 300,000 rows (about 30 MB).
create table if not exists bet_got (
  venue text not null,
  id text not null,
  buy_at timestamptz not null,
  got_at timestamptz not null,
  bid double precision not null,
  ask double precision not null,
  primary key (venue, id, buy_at)
);
revoke all on bet_got from public;
