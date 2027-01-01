-- kpm193 (2027-01-01; register 2027-01-01-kpm193-own-chance-share-real): how much of our difference from the price is real. Additive
-- only: one new table. Written by src/lib/kpm193/record.server.ts after each bets run, OFF until switched on
-- (/api/jobs?mode=share-real-on). No request of its own.
-- One row a question of a kind: our first chance that has two usable prices (until then the first with any later price). After that it
-- is never changed but for final_home and final_away. p: our chance of "yes" as first written; plain: the
-- plain version of it, where its record keeps one. bid, ask, price_at: the price beside it then. late_: the first bid and ask stored 1
-- to 360 minutes after it, taken from bet_snaps, which are dropped after 30 hours. asks: what a game's bet is about; final_: the
-- game's final score, copied once the record it comes from has it. How a contract settled is never written here.
-- About 300 to 600 rows a day, 2 to 4 MB a month; the writer stops at 300,000 rows.
create table if not exists share_rows (
  kind text not null,
  venue text not null,
  id text not null,
  unit text not null,
  day date not null,
  at timestamptz not null,
  p real not null,
  plain real,
  bid real,
  ask real,
  price_at timestamptz,
  late_bid real not null,
  late_ask real not null,
  late_at timestamptz not null,
  asks jsonb,
  final_home smallint,
  final_away smallint,
  primary key (kind, venue, id)
);
revoke all on share_rows from public;
