import { createServerFn } from "@tanstack/react-start";
import type { BetsPicture } from "@/lib/bets-health";

/**
 * Whether the Kalshi and Polymarket data is flowing, each exchange on its own: the picture read from the database
 * (never from the exchanges). The page judges it with src/lib/bets-health.ts, so times show on the visitor's clock.
 * A database that does not answer comes back as a picture carrying the reason.
 */
export const loadBetsHealth = createServerFn({ method: "GET" }).handler(async (): Promise<BetsPicture> => {
  const { betsPicture, emptyPicture } = await import("@/lib/bets-health.server");
  try {
    const { getSql } = await import("@/lib/db");
    return await betsPicture(await getSql());
  } catch {
    return emptyPicture("The database did not answer.");
  }
});
