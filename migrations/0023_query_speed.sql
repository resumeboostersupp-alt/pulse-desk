-- Database audit 2026-12-05: the bets table had been read end to end about 222,000 times (18.6 billion rows read),
-- and sorts had spilled 520 GB to temporary files. Additive only: nothing is dropped and no row changes.

-- "How old is the newest bet" (health, the bets status line, the exchange passes) read every row for max(seen_at).
create index if not exists bets_seen on bets (seen_at);
-- Lookups by bet id alone (mispriced, the outside ledger) could not use the (venue, id) key.
create index if not exists bets_id on bets (id);

-- Sorts and groupings over the bets list spilled to disk at the 4 MB default. Owner role only; skipped if refused.
do $$
begin
  execute format('alter role %I set work_mem = %L', current_user, '16MB');
exception when others then
  raise notice 'work_mem not changed: %', sqlerrm;
end $$;

-- Per-statement timing for the next audit. Skipped if the host does not allow it.
do $$
begin
  create extension if not exists pg_stat_statements;
exception when others then
  raise notice 'pg_stat_statements not added: %', sqlerrm;
end $$;
