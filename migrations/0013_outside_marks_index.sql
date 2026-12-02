-- The forward record is read in order of time; without this the read sorts the whole table on every page.
create index if not exists outside_marks_at on outside_marks (at, venue, id, source);
