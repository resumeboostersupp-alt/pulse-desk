import { createServerFn } from "@tanstack/react-start";
import type { SentimentCardView, SentimentSet, SentimentTodayView } from "@/lib/sentiment.server";

export type { SentimentCardView, SentimentSet, SentimentTodayView, SentimentEvidence } from "@/lib/sentiment.server";
export type { SentimentRow } from "@/lib/sentiment";

const cleanSymbol = (s: unknown) => String(s ?? "").trim().toUpperCase().slice(0, 12);

/** One stock's sentiment factors (options, media, short interest) with each factor's test status. Display only. */
export const loadSentimentCardView = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ symbol: cleanSymbol((input as { symbol?: unknown } | null)?.symbol) }))
  .handler(async ({ data }): Promise<SentimentCardView | null> => {
    try {
      const { loadSentimentCard } = await import("@/lib/sentiment.server");
      return await loadSentimentCard(data.symbol);
    } catch {
      return null;
    }
  });

/** Many stocks' factors at once, from the store only (at most 300 symbols). Display only. */
export const loadSentimentBadgeSet = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const raw = (input as { symbols?: unknown } | null)?.symbols;
    return { symbols: Array.isArray(raw) ? raw.slice(0, 300).map(cleanSymbol).filter(Boolean) : [] };
  })
  .handler(async ({ data }): Promise<SentimentSet | null> => {
    try {
      const { loadSentimentSet } = await import("@/lib/sentiment.server");
      return await loadSentimentSet(data.symbols);
    } catch {
      return null;
    }
  });

/** The Options tab's "Sentiment today" lists, as the collector last built them. Display only. */
export const loadSentimentTodayView = createServerFn({ method: "GET" }).handler(async (): Promise<SentimentTodayView | null> => {
  try {
    const { loadSentimentToday } = await import("@/lib/sentiment.server");
    return await loadSentimentToday();
  } catch {
    return null;
  }
});
