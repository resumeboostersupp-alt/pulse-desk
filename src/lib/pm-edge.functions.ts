import { createServerFn } from "@tanstack/react-start";
import type { PmEdgeView } from "@/lib/pm-edge.server";

export type PmEdgeFailed = { failed: string };

/** "Do we have an edge?": every prediction-market test, the forward tallies and the untested data. Shared ten minutes. */
export const loadPmEdge = createServerFn({ method: "POST" }).handler(async (): Promise<PmEdgeView | PmEdgeFailed> => {
  try {
    const { getSql } = await import("@/lib/db");
    const { pmEdge } = await import("@/lib/pm-edge.server");
    return await pmEdge(await getSql());
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return { failed: /timeout|timed out|abort/i.test(message) ? "The edge table took too long to answer." : "The edge table could not be read just now." };
  }
});
