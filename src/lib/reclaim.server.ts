// The database side of the one-time reclaim (reclaim.ts). VACUUM FULL cannot run inside a transaction, so it gets a
// client of its own (the pool may hand each statement to another connection, and the lock and statement limits must
// apply to the same session as the rewrite). Never throws: the answer says what happened.
import { LOCK_WAIT_MS, RECLAIM_KEY, RECLAIM_TABLE, STATEMENT_MS, inReclaimSlot, reclaimNote, type ReclaimRecord } from "./reclaim.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export type Rewriter = (statements: readonly string[]) => Promise<void>;

/** One session: the limits, then the rewrite. */
async function ownSession(statements: readonly string[]): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("no database configured");
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    for (const s of statements) await client.query(s);
  } finally {
    await client.end().catch(() => undefined);
  }
}

const sizeOf = async (sql: Sql): Promise<number | null> => {
  const [r] = await sql.query<{ b: number }>(`select pg_total_relation_size($1::regclass)::float8 as b`, [RECLAIM_TABLE]).catch(() => [] as Array<{ b: number }>);
  return r?.b == null ? null : Number(r.b);
};

export async function reclaimTickers(sql: Sql, opts: { now?: number; rewrite?: Rewriter } = {}): Promise<ReclaimRecord & { ran: boolean }> {
  const now = opts.now ?? Date.now();
  const at = new Date(now).toISOString();
  const [kept] = await sql.query<{ value: ReclaimRecord }>(`select value from kv where key = $1`, [RECLAIM_KEY]);
  const done = kept?.value;
  if (done?.ok) return { ...done, ran: false, note: `already done ${done.at}: ${done.note}` };
  if (!inReclaimSlot(now)) return { table: RECLAIM_TABLE, ok: false, at, beforeBytes: null, afterBytes: null, ms: null, note: "not run: only in minutes 5 to 9 of a half hour (the write window, after the collector's own write)", ran: false };
  const beforeBytes = await sizeOf(sql);
  const t0 = Date.now();
  let error: string | null = null;
  try {
    await (opts.rewrite ?? ownSession)([`set lock_timeout = '${LOCK_WAIT_MS}ms'`, `set statement_timeout = '${STATEMENT_MS}ms'`, `vacuum (full, analyze) ${RECLAIM_TABLE}`]);
  } catch (e) {
    error = (e instanceof Error ? e.message : String(e)).slice(0, 200);
  }
  const ms = Date.now() - t0;
  const afterBytes = await sizeOf(sql);
  const rec: ReclaimRecord = { table: RECLAIM_TABLE, ok: error == null, at, beforeBytes, afterBytes, ms, note: error ? `failed, nothing changed: ${error}` : reclaimNote({ beforeBytes, afterBytes, ms }) };
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [RECLAIM_KEY, JSON.stringify(rec)]).catch(() => undefined);
  return { ...rec, ran: true };
}
