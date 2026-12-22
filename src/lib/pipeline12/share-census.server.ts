// pipeline12 (brief item 3), read only: every stock with a listed "split" whose ratio no split has (a spin-off, a
// distribution or a stock dividend), and whether a figure that multiplies a price by a share count read across it.
//   GET /api/collect?only=pipeline7&step=share-changes   (nothing written)
// For each: the listed changes (all three lists), the kept SEC copy's share count date and newest filing, whether the
// market value and the P/E are now withheld (the count or filing is older than the change), and the value list's row.
import type { Sql } from "../db.ts";
import { isShareSplit } from "./share-change.ts";

const asJson = <T,>(v: unknown): T | null => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export async function shareChangeCensus(sql: Sql, opts: { now: () => number; days?: number }): Promise<Record<string, unknown>> {
  const from = new Date(opts.now() - (opts.days ?? 730) * 86_400_000).toISOString().slice(0, 10);
  const listed = await sql.query<{ symbol: string; day: string; ratio: number; list: string }>(
    `select replace(symbol, '.', '-') as symbol, day::text as day, factor as ratio, 'marketstack_splits' as list from marketstack_splits where day > $1::date and factor > 0
     union all select replace(symbol, '.', '-'), effective::text, 1 / factor, 'price_adjustments' from price_adjustments where kind = 'split' and effective > $1::date and factor > 0
     union all select replace(p.symbol, '.', '-'), e->>'day', (e->>'ratio')::float8, 'dividend_profiles' from dividend_profiles p, jsonb_array_elements(case when jsonb_typeof(p.splits) = 'array' then p.splits else '[]'::jsonb end) e
       where e->>'day' > ($1::date)::text and (e->>'ratio')::float8 > 0`, [from]);
  const by = new Map<string, Array<{ day: string; ratio: number; list: string }>>();
  for (const r of listed) {
    const ratio = Number(r.ratio);
    if (isShareSplit(ratio) || Math.abs(Math.log(ratio)) < 1e-6) continue;
    const s = String(r.symbol).toUpperCase();
    by.set(s, [...(by.get(s) ?? []), { day: String(r.day).slice(0, 10), ratio: Math.round(ratio * 1e6) / 1e6, list: String(r.list) }]);
  }
  const symbols = [...by.keys()].sort();
  const { secSymbol } = await import("../company-fundamentals.server.ts");
  const keyOf = new Map<string, string>(symbols.map((s) => [`sec-fundamentals:${secSymbol(s) ?? s}`, s] as const));
  const keys = [...keyOf.keys()];
  const kept = new Map<string, { asOf: string | null; filed: string | null }>();
  if (keys.length) {
    const rows = await sql.query<{ key: string; value: unknown }>("select key, value from kv where key = any($1::text[])", [keys]);
    for (const r of rows) {
      const v = asJson<{ data?: { shares?: { asOf?: string } | null; filed?: string | null } | null }>(r.value);
      kept.set(keyOf.get(String(r.key)) ?? String(r.key), { asOf: v?.data?.shares?.asOf ?? null, filed: v?.data?.filed ?? null });
    }
  }
  const listRows = symbols.length ? await sql.query<{ symbol: string; day: string; rank: number; market_value: number }>("select symbol, day::text as day, rank, market_value from value_rows where symbol = any($1::text[])", [symbols]).catch(() => []) : [];
  const onList = new Map(listRows.map((r) => [String(r.symbol), { day: String(r.day).slice(0, 10), rank: Number(r.rank), marketValue: Number(r.market_value) }]));
  const rows = symbols.map((s) => {
    const changes = by.get(s)!.sort((a, b) => (a.day < b.day ? -1 : 1));
    const k = kept.get(s) ?? null;
    const newest = changes[changes.length - 1].day;
    const mvWithheld = !!k?.asOf && changes.some((c) => c.day > k.asOf!);
    const peWithheld = !!k?.filed && changes.some((c) => c.day > k.filed!);
    return { symbol: s, changes, newest, secCopy: !!k, countAsOf: k?.asOf ?? null, filed: k?.filed ?? null, mvWithheld, peWithheld, valueList: onList.get(s) ?? null };
  });
  return {
    from, stocks: rows.length,
    withSecCopy: rows.filter((r) => r.secCopy).length,
    marketValueWithheld: rows.filter((r) => r.mvWithheld).map((r) => r.symbol),
    peWithheld: rows.filter((r) => r.peWithheld).map((r) => r.symbol),
    onValueList: rows.filter((r) => r.valueList).map((r) => r.symbol),
    rows,
  };
}
