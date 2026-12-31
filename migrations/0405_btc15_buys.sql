-- card5 (2026-12-31; register 2026-12-31-card5-btc15-after-fees-forward): would buying Kalshi's 15-minute Bitcoin question by our own
-- chance have paid after fees? Additive only: one new table. Written by src/lib/card5/record.server.ts, which is OFF until switched on
-- (/api/jobs?mode=btc15-buys-on). One row a window, called or not, written once and never changed. No row holds how a window ended.
-- p: our chance of "up", copied from the window's btc15 row; it never takes a price as input. first_: Kalshi's bid and ask with the
-- number on offer at that write. later_: the same market asked again 20 to 120 seconds on, only where the first price called for a buy.
-- About 48 rows a day, under 10,000 in all; kept until 90 days after its judge's day (2027-07-08).
create table if not exists btc15_buys (
  version text not null,
  ticker text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  made_at timestamptz not null,
  p double precision not null,
  line double precision,
  strike double precision,
  first_bid double precision,
  first_ask double precision,
  first_bid_size double precision,
  first_ask_size double precision,
  first_at timestamptz not null,
  side text check (side in ('yes', 'no')),
  why text,
  pay_up_to double precision,
  later_bid double precision,
  later_ask double precision,
  later_bid_size double precision,
  later_ask_size double precision,
  later_at timestamptz,
  price double precision,
  fee double precision,
  primary key (version, ticker)
);
create index if not exists btc15_buys_starts on btc15_buys (starts_at);
revoke all on btc15_buys from public;
