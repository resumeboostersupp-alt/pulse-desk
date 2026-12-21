// GET /api/collect?only=audit1&family=dividend-gaps: how many payers' lists hold a payment twice, and how many lack a
// payment of the last year that Marketstack's stored list holds (dividend-lists.ts). Store reads only, nothing written.
import type { Sql } from "../db.ts";
import type { DivEvent } from "../dividends.ts";
import { missingFor } from "../dividends.server.ts";
import { oncePerPayment } from "./dividend-lists.ts";

const asList = <T,>(v: unknown): T[] => ((typeof v === "string" ? JSON.parse(v) : v) as T[] | null) ?? [];

export async function readDividendGaps(sql: Sql): Promise<Record<string, unknown>> {
  const payers = await sql.query<{ symbol: string; day: string }>("select symbol, to_char(read_at at time zone 'UTC', 'YYYY-MM-DD') as day from dividend_profiles where ok and payer order by symbol", []);
  const repeats: Array<{ symbol: string; dropped: string[] }> = [];
  let repeated = 0;
  for (let i = 0; i < payers.length; i += 500) {
    for (const r of await sql.query<{ symbol: string; events: unknown }>("select symbol, events from dividend_profiles where symbol = any($1::text[])", [payers.slice(i, i + 500).map((p) => p.symbol)])) {
      const all = asList<DivEvent>(r.events);
      const kept = new Set(oncePerPayment(all).map((e) => e.day));
      const dropped = all.filter((e) => !kept.has(e.day)).map((e) => e.day);
      if (!dropped.length) continue;
      repeated += dropped.length;
      repeats.push({ symbol: r.symbol, dropped });
    }
  }
  const missing = await missingFor(sql, payers.map((p) => ({ s: p.symbol, asOf: p.day })));
  return { payers: payers.length, repeats: { payers: repeats.length, payments: repeated, rows: repeats.slice(0, 100) }, missing: { payers: missing.size, payments: [...missing.values()].reduce((n, d) => n + d.days.length, 0), shortLists: [...missing.values()].filter((m) => m.short).length, rows: [...missing].slice(0, 300).map(([symbol, m]) => ({ symbol, days: m.days, ...(m.short ? { short: m.short } : {}) })) } };
}
