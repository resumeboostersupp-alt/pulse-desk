import { createServerFn } from "@tanstack/react-start";
import type { SentimentDashboard } from "@/lib/sentiment-gauges.server";

export type { SentimentDashboard, ExtraReading } from "@/lib/sentiment-gauges.server";

/** The market-wide sentiment gauges, each on its own with its source, percentile and test verdict. Display only. */
export const loadSentimentDashboardView = createServerFn({ method: "GET" }).handler(async (): Promise<SentimentDashboard | null> => {
  try {
    const { loadSentimentDashboard } = await import("@/lib/sentiment-gauges.server");
    return await loadSentimentDashboard();
  } catch {
    return null;
  }
});
