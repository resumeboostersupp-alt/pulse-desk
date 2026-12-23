import { createServerFn } from "@tanstack/react-start";
import type { PicksBoard } from "@/lib/picks.server";
import type { PicksResults } from "@/lib/picks-engine";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { PicksBoard, PicksState, BuyPick, AvoidPick, PickReading, PickNote, StopHit, NamedSell, NamedBuy, PicksRecord, PicksTally, Judgement } from "@/lib/picks.server";

/**
 * The picks engine (register 2026-12-02-picks-engine): the live BUY and AVOID lists, the pretend
 * accounts and the forward record, from the database; and the history result from
 * src/lib/picks-engine-results.ts, written by scripts/backtest-picks-engine.mjs. No database on
 * this host: the reason is returned, and the page still shows the history.
 */
export type PicksLoad = ({ board: PicksBoard; unavailable: null } | { board: null; unavailable: string }) & { history: PicksResults };

export const loadPicksBoard = createServerFn({ method: "GET" }).handler(async (): Promise<PicksLoad> => {
  const { picksEngineResults: history } = await import("@/lib/picks-engine-results");
  try {
    const { loadPicks } = await import("@/lib/picks.server");
    return { board: await loadPicks(), unavailable: null, history };
  } catch (error) {
    return { board: null, unavailable: plainUnavailable(error, "The database did not answer.", "picks.functions.ts"), history };
  }
});
