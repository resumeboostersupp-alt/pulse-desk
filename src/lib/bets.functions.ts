import { createServerFn } from "@tanstack/react-start";
import type { BetPage, BetQuery } from "@/lib/bets.server";

export type BetsResult = BetPage & { unavailable: string | null };

/** One page of the stored prediction-market bets, filtered and sorted as asked. */
export const loadBets = createServerFn({ method: "POST" })
  .validator((input: BetQuery) => input)
  .handler(async ({ data }): Promise<BetsResult> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { searchBets } = await import("@/lib/bets.server");
      return { ...(await searchBets(await getSql(), data)), unavailable: null };
    } catch (error) {
      return { rows: [], total: 0, asOf: null, cover: null, counts: [], categories: [], unavailable: error instanceof Error ? error.message : "The database did not answer." };
    }
  });
