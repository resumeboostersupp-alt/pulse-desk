import { createServerFn } from "@tanstack/react-start";
import type { TopPicksView } from "@/lib/top-picks.server";
import type { RiskItem } from "@/lib/top-picks";

/**
 * The "What to buy and bet on" page (picks round 2026-12-08): one read of the picture the collector's picks step keeps.
 * Stored data only: a page view asks no exchange and no outside source anything, and writes nothing.
 */
export type TopPicksLoad = { view: TopPicksView | null; unavailable: string | null };

export const loadTopPicks = createServerFn({ method: "GET" }).handler(async (): Promise<TopPicksLoad> => {
  try {
    const [{ getSql }, { readTopPicks }] = await Promise.all([import("@/lib/db"), import("@/lib/top-picks.server")]);
    return { view: await readTopPicks(await getSql()), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});

/** The "before you buy" strip for one stock on its market page, from the same stored facts. */
export const loadRiskStrip = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => input)
  .handler(async ({ data }): Promise<{ items: RiskItem[]; unavailable: string | null }> => {
    try {
      const [{ getSql }, { riskStripFor }] = await Promise.all([import("@/lib/db"), import("@/lib/top-picks.server")]);
      return { items: await riskStripFor(await getSql(), String(data?.symbol ?? "")), unavailable: null };
    } catch (error) {
      return { items: [], unavailable: error instanceof Error ? error.message : "The database did not answer." };
    }
  });
