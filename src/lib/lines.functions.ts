import { createServerFn } from "@tanstack/react-start";

export type TrendLine = { id: string; /** The ten-month average of finished month-end closes, and the last of them. null when history is short. */ line: number | null; monthClose: number | null };

const LINES_KEEP_MS = 12 * 3600_000;
const linesKept = new Map<string, { at: number; month: string; line: TrendLine }>();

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
    // Only finished months count, so a symbol's line cannot change before the month does: each is kept for the
    // month (12 hours at most, so a late correction is still read) and only symbols not kept are asked for
    // (apiaudit 2026-12-08: every holdings and readings view read them all again).
    const now = Date.now();
    const want: string[] = [];
    for (const id of ids) {
      const k = linesKept.get(id);
      if (k && k.month === thisMonth && now - k.at < LINES_KEEP_MS) out.push(k.line);
      else want.push(id);
    }
    for (let i = 0; i < want.length; i += 20) {
      const chunk = want.slice(i, i + 20);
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
          const line: TrendLine = { id: row.symbol, line: finished.length >= 10 ? finished.slice(-10).reduce((a, b) => a + b, 0) / 10 : null, monthClose: finished.at(-1) ?? null };
          if (line.monthClose != null) linesKept.set(row.symbol, { at: now, month: thisMonth, line });
          out.push(line);
        }
      } catch { /* one batch can fail; its rows simply have no reading */ }
    }
    return out;
  });
