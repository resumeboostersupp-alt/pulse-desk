-- Amendment 1 to 2026-12-02-outside-forward: marks written by the audited readers carry rev 2, with how the
-- chance was made. Rows written before it (rev 1) could hold stale quotes and faulty chances and are not scored.
alter table outside_marks add column if not exists rev integer not null default 1;
alter table outside_marks add column if not exists method text not null default '';
alter table outside_marks add column if not exists source_as_of text not null default '';
