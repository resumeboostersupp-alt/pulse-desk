import { createServerFn } from "@tanstack/react-start";
import type { RangeRecord } from "@/lib/range-record.server";
import type { ChanceRecord } from "@/lib/chance-record";

// models5 stage A on the cards: the kept records (kv only) and a stock's newest written conformal range (the weekly
// row of the range record, register 2026-12-12-m5-conformal-stocks-forward). Store reads only; no outside host.

export type Models5Live = { ranges: RangeRecord | null; chances: ChanceRecord | null };
export type StockRange = {
  symbol: string;
  /** The session the range was written for, and the sessions it is for. */
  day: string;
  close: number;
  r5: { low: number; high: number; group: string } | null;
  r20: { low: number; high: number; group: string } | null;
  /** The swing drawer's interval as written the same session, as prices. */
  drawer: { low: number; high: number } | null;
  tableThrough: { h5: string | null; h20: string | null };
};

let live: { at: number; value: Models5Live } | null = null;
export const loadModels5Live = createServerFn({ method: "GET" }).handler(async (): Promise<Models5Live> => {
  if (live && Date.now() - live.at < 10 * 60_000) return live.value;
  try {
    const [{ getSql }, { readRangeRecord }, { readChanceRecord }] = await Promise.all([import("@/lib/db"), import("@/lib/range-record.server"), import("@/lib/chance-record.server")]);
    const sql = await getSql();
    const [ranges, chances] = await Promise.all([readRangeRecord(sql).catch(() => null), readChanceRecord(sql).catch(() => null)]);
    const value = { ranges, chances };
    live = { at: Date.now(), value };
    return value;
  } catch {
    return { ranges: null, chances: null };
  }
});

type Week = { day: string; map: Map<string, StockRange> };
let week: { at: number; value: Week | null } | null = null;

/** The newest weekly row, as a map by symbol; kept an hour per server instance. */
async function newestWeek(): Promise<Week | null> {
  if (week && Date.now() - week.at < 3600_000) return week.value;
  const [{ getSql }, { STOCK_DAY_KIND }] = await Promise.all([import("@/lib/db"), import("@/lib/range-record")]);
  const sql = await getSql();
  const [row] = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${STOCK_DAY_KIND} and subject = 'stocks' order by slot desc limit 1`;
  let value: Week | null = null;
  if (row) {
    const d = (typeof row.detail === "string" ? JSON.parse(row.detail) : row.detail) as import("@/lib/range-record").StockDayDetail;
    const map = new Map<string, StockRange>();
    for (const [s, close, g5, lo5, hi5, g20, lo20, hi20, dLo, dHi] of d.rows) {
      map.set(s, {
        symbol: s, day: d.day, close,
        r5: lo5 != null && hi5 != null ? { low: lo5, high: hi5, group: g5 ?? "pooled" } : null,
        r20: lo20 != null && hi20 != null ? { low: lo20, high: hi20, group: g20 ?? "pooled" } : null,
        drawer: dLo != null && dHi != null ? { low: close * (1 + dLo), high: close * (1 + dHi) } : null,
        tableThrough: d.tableThrough,
      });
    }
    value = { day: d.day, map };
  }
  week = { at: Date.now(), value };
  return value;
}

export const loadStockRange = createServerFn({ method: "GET" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").toUpperCase().slice(0, 12) }))
  .handler(async ({ data }): Promise<{ range: StockRange | null; written: string | null }> => {
    try {
      const w = await newestWeek();
      return { range: w?.map.get(data.symbol) ?? null, written: w?.day ?? null };
    } catch {
      return { range: null, written: null };
    }
  });
