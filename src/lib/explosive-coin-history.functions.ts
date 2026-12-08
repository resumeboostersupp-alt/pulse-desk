import { createServerFn } from "@tanstack/react-start";
import type { CoinHist } from "@/lib/explosive-coin-history.server";

export type { CoinHist } from "@/lib/explosive-coin-history.server";

/** The Explosive tab's coins' readings from Coinbase daily candles (the Crypto tab's kv-kept feed, 6 hours). */
export const loadExplosiveCoinHistories = createServerFn({ method: "POST" })
  .validator((input: { coins: unknown }) => ({ coins: Array.isArray(input?.coins) ? input.coins.filter((c): c is string => typeof c === "string").slice(0, 40) : [] }))
  .handler(async ({ data }): Promise<CoinHist[] | null> => {
    if (!data.coins.length) return [];
    try {
      const { loadCoinHistories } = await import("@/lib/explosive-coin-history.server");
      return await loadCoinHistories(data.coins);
    } catch {
      return null;
    }
  });
