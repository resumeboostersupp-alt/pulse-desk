import { createServerFn } from "@tanstack/react-start";
import type { CheapBoard } from "@/lib/cheap-forward.server";
import type { CheapStocksResults } from "@/lib/cheap-stocks-results";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { CheapBoard, CheapRow } from "@/lib/cheap-forward.server";

/**
 * The "Under $10" section: today's flagged lists with names, close, 20-session
 * return and volume multiple, the live (forward) base rate and each arm's forward
 * tally. The history result comes from
 * src/lib/tests2/under10-traded.ts: the registered test (scripts/backtest-cheap-stocks.mjs) on prices as they traded. No database on this host: the reason is returned.
 */
export type CheapLoad = ({ board: CheapBoard; unavailable: null; /** Set when the lists come from the saved copy. */ savedAt?: string } | { board: null; unavailable: string; savedAt?: undefined }) & { history: CheapStocksResults };

export const loadCheapBoard = createServerFn({ method: "GET" }).handler(async (): Promise<CheapLoad> => {
  const { under10History: history } = await import("@/lib/tests2/under10-traded");
  try {
    const { loadCheapRecord } = await import("@/lib/cheap-forward.server");
    return { board: await loadCheapRecord(), unavailable: null, history };
  } catch (error) {
    return { board: null, unavailable: plainUnavailable(error, "The database did not answer.", "cheap.functions.ts"), history };
  }
});
