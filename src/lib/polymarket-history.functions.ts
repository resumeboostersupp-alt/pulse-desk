import { createServerFn } from "@tanstack/react-start";
import type { FeedView } from "@/lib/feed-cache.server";
import type { PmRow } from "@/lib/outside/polymarket-history";

export type { PmRow } from "@/lib/outside/polymarket-history";

/** Polymarket's busiest open markets with a week of prices and open interest. Null when it could not be read. */
export const loadPolymarketHistoryView = createServerFn({ method: "GET" }).handler(async (): Promise<FeedView<PmRow[]> | null> => {
  try {
    const { loadPolymarketHistory } = await import("@/lib/polymarket-history.server");
    return await loadPolymarketHistory();
  } catch {
    return null;
  }
});
