import { createServerFn } from "@tanstack/react-start";
import type { NassView } from "@/lib/nass-quickstats.server";

export type * from "@/lib/nass-quickstats.server";

/** Kept copies only (the collector reads Quick Stats); context figures, used in no score. Null when the store broke. */
export const loadNassView = createServerFn({ method: "GET" }).handler(async (): Promise<NassView | null> => {
  try {
    const { loadNassQuickStats } = await import("@/lib/nass-quickstats.server");
    return await loadNassQuickStats();
  } catch {
    return null;
  }
});
