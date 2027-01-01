// algo11's made-up store for its tests: rows into an in-memory Postgres, every statement kept, no network. Test code only.
import type { Sql } from "../db.ts";
import { migratedDb } from "../test-pglite.ts";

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

let one: Promise<{ sql: Sql; tables: string[]; seeded: string[] }> | null = null;
/**
 * algo21: an empty migrated database, the same one each time. Applying every migration was nearly all of these tests' time
 * and they need the result fifty times over, so it is done once and what a case stored is taken out again before the next:
 * every table is emptied, its counters start over, and the rows the migrations themselves put in are put back. Ask for it
 * only when the case before is over: the last caller's rows are gone.
 */
export async function freshStore(): Promise<Sql> {
  one ??= (async () => {
    const sql = await migratedDb();
    const tables = (await sql.query<{ t: string }>("select format('%I.%I', schemaname, tablename) as t from pg_tables where schemaname not in ('pg_catalog', 'information_schema') order by 1")).map((r) => r.t);
    const seeded: string[] = [];
    await sql.query("create schema made_up_seed");
    for (const t of await filled(sql, tables)) {
      await sql.query(`create table made_up_seed.t${seeded.length} as table ${t}`);
      seeded.push(t);
    }
    return { sql, tables, seeded };
  })();
  const { sql, tables, seeded } = await one;
  const used = await filled(sql, tables);
  if (used.length) await sql.query(`truncate ${used.join(", ")} restart identity cascade`);
  for (const [i, t] of seeded.entries()) await sql.query(`insert into ${t} select * from made_up_seed.t${i}`);
  return sql;
}
const filled = async (sql: Sql, tables: readonly string[]) => (await sql.query<{ t: string }>(tables.map((t) => `select '${t}' as t where exists (select 1 from ${t})`).join(" union all "))).map((r) => r.t);

/** A statement without the only things algo23's counts may ask of a stored outcome: whether a key is there, how many names a
 *  group or a session has, and when it was graded. Whatever else it takes from an outcome is left for a test to find. */
export const withoutCounts = (q: string) => q
  .replace(/jsonb_exists\((?:\w\.)?outcome(?:->'big')?, (?:'(?:noPrice|gaveUp|h20|h60)'|r->>0)\)/g, "")
  .replace(/\((?:\w\.)?outcome(?:->'h[26]0'->'(?:top|rest|avoid|other)')?->>'n'\)::int/g, "")
  .replace(/outcome->'h[26]0'->>'gradedAt'/g, "")
  // audit35: the column that names which side of a question a news mark is about; it is an id, never a result.
  .replace(/\b\w\.outcome_id\b/g, "")
  // audit36: how many of a top ten have a result, never what it was.
  .replace(/\(\w\.outcome->'top'->>'n'\)::int/g, "")
  // audit36: how many calls a session has with a result, never which way one went.
  .replace(/jsonb_array_length\(outcome->'calls'\)|jsonb_exists\(outcome, 'calls'\)/g, "")
  // audit37: whether an explosive-move firing has a result yet, never which.
  .replace(/jsonb_typeof\(x->'hit'\) = 'boolean'/g, "")
  // wx2: whether the weather log's day holds the exchange's settlement, never which range it was.
  .replace(/\b\w\.outcome->>'exchange' is not null/g, "")
  .replace("(select jsonb_agg(jsonb_build_object('h', x->'h', 'flagged', x->'flagged')) from jsonb_array_elements(k.value) x)) from jsonb_each(e.outcome->'keys') k", "");
