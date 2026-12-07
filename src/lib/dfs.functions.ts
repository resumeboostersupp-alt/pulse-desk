import { createServerFn } from "@tanstack/react-start";
import type { DfsView } from "@/lib/dfs.server";
import type { DfsSport } from "@/lib/dfs";

export type { DfsView, DfsSlateView, DfsPlayerView } from "@/lib/dfs.server";

const SPORTS = new Set<DfsSport>(["nfl", "nba", "nhl", "mlb"]);

/** The DFS salaries section: the latest stored slate per sport and site, and the forward test's standing. Null on failure. */
export const loadDfsSalaries = createServerFn({ method: "GET" })
  .validator((d: { sports: DfsSport[] }) => ({ sports: (Array.isArray(d?.sports) ? d.sports : []).filter((s) => SPORTS.has(s)) }))
  .handler(async ({ data }): Promise<DfsView | null> => {
    try {
      const { loadDfsView } = await import("@/lib/dfs.server");
      return await loadDfsView(data.sports.length ? data.sports : ["nfl"]);
    } catch {
      return null;
    }
  });
