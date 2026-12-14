import { createServerFn } from "@tanstack/react-start";
import type { FlowView, StockFlowView } from "@/lib/options-flow.server";
import type { CryptoTrade } from "@/lib/options-flow";
import type { FeedView } from "@/lib/feed-cache.server";

export type { FlowView, FlowContext, StockFlowView, FlowRow, TodayCache, TodayEntry, FlowQuality, FlowTallyView, SymStore } from "@/lib/options-flow.server";

/** The Options tab's "Big and unusual calls today" table, from three stored values. Null when the database did not answer. */
export const loadOptionsFlow = createServerFn({ method: "GET" }).handler(async (): Promise<FlowView | null> => {
  try {
    const [{ getSql }, { loadFlowView }] = await Promise.all([import("@/lib/db"), import("@/lib/options-flow.server")]);
    return await loadFlowView(await getSql());
  } catch {
    return null;
  }
});

/** One stock's options flow card. */
export const loadStockOptionsFlow = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const o = (input && typeof input === "object" ? input : {}) as { symbol?: unknown };
    return { symbol: String(o.symbol ?? "").trim().toUpperCase().slice(0, 12) };
  })
  .handler(async ({ data }): Promise<StockFlowView | null> => {
    try {
      const [{ getSql }, { loadStockFlow }] = await Promise.all([import("@/lib/db"), import("@/lib/options-flow.server")]);
      return await loadStockFlow(await getSql(), data.symbol);
    } catch {
      return null;
    }
  });

/** Big BTC and ETH option trades from Deribit's public tape (kept 15 minutes). */
export const loadCryptoBigTrades = createServerFn({ method: "GET" }).handler(async (): Promise<FeedView<CryptoTrade[]> | null> => {
  try {
    const { loadDeribitBigTrades } = await import("@/lib/options-flow-crypto.server");
    return await loadDeribitBigTrades();
  } catch {
    return null;
  }
});

export type { BigView, BigToday, BigEntry } from "@/lib/options-big.server";

/** "Big and unusual calls today" from Alpaca's indicative feed (options2): one stored value and the pauses. Null when the database did not answer. */
export const loadBigOptions = createServerFn({ method: "GET" }).handler(async (): Promise<import("@/lib/options-big.server").BigView | null> => {
  try {
    const [{ getSql }, { loadBigView }] = await Promise.all([import("@/lib/db"), import("@/lib/options-big.server")]);
    return await loadBigView(await getSql());
  } catch {
    return null;
  }
});
