import { createServerFn } from "@tanstack/react-start";
import type { BoardQuery, Finding, StrategyBoard } from "@/lib/bets-strategy.server";

export type StrategyResult = { board: StrategyBoard; findings: Finding[] } | { failed: string };

/** The strategy view for one bets tab: the market-quality board, the H10 log, the forward tests and the quoted verdicts. Reads the database only. */
export const loadStrategy = createServerFn({ method: "POST" })
  .validator((input: BoardQuery) => ({
    venue: input?.venue === "kalshi" || input?.venue === "polymarket" ? input.venue : undefined,
    tab: input?.tab === "politics" || input?.tab === "economy" || input?.tab === "weather" ? input.tab : undefined,
    quality: input?.quality === true,
    hours: typeof input?.hours === "number" && Number.isFinite(input.hours) ? Math.min(168, Math.max(1, Math.round(input.hours))) : 24,
  }))
  .handler(async ({ data }): Promise<StrategyResult> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { strategyBoard, strategyFindings } = await import("@/lib/bets-strategy.server");
      const sql = await getSql();
      const [board, findings] = await Promise.all([strategyBoard(sql, data), strategyFindings()]);
      return { board, findings };
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      return { failed: /timeout|timed out|abort/i.test(message) ? "The strategy view took too long to answer." : "The strategy view could not be read just now." };
    }
  });
