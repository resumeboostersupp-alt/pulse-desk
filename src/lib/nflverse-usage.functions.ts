import { createServerFn } from "@tanstack/react-start";
import type { NflverseUsageView } from "@/lib/nflverse-usage.server";

export type { NflverseUsageView } from "@/lib/nflverse-usage.server";
export type { NgsLine, Pos, UsageLine, UsagePlayer, UsageSummary } from "@/lib/outside/nflverse-usage";

/** Player usage from nflverse for the latest played week and the season to date. Null when it could not be read. */
export const loadNflverseUsageView = createServerFn({ method: "GET" }).handler(async (): Promise<NflverseUsageView | null> => {
  try {
    const { loadNflverseUsage } = await import("@/lib/nflverse-usage.server");
    return await loadNflverseUsage();
  } catch {
    return null;
  }
});
