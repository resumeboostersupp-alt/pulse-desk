import { createServerFn } from "@tanstack/react-start";
import type { BetGaps, BetPage, BetQuery, BetRecord, QuestionPage } from "@/lib/bets.server";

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

/** The forward record of backing the likelier side on one exchange. null when the database is not there. */
export const loadBetRecord = createServerFn({ method: "POST" })
  .validator((input: { venue: string }) => input)
  .handler(async ({ data }): Promise<BetRecord | null> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { betRecord } = await import("@/lib/bets.server");
      return await betRecord(await getSql(), data.venue === "polymarket" ? "polymarket" : "kalshi");
    } catch {
      return null;
    }
  });

/** Prices that disagree with each other across the two exchanges or within one question. null when the database is not there. */
export const loadBetGaps = createServerFn({ method: "POST" }).handler(async (): Promise<BetGaps | null> => {
  try {
    const { getSql } = await import("@/lib/db");
    const { betGaps } = await import("@/lib/bets.server");
    return await betGaps(await getSql());
  } catch {
    return null;
  }
});

/** What the regular check has written down about open gaps. Reads the database only, so it can be asked every few minutes. */
export const loadGapLog = createServerFn({ method: "POST" }).handler(async () => {
  try {
    const { getSql } = await import("@/lib/db");
    const { gapLog } = await import("@/lib/bets.server");
    return await gapLog(await getSql());
  } catch {
    return null;
  }
});

/** Live quotes for the bets on screen. null when the exchanges could not be asked. */
export const loadLiveQuotes = createServerFn({ method: "POST" })
  .validator((input: { kalshi: string[]; polymarket: string[] }) => input)
  .handler(async ({ data }) => {
    try {
      const { liveQuotes } = await import("@/lib/bets.server");
      return await liveQuotes({ kalshi: Array.isArray(data.kalshi) ? data.kalshi : [], polymarket: Array.isArray(data.polymarket) ? data.polymarket : [] });
    } catch {
      return null;
    }
  });

export type QuestionsResult = QuestionPage & { unavailable: string | null };

/** One page of stored bets gathered into questions, each with its most likely outcome. */
export const loadQuestions = createServerFn({ method: "POST" })
  .validator((input: BetQuery) => input)
  .handler(async ({ data }): Promise<QuestionsResult> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { searchQuestions } = await import("@/lib/bets.server");
      return { ...(await searchQuestions(await getSql(), data)), unavailable: null };
    } catch (error) {
      return { rows: [], total: 0, asOf: null, cover: null, counts: [], categories: [], unavailable: error instanceof Error ? error.message : "The database did not answer." };
    }
  });

/** One question in full, with live quotes, sizes, rules and a month of price. null when it is not in the stored list. */
export const loadBetDetail = createServerFn({ method: "POST" })
  .validator((input: { venue: string; key: string }) => input)
  .handler(async ({ data }) => {
    try {
      const { getSql } = await import("@/lib/db");
      const { betDetail } = await import("@/lib/bet-detail.server");
      return await betDetail(await getSql(), String(data.venue), String(data.key));
    } catch {
      return null;
    }
  });

/** What recent headlines say about one question. The title and outcome names come from the stored question, not from the caller. */
export const loadBetMedia = createServerFn({ method: "POST" })
  .validator((input: { venue: string; key: string }) => input)
  .handler(async ({ data }) => {
    try {
      const { getSql } = await import("@/lib/db");
      const { betDetail } = await import("@/lib/bet-detail.server");
      const { betMedia } = await import("@/lib/bet-media.server");
      const sql = await getSql();
      const detail = await betDetail(sql, String(data.venue), String(data.key));
      if (!detail) return null;
      const labels = detail.outcomes.slice(0, 30).flatMap((o) => [o.outcome, o.other]).filter(Boolean);
      return await betMedia(sql, detail.venue, String(data.key), detail.title, labels);
    } catch {
      return null;
    }
  });

/** What outside sources say about one question. The question is read from the stored list, not from the caller. */
export const loadBetOutside = createServerFn({ method: "POST" })
  .validator((input: { venue: string; key: string }) => input)
  .handler(async ({ data }) => {
    try {
      const { getSql } = await import("@/lib/db");
      const { betDetail } = await import("@/lib/bet-detail.server");
      const { outsideFor } = await import("@/lib/outside.server");
      const sql = await getSql();
      const detail = await betDetail(sql, String(data.venue), String(data.key));
      return detail ? await outsideFor(sql, String(data.key), detail) : null;
    } catch {
      return null;
    }
  });

/** Background on a holding from public positioning, short-sale and filing data. Read-only context, never a signal. */
export const loadHoldingContext = createServerFn({ method: "POST" })
  .validator((input: { symbol: string; kind: string; name: string }) => input)
  .handler(async ({ data }) => {
    try {
      const { getSql } = await import("@/lib/db");
      const { holdingContext } = await import("@/lib/outside.server");
      return await holdingContext(await getSql(), String(data.symbol), String(data.kind), String(data.name).slice(0, 80));
    } catch {
      return null;
    }
  });

/** The forward record of outside sources against the exchanges' prices, and the gaps open now. */
export const loadOutsideRecord = createServerFn({ method: "POST" }).handler(async () => {
  try {
    const { getSql } = await import("@/lib/db");
    const { outsideRecord } = await import("@/lib/outside-ledger.server");
    return await outsideRecord(await getSql());
  } catch {
    return null;
  }
});

/** The likeliest winners and the bets an outside source says are priced wrong, for the top of the exchange tabs. */
export const loadPicks = createServerFn({ method: "POST" })
  .validator((input: { venue?: string }) => input)
  .handler(async ({ data }) => {
    try {
      const { getSql } = await import("@/lib/db");
      const { picksBoard } = await import("@/lib/outside-ledger.server");
      return await picksBoard(await getSql(), data.venue);
    } catch {
      return null;
    }
  });
