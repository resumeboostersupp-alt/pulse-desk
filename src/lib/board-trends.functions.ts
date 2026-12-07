import { createServerFn } from "@tanstack/react-start";

// The Stocks page's 5- and 20-day change columns and its sector groups. Both come from what the site already stores:
// the daily scan's `screen_days` rows (ret5, ret20, measured at that day's close) and the stock universe's sector.
// One read of the newest stored day, kept in this server's memory for ten minutes, so a page view makes no outside
// request and the table is not read again on every 15-second board poll.

export type BoardTrend = { ret5: number | null; ret20: number | null; sec: string | null };
export type BoardTrends = { day: string | null; rows: Record<string, BoardTrend>; unavailable: string | null };

const KEEP_MS = 10 * 60_000;
let kept: { at: number; day: string | null; rows: Map<string, { ret5: number | null; ret20: number | null }> } | null = null;
const numOrNull = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

export const loadBoardTrends = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({
    symbols: (Array.isArray(input?.symbols) ? input.symbols : []).map((s) => String(s).trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, "").slice(0, 16)).filter(Boolean).slice(0, 2000),
  }))
  .handler(async ({ data }): Promise<BoardTrends> => {
    try {
      if (!kept || Date.now() - kept.at > KEEP_MS) {
        const { getSql } = await import("@/lib/db");
        const sql = await getSql();
        const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
        const rows = meta?.day ? await sql<{ symbol: string; ret5: unknown; ret20: unknown }>`select symbol, ret5, ret20 from screen_days where day = ${meta.day}::date` : [];
        kept = { at: Date.now(), day: meta?.day ?? null, rows: new Map(rows.map((r) => [String(r.symbol), { ret5: numOrNull(r.ret5), ret20: numOrNull(r.ret20) }])) };
      }
      const { universe } = await import("@/lib/universe-data");
      const wanted = new Set(data.symbols);
      const sectors = new Map<string, string>();
      for (const market of universe.markets) if (wanted.has(market.s)) sectors.set(market.s, market.sec);
      const out: Record<string, BoardTrend> = {};
      for (const symbol of data.symbols) {
        const r = kept.rows.get(symbol);
        const sec = sectors.get(symbol) ?? null;
        if (r || sec) out[symbol] = { ret5: r?.ret5 ?? null, ret20: r?.ret20 ?? null, sec };
      }
      return { day: kept.day, rows: out, unavailable: null };
    } catch (error) {
      return { day: null, rows: {}, unavailable: error instanceof Error ? error.message : "The database did not answer." };
    }
  });

export type SinceDay = { day: string | null; rows: Record<string, { change: number; sessions: number }>; unavailable: string | null };

/**
 * Each symbol's change from the `after` close to the newest stored close, compounded from the scan's stored one-day
 * moves (ret1), so a split inside the window does not read as a crash (audit C4). Only sessions after `after` count.
 */
export const loadSinceDay = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[]; after: string }) => ({
    symbols: (Array.isArray(input?.symbols) ? input.symbols : []).map((s) => String(s).trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, "").slice(0, 16)).filter(Boolean).slice(0, 500),
    after: /^\d{4}-\d{2}-\d{2}$/.test(String(input?.after ?? "")) ? String(input.after) : "",
  }))
  .handler(async ({ data }): Promise<SinceDay> => {
    if (!data.after || !data.symbols.length) return { day: null, rows: {}, unavailable: null };
    try {
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      const rows = await sql<{ symbol: string; growth: unknown; n: unknown; last: string | null }>`
        select symbol, exp(sum(ln(greatest(1 + ret1, 0.0001)))) as growth, count(*)::int as n, max(day)::text as last
        from screen_days where day > ${data.after}::date and symbol = any(${data.symbols}::text[]) and ret1 is not null
        group by symbol`;
      const out: Record<string, { change: number; sessions: number }> = {};
      let last: string | null = null;
      for (const r of rows) {
        const g = Number(r.growth);
        if (!Number.isFinite(g)) continue;
        out[String(r.symbol)] = { change: g - 1, sessions: Number(r.n) };
        if (r.last && (!last || r.last > last)) last = r.last;
      }
      return { day: last, rows: out, unavailable: null };
    } catch (error) {
      return { day: null, rows: {}, unavailable: error instanceof Error ? error.message : "The database did not answer." };
    }
  });
