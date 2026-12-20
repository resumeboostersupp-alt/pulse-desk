import { createServerFn } from "@tanstack/react-start";
import type { SpotAnswer } from "@/lib/spot-metals.server";

export type { SpotAnswer, SpotTick } from "@/lib/spot-metals.server";

/** Spot gold and silver from Gold-API, for the tiles and lines Pyth Pro leaves empty (sources3). Never throws. */
export const loadSpotsFn = createServerFn({ method: "GET" }).handler(async (): Promise<SpotAnswer> => {
  try {
    return await (await import("@/lib/spot-metals.server")).loadSpots();
  } catch {
    return { spots: {}, note: "The spot backup could not be read just now." };
  }
});
