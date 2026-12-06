-- Database health 2026-12-06: the grouping of open bets into questions (FIELD_RULE_SQL) took about 1.4 s and ran on
-- every bets list load. It is now worked out once per exchange pass and kept here; the list reads this table while it
-- is under two hours old and falls back to working it out live otherwise. Derived data only: safe to empty.
create table if not exists bet_fields (
  venue text not null,
  event_id text not null,
  n int not null,
  field boolean not null,
  at timestamptz not null default now(),
  primary key (venue, event_id)
);
revoke all on bet_fields from public;
