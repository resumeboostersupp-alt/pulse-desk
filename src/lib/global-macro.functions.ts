import { createServerFn } from "@tanstack/react-start";
import type { GlobalCommodities, WorldEconomy } from "@/lib/global-macro.server";

export type { GlobalCommodities, WorldEconomy } from "@/lib/global-macro.server";

/** Economy tab, "World economy": OECD leading indicators, unemployment and consumer prices. Null when it could not be read at all. */
export const loadWorldEconomyView = createServerFn({ method: "GET" }).handler(async (): Promise<WorldEconomy | null> => {
  try {
    return await (await import("@/lib/global-macro.server")).loadWorldEconomy();
  } catch {
    return null;
  }
});

/** Commodities tab: IMF PortWatch chokepoint transits and the stored JODI oil figures. Null when it could not be read at all. */
export const loadGlobalCommoditiesView = createServerFn({ method: "GET" }).handler(async (): Promise<GlobalCommodities | null> => {
  try {
    return await (await import("@/lib/global-macro.server")).loadGlobalCommodities();
  } catch {
    return null;
  }
});
