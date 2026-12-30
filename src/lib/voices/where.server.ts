// sent1: when each sentiment source was last read, from the kept copies' own times. Store reads only.
import type { Sql } from "../db.ts";
import { WHERE, whereRows, type Held, type WhereRow } from "./where.ts";

export async function loadWhere(sql: Sql, now: number = Date.now()): Promise<WhereRow[]> {
  const keys = WHERE.map((w) => w.copy), modes = WHERE.flatMap((w) => (w.mode ? [w.mode] : []));
  const rows = await sql<{ key: string; read: string | null; paused: boolean; off: boolean }>`select key, value->>'at' as read, value->>'pausedAt' is not null as paused, value->>'off' is not null as off from kv where key = any(${keys}::text[])`;
  const on = new Set((await sql<{ key: string }>`select key from kv where key = any(${modes}::text[]) and value->>'on' = 'true'`).map((r) => r.key));
  const held: Held[] = rows.map((r) => {
    // A kept copy's time is milliseconds; a step's marker writes it out.
    const n = Number(r.read), t = r.read == null || r.off ? NaN : Number.isFinite(n) ? n : Date.parse(r.read);
    const mode = WHERE.find((w) => w.copy === r.key)?.mode;
    return { key: r.key, at: Number.isFinite(t) ? new Date(t).toISOString() : null, paused: r.paused === true, on: mode ? on.has(mode) : true };
  });
  return whereRows(held, now);
}
