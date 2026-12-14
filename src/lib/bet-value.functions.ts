import { createServerFn } from "@tanstack/react-start";
import type { ValueBoard, ValueQuery } from "@/lib/bet-value.server";

export type Failed = { failed: string };

/**
 * The decision page at the top of the Kalshi, Polymarket and Both-exchanges tabs: today's opportunities and one card per
 * event. Reads the database only (the stored list, the kept record and checks, the site's own price path); it never
 * asks either exchange anything on a page view.
 */
export const loadValueBoard = createServerFn({ method: "POST" })
  .validator((input: ValueQuery) => input)
  .handler(async ({ data }): Promise<ValueBoard | Failed> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { valueBoard } = await import("@/lib/bet-value.server");
      return await valueBoard(await getSql(), { venue: String(data?.venue ?? ""), subject: String(data?.subject ?? ""), offset: Number(data?.offset ?? 0), sort: String(data?.sort ?? ""), hasView: data?.hasView === true, hasMedia: data?.hasMedia === true, beyond: data?.beyond === true, coverage: String(data?.coverage ?? ""), bets: data?.bets === true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      return { failed: /timeout|timed out|abort/i.test(message) ? "The event cards took too long to answer." : "The event cards could not be read just now." };
    }
  });
