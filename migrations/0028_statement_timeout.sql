-- Database health 2026-12-07: the database had no statement timeout (statement_timeout 0), so one runaway query could
-- hold a connection until the host killed the function. A ceiling of 120 s for the app's own role: the slowest
-- statement the 2026-12-07 read found averaged 16.9 s (fixed in the same round), and no function may run past 300 s.
-- Set on the role, not as a connection option, because a pooled endpoint may refuse startup options; it applies to
-- every new session. A migration that needs longer can say `set local statement_timeout = 0` in its own file.
-- Settings only; no row changes. Owner role only; skipped if refused (the same pattern as work_mem in 0023).
do $$
begin
  execute format('alter role %I set statement_timeout = %L', current_user, '120s');
exception when others then
  raise notice 'statement_timeout not changed: %', sqlerrm;
end $$;
