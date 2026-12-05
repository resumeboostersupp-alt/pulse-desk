import { createServerFn } from "@tanstack/react-start";
import { PORTFOLIO_ASSETS } from "@/lib/portfolio";
import { lastClosedSession } from "@/lib/nyse-calendar";
import { keepRead, readingsFrom, type FundBars, type PortfolioNow } from "@/lib/portfolio-readings";

export type { FundBars, FundState, PortfolioNow } from "@/lib/portfolio-readings";

/** A failed read is not retried for this long, so the page and the collector do not keep asking. */
const FAIL_MS = 5 * 60 * 1000;

let cache: { at: number; data: PortfolioNow } | null = null;
let failedAt = 0;

export const loadPortfolio = createServerFn({ method: "GET" }).handler(async (): Promise<PortfolioNow | null> => portfolioNow().catch(() => null));

async function fundBars(symbol: string): Promise<FundBars | null> {
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&range=2y`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const r = ((await res.json()) as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { adjclose?: Array<{ adjclose?: Array<number | null> }>; quote?: Array<{ close?: Array<number | null> }> } }> } }).chart?.result?.[0];
    const adjList = r?.indicators?.adjclose?.[0]?.adjclose ?? [];
    const rawList = r?.indicators?.quote?.[0]?.close ?? [];
    const adj = new Map<string, number>();
    const raw = new Map<string, number>();
    (r?.timestamp ?? []).forEach((stamp, i) => {
      // Yahoo stamps a daily bar at the New York open; the UTC date of that moment is the session's date.
      const day = new Date(stamp * 1000).toISOString().slice(0, 10);
      const a = adjList[i];
      const c = rawList[i];
      if (a != null && Number.isFinite(a) && a > 0) adj.set(day, a);
      if (c != null && Number.isFinite(c) && c > 0) raw.set(day, c);
    });
    return { adj, raw };
  } catch {
    return null;
  }
}

/** The nine funds' readings now. Shared by the page and by the collector, which runs the pretend account on them. */
export async function portfolioNow(nowMs = Date.now(), read: (symbol: string) => Promise<FundBars | null> = fundBars): Promise<PortfolioNow | null> {
  const closed = lastClosedSession(nowMs);
  if (cache && keepRead(cache.at, cache.data.asOf, nowMs, closed)) return cache.data;
  if (nowMs - failedAt < FAIL_MS) return cache?.data ?? null;
  const bars = await Promise.all(PORTFOLIO_ASSETS.map(([symbol]) => read(symbol)));
  const data = bars.every((b): b is FundBars => b != null) ? readingsFrom(bars, closed) : null;
  if (!data) {
    failedAt = nowMs;
    return null;
  }
  cache = { at: nowMs, data };
  return data;
}

/** Testing only: forget the kept read. */
export function forgetPortfolio(): void {
  cache = null;
  failedAt = 0;
}

