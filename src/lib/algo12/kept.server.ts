// algo12: "judged once" for a record whose tally is worked out again on every pass. Its first decided answer is kept under
// one kv key and every later pass gives that answer back, so rows graded after the day, or a late change of code, cannot
// move a verdict. `before` is the answer the last pass stored: if that one was already decided, it is the one kept, so
// putting this in place never changes a verdict that stands. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";

export const KEPT_PREFIX = "verdict-kept:";
type Row = { value: unknown };
const parse = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const read = async <T>(sql: Sql, key: string): Promise<T | null> => {
  const rows = (await sql.query(`select value from kv where key = $1`, [key])) as unknown as Row[];
  return rows.length ? parse<T>(rows[0].value) : null;
};

/** The answer that stands for `id`: the kept one, else today's, which is kept if `decided` says it is a verdict. */
export async function keepVerdict<T>(sql: Sql, id: string, today: T, decided: (x: T) => boolean, before?: T | null): Promise<T> {
  const key = `${KEPT_PREFIX}${id}`, kept = await read<{ answer: T }>(sql, key);
  if (kept) return kept.answer;
  const first = before != null && decided(before) ? before : decided(today) ? today : null;
  if (first == null) return today;
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [key, JSON.stringify({ registerId: id, answer: first })]);
  return (await read<{ answer: T }>(sql, key))?.answer ?? first;
}
/** What a kv key holds now, for `before`. */
export const storedNow = <T>(sql: Sql, key: string): Promise<T | null> => read<T>(sql, key);
