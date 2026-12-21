// pipeline6 item 4: the read-only audit of closes_daily rows the Marketstack fill wrote before the price screen
// (fill-audit.ts). /api/collect?only=fill-audit[&limit=N]. Store reads only, no outside request, writes nothing.
//   1. pipeline5's question as it stands: fill rows with a close at or under $0.001 (count, and up to 200 of them).
//   2. The listings with fill rows, those with a placeholder first and then the most fill rows, each run through the
//      screen on its whole stored Marketstack history (at most `limit` listings, 40 by default, inside 20 seconds).
import type { Sql } from "./db.ts";
import { auditDayQuotes, auditFillRows, PLACEHOLDER_MAX, type DayQuoteRow, type FillVerdict } from "./fill-audit.ts";

export const FILL_SOURCE = "marketstack-eod";

export type FillAudit = {
  at: string;
  placeholder: { rows: number; listings: number; top: Array<{ symbol: string; day: string; close: number }> };
  fill: { rows: number; listings: number };
  screened: { listings: number; ofListings: number; flagged: Array<{ symbol: string; rows: FillVerdict[] }>; flaggedRows: number; stoppedEarly: boolean };
};

export async function auditFill(sql: Sql, opts: { limit?: number; budgetMs?: number; now?: () => number } = {}): Promise<FillAudit> {
  const now = opts.now ?? Date.now;
  const until = now() + (opts.budgetMs ?? 20_000);
  const limit = Math.max(1, Math.min(400, Math.floor(opts.limit ?? 40)));
  const [ph] = await sql<{ rows: number; listings: number }>`select count(*)::int as rows, count(distinct symbol)::int as listings from closes_daily where source = ${FILL_SOURCE} and close <= ${PLACEHOLDER_MAX}`;
  const top = await sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close from closes_daily where source = ${FILL_SOURCE} and close <= ${PLACEHOLDER_MAX} order by symbol, day limit 200`;
  const bySymbol = await sql<{ symbol: string; n: number; ph: number }>`select symbol, count(*)::int as n, count(*) filter (where close <= ${PLACEHOLDER_MAX})::int as ph from closes_daily where source = ${FILL_SOURCE} group by symbol order by ph desc, n desc, symbol`;
  const { barsOf } = await import("./marketstack.server.ts");
  const flagged: FillAudit["screened"]["flagged"] = [];
  let screened = 0;
  let stoppedEarly = false;
  for (const s of bySymbol.slice(0, limit)) {
    if (now() > until) { stoppedEarly = true; break; }
    const rows = await sql<{ day: string; close: number }>`select day::text as day, close from closes_daily where symbol = ${s.symbol} and source = ${FILL_SOURCE} order by day`;
    const bars = await barsOf(sql, s.symbol);
    const hit = auditFillRows(bars, rows.map((r) => ({ day: String(r.day).slice(0, 10), close: Number(r.close) })));
    screened++;
    if (hit.length) flagged.push({ symbol: s.symbol, rows: hit });
  }
  return {
    at: new Date(now()).toISOString(),
    placeholder: { rows: Number(ph?.rows ?? 0), listings: Number(ph?.listings ?? 0), top: top.map((r) => ({ symbol: r.symbol, day: String(r.day).slice(0, 10), close: Number(r.close) })) },
    fill: { rows: bySymbol.reduce((a, r) => a + Number(r.n), 0), listings: bySymbol.length },
    screened: { listings: screened, ofListings: bySymbol.length, flagged, flaggedRows: flagged.reduce((a, f) => a + f.rows.length, 0), stoppedEarly: stoppedEarly || screened < bySymbol.length },
  };
}

/** pipeline6 item 5: the stored day's quotes through the registered screen's constants (read only). /api/collect?only=day-quotes-audit */
export async function auditDayQuotesStore(sql: Sql): Promise<{ day: string | null; at: string | null; rows: number; hits: number; byWhy: Record<string, number>; top: ReturnType<typeof auditDayQuotes>["hits"] }> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = 'day-quotes'`;
  const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { day?: string; at?: string; rows?: Record<string, DayQuoteRow> } | null;
  const a = auditDayQuotes(v?.rows);
  const byWhy: Record<string, number> = {};
  for (const h of a.hits) byWhy[h.why] = (byWhy[h.why] ?? 0) + 1;
  return { day: v?.day ?? null, at: v?.at ?? null, rows: a.rows, hits: a.hits.length, byWhy, top: a.hits.slice(0, 100) };
}
