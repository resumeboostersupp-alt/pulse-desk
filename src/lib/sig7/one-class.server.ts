// sig7 (register 2026-12-24-sig7-one-class-per-company): the CIK of each of a list's symbols, from the stored SEC ticker
// list (kv 'sec-tickers', value.map ticker -> CIK, kept by company-fundamentals.server.ts). Store only: no request.
// When the list cannot be read the map is empty and every class stands alone (the list as before).
import type { Sql } from "../db.ts";
import { oneClassPerCompany, secKey, type ClassDrop, type ClassInput } from "./one-class.ts";

export async function readCiks(sql: Sql, symbols: readonly string[]): Promise<Map<string, string>> {
  const keys = [...new Set(symbols.map(secKey))];
  if (!keys.length) return new Map();
  const rows = await sql<{ k: string; cik: string | null }>`
    select e.key as k, e.value as cik from kv, jsonb_each_text(kv.value->'map') as e(key, value)
    where kv.key = 'sec-tickers' and e.key = any(${keys}::text[])`.catch(() => []);
  const out = new Map<string, string>();
  for (const r of rows) if (r.cik) out.set(String(r.k), String(Number(r.cik) || r.cik));
  return out;
}

/** The list with one class per company (one-class.ts), the CIKs read from the store. */
export async function oneClassOf<T extends ClassInput>(sql: Sql, list: readonly T[]): Promise<{ kept: T[]; dropped: ClassDrop[] }> {
  return oneClassPerCompany(list, await readCiks(sql, list.map((x) => x.symbol)));
}
