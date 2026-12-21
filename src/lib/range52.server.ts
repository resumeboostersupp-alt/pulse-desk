// tabs24: the stored 52-week place for a list of stocks, in one query (screener_rows; range52.ts).
import type { Sql } from "./db.ts";
import type { Range52 } from "./range52.ts";

/** Symbol -> stored place; a symbol with no Screener row is left out. */
export async function readRange52(sql: Sql, symbols: readonly string[]): Promise<Record<string, Range52>> {
  const want = [...new Set(symbols.filter((s) => /^[A-Z0-9.^-]{1,12}$/.test(s)))];
  if (!want.length) return {};
  const rows = await sql<{ symbol: string; range52: number | null; high52: boolean | null; day: string | null }>`select symbol, range52, high52, day::text as day from screener_rows where symbol = any(${want}::text[])`;
  const out: Record<string, Range52> = {};
  for (const r of rows) {
    const place = r.range52 == null ? null : Number(r.range52);
    out[String(r.symbol)] = { place: place != null && Number.isFinite(place) ? place : null, high: r.high52 == null ? null : Boolean(r.high52), day: r.day ? String(r.day).slice(0, 10) : null };
  }
  return out;
}
