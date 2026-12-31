import { createServerFn } from "@tanstack/react-start";
import type { BoardQuery, EventView, MarketBoard, MarketBook, MarketExtras, ResolvedView } from "@/lib/bets-board.server";
import type { FeedView } from "@/lib/feed-cache.server";
import type { BigTrade } from "@/lib/bets-board";

export type Failed = { failed: string };
const failedWith = (error: unknown, what: string): Failed => {
  const message = error instanceof Error ? error.message : "";
  return { failed: /timeout|timed out|abort/i.test(message) ? `${what} took too long to answer.` : `${what} could not be read just now.` };
};

/** The market board at the top of the Kalshi, Polymarket and Both-exchanges tabs, with search, closes-within, volume and order. Reads the stored list, shared for five minutes. */
export const loadMarketBoard = createServerFn({ method: "POST" })
  .validator((input: BoardQuery) => input)
  .handler(async ({ data }): Promise<MarketBoard | Failed> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { marketBoard } = await import("@/lib/bets-board.server");
      const sql = await getSql();
      const board = await marketBoard(sql, { venue: String(data?.venue ?? ""), subject: String(data?.subject ?? ""), filter: String(data?.filter ?? ""), offset: Number(data?.offset ?? 0), q: String(data?.q ?? ""), within: Number(data?.within ?? 0), minDollars: Number(data?.minDollars ?? 0), sort: String(data?.sort ?? ""), bets: data?.bets === true, minEdge: Number(data?.minEdge ?? 0), trusted: data?.trusted === true });
      // kpm178: a BUY that is two bets says what both rules hold on a call-off; the board as it was while kpm177's switch is off.
      return await import("@/lib/kpm177/whole.server").then((m) => m.boardWithCallOffs(sql, board)).catch(() => board);
    } catch (error) {
      return failedWith(error, "The market board");
    }
  });

/** Every stored market of one event, with its stacked chances and sum check. null when the event is not stored. */
export const loadEventView = createServerFn({ method: "POST" })
  .validator((input: { venue: string; eventId: string }) => input)
  .handler(async ({ data }): Promise<EventView | Failed | null> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { eventView } = await import("@/lib/bets-board.server");
      return await eventView(await getSql(), String(data?.venue ?? ""), String(data?.eventId ?? ""));
    } catch (error) {
      return failedWith(error, "This event");
    }
  });

/** What is read when one market on the board is opened: a week of prices, depth, open interest, rules, holders, trades. */
export const loadMarketExtras = createServerFn({ method: "POST" })
  .validator((input: { venue: string; id: string }) => input)
  .handler(async ({ data }): Promise<MarketExtras | Failed> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { marketExtras } = await import("@/lib/bets-board.server");
      return await marketExtras(await getSql(), String(data?.venue ?? ""), String(data?.id ?? ""));
    } catch (error) {
      return failedWith(error, "This market");
    }
  });

/** bets8: the order book alone of a pair BUY's other leg, for the two-book fill line (bets8.ts pairFill). */
export const loadMarketBook = createServerFn({ method: "POST" })
  .validator((input: { venue: string; id: string }) => input)
  .handler(async ({ data }): Promise<MarketBook | Failed> => {
    try {
      const { marketBook } = await import("@/lib/bets-board.server");
      return await marketBook(String(data?.venue ?? ""), String(data?.id ?? ""));
    } catch (error) {
      return failedWith(error, "This order book");
    }
  });

/** The last seven days' settled markets with the price a day before close, and a descriptive Brier. */
export const loadResolvedRecent = createServerFn({ method: "POST" })
  .validator((input: { venue: string }) => input)
  .handler(async ({ data }): Promise<ResolvedView | Failed> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { resolvedRecent } = await import("@/lib/bets-board.server");
      return await resolvedRecent(await getSql(), String(data?.venue ?? ""));
    } catch (error) {
      return failedWith(error, "The resolved markets");
    }
  });

/** The day's largest Polymarket trades. */
export const loadBigTrades = createServerFn({ method: "POST" }).handler(async (): Promise<FeedView<{ trades: BigTrade[]; covers: number }> | Failed> => {
  try {
    const { getSql } = await import("@/lib/db");
    const { polymarketBigTrades } = await import("@/lib/bets-board.server");
    return await polymarketBigTrades(await getSql());
  } catch (error) {
    return failedWith(error, "Polymarket's largest trades");
  }
});

/** Kalshi's exchange status, maintenance windows and announcements, kept thirty minutes. null when Kalshi did not answer. */
/**
 * tabs31: Kalshi's exchange status kept in kv for every server instance (stored-answer.server.ts) and warmed by the
 * collector's page answers step. Each cold server asked Kalshi three times while the visitor waited (0.95 s in every
 * live check after tabs27). It was kept thirty minutes per server before, so it is no older than it was; the notice
 * says when it was read. A copy older than six hours is not served.
 */
export const kalshiExchangeAnswer = {
  name: "kalshi-exchange",
  refreshMs: 30 * 60_000,
  maxServeMs: 6 * 3600_000,
  compute: async () => (await import("@/lib/kalshi-exchange.server")).kalshiExchange(),
  keep: (d: unknown) => d != null,
};

export const loadKalshiExchange = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { storedAnswer } = await import("@/lib/stored-answer.server");
    return await storedAnswer(kalshiExchangeAnswer);
  } catch {
    return null;
  }
});
