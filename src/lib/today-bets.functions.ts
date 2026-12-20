import { createServerFn } from "@tanstack/react-start";
import type { TodayMovers } from "@/lib/bets-board.server";

export type { TodayMover, TodayMovers } from "@/lib/bets-board.server";

/**
 * Today's "Kalshi and Polymarket: biggest day moves" (tabs12): both exchanges' board movers in one light read, instead
 * of two full market boards (1.8 s at the median in the live check of f9861f49, the slowest read on Today).
 */
export const loadTodayBetMoves = createServerFn({ method: "GET" }).handler(async (): Promise<TodayMovers | { failed: string }> => {
  try {
    const [{ getSql }, { todayMovers }] = await Promise.all([import("@/lib/db"), import("@/lib/bets-board.server")]);
    return await todayMovers(await getSql());
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return { failed: /timeout|timed out|abort/i.test(message) ? "The market boards took too long to answer." : "The market boards could not be read just now." };
  }
});
