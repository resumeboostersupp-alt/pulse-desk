-- pipeline3 (2026-12-20). Additive only: one new table.
--
-- health_callers   who asks /api/health, counted by the hour: the kind of answer asked for (chip, plain, detail) and
--                  the kind of caller from its request headers alone (the site's own pages, a GitHub job, a search
--                  engine or other robot, a command-line client, another browser, unknown). Counts only: no address,
--                  no browser id, no user agent text is stored. Each server instance adds its counts at most every
--                  ten minutes (src/lib/health-callers.ts). Kept like the rest of the store.
create table if not exists health_callers (
  hour timestamptz not null,
  kind text not null,
  caller text not null,
  n integer not null,
  primary key (hour, kind, caller)
);
revoke all on health_callers from public;
