import { createServerFn } from "@tanstack/react-start";
import type { NewsQuotes } from "@/lib/news-moves.server";
import type { FeedView } from "@/lib/feed-cache.server";

export type { NewsQuotes } from "@/lib/news-moves.server";

/** 15-minute prices for the News tab's ticker groups (at most ten symbols), from the kv-kept feed. Null when it could not be read. */
export const loadNewsQuotesFn = createServerFn({ method: "GET" })
  .validator((input: { symbols: string[] }) => ({ symbols: Array.isArray(input?.symbols) ? input.symbols.map(String).slice(0, 10) : [] }))
  .handler(async ({ data }): Promise<FeedView<NewsQuotes> | null> => {
    try {
      const { loadNewsQuotes } = await import("@/lib/news-moves.server");
      return await loadNewsQuotes(data.symbols);
    } catch {
      return null;
    }
  });
