import { createServerFn } from "@tanstack/react-start";
import type { CoinDeskView } from "@/lib/coin-desk.server";
import type { CoinExtra } from "@/lib/coin-desk";

export type { CoinDeskView, Tape, History, ForwardTally } from "@/lib/coin-desk.server";

/**
 * One coin's page figures (order flow, supply and demand, catalysts, on-chain): kv-kept feeds, so a page view asks
 * Coinbase at most once a minute per coin and OKX every 30 minutes. Null when it could not be read.
 */
export const loadCoinDeskView = createServerFn({ method: "POST" })
  .validator((input: { id: string }) => ({ id: typeof input?.id === "string" && /^[A-Za-z0-9]{2,10}(-USD)?$/i.test(input.id) ? input.id.toUpperCase() : "" }))
  .handler(async ({ data }): Promise<CoinDeskView | null> => {
    if (!data.id) return null;
    try {
      const { loadCoinDesk } = await import("@/lib/coin-desk.server");
      return await loadCoinDesk(data.id);
    } catch {
      return null;
    }
  });

/** The Explosive tab's coin readings (BTC, ETH), display only. */
export const loadCoinExtrasView = createServerFn({ method: "GET" }).handler(async (): Promise<Record<string, CoinExtra[]> | null> => {
  try {
    const { loadCoinExtras } = await import("@/lib/coin-desk.server");
    return await loadCoinExtras(["BTC", "ETH"]);
  } catch {
    return null;
  }
});
