// algo11's made-up store for its tests: rows into an in-memory Postgres, every statement kept, no network. Test code only.
import type { Sql } from "../db.ts";

export type Row = { kind: string; subject: string; slot: string; made_at: string; due_at: string; quoted: number | null; detail: Record<string, unknown>; hit: boolean | null; outcome?: Record<string, unknown> | null };
export async function store(sql: Sql, rows: readonly Row[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 2000)
    await sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, hit, outcome, graded_at)
      select kind, subject, slot, made_at, due_at, quoted, detail, hit, outcome, case when hit is null then null else due_at end from jsonb_to_recordset($1::jsonb) as x(kind text, subject text, slot text, made_at timestamptz, due_at timestamptz, quoted float8, detail jsonb, hit boolean, outcome jsonb)`, [JSON.stringify(rows.slice(i, i + 2000))]);
}
export function spied(sql: Sql) {
  const asked: string[] = [];
  const spy = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => (asked.push(s.join("?")), sql(s, ...v)), { query: (t: string, v?: unknown[]) => (asked.push(t), sql.query(t, v)) }) as unknown as Sql;
  return { spy, asked };
}
/** Whether a statement reads how a contract settled, rather than whether it did. */
export const joinsSettlement = (q: string) => /\bhit\b(?! is not null)|outcome/.test(q);
export const DAY = 86_400_000, H = 3600_000;
export const iso = (t: number) => new Date(t).toISOString();
export const at = (day: string, hour = 0) => Date.parse(`${day}T00:00:00Z`) + hour * H;
/** A repeatable stream in 0 to 1. */
export function stream(seed: number) {
  let s = seed;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
export const seg = (ms: number) => { const d = new Date(ms); return `${String(d.getUTCFullYear()).slice(2)}${MONTHS[d.getUTCMonth()]}${String(d.getUTCDate()).padStart(2, "0")}`; };
