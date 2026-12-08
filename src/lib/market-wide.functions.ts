import { createServerFn } from "@tanstack/react-start";
import type { MarketWideView } from "@/lib/market-wide.server";

export type * from "@/lib/market-wide.server";

/** Kept copies only (the collector reads the sources); context figures, used in no score. Null when the store broke. */
export const loadMarketWideView = createServerFn({ method: "GET" }).handler(async (): Promise<MarketWideView | null> => {
  try {
    const { loadMarketWide } = await import("@/lib/market-wide.server");
    return await loadMarketWide();
  } catch {
    return null;
  }
});
