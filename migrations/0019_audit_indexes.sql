-- Audit 2026-12 (data hygiene): indexes for the queries that run on every tick or every page view. Nothing is
-- deleted and no retention changes; these only let the database find rows without walking whole tables.

-- runIfDue reads max(at) on every tick, the health check reads the newest finished run, and the Record tab lists
-- recent runs; until now nothing indexed collector_runs by time.
create index if not exists collector_runs_at on collector_runs (at);

-- The source watch reads max(made_at) for one kind (source-watch.server.ts), the daily health check reads each kind's
-- newest row, and the halts collector deletes by kind and made_at. The (kind, graded_at) index serves neither.
create index if not exists estimates_kind_made on estimates (kind, made_at);

-- kv's text primary key cannot serve LIKE 'prefix:%' unless the database collation is C, so the source watch's
-- age check on 'sec-facts:%' (and the daily report of per-symbol keys) walked the whole table.
create index if not exists kv_key_pattern on kv (key text_pattern_ops);

-- The daily health check counts each kind's overdue rows (graded_at is null and due_at < now() - 3 days); the
-- existing partial index estimates_open (kind, due_at) where graded_at is null serves it, so nothing is added here.
