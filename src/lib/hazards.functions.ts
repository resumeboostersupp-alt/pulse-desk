import { createServerFn } from "@tanstack/react-start";
import type { HazardsView } from "@/lib/hazards.server";

export type * from "@/lib/hazards.server";

/** Context figures only (untested, used in no score). Null when the gathering itself broke. */
export const loadHazardsView = createServerFn({ method: "GET" }).handler(async (): Promise<HazardsView | null> => {
  try {
    const { loadHazards } = await import("@/lib/hazards.server");
    return await loadHazards(Date.now());
  } catch {
    return null;
  }
});
