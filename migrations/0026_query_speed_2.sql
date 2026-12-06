-- Database health 2026-12-06, second pass. Additive only: nothing is dropped and no row changes.

-- The forward record's run reads today's rows of outside_seen (where day = current_date) on every run, and the health
-- picture counts them; its key (venue, event_id, day) cannot find one day's rows, so each read walked the table.
create index if not exists outside_seen_day on outside_seen (day);
-- The same run asks which of its candidates were read on any earlier day (where event_id = any(...)), with no venue.
create index if not exists outside_seen_event on outside_seen (event_id);
