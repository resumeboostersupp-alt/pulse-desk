import { createServerFn } from "@tanstack/react-start";
import type { WeatherForwardResult } from "@/lib/weather-forward.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { WeatherForwardResult } from "@/lib/weather-forward.server";

/** The forward weather log's running count, or the reason there is none (no database on this host). */
export type WeatherForwardLoad = { result: WeatherForwardResult; unavailable: null } | { result: null; unavailable: string };

export const loadWeatherForward = createServerFn({ method: "GET" }).handler(async (): Promise<WeatherForwardLoad> => {
  try {
    const { loadWeatherForwardRecord } = await import("@/lib/weather-forward.server");
    return { result: await loadWeatherForwardRecord(), unavailable: null };
  } catch (error) {
    return { result: null, unavailable: plainUnavailable(error, "The database did not answer.", "weather-forward.functions.ts") };
  }
});
