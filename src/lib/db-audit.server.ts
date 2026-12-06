import type { Sql } from "@/lib/db";

/**
 * A read-only health picture of the database for the owner's audit (2026-12-05): size, the biggest tables with their
 * dead rows, scans and last vacuum, unused and duplicate indexes, tables read mostly by full scans, the slowest and most
 * frequent statements (when pg_stat_statements is installed), open connections and the collector's last runs.
 * Catalog reads only; it changes nothing. Reached only through the secret-guarded /api/collect?only=db-audit.
 */
export async function auditDatabase(sql: Sql): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const run = async (name: string, text: string) => {
    try {
      out[name] = await sql.query(text);
    } catch (error) {
      out[name] = { error: error instanceof Error ? error.message.slice(0, 200) : "failed" };
    }
  };
  await run("server", "select version() as version, pg_size_pretty(pg_database_size(current_database())) as size, pg_database_size(current_database()) as bytes, current_setting('max_connections') as max_connections, current_setting('shared_buffers') as shared_buffers, current_setting('work_mem') as work_mem, current_setting('statement_timeout') as statement_timeout, current_setting('idle_in_transaction_session_timeout') as idle_tx_timeout");
  await run("extensions", "select extname, extversion from pg_extension order by 1");
  await run("tables", "select relname as table, pg_total_relation_size(relid) as total_bytes, pg_relation_size(relid) as heap_bytes, pg_indexes_size(relid) as index_bytes, n_live_tup as live, n_dead_tup as dead, seq_scan, seq_tup_read, idx_scan, n_tup_ins as ins, n_tup_upd as upd, n_tup_del as del, n_tup_hot_upd as hot_upd, last_autovacuum, last_vacuum, last_autoanalyze from pg_stat_user_tables order by pg_total_relation_size(relid) desc limit 40");
  await run("unusedIndexes", "select s.relname as table, s.indexrelname as index, pg_relation_size(s.indexrelid) as bytes, s.idx_scan, i.indisunique as unique, i.indisprimary as primary from pg_stat_user_indexes s join pg_index i on i.indexrelid = s.indexrelid where s.idx_scan < 50 order by pg_relation_size(s.indexrelid) desc limit 30");
  await run("duplicateIndexes", "select indrelid::regclass as table, array_agg(indexrelid::regclass) as indexes from pg_index group by indrelid, indkey::text, coalesce(indexprs::text, ''), coalesce(indpred::text, '') having count(*) > 1");
  await run("seqHeavy", "select relname as table, seq_scan, seq_tup_read, idx_scan, n_live_tup as live, case when seq_scan > 0 then seq_tup_read / seq_scan end as rows_per_seq from pg_stat_user_tables where seq_scan > 0 and n_live_tup > 5000 order by seq_tup_read desc limit 20");
  await run("bloat", "select relname as table, n_dead_tup as dead, n_live_tup as live, round(100.0 * n_dead_tup / greatest(n_live_tup + n_dead_tup, 1), 1) as dead_pct from pg_stat_user_tables where n_dead_tup > 1000 order by n_dead_tup desc limit 20");
  await run("statementsSlowest", "select left(regexp_replace(query, '\\s+', ' ', 'g'), 220) as query, calls, round(total_exec_time) as total_ms, round(mean_exec_time::numeric, 1) as mean_ms, rows from pg_stat_statements where dbid = (select oid from pg_database where datname = current_database()) order by total_exec_time desc limit 25");
  await run("statementsFrequent", "select left(regexp_replace(query, '\\s+', ' ', 'g'), 220) as query, calls, round(mean_exec_time::numeric, 2) as mean_ms from pg_stat_statements where dbid = (select oid from pg_database where datname = current_database()) order by calls desc limit 15");
  await run("statementsReset", "select stats_reset from pg_stat_statements_info");
  await run("indexes", "select tablename as table, indexname as index, indexdef from pg_indexes where schemaname = 'public' and tablename in ('bets', 'bet_marks', 'bet_results', 'estimates', 'kv', 'price_points', 'screen_days', 'outside_seen') order by 1, 2");
  await run("entryDays", "select kind, detail->>'kind' as class, split_part(slot, '|', 1) as day, count(*)::int as n from estimates where kind in ('entry', 'exit') and split_part(slot, '|', 1) >= to_char(now() - interval '8 days', 'YYYY-MM-DD') group by 1, 2, 3 order by 3 desc, 1, 2");
  await run("entriesFailedSince", "select min(at) as first_zero, count(*)::int as runs from collector_runs where note like '%· entries 0 (%' and at > now() - interval '10 days'");
  await run("workMem", "select rolname, rolconfig from pg_roles where rolname = current_user");
  await run("connections", "select state, count(*)::int as n, max(now() - state_change) as longest from pg_stat_activity where datname = current_database() group by state");
  await run("dbStats", "select xact_commit, xact_rollback, blks_read, blks_hit, round(100.0 * blks_hit / greatest(blks_hit + blks_read, 1), 2) as cache_hit_pct, temp_files, temp_bytes, deadlocks, stats_reset from pg_stat_database where datname = current_database()");
  await run("collectorRuns", "select * from collector_runs order by id desc limit 12");
  await run("kvBiggest", "select key, pg_column_size(value) as bytes, at from kv order by pg_column_size(value) desc limit 20");
  await run("kvCount", "select count(*)::int as keys, sum(pg_column_size(value))::bigint as bytes from kv");
  return out;
}
