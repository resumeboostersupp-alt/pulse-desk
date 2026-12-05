import { createServerFn } from "@tanstack/react-start";
import type { WeatherOutlooks } from "@/lib/weather-outlooks.server";

export type { WeatherOutlooks } from "@/lib/weather-outlooks.server";

/** NWS alerts and discussions, CPC 6-10 and 8-14 day outlooks, NHC tropical outlooks and NOAA tide gauges. Null when it could not be read. */
export const loadWeatherOutlooksView = createServerFn({ method: "GET" }).handler(async (): Promise<WeatherOutlooks | null> => {
  try {
    const { loadWeatherOutlooks } = await import("@/lib/weather-outlooks.server");
    return await loadWeatherOutlooks();
  } catch {
    return null;
  }
});
