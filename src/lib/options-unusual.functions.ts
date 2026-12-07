import { createServerFn } from "@tanstack/react-start";
import type { StockCardView, UnusualView } from "@/lib/options-unusual.server";
import type { CryptoOptionsSummary } from "@/lib/options-unusual";
import type { FeedView } from "@/lib/feed-cache.server";

export type { StockCardView, UnusualView, TestsTally, DayAgg } from "@/lib/options-unusual.server";

/** The Options tab's "Unusual options" view: one stored aggregate a day plus chips. Null when the database did not answer. */
export const loadUnusualOptions = createServerFn({ method: "GET" }).handler(async (): Promise<UnusualView | null> => {
  try {
    const [{ getSql }, { loadUnusualView }] = await Promise.all([import("@/lib/db"), import("@/lib/options-unusual.server")]);
    return await loadUnusualView(await getSql());
  } catch {
    return null;
  }
});

/** One stock's options card and unusual prints (store only). */
export const loadOptionsCard = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const o = (input && typeof input === "object" ? input : {}) as { symbol?: unknown };
    return { symbol: String(o.symbol ?? "").trim().toUpperCase().slice(0, 12) };
  })
  .handler(async ({ data }): Promise<StockCardView | null> => {
    try {
      const [{ getSql }, { loadStockCard }] = await Promise.all([import("@/lib/db"), import("@/lib/options-unusual.server")]);
      return await loadStockCard(await getSql(), data.symbol);
    } catch {
      return null;
    }
  });

/** BTC and ETH options market-wide (Deribit book summary, kept 30 minutes) with DVOL from the Crypto tab's kept copy. */
export const loadCryptoOptionsMarket = createServerFn({ method: "GET" }).handler(async (): Promise<{ summary: FeedView<CryptoOptionsSummary[]> | null; dvol: Array<{ coin: string; dvol: number | null; dvol30dAgo: number | null }> | null; dvolAt: string | null } | null> => {
  try {
    const [{ loadDeribitOptionsSummary }, { loadDeribitVol }] = await Promise.all([import("@/lib/options-flow-crypto.server"), import("@/lib/crypto-derivatives.server")]);
    const [summary, vol] = await Promise.all([loadDeribitOptionsSummary().catch(() => null), loadDeribitVol().catch(() => null)]);
    return { summary, dvol: vol?.data?.map((v) => ({ coin: v.coin, dvol: v.dvol, dvol30dAgo: v.dvol30dAgo })) ?? null, dvolAt: vol?.readAt ?? null };
  } catch {
    return null;
  }
});
