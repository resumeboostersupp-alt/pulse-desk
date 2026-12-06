-- Database health 2026-12-06: bets is rewritten every exchange pass (about 146,000 rows) and carried 15% dead rows at
-- the audit; the default autovacuum waits for 20% of a table to be dead. These busy tables are cleaned at 5% and
-- re-analysed at 2%, so plans and scans stay lean. Settings only; no row changes.
alter table bets set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02);
alter table bet_marks set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02);
alter table estimates set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02);
alter table kv set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.02);
alter table bet_fields set (autovacuum_vacuum_scale_factor = 0.1);
