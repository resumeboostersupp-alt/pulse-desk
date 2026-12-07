import { createServerFn } from "@tanstack/react-start";
import type { SportsSlateView } from "@/lib/sports-slate.server";

export type { SportsSlateView } from "@/lib/sports-slate.server";
export type { FavScore, FavTally, NhlPrices, NhlWeekGame, SlateGame, SlateSide } from "@/lib/sports-slate";

/** The Other sports tab: the exchanges' game slate, the NHL week and the favourites record. Null on failure. */
export const loadSportsSlateView = createServerFn({ method: "GET" }).handler(async (): Promise<SportsSlateView | null> => {
  try {
    const { loadSportsSlate } = await import("@/lib/sports-slate.server");
    return await loadSportsSlate();
  } catch {
    return null;
  }
});
