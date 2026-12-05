import { createServerFn } from "@tanstack/react-start";
import type { WeatherNormalsView } from "@/lib/weather-normals.server";

export type { NormalsDay, NormalsStation, WeatherNormalsView } from "@/lib/weather-normals.server";

/** The Weather Service's blended forecast beside the 30-year normal for each station. Null when it could not be read. */
export const loadWeatherNormalsView = createServerFn({ method: "GET" }).handler(async (): Promise<WeatherNormalsView | null> => {
  try {
    const { loadWeatherNormals } = await import("@/lib/weather-normals.server");
    return await loadWeatherNormals();
  } catch {
    return null;
  }
});
