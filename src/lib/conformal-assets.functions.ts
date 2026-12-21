import { createServerFn } from "@tanstack/react-start";
import { assetRange, finishedCutoff, type AssetRange } from "@/lib/conformal-assets";
import type { FrozenTable } from "@/lib/conformal";
import { RANGE_MARKETS, seriesFromChart, type YahooChart } from "@/lib/ranges";
import { inBatches } from "@/lib/in-batches";

// The conformal 5- and 20-bar ranges (new version) for the fourteen ranged markets: history
// 2026-12-12-m5-conformal-assets-history, forward 2026-12-13-m5-conformal-assets-forward. Issued from the frozen
// tables only when that history verdict lets a range be shown. One Yahoo daily chart per market, kept an hour.

export type ConformalAssets = {
  checkedAt: string;
  /** Null when the history test does not let a range be shown. */
  verdict: string;
  markets: Array<{ yahoo: string; ids: string[]; kind: string; ranges: AssetRange[] }>;
};

const HOUR = 3600_000;
let cache: { at: number; ttl: number; data: ConformalAssets } | null = null;
let pending: Promise<ConformalAssets> | null = null;

/** The frozen tables of the horizons whose history verdict passed (or passed in part). */
export async function assetTables(): Promise<{ verdict: string; tables: FrozenTable[] }> {
  const { m5Assets } = await import("@/lib/models5-ranges-results");
  const ok = (v: string) => v === "passed" || v === "passed in part";
  if (!ok(m5Assets.verdict)) return { verdict: m5Assets.verdict, tables: [] };
  const tables = m5Assets.horizons.filter((h) => ok(h.verdict) && h.frozen).map((h) => h.frozen as unknown as FrozenTable);
  return { verdict: m5Assets.verdict, tables };
}

async function readChart(symbol: string): Promise<YahooChart | null> {
  try {
    const now = Math.floor(Date.now() / 1000);
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=0&period2=${now}&interval=1d`, {
      headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    return (await res.json()) as YahooChart;
  } catch {
    return null;
  }
}

/** One market's ranges from its daily chart; null when the chart could not be read or gave no range. */
async function marketRanges(m: (typeof RANGE_MARKETS)[number], tables: FrozenTable[], read: (symbol: string) => Promise<YahooChart | null>): Promise<ConformalAssets["markets"][number] | null> {
  const chart = await read(m.yahoo);
  let s = null;
  // dataaudit10 F7: finished bars only (the running bar is not the origin's close).
  const tz = chart?.chart?.result?.[0]?.meta?.exchangeTimezoneName;
  try { s = chart ? seriesFromChart(chart, m.kind, tz ? finishedCutoff(m.kind, Date.now(), tz) : undefined) : null; } catch { s = null; }
  if (!s) return null;
  const ranges = tables.map((t) => assetRange({ cls: m.cls, kind: m.kind, dates: s.dates, ret: s.ret, closes: s.closes, table: t })).filter((r): r is AssetRange => r != null);
  return ranges.length ? { yahoo: m.yahoo, ids: m.ids, kind: m.kind, ranges } : null;
}

// tabs23: the fourteen charts are read three at a time, not one after another (a cold read took 3.5-7.4 s, the fund
// page's last read). Same host, same client, same requests: only the order changes (src/lib/in-batches.ts).
export const CHART_READS_AT_ONCE = 3;

/** The ranges now. Cached for an hour (five minutes when a market could not be read). Never throws. */
export async function conformalAssetsNow(read: (symbol: string) => Promise<YahooChart | null> = readChart): Promise<ConformalAssets> {
  if (cache && Date.now() - cache.at < cache.ttl) return cache.data;
  if (pending) return pending;
  pending = (async () => {
    const { verdict, tables } = await assetTables().catch(() => ({ verdict: "could not be read", tables: [] as FrozenTable[] }));
    const markets: ConformalAssets["markets"] = [];
    let missing = 0;
    if (tables.length) {
      const got = await inBatches(RANGE_MARKETS, CHART_READS_AT_ONCE, (m) => marketRanges(m, tables, read).catch(() => null));
      for (const g of got) {
        if (g) markets.push(g);
        else missing++;
      }
    }
    const data: ConformalAssets = { checkedAt: new Date().toISOString(), verdict, markets };
    cache = { at: Date.now(), ttl: missing ? 5 * 60_000 : HOUR, data };
    for (const g of markets) one.set(g.yahoo, { at: cache.at, ttl: cache.ttl, data: { ...data, markets: [g] } });
    return data;
  })().finally(() => { pending = null; });
  return pending;
}

const one = new Map<string, { at: number; ttl: number; data: ConformalAssets }>();

/**
 * tabs23: one market's ranges, for its own page (a fund, coin or currency page asked for all fourteen charts to draw
 * one line). Served from the whole set when it is cached; otherwise one chart read. Never throws.
 */
export async function conformalAssetFor(yahoo: string, read: (symbol: string) => Promise<YahooChart | null> = readChart): Promise<ConformalAssets> {
  const m = RANGE_MARKETS.find((x) => x.yahoo === yahoo);
  if (!m) return { checkedAt: new Date().toISOString(), verdict: "not a ranged market", markets: [] };
  if (cache && Date.now() - cache.at < cache.ttl) return { ...cache.data, markets: cache.data.markets.filter((x) => x.yahoo === yahoo) };
  const hit = one.get(yahoo);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.data;
  const { verdict, tables } = await assetTables().catch(() => ({ verdict: "could not be read", tables: [] as FrozenTable[] }));
  const g = tables.length ? await marketRanges(m, tables, read).catch(() => null) : null;
  const data: ConformalAssets = { checkedAt: new Date().toISOString(), verdict, markets: g ? [g] : [] };
  one.set(yahoo, { at: Date.now(), ttl: g ? HOUR : 5 * 60_000, data });
  return data;
}

/** For the test: forget every cached answer. */
export function resetConformalCache(): void {
  cache = null;
  pending = null;
  one.clear();
}

export const loadConformalAssets = createServerFn({ method: "GET" }).handler(async (): Promise<ConformalAssets> => conformalAssetsNow());

/** tabs23: one market's ranges (its Yahoo symbol), for the market's own page. */
export const loadConformalAssetFor = createServerFn({ method: "GET" })
  .validator((input: { yahoo: string }) => ({ yahoo: String(input?.yahoo ?? "").slice(0, 16) }))
  .handler(async ({ data }): Promise<ConformalAssets> => conformalAssetFor(data.yahoo));
