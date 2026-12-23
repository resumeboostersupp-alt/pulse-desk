import { createServerFn } from "@tanstack/react-start";
import { plainUnavailable } from "./plain-unavailable.ts";

// Read-only views of the `screen_days` table: every stock the daily scan measured, not only the ones it flagged.
// Nothing here writes, grades or ranks anything; the flags are shown exactly as the scan stored them.

export type ScanRow = { symbol: string; name: string; industry: string; close: number; ret1: number; ret5: number; ret20: number; z: number | null; surge: boolean; plunge: boolean; high63: boolean; low63: boolean };
export type WholeScan = {
  /** The newest stored day, or null when nothing is stored. */
  day: string | null;
  /** How many stocks were measured that day; `rows` holds at most 300 of them, the biggest moves against their own usual move first. */
  scanned: number;
  rows: ScanRow[];
  unavailable: string | null;
};
export type SymbolDay = { day: string; close: number; ret1: number; ret5: number; ret20: number; z: number | null; surge: boolean; plunge: boolean; high63: boolean; low63: boolean };
export type SymbolHistory = { symbol: string; name: string; industry: string; /** Newest first, at most 60 stored days. */ days: SymbolDay[]; unavailable: string | null };

const WHOLE_CAP = 300;
const SYMBOL_DAYS = 60;
const num = (v: unknown): number => Number(v);
const numOrNull = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

/** The latest stored day's whole scan, capped at 300 rows, largest move against the stock's own usual daily move first. */
export const loadWholeScan = createServerFn({ method: "GET" }).handler(async (): Promise<WholeScan> => {
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const [meta] = await sql<{ day: string | null; n: number }>`select max(day)::text as day, count(*) filter (where day = (select max(day) from screen_days)) as n from screen_days`;
    if (!meta?.day) return { day: null, scanned: 0, rows: [], unavailable: null };
    const rows = await sql<Record<string, unknown>>`
      select symbol, close, ret1, ret5, ret20, z, surge, plunge, high63, low63
      from screen_days where day = ${meta.day}::date
      order by abs(z) desc nulls last, symbol limit ${WHOLE_CAP}`;
    const { universe } = await import("@/lib/universe-data");
    const wanted = new Set(rows.map((r) => String(r.symbol)));
    const names = new Map<string, { n: string; ind: string }>();
    for (const market of universe.markets) if (wanted.has(market.s)) names.set(market.s, market);
    return {
      day: meta.day,
      scanned: num(meta.n),
      rows: rows.map((r) => {
        const symbol = String(r.symbol);
        return { symbol, name: names.get(symbol)?.n ?? "", industry: names.get(symbol)?.ind ?? "", close: num(r.close), ret1: num(r.ret1), ret5: num(r.ret5), ret20: num(r.ret20), z: numOrNull(r.z), surge: !!r.surge, plunge: !!r.plunge, high63: !!r.high63, low63: !!r.low63 };
      }),
      unavailable: null,
    };
  } catch (error) {
    return { day: null, scanned: 0, rows: [], unavailable: plainUnavailable(error, "The database did not answer.", "screen-history.functions.ts") };
  }
});

/** One symbol's last 60 stored scan days, newest first. */
export const loadSymbolScan = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").trim().toUpperCase().replace(/[^A-Z0-9.-]/g, "").slice(0, 12) }))
  .handler(async ({ data }): Promise<SymbolHistory> => {
    const symbol = data.symbol;
    if (!symbol) return { symbol, name: "", industry: "", days: [], unavailable: null };
    try {
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      const rows = await sql<Record<string, unknown>>`
        select day::text as day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63
        from screen_days where symbol = ${symbol} order by day desc limit ${SYMBOL_DAYS}`;
      const { universe } = await import("@/lib/universe-data");
      const market = universe.markets.find((m) => m.s === symbol);
      return {
        symbol,
        name: market?.n ?? "",
        industry: market?.ind ?? "",
        days: rows.map((r) => ({ day: String(r.day).slice(0, 10), close: num(r.close), ret1: num(r.ret1), ret5: num(r.ret5), ret20: num(r.ret20), z: numOrNull(r.z), surge: !!r.surge, plunge: !!r.plunge, high63: !!r.high63, low63: !!r.low63 })),
        unavailable: null,
      };
    } catch (error) {
      return { symbol, name: "", industry: "", days: [], unavailable: plainUnavailable(error, "The database did not answer.", "screen-history.functions.ts") };
    }
  });
