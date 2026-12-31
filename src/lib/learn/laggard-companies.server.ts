// lag1 (register 2026-12-31-lag1-laggard-lists-companies-only): what the stores hold of each listing on a list day.
// Store only: no outside host is asked. A read that fails throws, so no list is made from half an answer.
import type { Sql } from "../db.ts";
import { BACKFILL_KEY } from "../history/sec-filings.server.ts";
import { MASTER_KEY } from "../security-master/master.server.ts";
import { keptRevenue } from "../sig15/corpus.server.ts";
import { keyOf, type Known, type Master } from "./laggard-companies.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const isCode = (v: unknown): v is string => typeof v === "string" && /^\d{3,4}$/.test(v.trim());

export async function readMaster(sql: Sql, day: string, symbols: readonly string[]): Promise<Master> {
  const [built] = await sql<{ day: string | null }>`select value->>'day' as day from kv where key = ${MASTER_KEY}`;
  // The listing as it stood on the list day: one that has left the exchanges since keeps the kind it had.
  const rows = await sql<{ s: string; kind: string; name: string; cik: string | null }>`
    select upper(i.value) as s, sc.kind, sc.name, sc.cik from security_ids i join securities sc on sc.security_id = i.security_id
    where i.scheme = 'yahoo' and i.valid_from <= ${day}::date and (i.valid_to is null or i.valid_to > ${day}::date) order by i.valid_from`;
  const want = new Set(symbols.map(keyOf)), known = new Map<string, Known>(), ciks = new Map<string, string>();
  const stocks = new Set<string>();
  for (const r of rows) {
    const s = keyOf(r.s);
    if (r.kind === "s" || r.kind === "a") stocks.add(s);
    if (!want.has(s)) continue;
    known.set(s, { mark: r.kind, name: r.name ?? "", code: null, read: false, revenue: false });
    if (r.cik) ciks.set(s, String(Number(r.cik)));
  }
  const ask = [...known].filter(([, k]) => k.mark === "s" || k.mark === "a").map(([s]) => s);
  if (ask.length) {
    // The Form 4 reader's copy of the code, then the filing-list reader's; where neither has one, the kept revenue.
    for (const r of await sql<{ key: string; sic: string | null }>`select key, value->>'sic' as sic from kv where key = any(${ask.map((s) => `sec-form4:${s}`)}::text[])`) {
      const k = known.get(r.key.slice("sec-form4:".length));
      if (k && isCode(r.sic)) k.code = r.sic.trim();
    }
    const [bf] = await sql<{ sic: unknown }>`select value->'sic' as sic from kv where key = ${BACKFILL_KEY}`;
    const lists = new Map(Object.entries(asJson<Record<string, [string | null, string | null]> | null>(bf?.sic ?? null) ?? {}).map(([c, v]) => [String(Number(c)), v]));
    for (const s of ask) {
      const k = known.get(s)!, list = ciks.has(s) ? lists.get(ciks.get(s)!) : undefined;
      if (!Array.isArray(list)) continue;
      k.read = true;
      if (!k.code && isCode(list[0])) k.code = list[0].trim();
    }
    const rest = ask.filter((s) => !known.get(s)!.code && !known.get(s)!.read);
    if (rest.length) {
      for (const r of await sql<{ key: string; ttm: unknown; years: unknown }>`select key, coalesce(kv.value->'data'->'held'->>'ttm', value->'data'->'ttm'->>'revenue') as ttm,
          case when jsonb_typeof(kv.value->'data'->'held'->'years') = 'array' then (select jsonb_agg(jsonb_build_object('revenue', y->1)) from jsonb_array_elements(kv.value->'data'->'held'->'years') y) else value->'data'->'years' end as years
        from kv where key = any(${rest.map((s) => `sec-fundamentals:${s}`)}::text[])`) {
        const k = known.get(r.key.slice("sec-fundamentals:".length));
        if (k) k.revenue = keptRevenue(r.ttm, r.years) != null;
      }
    }
  }
  return { builtOn: built?.day ? String(built.day).slice(0, 10) : null, stocks: stocks.size, known };
}
