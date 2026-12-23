import { createServerFn } from "@tanstack/react-start";
import type { ModelBoard } from "@/lib/model-portfolio.server";
import type { ModelPortfolioResults } from "@/lib/model-portfolio";
import type { ModelPortfolioMonthlyResults } from "@/lib/model-portfolio-monthly-results";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { ModelBoard, LiveHolding, LiveSell, LiveBuy } from "@/lib/model-portfolio.server";

/**
 * The model stock portfolio: what the fixed rule holds now, last month's changes,
 * the next review date and the forward tally, from the database; and the history
 * result from src/lib/model-portfolio-results.ts, written by
 * scripts/backtest-model-portfolio.mjs. No database on this host: the reason is returned.
 */
export type ModelLoad = ({ board: ModelBoard; unavailable: null } | { board: null; unavailable: string }) & { history: ModelPortfolioMonthlyResults; firstHistory: ModelPortfolioResults };

export const loadModelBoard = createServerFn({ method: "GET" }).handler(async (): Promise<ModelLoad> => {
  const { modelPortfolioResults: firstHistory } = await import("@/lib/model-portfolio-results");
  const { modelPortfolioMonthlyResults: history } = await import("@/lib/model-portfolio-monthly-results");
  try {
    const { loadModelPortfolio } = await import("@/lib/model-portfolio.server");
    return { board: await loadModelPortfolio(), unavailable: null, history, firstHistory };
  } catch (error) {
    return { board: null, unavailable: plainUnavailable(error, "The database did not answer.", "model-portfolio.functions.ts"), history, firstHistory };
  }
});
