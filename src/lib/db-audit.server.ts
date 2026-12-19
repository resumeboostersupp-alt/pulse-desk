import type { Sql } from "@/lib/db";
import { collectorStats, COLLECTOR_ROWS_SQL, type RunRow } from "./collector-stats.ts";
import { FEED_ROWS_SQL, judgeFeeds, type FeedRow } from "./feed-cadence.ts";

/**
 * A read-only health picture of the database for the owner's audit (2026-12-05): size, the biggest tables with their
 * dead rows, scans and last vacuum, unused and duplicate indexes, tables read mostly by full scans, the slowest and most
 * frequent statements (when pg_stat_statements is installed), open connections and the collector's last runs.
 * Catalog reads only; it changes nothing. Reached only through the secret-guarded /api/collect?only=db-audit.
 */
/** The most expensive statements naming each hot table (bets, the Marketstack directory and queue, every-stock list). */
export const HOT_TABLES = ["bets", "marketstack_tickers", "marketstack_queue", "universe_names"] as const;
export const HOT_TABLE_STATEMENTS_SQL = `select t.name as table, x.query, x.calls, x.total_ms, x.mean_ms, x.rows from unnest(array['${HOT_TABLES.join("','")}']) as t(name)
  cross join lateral (select left(regexp_replace(query, '\\s+', ' ', 'g'), 260) as query, calls, round(total_exec_time) as total_ms, round(mean_exec_time::numeric, 1) as mean_ms, rows
    from pg_stat_statements where dbid = (select oid from pg_database where datname = current_database()) and query ~* ('\\m' || t.name || '\\M')
    order by total_exec_time desc limit 12) x order by t.name, x.total_ms desc`;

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
  await run("kvPrefixes", KV_PREFIXES_SQL);
  await run("growth", GROWTH_SQL);
  // Platform health round 2026-12-08: which statements spill sorts to disk, the migrations the database has applied
  // (compare with `ls migrations` in the repo), each kept feed against its own cadence, and the collector's last seven
  // days measured (starved runs, killed runs, step times).
  await run("statementsTemp", "select left(regexp_replace(query, '\\s+', ' ', 'g'), 220) as query, calls, temp_blks_written, round(temp_blks_written * 8 / 1024.0, 1) as temp_mb, round(total_exec_time) as total_ms from pg_stat_statements where dbid = (select oid from pg_database where datname = current_database()) and temp_blks_written > 0 order by temp_blks_written desc limit 10");
  // pipeline2 (2026-12-19): the statements behind the hot full-table reads, by table (the seqHeavy tables a collector
  // or a page reads most), so an index or a cached read is judged by the statement it replaces, before and after.
  await run("statementsHotTables", HOT_TABLE_STATEMENTS_SQL);
  await run("migrationsApplied", "select count(*)::int as n, max(name) as newest, array_agg(name order by name) as names from _migrations");
  await run("feedRows", FEED_ROWS_SQL);
  if (Array.isArray(out.feedRows)) {
    const v = judgeFeeds(out.feedRows as FeedRow[], Date.now());
    out.feeds = { counts: v.counts, total: v.total, problems: v.problems };
  }
  delete out.feedRows;
  await run("collectorRows", COLLECTOR_ROWS_SQL);
  if (Array.isArray(out.collectorRows)) out.collectorStats = collectorStats(out.collectorRows as RunRow[]);
  delete out.collectorRows;
  out.summary = judgeDatabase(out);
  return out;
}

/**
 * How fast each growing table fills (rows written in the last day and the last seven), for the retention check: a
 * table's size is bounded only if what is written per day times the days it is kept is. Each table is counted on its
 * own time column; a table that is missing gives no row rather than failing the read (to_regclass).
 */
export const GROWTH_TABLES: Array<[table: string, column: string]> = [
  ["price_points", "at"], ["estimates", "made_at"], ["collector_runs", "at"], ["screen_days", "day"], ["bet_marks", "day"], ["bet_results", "checked_at"],
  ["outside_marks", "at"], ["outside_seen", "day"], ["outside_observations", "at"], ["gap_checks", "at"], ["gap_log", "first_seen"], ["arb_sightings", "first_seen"],
  ["bet_ticks", "at"], ["bet_trades", "at"], ["bet_snaps", "at"], ["bet_late", "entry_at"],
];
export const GROWTH_SQL = GROWTH_TABLES.map(([t, c]) => `select '${t}' as table, count(*) filter (where ${c} > now() - interval '1 day')::int as day1, count(*) filter (where ${c} > now() - interval '7 days')::int as day7, min(${c})::text as oldest from ${t}`).join(" union all ");
/** The kv keys grouped by their prefix (up to the first ':'), largest first: which families of keys only accumulate. */
export const KV_PREFIXES_SQL = "select split_part(key, ':', 1) as prefix, count(*)::int as keys, sum(pg_column_size(value))::bigint as bytes, min(at)::text as oldest from kv group by 1 order by 3 desc limit 25";

export type DbVerdict = { ok: boolean; problems: string[]; sizeMb: number | null; cacheHitPct: number | null; worstDeadPct: number | null; slowestMeanMs: number | null };

/**
 * A yes-or-no on the database's health from the audit's own reads, for the daily watch job (db-health.yml):
 * size under 2 GB, at least 95% of reads served from memory, no table over 25% dead rows (with at least 10,000 of
 * them), no connection idle inside a transaction, no statement averaging over 3 s across 20+ calls, no more than 5%
 * of a week's collector runs starved and none killed before the end.
 */
export function judgeDatabase(out: Record<string, unknown>): DbVerdict {
  const problems: string[] = [];
  const first = (k: string) => (Array.isArray(out[k]) ? (out[k] as Array<Record<string, unknown>>) : []);
  const num = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  const sizeMb = num(first("server")[0]?.bytes) == null ? null : Math.round(Number(first("server")[0].bytes) / 1e6);
  if (sizeMb == null) problems.push("the database size could not be read");
  else if (sizeMb > 2000) problems.push(`the database is ${sizeMb} MB, over 2,000 MB`);
  const cacheHitPct = num(first("dbStats")[0]?.cache_hit_pct);
  if (cacheHitPct != null && cacheHitPct < 95) problems.push(`only ${cacheHitPct}% of reads come from memory (under 95%)`);
  const bloat = first("bloat").map((r) => ({ table: String(r.table), dead: num(r.dead) ?? 0, pct: num(r.dead_pct) ?? 0 }));
  const worst = bloat.sort((a, b) => b.pct - a.pct)[0];
  const worstDeadPct = worst ? worst.pct : 0;
  for (const b of bloat) if (b.pct > 25 && b.dead >= 10_000) problems.push(`${b.table} is ${b.pct}% dead rows (${b.dead.toLocaleString("en-US")})`);
  const idleTx = first("connections").find((r) => r.state === "idle in transaction");
  if (idleTx) problems.push(`${idleTx.n} connection(s) idle inside a transaction`);
  const statements = first("statementsSlowest").filter((r) => (num(r.calls) ?? 0) >= 20);
  const slowestMeanMs = statements.length ? Math.max(...statements.map((r) => num(r.mean_ms) ?? 0)) : null;
  for (const r of statements) if ((num(r.mean_ms) ?? 0) > 3000) problems.push(`a statement averages ${r.mean_ms} ms over ${r.calls} calls: ${String(r.query).slice(0, 90)}`);
  // The collector over the last seven days: more than 5% of runs starved (a step skipped for want of time), or any run
  // killed by the host before it finished, needs a look (2026-12-08).
  const stats = out.collectorStats as { runs?: number; starved?: number; starvedPct?: number | null; unfinished?: number; gradingSkipped?: number } | undefined;
  // No grading step may be skipped for want of time (collector round 2026-12-08): grading has its own place and reserve.
  if (stats && (stats.gradingSkipped ?? 0) > 0) problems.push(`grading steps were skipped for want of time ${stats.gradingSkipped} time(s) in the last week`);
  if (stats && (stats.runs ?? 0) >= 50 && (stats.starvedPct ?? 0) > 5) problems.push(`${stats.starvedPct}% of the last week's collector runs skipped a step for want of time (${stats.starved} of ${stats.runs})`);
  if (stats && (stats.unfinished ?? 0) > 0) problems.push(`${stats.unfinished} collector run(s) in the last week started and never finished (stopped by the host)`);
  return { ok: problems.length === 0, problems, sizeMb, cacheHitPct, worstDeadPct, slowestMeanMs };
}
