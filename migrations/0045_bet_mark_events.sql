-- Math fix 2026-12-07: which question (the exchange's event) each written-down bet is an outcome of. The "most sure to
-- win" record groups its standard error by question, since one question's outcomes settle together; bet_marks has no
-- event id and a settled bet's row in `bets` is removed two days after it is last seen. Written beside each day's
-- marks from then on; filled here from what is still stored. One row per bet, never edited.
create table if not exists bet_mark_events (
  venue text not null,
  id text not null,
  event_id text not null,
  primary key (venue, id)
);
revoke all on bet_mark_events from public;
insert into bet_mark_events (venue, id, event_id)
  select distinct on (m.venue, m.id) m.venue, m.id, b.event_id from bet_marks m join bets b on b.venue = m.venue and b.id = m.id
  order by m.venue, m.id
  on conflict do nothing;
insert into bet_mark_events (venue, id, event_id)
  select distinct on (o.venue, o.id) o.venue, o.id, o.event_id from outside_marks o
  where exists (select 1 from bet_marks m where m.venue = o.venue and m.id = o.id)
  order by o.venue, o.id, o.day desc
  on conflict do nothing;
insert into bet_mark_events (venue, id, event_id)
  select distinct on (o.venue, o.id) o.venue, o.id, o.event_id from outside_observations o
  where exists (select 1 from bet_marks m where m.venue = o.venue and m.id = o.id)
  order by o.venue, o.id, o.day desc
  on conflict do nothing;
