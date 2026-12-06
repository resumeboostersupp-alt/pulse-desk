import { createServerFn } from "@tanstack/react-start";
import type { CommoditiesView } from "@/lib/commodities.server";

export type { CommoditiesView } from "@/lib/commodities.server";

/** The Commodities tab: prices, curves, seasonality, spreads, positioning and supply figures. Null when nothing could be read. */
export const loadCommoditiesView = createServerFn({ method: "GET" }).handler(async (): Promise<CommoditiesView | null> => {
  try {
    return await (await import("@/lib/commodities.server")).loadCommoditiesShared();
  } catch {
    return null;
  }
});
