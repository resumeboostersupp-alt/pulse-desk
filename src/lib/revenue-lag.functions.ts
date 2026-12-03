import { createServerFn } from "@tanstack/react-start";
import type { RevenueLagView } from "@/lib/revenue-lag.server";

export type { RevenueLagView, LagRow } from "@/lib/revenue-lag.server";

/** "Revenue jumped, price did not": every company read, flagged or not. Null when it could not be read. */
export const loadRevenueLagView = createServerFn({ method: "GET" }).handler(async (): Promise<RevenueLagView | null> => {
  try {
    const { loadRevenueLag } = await import("@/lib/revenue-lag.server");
    return await loadRevenueLag();
  } catch {
    return null;
  }
});
