import { createServerFn } from "@tanstack/react-start";
import type { WeatherLiveView } from "@/lib/weather-live.server";

export type * from "@/lib/weather-live.server";

/** How long a page view waits for a due source before it is shown the kept copy (tabs30). */
export const PAGE_BUDGET_MS = 2_000;

/** Context figures only (untested, used in no score). Null when the gathering itself broke. */
export const loadWeatherLiveView = createServerFn({ method: "GET" }).handler(async (): Promise<WeatherLiveView | null> => {
  try {
    const { loadWeatherLive } = await import("@/lib/weather-live.server");
    // tabs30: a page waits at most 2 s for a source whose kept copy is due (it waited up to 12 s, and the ladders page
    // took 9.4 to 11 s in both tabs29 live checks against 1.9 s before). A slower source shows its kept copy with its
    // read time and says it was slow; the collector's warm step reads every section each half hour regardless.
    return await loadWeatherLive(Date.now(), { budgetMs: PAGE_BUDGET_MS });
  } catch {
    return null;
  }
});
