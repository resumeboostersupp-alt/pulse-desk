// tabs10: the Screener's readings for the stocks a page lists that the stored "signals1-today" view does not read
// (rules in wide-cells.ts). Store only: one indexed read of screener_rows by symbol, no outside host.
import type { Sql } from "../db.ts";
import { WIDE_MAX, screenerSymbol, type WideAnswer, type WideReading } from "./wide-cells.ts";
import { shownRow } from "../buys6/shown-views.ts";
import type { StrictDays } from "../buys6/shown.ts";
import type { Reading, VerdictCode } from "./asset-signal.ts";

const dayText = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));

/** buys6: with `strict` (every page passes it) a stock's code is the one the pages draw; without it, the row's own. */
export async function wideReadings(sql: Sql, symbols: readonly string[], strict?: StrictDays): Promise<WideAnswer> {
  const asked = [...new Set(symbols.map((s) => String(s ?? "").trim().toUpperCase()).filter(Boolean))].slice(0, WIDE_MAX);
  const spelled = new Map<string, string[]>();
  for (const s of asked) {
    const k = screenerSymbol(s);
    spelled.set(k, [...(spelled.get(k) ?? []), s]);
  }
  if (!spelled.size) return { rows: {}, notRead: {}, unavailable: null };
  const got = await sql<{ symbol: string; reading: string | null; verdict: number | null; rank: number | null; day: unknown; liquidity: string | null; why: string | null; kind: string | null }>`
    select symbol, reading, verdict, rank, day, liquidity, why, kind from screener_rows where symbol = any(${[...spelled.keys()]}::text[])`;
  const rows: Record<string, WideReading> = {};
  const notRead: Record<string, string> = {};
  for (const raw of got) {
    const r: typeof raw & { wordDay?: string } = strict ? shownRow({ ...raw, symbol: String(raw.symbol), day: dayText(raw.day), verdict: raw.verdict == null ? null : Number(raw.verdict), rank: raw.rank == null ? null : Number(raw.rank) }, strict) : raw;
    for (const s of spelled.get(String(r.symbol)) ?? []) {
      if (r.verdict != null && r.reading) {
        const thin = r.liquidity === "thin" || r.liquidity === "very-thin" ? 1 : 0;
        rows[s] = [r.reading as Reading, Number(r.rank ?? 0), Number(r.verdict) as VerdictCode, dayText(r.day), thin];
        if (r.wordDay) rows[s][5] = r.wordDay;
        if (r.kind && r.kind !== "stock" && r.kind !== "adr") {
          rows[s][5] ??= null;
          rows[s][6] = 1;
        }
      } else if (r.why) notRead[s] = `Screener: ${r.why}`;
    }
  }
  return { rows, notRead, unavailable: null };
}
