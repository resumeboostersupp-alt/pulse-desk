-- cause2 (2026-12-30; register 2026-12-30-cause2-when-the-move-began and -what-was-left): when a day's move began and how
-- much of it was left at set times, for days drawn by lot, for the project's own research. Research lane only: on no page, in
-- no log. Additive only: one new table. Written by src/lib/cause/minutes.server.ts, which is OFF until switched on.
--   unit      '<list>:<day>:<part>', one request's stocks: list 1 the days drawn in cause1, 2 the days picked by what could
--             be seen at the time, 3 every other big one-day move. ord: its place in that list, by lot.
--   from_day  the session before; to_day the day. symbols in the order of the body's rows.
--   body      deflated two-byte numbers, column after column (src/lib/cause/minute.ts COLS): changes from the close before,
--             shares and minutes of the day. No price is stored.
--   usable    stock-days with a price before and on the day; requests and bytes: what the unit cost.
--   why       why a unit was set aside; it is not asked for again.
create table if not exists cause_minutes (
  unit text primary key,
  list smallint not null check (list between 1 and 3),
  ord integer not null,
  from_day date not null,
  to_day date not null check (to_day <= date '2026-12-01'),
  symbols text[] not null,
  done boolean not null default false,
  why text,
  usable integer not null default 0,
  requests integer not null default 0,
  bytes integer not null default 0,
  body bytea,
  read_at timestamptz
);
revoke all on cause_minutes from public;
