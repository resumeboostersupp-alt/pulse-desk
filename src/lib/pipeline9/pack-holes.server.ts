// The store side of pack-holes.ts. The nightly step (screener-every.server.ts addScanDays) fills holes as it adds a
// session. The count, and the one-off fill, by hand:
//   GET /api/collect?only=pipeline7&step=pack-holes[&s=VSH][&apply=1]   (without apply=1 nothing is written)
import { addDays } from "../nyse-calendar.ts";
import type { Sql } from "../db.ts";
import { fillHoles, packApart, packHoles } from "./pack-holes.ts";
import { readPacks, writePacks, type StoredPack } from "../screener-every.server.ts";

/** closes_daily on today's share basis for these stocks from a day on. */
export async function dailyClosesFrom(sql: Sql, symbols: readonly string[], from: string): Promise<Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, number>>();
  if (!symbols.length) return out;
  for (const r of await sql.query<{ symbol: string; day: string; close: number }>("select symbol, day::text as day, close * adj_factor as close from closes_daily where symbol = any($1::text[]) and day >= $2::date", [symbols, from])) {
    const m = out.get(String(r.symbol)) ?? new Map<string, number>();
    m.set(String(r.day).slice(0, 10), Number(r.close));
    out.set(String(r.symbol), m);
  }
  return out;
}

type Item = StoredPack & { symbol: string };
/** Packs with their holes filled; a pack with none, or none that can be filled, comes back as it was. Never throws. */
export async function fillPackHoles<T extends Item>(sql: Sql, items: readonly T[]): Promise<{ items: T[]; filled: Map<string, string[]> }> {
  const filled = new Map<string, string[]>();
  const holes = new Map(items.map((x) => [x.symbol, packHoles(x.pack)]));
  const want = items.filter((x) => holes.get(x.symbol)!.length);
  if (!want.length) return { items: [...items], filled };
  try {
    const oldest = want.flatMap((x) => holes.get(x.symbol)!).reduce((a, b) => (a < b ? a : b));
    const closes = await dailyClosesFrom(sql, want.map((x) => x.symbol), addDays(oldest, -14));
    // pipeline10 (amendment 2026-12-21-pipeline10-dropped-days, rule 5): a listing outside closes_daily, from Marketstack's
    // stored bars of the same days, under the same check on both sides of the hole.
    const outside = want.filter((x) => !closes.has(x.symbol));
    if (outside.length) {
      const { storeCloses } = await import("../pipeline10/dropped.server.ts");
      const { daysNeeded } = await import("../pipeline10/dropped.ts");
      const ms = await storeCloses(sql, "marketstack_eod", new Map(outside.map((x) => [x.symbol, daysNeeded({ days: x.pack.d }, holes.get(x.symbol)!)]))).catch(() => new Map<string, Map<string, number>>());
      for (const [s, c] of ms) closes.set(s, c);
    }
    return {
      items: items.map((x) => {
        const c = closes.get(x.symbol);
        if (!c) return x;
        const got = fillHoles(x.pack, holes.get(x.symbol)!, c);
        if (!got.filled.length) return x;
        filled.set(x.symbol, got.filled);
        return { ...x, pack: got.pack };
      }),
      filled,
    };
  } catch {
    return { items: [...items], filled: new Map() };
  }
}

export async function repairPackHoles(sql: Sql, opts: { apply: boolean; symbols?: readonly string[]; until: number; now: () => number }): Promise<Record<string, unknown>> {
  const all = opts.symbols?.length ? [...opts.symbols] : (await sql.query<{ symbol: string }>("select distinct symbol from closes_daily where day > current_date - 14 order by symbol", [])).map((r) => String(r.symbol));
  const out = { stocks: all.length, packs: 0, withHoles: 0, holes: 0, filledStocks: 0, filled: 0, apartStocks: 0, apart: 0, written: 0, stoppedEarly: false,
    // pipeline10 b: packs under 21 closes whose stock has 21 or more recent ones in closes_daily. Expected: the scan's stocks
    // are never read long into this store (universe-wide.server.ts seedList), and their page figures come from the scan.
    shortPacks: 0, shortNoLongRead: 0 };
  const examples: Array<{ symbol: string; holes: string[]; filled: string[] }> = [];
  const apart: Array<{ symbol: string; day: string; pack: number; daily: number; marketstack?: number | null }> = [];
  for (let i = 0; i < all.length; i += 500) {
    if (opts.now() > opts.until) {
      out.stoppedEarly = true;
      break;
    }
    const have = await readPacks(sql, all.slice(i, i + 500));
    const items = [...have].map(([symbol, p]) => ({ symbol, ...p }));
    out.packs += items.length;
    const got = await fillPackHoles(sql, items);
    for (const x of items) {
      const holes = packHoles(x.pack);
      if (!holes.length) continue;
      const f = got.filled.get(x.symbol) ?? [];
      out.withHoles++;
      out.holes += holes.length;
      out.filled += f.length;
      if (f.length) out.filledStocks++;
      if (f.length && examples.length < 60) examples.push({ symbol: x.symbol, holes, filled: f });
    }
    const newest = items.reduce((a, x) => (x.pack.d[x.pack.d.length - 1] > a ? x.pack.d[x.pack.d.length - 1] : a), "");
    const daily = newest ? await dailyClosesFrom(sql, items.map((x) => x.symbol), addDays(newest, -45)) : new Map<string, Map<string, number>>();
    for (const x of items) {
      if (x.pack.d.length < 21 && (daily.get(x.symbol)?.size ?? 0) >= 21) {
        out.shortPacks++;
        if (!x.longRead) out.shortNoLongRead++;
      }
      const a = packApart(x.pack, daily.get(x.symbol) ?? new Map());
      if (!a.length) continue;
      out.apartStocks++;
      out.apart += a.length;
      if (apart.length < 40) apart.push(...a.slice(0, 3).map((r) => ({ symbol: x.symbol, ...r })));
    }
    if (opts.apply) out.written += await writePacks(sql, got.items.filter((x) => got.filled.has(x.symbol)));
  }
  for (const r of apart) {
    const [m] = await sql.query<{ close: number }>("select e.close from marketstack_queue q join marketstack_eod e on e.symbol = q.ms_symbol where q.scope = 'us' and q.symbol in ($1, replace($1, '-', '.')) and e.day = $2::date limit 1", [r.symbol, r.day]).catch(() => []);
    r.marketstack = m ? Number(m.close) : null;
  }
  // One stock asked for by name: its newest stored closes, to see which session a move started from.
  const shown = opts.symbols?.length ? Object.fromEntries([...(await readPacks(sql, opts.symbols.slice(0, 10)))].map(([s, p]) => [s, p.pack.d.slice(-32).map((d, k, a) => [d, p.pack.c[p.pack.d.length - a.length + k]])])) : undefined;
  return { ...out, examples, apartExamples: apart, ...(shown ? { shown } : {}) };
}
