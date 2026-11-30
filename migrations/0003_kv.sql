-- Small computed results the collector refreshes and pages read, such as the
-- current top tenth for each stock-selection rule.
create table if not exists kv (
  key text primary key,
  value jsonb not null,
  at timestamptz not null default now()
);
