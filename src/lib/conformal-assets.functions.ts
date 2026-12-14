import { createServerFn } from "@tanstack/react-start";
import { assetRange, finishedCutoff, type AssetRange } from "@/lib/conformal-assets";
import type { FrozenTable } from "@/lib/conformal";
import { RANGE_MARKETS, seriesFromChart, type YahooChart } from "@/lib/ranges";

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

/** The ranges now. Cached for an hour (five minutes when a market could not be read). Never throws. */
export async function conformalAssetsNow(): Promise<ConformalAssets> {
  if (cache && Date.now() - cache.at < cache.ttl) return cache.data;
  const { verdict, tables } = await assetTables().catch(() => ({ verdict: "could not be read", tables: [] as FrozenTable[] }));
  const markets: ConformalAssets["markets"] = [];
  let missing = 0;
  if (tables.length) {
    for (const m of RANGE_MARKETS) {
      const chart = await readChart(m.yahoo);
      let s = null;
      // dataaudit10 F7: finished bars only (the running bar is not the origin's close).
      const tz = chart?.chart?.result?.[0]?.meta?.exchangeTimezoneName;
      try { s = chart ? seriesFromChart(chart, m.kind, tz ? finishedCutoff(m.kind, Date.now(), tz) : undefined) : null; } catch { s = null; }
      if (!s) { missing++; continue; }
      const ranges = tables.map((t) => assetRange({ cls: m.cls, kind: m.kind, dates: s.dates, ret: s.ret, closes: s.closes, table: t })).filter((r): r is AssetRange => r != null);
      if (ranges.length) markets.push({ yahoo: m.yahoo, ids: m.ids, kind: m.kind, ranges });
      else missing++;
    }
  }
  const data: ConformalAssets = { checkedAt: new Date().toISOString(), verdict, markets };
  cache = { at: Date.now(), ttl: missing ? 5 * 60_000 : HOUR, data };
  return data;
}

export const loadConformalAssets = createServerFn({ method: "GET" }).handler(async (): Promise<ConformalAssets> => conformalAssetsNow());
