-- pipeline3 stage B (2026-12-20). Owner, 2026-12-20, approving the list of storage decisions: "123 and 4" (item 2:
-- drop the unused indexes on universe_names).
--
-- universe_names_name (lower(name) text_pattern_ops, 6.5 MB) is dropped. No query the site runs can use it: the two
-- searches that test lower(name) (universe-wide.server.ts, the every-stock search) put it inside an OR with arms no
-- index serves ("symbol like", "lower(name) like '%x%'"), so their plan is a full read either way; checked with
-- EXPLAIN against every migration on 87,000 rows (research/pipeline3/plan.mjs), and the live statistics show 0 scans.
--
-- universe_names_ms_symbol is KEPT, against the earlier proposal: the listing page's read ("symbol = $1 or symbol =
-- $2 or ms_symbol = $1", universe-wide.server.ts) plans as a BitmapOr over the primary key and this index; without
-- it every listing page would read all 87,000 rows. Its 0 scans meant only that the page had not been opened since
-- the statistics were last reset.
--
-- A DROP INDEX holds the table's lock only for the catalog change (no data is read). CONCURRENTLY cannot run in the
-- one transaction scripts/migrate.mjs applies a file in; the lock wait is capped so a busy collector write cannot
-- hold the deploy or the site behind it.
-- migration-safety: allow drop on universe_names_name: owner yes 2026-12-20 ("123 and 4", item 2); unused by every plan, 6.5 MB on 87k rows
set local lock_timeout = '10s';
drop index if exists universe_names_name;
