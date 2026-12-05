import { createServerFn } from "@tanstack/react-start";
import type { WeatherLiveView } from "@/lib/weather-live.server";

export type * from "@/lib/weather-live.server";

/** Context figures only (untested, used in no score). Null when the gathering itself broke. */
export const loadWeatherLiveView = createServerFn({ method: "GET" }).handler(async (): Promise<WeatherLiveView | null> => {
  try {
    const { loadWeatherLive } = await import("@/lib/weather-live.server");
    return await loadWeatherLive(Date.now());
  } catch {
    return null;
  }
});
