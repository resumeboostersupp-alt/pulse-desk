-- proof1 (2027-01-01; register 2027-01-01-proof1-what-happened-to-our-picks: a description, no test is started or changed). Additive
-- only: one new table, nothing existing changes.
-- pick_days  a list of stocks as a visitor saw it, once a session: the word used for a stock on it, and each name with the price
--            shown and the reasons given. Written once and never changed. No later price and no result is in it. seen_at: when the
--            list was worked out (the last time it was, for a list copied late); late: copied after a newer session stood beside it.
--            Written by src/lib/proof1/keep.server.ts, off until switched on.
create table if not exists pick_days (
  list text not null,
  day date not null,
  seen_at timestamptz not null,
  kept_at timestamptz not null default now(),
  late boolean not null default false,
  words text not null,
  n integer not null,
  names jsonb not null,
  primary key (list, day)
);
revoke all on pick_days from public;
