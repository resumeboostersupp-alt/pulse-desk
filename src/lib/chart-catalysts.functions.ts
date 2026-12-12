import { createServerFn } from "@tanstack/react-start";
import type { CatalystAsset, ChartCatalystsLoad } from "@/lib/chart-catalysts";

// The chart's "Catalysts" filter (owner 2026-12-09): one read per asset of the events already stored for it
// (chart-catalysts.server.ts). Store reads only; the loader refuses any outside request. The browser asks once per
// asset for the whole history the chart can show (ten years back, about a year ahead); switching chips or windows
// afterwards redraws from that answer without asking again.

const KINDS: readonly CatalystAsset[] = ["equity", "crypto", "fx", "futures", "bet"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const loadChartCatalystsFn = createServerFn({ method: "GET" })
  .validator((input: { symbol: string; kind: CatalystAsset; from: string; to: string }) => ({
    symbol: String(input?.symbol ?? "").slice(0, 80),
    kind: KINDS.includes(input?.kind) ? input.kind : ("equity" as CatalystAsset),
    from: DAY.test(String(input?.from)) ? String(input.from) : "",
    to: DAY.test(String(input?.to)) ? String(input.to) : "",
  }))
  .handler(async ({ data }): Promise<ChartCatalystsLoad> => {
    const empty = (unavailable: string): ChartCatalystsLoad => ({ symbol: data.symbol, kind: data.kind, from: data.from, to: data.to, day: "", asOf: new Date().toISOString(), events: [], groups: [], outsideRefused: 0, unavailable });
    if (!data.symbol || !data.from || !data.to || data.from > data.to) return empty("The request named no asset or no dates.");
    try {
      const [{ getSql }, { chartCatalysts }] = await Promise.all([import("@/lib/db"), import("@/lib/chart-catalysts.server")]);
      return await chartCatalysts(await getSql(), data.symbol, data.from, data.to, { kind: data.kind });
    } catch (error) {
      return empty(error instanceof Error ? error.message : "The database did not answer.");
    }
  });
