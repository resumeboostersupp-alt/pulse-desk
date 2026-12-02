import { createServerFn } from "@tanstack/react-start";
import { stockFundRange } from "@/lib/stock-fund-range-results";
import { localDate } from "@/lib/ranges";
import { fundSeriesFromChart, issueFundWeek, shownFunds, tableFor, targetWeekOf, type FundChart, type FundRange } from "@/lib/stock-ranges-live";

// Register 2026-12-02-stock-fund-range-repair: the weekly range for the stock funds whose repaired range passed
// (EFA and EEM today), issued live at the last close of the previous week by the tested recipe in
// src/lib/stock-ranges-live.ts. Reads Yahoo's whole daily history (the label ranks today's swing against all of it).

export type FundRangesNow = {
  checkedAt: string;
  /** One entry per fund the results file shows a range for; issued is null when its history did not load or is stale. */
  markets: Array<{ symbol: string; cls: string; issued: FundRange | null }>;
};

const HOUR = 60 * 60 * 1000;
let cache: { at: number; ttl: number; data: FundRangesNow } | null = null;

export const loadFundRanges = createServerFn({ method: "GET" }).handler(async (): Promise<FundRangesNow> => fundRangesNow());

async function readChart(symbol: string): Promise<FundChart | null> {
  try {
    const now = Math.floor(Date.now() / 1000);
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=0&period2=${now}&interval=1d&events=div`, {
      headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    return (await res.json()) as FundChart;
  } catch {
    return null;
  }
}

/** The ranges now. Cached for an hour (five minutes when a fund could not be read). Never throws. */
export async function fundRangesNow(): Promise<FundRangesNow> {
  if (cache && Date.now() - cache.at < cache.ttl) return cache.data;
  const markets: FundRangesNow["markets"] = [];
  let missing = 0;
  for (const { symbol, cls } of shownFunds(stockFundRange)) {
    let issued: FundRange | null = null;
    try {
      const chart = await readChart(symbol);
      const s = chart ? fundSeriesFromChart(chart) : null;
      if (s) {
        const today = localDate(Date.now(), s.tz ?? "America/New_York");
        issued = issueFundWeek(s, targetWeekOf(today), (y) => tableFor(stockFundRange, cls, y));
      }
    } catch {
      issued = null;
    }
    if (!issued) missing++;
    markets.push({ symbol, cls, issued });
  }
  const data: FundRangesNow = { checkedAt: new Date().toISOString(), markets };
  cache = { at: Date.now(), ttl: missing ? 5 * 60 * 1000 : HOUR, data };
  return data;
}
