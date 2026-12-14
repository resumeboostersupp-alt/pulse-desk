// The weekly encrypted export's server half (infra-b, 2026-12-14; rules in backup.ts). Behind /api/jobs (CRON_SECRET):
//   ?backup=list                                  each table's row count
//   ?backup=page&table=T[&after=JSON][&limit=N]   one page of T as NDJSON lines, the next cursor, and whether it is done
// Read only: nothing is written and no outside host is asked.
import type { Sql } from "./db.ts";
import { BACKUP_TABLES, cursorOf, pageQuery, tableOf } from "./backup.ts";

type Q = Pick<Sql, "query">;

export async function backupList(sql: Q): Promise<Array<{ table: string; rows: number | null }>> {
  const out: Array<{ table: string; rows: number | null }> = [];
  for (const t of BACKUP_TABLES) {
    try {
      const [r] = (await sql.query(`select count(*)::int as n from ${t.table}`)) as unknown as Array<{ n: number }>;
      out.push({ table: t.table, rows: Number(r?.n ?? 0) });
    } catch {
      out.push({ table: t.table, rows: null });
    }
  }
  return out;
}

export async function backupPage(sql: Q, table: string, after: readonly string[] | null, limit: number): Promise<{ table: string; lines: string[]; next: string[] | null; done: boolean } | null> {
  const t = tableOf(table);
  if (!t) return null;
  const q = pageQuery(t, after, limit);
  const rows = (await sql.query(q.text, q.params)) as unknown as Array<Record<string, unknown>>;
  const n = Number(q.params[q.params.length - 1]);
  const last = rows[rows.length - 1];
  return { table: t.table, lines: rows.map((r) => String(r.j)), next: last ? cursorOf(last, t) : null, done: rows.length < n };
}
