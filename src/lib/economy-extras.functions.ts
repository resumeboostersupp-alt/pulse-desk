import { createServerFn } from "@tanstack/react-start";
import type { EconomyExtras } from "@/lib/economy-extras.server";

export type { EconomyExtras } from "@/lib/economy-extras.server";

/** Chicago Fed NFCI and CARTS, New York Fed swap lines and EIA weekly gas storage and refinery use. Null when it could not be read. */
export const loadEconomyExtrasView = createServerFn({ method: "GET" }).handler(async (): Promise<EconomyExtras | null> => {
  try {
    const { loadEconomyExtras } = await import("@/lib/economy-extras.server");
    return await loadEconomyExtras();
  } catch {
    return null;
  }
});
