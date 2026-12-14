// The Database section's reads and the collector's "db upkeep" step (database health round 2026-12-07).
//
// readDbFacts: one batch of catalog reads, cheap at any size: sizes from pg_total_relation_size, row figures from
// pg_class.reltuples and pg_stat_user_tables (never count(*) on a big table), index use, pg_stat_statements when it is
// installed, connections, kv families (kv is a few thousand keys), expired lock rows and the oldest row of each kept
// table (each read on its own index). Reached by the daily check (/api/health/daily) and /api/collect?only=db-health,
// both behind the cron secret. It changes nothing; the daily check keeps one size snapshot a day in kv "db-health-sizes".
//
// dbUpkeep: deletes ONLY what retention.ts's EXPIRY_RULES give to "db upkeep" (page-lock rows 10 minutes past their own
// expiry) and re-analyses tables whose statistics are stale. No VACUUM FULL, no data rows, no other kv family: latency
// counts, option chains and the rest are trimmed by their own writers (EXPIRY_RULES says which), never twice.
import type { Sql } from "./db.ts";
import { EXPIRY_RULES, LOCK_GRACE_MS } from "./retention.ts";
import { DEAD_MIN, pickVacuum, emptyDbFacts, OLDEST_COLUMNS, previousSnapshot, type DbFacts, type KvFamilyRow, type SizeSnapshot, type StatementStat, type TableStat, type UpkeepRecord, type IndexStat } from "./db-health.ts";

export const SIZES_KEY = "db-health-sizes";
export const UPKEEP_KEY = "db-upkeep";
/** Upkeep runs at most this often; the collector calls it every run. */
export const UPKEEP_EVERY_MS = 60 * 60_000;
/** At most this many tables are re-analysed in one run. */
export const ANALYZE_PER_RUN = 3;
/** A table is re-analysed when this share of its rows changed since its statistics were last taken (and at least ANALYZE_MIN_ROWS)... */
export const ANALYZE_MOD_SHARE = 0.1;
export const ANALYZE_MIN_ROWS = 1_000;
/** ...and those statistics are older than this. */
export const ANALYZE_STALE_HOURS = 6;
/** The plan's storage cap is not visible to the site without the host's API key, so the section reports size only. */
export const DB_CAP_BYTES: number | null = null;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const iso = (v: unknown): string | null => {
  if (v == null) return null;
  const t = v instanceof Date ? v.getTime() : Date.parse(String(v));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 160);

async function kvRead<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvWrite(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** kv grouped by family (text up to the first ":"), largest first. kv is a few thousand keys; this reads only sizes. */
export const KV_FAMILY_SQL = `select case when position(':' in key) > 1 then split_part(key, ':', 1) || ':' else '(single keys)' end as family,
  count(*)::int as keys, coalesce(sum(pg_column_size(value)), 0)::bigint as bytes, min(at)::text as oldest
  from kv group by 1 order by 3 desc, 1`;
/** Lock rows whose own "until" (ms) has passed by more than the grace. $1: the cutoff in ms. */
export const EXPIRED_LOCKS_WHERE = `key like 'page-lock:%' and coalesce(value->>'until', '') ~ '^[0-9]+(\\.[0-9]+)?$' and (value->>'until')::float8 < $1`;
export const TABLES_SQL = `select s.relname as table, pg_total_relation_size(s.relid) as total_bytes, c.reltuples as rows_est,
  s.n_live_tup as live, s.n_dead_tup as dead, s.seq_scan, s.seq_tup_read, coalesce(s.idx_scan, 0) as idx_scan, s.n_mod_since_analyze as mod,
  greatest(s.last_autovacuum, s.last_vacuum)::text as last_vacuum, greatest(s.last_autoanalyze, s.last_analyze)::text as last_analyze
  from pg_stat_user_tables s join pg_class c on c.oid = s.relid where s.schemaname = 'public' order by 2 desc`;
export const UNUSED_INDEXES_SQL = `select s.relname as table, s.indexrelname as index, pg_relation_size(s.indexrelid) as bytes, s.idx_scan as scans
  from pg_stat_user_indexes s join pg_index i on i.indexrelid = s.indexrelid
  where s.schemaname = 'public' and s.idx_scan = 0 and not i.indisunique and not i.indisprimary order by 3 desc limit 20`;
export const STATEMENTS_SQL = `select left(regexp_replace(query, '\\s+', ' ', 'g'), 200) as query, calls, mean_exec_time as mean_ms, total_exec_time as total_ms
  from pg_stat_statements where dbid = (select oid from pg_database where datname = current_database()) and calls >= 5
  order by mean_exec_time desc limit 10`;

/** Every fact the Database section needs, in one batch of reads. Each read may fail on its own without stopping the rest. */
export async function readDbFacts(sql: Sql, now = Date.now()): Promise<DbFacts> {
  const safe = async <T,>(work: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await work();
    } catch {
      return fallback;
    }
  };
  let error: string | null = null;
  const [server] = await sql<{ bytes: unknown; max: unknown; temp: unknown }>`select pg_database_size(current_database()) as bytes, current_setting('max_connections') as max,
      (select temp_bytes from pg_stat_database where datname = current_database()) as temp`.catch((e) => {
    error = errText(e);
    return [] as Array<{ bytes: unknown; max: unknown; temp: unknown }>;
  });
  if (error) return emptyDbFacts(now, error, DB_CAP_BYTES);
  const tables: TableStat[] = (await safe(() => sql.query<Record<string, unknown>>(TABLES_SQL), [])).map((r) => ({
    table: String(r.table),
    totalBytes: num(r.total_bytes) ?? 0,
    rowsEst: num(r.rows_est),
    live: num(r.live) ?? 0,
    dead: num(r.dead) ?? 0,
    seqScan: num(r.seq_scan) ?? 0,
    seqRead: num(r.seq_tup_read) ?? 0,
    idxScan: num(r.idx_scan) ?? 0,
    modSinceAnalyze: num(r.mod) ?? 0,
    lastVacuum: iso(r.last_vacuum),
    lastAnalyze: iso(r.last_analyze),
  }));
  const unusedIndexes: IndexStat[] = (await safe(() => sql.query<Record<string, unknown>>(UNUSED_INDEXES_SQL), [])).map((r) => ({ table: String(r.table), index: String(r.index), bytes: num(r.bytes) ?? 0, scans: num(r.scans) ?? 0 }));
  // pg_stat_statements: null when the extension is not installed (the query then fails).
  let statements: StatementStat[] | null = null;
  try {
    statements = (await sql.query<Record<string, unknown>>(STATEMENTS_SQL)).map((r) => ({ query: String(r.query ?? ""), calls: num(r.calls) ?? 0, meanMs: num(r.mean_ms) ?? 0, totalMs: num(r.total_ms) ?? 0 }));
  } catch {
    statements = null;
  }
  const [conn] = await safe(() => sql<{ open: unknown; idle_tx: unknown }>`select count(*)::int as open, count(*) filter (where state = 'idle in transaction')::int as idle_tx from pg_stat_activity where datname = current_database()`, []);
  const kv: KvFamilyRow[] = (await safe(() => sql.query<Record<string, unknown>>(KV_FAMILY_SQL), [])).map((r) => ({ family: String(r.family), keys: num(r.keys) ?? 0, bytes: num(r.bytes) ?? 0, oldest: iso(r.oldest) }));
  const [locks] = await safe(() => sql.query<{ n: unknown }>(`select count(*)::int as n from kv where ${EXPIRED_LOCKS_WHERE}`, [now - LOCK_GRACE_MS]), []);
  const oldest = [];
  for (const [store, column] of Object.entries(OLDEST_COLUMNS)) {
    const [row] = await safe(() => sql.query<{ oldest: unknown }>(`select min(${column})::text as oldest from ${store}`), []);
    oldest.push({ store, oldest: row?.oldest == null ? null : String(row.oldest) });
  }
  const sizes = await safe(() => kvRead<SizeSnapshot[]>(sql, SIZES_KEY), null);
  const upkeep = await safe(() => kvRead<UpkeepRecord>(sql, UPKEEP_KEY), null);
  return {
    now,
    sizeBytes: num(server?.bytes),
    capBytes: DB_CAP_BYTES,
    tables,
    unusedIndexes,
    statements,
    connections: { open: num(conn?.open), max: num(server?.max), idleInTx: num(conn?.idle_tx) ?? 0 },
    tempBytes: num(server?.temp),
    kv,
    expiredLocks: locks ? num(locks.n) : null,
    oldest,
    previous: previousSnapshot(sizes, now),
    upkeep: upkeep && Number.isFinite(upkeep.at) ? upkeep : null,
    error: null,
  };
}

/** Keeps today's sizes for tomorrow's growth figures (one snapshot per UTC day, 14 days). Called by the daily check. */
export async function keepSizes(sql: Sql, snapshot: SizeSnapshot): Promise<void> {
  const { keepSnapshots } = await import("./db-health.ts");
  const list = await kvRead<SizeSnapshot[]>(sql, SIZES_KEY).catch(() => null);
  await kvWrite(sql, SIZES_KEY, keepSnapshots(list, snapshot));
}

// ------------------------------------------------------------------ upkeep

export type UpkeepDeps = { now?: () => number };

/**
 * The collector's "db upkeep" step. At most once an hour. Removes the expired lock rows EXPIRY_RULES gives to it and
 * re-analyses up to ANALYZE_PER_RUN tables whose statistics are stale, while time is left. Records what it did in kv
 * "db-upkeep" and returns a note for the run log.
 */
export async function dbUpkeep(sql: Sql, opts: { budgetMs: number }, deps: UpkeepDeps = {}): Promise<string> {
  const clock = deps.now ?? Date.now;
  const start = clock();
  const end = start + Math.max(0, opts.budgetMs);
  if (end - clock() < 2_000) return "db upkeep waits its turn (too little time left in this run)";
  const last = await kvRead<UpkeepRecord>(sql, UPKEEP_KEY).catch(() => null);
  if (last && Number.isFinite(last.at) && start - last.at >= 0 && start - last.at < UPKEEP_EVERY_MS) return `db upkeep waits its turn (ran ${Math.round((start - last.at) / 60_000)} min ago)`;

  const deleted: Record<string, number> = {};
  for (const rule of EXPIRY_RULES.filter((r) => r.by === "db upkeep")) {
    if (rule.prefix !== "page-lock:") continue; // the only expiry this step knows how to read; a new rule needs its own reader here
    const gone = await sql.query(`delete from kv where ${EXPIRED_LOCKS_WHERE} returning key`, [start - LOCK_GRACE_MS]);
    deleted[rule.prefix] = gone.length;
  }

  const analyzed: UpkeepRecord["analyzed"] = [];
  const stale = await sql.query<{ table: string; mod: unknown }>(
    `select s.relname as table, s.n_mod_since_analyze as mod from pg_stat_user_tables s join pg_class c on c.oid = s.relid
     where s.schemaname = 'public' and s.n_mod_since_analyze >= $1 and s.n_mod_since_analyze > $2 * greatest(c.reltuples, s.n_live_tup, 1)
       and coalesce(greatest(s.last_autoanalyze, s.last_analyze), 'epoch'::timestamptz) < now() - make_interval(hours => $3)
     order by pg_total_relation_size(s.relid) asc limit $4`,
    [ANALYZE_MIN_ROWS, ANALYZE_MOD_SHARE, ANALYZE_STALE_HOURS, ANALYZE_PER_RUN],
  ).catch(() => []);
  let leftOut = 0;
  const notDone: string[] = [];
  for (const s of stale) {
    const table = String(s.table);
    if (!/^[a-z_][a-z0-9_]*$/.test(table)) continue;
    if (end - clock() < 3_000) {
      leftOut++;
      continue;
    }
    const t0 = clock();
    try {
      await sql.query(`analyze "${table}"`);
      analyzed.push({ table, modified: num(s.mod) ?? 0, ms: clock() - t0 });
    } catch {
      notDone.push(table);
    }
  }

  // dataaudit8 H4: one small table with many dead rows is vacuumed (plain VACUUM (ANALYZE): reads and writes go on).
  let vacuumed: string | null = null;
  if (end - clock() >= 8_000) {
    const cand = await sql.query<{ table: string; live: unknown; dead: unknown; heap: unknown; last: string | null }>(
      `select s.relname as table, s.n_live_tup as live, s.n_dead_tup as dead, pg_relation_size(s.relid) as heap, greatest(s.last_autovacuum, s.last_vacuum)::text as last
       from pg_stat_user_tables s where s.schemaname = 'public' and s.n_dead_tup >= $1`,
      [DEAD_MIN],
    ).catch(() => []);
    const pick = pickVacuum(cand.map((r) => ({ table: String(r.table), live: num(r.live) ?? 0, dead: num(r.dead) ?? 0, heapBytes: num(r.heap), lastVacuum: r.last ? new Date(r.last).toISOString() : null })), clock());
    if (pick) {
      try {
        await sql.query(`vacuum (analyze) "${pick}"`);
        vacuumed = pick;
      } catch {
        notDone.push(`${pick} (vacuum)`);
      }
    }
  }
  const locks = deleted["page-lock:"] ?? 0;
  const parts = [
    `${locks} expired page lock${locks === 1 ? "" : "s"} removed`,
    analyzed.length ? `analyzed ${analyzed.map((a) => `${a.table} (${a.modified.toLocaleString("en-US")} rows changed)`).join(", ")}` : "no table needed analyzing",
    ...(vacuumed ? [`vacuumed ${vacuumed}`] : []),
    ...(leftOut ? [`${leftOut} left for the next run`] : []),
    ...(notDone.length ? [`analyze of ${notDone.join(", ")} skipped (the database refused it)`] : []),
  ];
  const note = `db upkeep: ${parts.join("; ")}`;
  await kvWrite(sql, UPKEEP_KEY, { at: start, note: parts.join("; "), deleted, analyzed } satisfies UpkeepRecord);
  return note;
}

// ------------------------------------------------------------------ plans of the hot queries

/**
 * EXPLAIN (plan only, nothing executed) of the queries the 2026-12-07 read found hottest, and the questions list's
 * grouping measured with EXPLAIN ANALYZE (a read-only select), so the integrator can confirm
 * after a deploy that each uses an index. Behind the cron secret (/api/collect?only=db-explain).
 */
export async function explainHot(sql: Sql): Promise<Record<string, string[]>> {
  const [{ GAP_PAIRS_SQL }, { BOARD_SQL }] = await Promise.all([import("./bet-gap-sql.ts"), import("./bets-board.server.ts")]);
  const out: Record<string, string[]> = {};
  for (const [name, text] of Object.entries({ gapPairs: GAP_PAIRS_SQL, board: BOARD_SQL })) {
    try {
      out[name] = (await sql.query<Record<string, unknown>>(`explain ${text}`)).map((r) => String(Object.values(r)[0]));
    } catch (e) {
      out[name] = [`could not plan: ${errText(e)}`];
    }
  }
  // The questions list (collector round 2026-12-08): its one grouping statement, run once with EXPLAIN (ANALYZE,
  // BUFFERS) so its temp-disk use can be read live ("temp written=" on a Buffers line; none is the goal). ANALYZE
  // executes it: a read-only select of one list page, as a visitor's page view runs it.
  try {
    const { searchQuestions } = await import("./bets.server.ts");
    const spy = new Proxy(sql, {
      get(target, key, receiver) {
        if (key !== "query") return Reflect.get(target, key, receiver);
        return async (text: string, params?: unknown[]) => {
          if (!out.questions && /\bpage as \(/.test(text)) out.questions = ((await target.query(`explain (analyze, buffers) ${text}`, params)) as Array<Record<string, unknown>>).map((r) => String(Object.values(r)[0]));
          return target.query(text, params);
        };
      },
    });
    await searchQuestions(spy, {}, { pageSize: 300, outcomes: false });
    out.questions ??= ["the questions statement was not run"];
  } catch (e) {
    out.questions = [`could not plan: ${errText(e)}`];
  }
  return out;
}
