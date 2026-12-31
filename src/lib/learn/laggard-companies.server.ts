// lag1, lag2 (register 2026-12-31-lag1-laggard-lists-companies-only and -lag2-laggard-lists-second-proof-of-a-company): what the stores hold of each listing on a list day.
// Store only: no outside host is asked. A read that fails throws, so no list is made from half an answer.
import type { Sql } from "../db.ts";
import { BACKFILL_KEY } from "../history/sec-filings.server.ts";
import { MASTER_KEY } from "../security-master/master.server.ts";
import { keyOf, type Known, type Master } from "./laggard-companies.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const isCode = (v: unknown): v is string => typeof v === "string" && /^\d{3,4}$/.test(v.trim());

export async function readMaster(sql: Sql, day: string, symbols: readonly string[], industry: ReadonlyMap<string, string> = new Map()): Promise<Master> {
  const [built] = await sql<{ day: string | null }>`select value->>'day' as day from kv where key = ${MASTER_KEY}`;
  // The listing as it stood on the list day: one that has left the exchanges since keeps the kind it had. lag2: also one
  // dropped on the list day itself, because the exchanges' files already show the next session by then.
  const rows = await sql<{ s: string; kind: string; name: string; cik: string | null }>`
    select upper(i.value) as s, sc.kind, sc.name, sc.cik from security_ids i join securities sc on sc.security_id = i.security_id
    where i.scheme = 'yahoo' and i.valid_from <= ${day}::date and (i.valid_to is null or i.valid_to >= ${day}::date) order by i.valid_from, i.valid_to nulls last`;
  const want = new Set(symbols.map(keyOf)), known = new Map<string, Known>(), ciks = new Map<string, string>();
  const stocks = new Set<string>(), named = (x: string | null) => String(x ?? "").trim().toLowerCase();
  const units = new Set(rows.filter((r) => r.kind === "u" && r.name).map((r) => named(r.name)));
  const labels = new Map([...industry].map(([s, x]) => [keyOf(s), x]));
  for (const r of rows) {
    const s = keyOf(r.s);
    if (r.kind === "s" || r.kind === "a") stocks.add(s);
    if (!want.has(s)) continue;
    known.set(s, { mark: r.kind, name: r.name ?? "", code: null, read: false, revenue: false, industry: labels.get(s) ?? null, unit: units.has(named(r.name)), cik: Boolean(r.cik), figures: false });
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
      // lag2: revenue in any kept quarter, year or twelve months, also where it was set aside as uncertain (sig19: `held`).
      for (const r of await sql<{ key: string; figures: boolean; revenue: boolean }>`select key, jsonb_typeof(value->'data') = 'object' as figures,
          coalesce(jsonb_path_exists(value->'data', '$.ttm.revenue ? (@ > 0)') or jsonb_path_exists(value->'data', '$.quarters[*].revenue ? (@ > 0)') or jsonb_path_exists(value->'data', '$.years[*].revenue ? (@ > 0)')
            or jsonb_path_exists(value->'data', '$.held.ttm ? (@ > 0)') or jsonb_path_exists(value->'data', '$.held.quarters[*][1] ? (@ > 0)') or jsonb_path_exists(value->'data', '$.held.years[*][1] ? (@ > 0)'), false) as revenue
        from kv where key = any(${rest.map((s) => `sec-fundamentals:${s}`)}::text[])`) {
        const k = known.get(r.key.slice("sec-fundamentals:".length));
        if (k) [k.revenue, k.figures] = [r.revenue === true, r.figures === true];
      }
    }
  }
  return { builtOn: built?.day ? String(built.day).slice(0, 10) : null, stocks: stocks.size, known };
}

/** lag2, for the counts: when our list of securities held each of these symbols, newest span last. */
export async function heldWhen(sql: Sql, symbols: readonly string[]): Promise<Map<string, Array<{ mark: string; from: string; to: string | null }>>> {
  const out = new Map<string, Array<{ mark: string; from: string; to: string | null }>>();
  if (!symbols.length) return out;
  for (const r of await sql<{ s: string; mark: string; f: string; t: string | null }>`select upper(i.value) as s, sc.kind as mark, i.valid_from::text as f, i.valid_to::text as t
      from security_ids i join securities sc on sc.security_id = i.security_id where i.scheme = 'yahoo' and i.value = any(${symbols.map(keyOf)}::text[]) order by i.valid_from`) {
    out.set(keyOf(r.s), [...(out.get(keyOf(r.s)) ?? []), { mark: r.mark, from: r.f, to: r.t }]);
  }
  return out;
}
