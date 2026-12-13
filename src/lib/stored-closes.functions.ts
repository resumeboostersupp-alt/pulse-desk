import { createServerFn } from "@tanstack/react-start";
import { storedCloseSymbols, type StoredClose } from "./stored-closes.ts";

// The newest stored close (the nightly scan's `screen_days`, last ten days) for each symbol asked, for My desk's rows
// the live board does not carry (src/lib/stored-closes.ts). Reads only what the site stores: no outside request.
export type StoredCloses = { rows: Record<string, StoredClose>; unavailable: string | null };

export const loadStoredCloses = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({ symbols: storedCloseSymbols(Array.isArray(input?.symbols) ? input.symbols : []) }))
  .handler(async ({ data }): Promise<StoredCloses> => {
    if (!data.symbols.length) return { rows: {}, unavailable: null };
    try {
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      const rows = await sql<{ symbol: string; day: string; close: unknown; ret1: unknown }>`
        select symbol, max(day)::text as day, (array_agg(close order by day desc))[1] as close, (array_agg(ret1 order by day desc))[1] as ret1
        from screen_days where day > current_date - 10 and symbol = any(${data.symbols}::text[]) group by symbol`;
      const out: Record<string, StoredClose> = {};
      for (const r of rows) {
        const close = Number(r.close);
        const ret1 = r.ret1 == null ? null : Number(r.ret1);
        if (Number.isFinite(close) && close > 0) out[String(r.symbol)] = { close, day: String(r.day), ret1: ret1 != null && Number.isFinite(ret1) ? ret1 : null };
      }
      return { rows: out, unavailable: null };
    } catch {
      return { rows: {}, unavailable: "Stored closes could not be read just now." };
    }
  });
