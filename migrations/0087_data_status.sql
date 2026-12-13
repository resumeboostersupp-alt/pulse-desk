-- The data-status store (datafound stage A, 2026-12-13). Additive only: nothing existing is changed or rewritten.
--
-- data_status   one row per dataset per check: the collector's "data status" step (src/lib/data-status/run.server.ts)
--               reads each dataset of the registry (src/lib/data-status/registry.ts) about once an hour and writes what
--               it found, so the history of each dataset's health is itself kept (how long a store was late, when its
--               coverage fell). Rows are small (about 40 a pass); nothing deletes them in this patch.
--   dataset       the registry id, e.g. "screen-days"
--   checked_at    when the step read it
--   state         fresh | late | stopped | waiting | empty | unread (the probe itself failed)
--   newest_at     the newest time the dataset holds (a row's time, a kv copy's time, or a session day at 00:00 UTC)
--   age_hours     hours from newest_at to checked_at
--   lag           sessions behind for a session-ruled dataset, else null
--   coverage_n    how many of the denominator have a row for the newest period (null when not measured)
--   coverage_of   the denominator (null when not measured)
--   findings      [{ id, level, text }]: the validity rules that found something (empty when none did)
create table if not exists data_status (
  id bigserial primary key,
  dataset text not null,
  checked_at timestamptz not null default now(),
  state text not null,
  newest_at timestamptz,
  age_hours double precision,
  lag integer,
  coverage_n integer,
  coverage_of integer,
  findings jsonb not null default '[]'::jsonb
);
create index if not exists data_status_dataset_at on data_status (dataset, checked_at desc);
create index if not exists data_status_at on data_status (checked_at);
revoke all on data_status from public;
