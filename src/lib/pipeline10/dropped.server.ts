// The store side of dropped.ts, called by every reader of Yahoo's batched daily answer right after it is parsed. Store
// reads only; no outside request. Only the days asked for are read, by primary key, so a batch of 20 costs a few rows.
import type { Sql } from "../db.ts";
import { DROPPED_STORES, LOOK_BACK, STORE_WORDS, daysNeeded, fillFrom, missingSessions, usListing, type Closes, type DroppedStore } from "./dropped.ts";

type ByDay = Map<string, Map<string, number>>;
const collect = (rows: ReadonlyArray<{ symbol: string; day: string; close: number }>): ByDay => {
  const out: ByDay = new Map();
  for (const r of rows) {
    const m = out.get(String(r.symbol)) ?? new Map<string, number>();
    if (Number(r.close) > 0) m.set(String(r.day).slice(0, 10), Number(r.close));
    out.set(String(r.symbol), m);
  }
  return out;
};

/** A store's closes of these symbols on these days (each symbol its own days). */
export async function storeCloses(sql: Sql, store: DroppedStore, want: ReadonlyMap<string, readonly string[]>): Promise<ByDay> {
  if (store === "universe_bars") {
    const packs = await (await import("../screener-every.server.ts")).readPacks(sql, [...want.keys()]);
    return new Map([...packs].map(([s, p]) => [s, new Map(p.pack.d.map((d, k) => [d, p.pack.c[k]]))]));
  }
  const s: string[] = [];
  const d: string[] = [];
  for (const [symbol, days] of want) for (const day of days) {
    s.push(symbol);
    d.push(day);
  }
  const text = store === "closes_daily"
    ? "select c.symbol, c.day::text as day, c.close * c.adj_factor as close from unnest($1::text[], $2::text[]) as t(s, d) join closes_daily c on c.symbol = t.s and c.day = t.d::date"
    : `select t.s as symbol, e.day::text as day, e.close from unnest($1::text[], $2::text[]) as t(s, d)
       join marketstack_queue q on q.scope = 'us' and q.symbol = any(array[t.s, replace(t.s, '-', '.')]) join marketstack_eod e on e.symbol = q.ms_symbol and e.day = t.d::date`;
  const rows: Array<{ symbol: string; day: string; close: number }> = [];
  for (let i = 0; i < s.length; i += 5000) rows.push(...(await sql.query<{ symbol: string; day: string; close: number }>(text, [s.slice(i, i + 5000), d.slice(i, i + 5000)])));
  return collect(rows);
}

export type DroppedCount = { symbols: number; missing: number; filled: Partial<Record<DroppedStore, number>>; left: number };

/**
 * The series with each missing session filled from the first store that holds it and agrees around it. New objects for
 * the symbols that changed; the map given is not touched (closes_daily is written from the answer as received). Never
 * throws: a store that cannot be read fills nothing.
 */
export async function fillDropped<T extends Closes>(series: ReadonlyMap<string, T>, opts: { sql?: Sql; sessions?: number } = {}): Promise<{ series: Map<string, T>; count: DroppedCount }> {
  const out = new Map(series);
  const count: DroppedCount = { symbols: 0, missing: 0, filled: {}, left: 0 };
  let left = new Map<string, string[]>();
  for (const [symbol, s] of series) {
    if (!usListing(symbol)) continue;
    const m = missingSessions(s, opts.sessions ?? LOOK_BACK);
    if (m.length) left.set(symbol, m);
    count.missing += m.length;
  }
  count.symbols = left.size;
  count.left = count.missing;
  if (!left.size) return { series: out, count };
  let sql = opts.sql;
  if (!sql) {
    // A reader with no database of its own: the site's, and nothing in a test or a preview.
    try {
      const db = await import("@/lib/db");
      if (db.dbSource !== "neon") return { series: out, count };
      sql = await db.getSql();
    } catch {
      return { series: out, count };
    }
  }
  for (const store of DROPPED_STORES) {
    try {
      const got = await storeCloses(sql, store, new Map([...left].map(([s, m]) => [s, daysNeeded(series.get(s)!, m)])));
      const next = new Map<string, string[]>();
      for (const [symbol, m] of left) {
        const closes = got.get(symbol);
        const r = closes ? fillFrom(out.get(symbol)!, m, store, closes) : { series: null, left: m };
        if (r.series) out.set(symbol, r.series as T);
        const n = m.length - r.left.length;
        if (n) count.filled[store] = (count.filled[store] ?? 0) + n;
        count.left -= n;
        if (r.left.length) next.set(symbol, r.left);
      }
      left = next;
    } catch {
      /* this store could not be read: the next one, or missing */
    }
    if (!left.size) break;
  }
  return { series: out, count };
}

/** A clause for a run note; empty when no session was missing. */
export function droppedNote(c: DroppedCount): string {
  if (!c.missing) return "";
  const parts = DROPPED_STORES.filter((s) => c.filled[s]).map((s) => `${c.filled[s]} from ${STORE_WORDS[s]}`);
  return `; ${c.missing} sessions the answer left out${parts.length ? `: ${parts.join(", ")}` : ""}${c.left ? `${parts.length ? ", " : ": "}${c.left} not stored anywhere` : ""}`;
}
