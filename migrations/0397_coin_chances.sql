-- kpm158 (2026-12-30; register 2026-12-30-kpm158-coins-own-chance-forward): our own chance beside the price on open questions
-- about where Bitcoin or Ether ends at a set time. Additive only: one new table. Written by src/lib/kpm158/live.server.ts,
-- which is OFF until switched on (/api/jobs?mode=kpm158-on&what=record).
-- One row a question, written once, 12 to 15 hours before it settles; never edited. lo/hi: "yes" is paid above lo and not above
-- hi. price/price_at: the coin's price behind the chance. outside: another market's chance, where the site holds one, kept only
-- to be compared. side/cost: the flag of the registered rule, empty where there is none. early: closes before the record's first
-- day, never judged. Size: about 100 to 250 rows a day, 1 to 3 MB a month with its index; the writer stops at 40,000 rows
-- (about 12 MB). Rows go 60 days after the last look. How a contract ended is never written here.
create table if not exists coin_chances (
  venue text not null check (venue in ('kalshi', 'polymarket')),
  id text not null,
  at timestamptz not null,
  version text not null,
  coin text not null check (coin in ('BTC', 'ETH')),
  lo double precision,
  hi double precision,
  source text not null check (source in ('cf', 'binance')),
  settles_at timestamptz not null,
  closes_at timestamptz not null,
  early boolean not null,
  price double precision not null,
  price_at timestamptz not null,
  p double precision not null,
  low double precision not null,
  high double precision not null,
  outside double precision,
  outside_at timestamptz,
  bid double precision not null,
  ask double precision not null,
  quote_at timestamptz not null,
  fee_rate double precision,
  side text check (side in ('yes', 'no')),
  cost double precision,
  primary key (venue, id)
);
revoke all on coin_chances from public;
