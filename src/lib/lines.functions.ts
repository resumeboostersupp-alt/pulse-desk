import { createServerFn } from "@tanstack/react-start";

export type TrendLine = { id: string; /** The ten-month average of finished month-end closes, and the last of them. null when history is short. */ line: number | null; monthClose: number | null };

/**
 * The ten-month trend line for a handful of markets at once, for the watchlist
 * and holdings readings. One batched request per twenty symbols. Prices are as
 * traded, the same as each chart's own line.
 */
export const loadLines = createServerFn({ method: "POST" })
  .validator((input: { ids: string[] }) => input)
  .handler(async ({ data }): Promise<TrendLine[]> => {
    const ids = [...new Set(data.ids.map((id) => id.replace(/[^A-Za-z0-9.=^-]/g, "")).filter(Boolean))].slice(0, 80);
    const out: TrendLine[] = [];
    const thisMonth = new Date().toISOString().slice(0, 7);
    for (let i = 0; i < ids.length; i += 20) {
      const chunk = ids.slice(i, i + 20);
      try {
        const res = await fetch(`https://query1.finance.yahoo.com/v7/finance/spark?symbols=${chunk.map(encodeURIComponent).join(",")}&range=2y&interval=1mo`, {
          headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" },
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) continue;
        const body = (await res.json()) as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } };
        for (const row of body.spark?.result ?? []) {
          const stamps = row.response?.[0]?.timestamp ?? [];
          const closes = row.response?.[0]?.indicators?.quote?.[0]?.close ?? [];
          const finished: number[] = [];
          stamps.forEach((stamp, k) => {
            const c = closes[k];
            // The running month is unfinished, so it is left out of the line.
            if (c != null && Number.isFinite(c) && c > 0 && new Date(stamp * 1000).toISOString().slice(0, 7) < thisMonth) finished.push(c);
          });
          if (!row.symbol) continue;
          out.push({ id: row.symbol, line: finished.length >= 10 ? finished.slice(-10).reduce((a, b) => a + b, 0) / 10 : null, monthClose: finished.at(-1) ?? null });
        }
      } catch { /* one batch can fail; its rows simply have no reading */ }
    }
    return out;
  });
