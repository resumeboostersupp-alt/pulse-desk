// tabs10: the Screener's readings for the stocks a page lists that the stored "signals1-today" view does not read
// (rules in wide-cells.ts). Store only: one indexed read of screener_rows by symbol, no outside host.
import type { Sql } from "../db.ts";
import { WIDE_MAX, screenerSymbol, type WideAnswer, type WideReading } from "./wide-cells.ts";
import type { Reading, VerdictCode } from "./asset-signal.ts";

const dayText = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));

export async function wideReadings(sql: Sql, symbols: readonly string[]): Promise<WideAnswer> {
  const asked = [...new Set(symbols.map((s) => String(s ?? "").trim().toUpperCase()).filter(Boolean))].slice(0, WIDE_MAX);
  const spelled = new Map<string, string[]>();
  for (const s of asked) {
    const k = screenerSymbol(s);
    spelled.set(k, [...(spelled.get(k) ?? []), s]);
  }
  if (!spelled.size) return { rows: {}, notRead: {}, unavailable: null };
  const got = await sql<{ symbol: string; reading: string | null; verdict: number | null; rank: number | null; day: unknown; liquidity: string | null; why: string | null }>`
    select symbol, reading, verdict, rank, day, liquidity, why from screener_rows where symbol = any(${[...spelled.keys()]}::text[])`;
  const rows: Record<string, WideReading> = {};
  const notRead: Record<string, string> = {};
  for (const r of got) {
    for (const s of spelled.get(String(r.symbol)) ?? []) {
      if (r.verdict != null && r.reading) {
        const thin = r.liquidity === "thin" || r.liquidity === "very-thin" ? 1 : 0;
        rows[s] = [r.reading as Reading, Number(r.rank ?? 0), Number(r.verdict) as VerdictCode, dayText(r.day), thin];
      } else if (r.why) notRead[s] = `Screener: ${r.why}`;
    }
  }
  return { rows, notRead, unavailable: null };
}
