// tabs22: the stored next earnings date for a list of stocks, in one query (kv catalysts:<SYMBOL>; next-earnings.ts).
import type { Sql } from "./db.ts";
import { nextEarningsOf, type NextEarnings } from "./next-earnings.ts";

const PREFIX = "catalysts:";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** Symbol -> next report; a symbol with no stored record is left out. */
export async function readNextEarnings(sql: Sql, symbols: readonly string[], today: string): Promise<Record<string, NextEarnings>> {
  const want = [...new Set(symbols.filter((s) => /^[A-Z0-9.^-]{1,12}$/.test(s)))];
  if (!want.length) return {};
  const rows = await sql<{ key: string; e: unknown; at: string | null }>`select key, value->'earnings' as e, value->>'earningsAt' as at from kv where key = any(${want.map((s) => PREFIX + s)}::text[])`;
  const out: Record<string, NextEarnings> = {};
  for (const r of rows) {
    const got = nextEarningsOf({ earnings: r.e == null ? null : asJson(r.e), earningsAt: r.at }, today);
    if (got) out[r.key.slice(PREFIX.length)] = got;
  }
  return out;
}
