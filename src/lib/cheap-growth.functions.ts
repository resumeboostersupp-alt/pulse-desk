import { createServerFn } from "@tanstack/react-start";
import type { GrowthBoard } from "@/lib/cheap-growth.server";

export type { GrowthBoard, GrowthNoteData, GrowthRow } from "@/lib/cheap-growth.server";

/**
 * The business-growth layer of the "Under $10" page (register
 * 2026-12-02-cheap-growth-forward): today's growing-revenue, early-revenue and
 * good-news lists with plain-words facts, a note per price-flagged stock, each
 * arm's forward record and coverage counts. No database on this host: the reason
 * is returned.
 */
export type GrowthLoad = { board: GrowthBoard; unavailable: null } | { board: null; unavailable: string };

export const loadCheapGrowthBoard = createServerFn({ method: "GET" }).handler(async (): Promise<GrowthLoad> => {
  try {
    const { loadCheapGrowth } = await import("@/lib/cheap-growth.server");
    return { board: await loadCheapGrowth(), unavailable: null };
  } catch (error) {
    return { board: null, unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
