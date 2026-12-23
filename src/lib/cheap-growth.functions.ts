import { createServerFn } from "@tanstack/react-start";
import type { GrowthBoard } from "@/lib/cheap-growth.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { GrowthBoard, GrowthNoteData, GrowthRow } from "@/lib/cheap-growth.server";

/**
 * The business-growth layer of the "Under $10" page (register
 * 2026-12-02-cheap-growth-forward): today's growing-revenue, early-revenue and
 * good-news lists with plain-words facts, a note per price-flagged stock, each
 * arm's forward record and coverage counts. No database on this host: the reason
 * is returned.
 */
export type GrowthLoad = { board: GrowthBoard; unavailable: null; /** Set when the lists come from the saved copy (public/snapshots/under-10.json). */ savedAt?: string } | { board: null; unavailable: string; savedAt?: undefined };

export const loadCheapGrowthBoard = createServerFn({ method: "GET" }).handler(async (): Promise<GrowthLoad> => {
  try {
    const { loadCheapGrowth } = await import("@/lib/cheap-growth.server");
    return { board: await loadCheapGrowth(), unavailable: null };
  } catch (error) {
    return { board: null, unavailable: plainUnavailable(error, "The database did not answer.", "cheap-growth.functions.ts") };
  }
});
