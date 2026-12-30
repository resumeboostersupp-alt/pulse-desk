import { createServerFn } from "@tanstack/react-start";
import type { BetGaps, BetPage, BetQuery, BetRecord, QuestionPage, QuestionRow } from "@/lib/bets.server";
import type { BetDetail } from "@/lib/bet-detail.server";
import type { MediaRead } from "@/lib/bet-media";
import type { OutsideReads } from "@/lib/outside.server";
import type { OutsideRecord } from "@/lib/outside-record";
import { plainUnavailable } from "./plain-unavailable.ts";

export type BetsResult = BetPage & { unavailable: string | null };

/**
 * What a panel gets when its server call failed, as opposed to finding nothing: a plain reason it can show with a
 * retry. Only the panels in this file's own components receive it; the lists keep their own shapes.
 */
export type Failed = { failed: string };
export const isFailed = (x: unknown): x is Failed => x != null && typeof x === "object" && typeof (x as Failed).failed === "string";
const failedWith = (error: unknown, what: string): Failed => {
  const message = error instanceof Error ? error.message : "";
  // A database or network message is not for a visitor; a timeout is worth naming.
  return { failed: /timeout|timed out|abort/i.test(message) ? `${what} took too long to answer.` : `${what} could not be read just now.` };
};

/** One page of the stored prediction-market bets, filtered and sorted as asked. */
export const loadBets = createServerFn({ method: "POST" })
  .validator((input: BetQuery) => input)
  .handler(async ({ data }): Promise<BetsResult> => {
    // Only a database that cannot be attached is "unavailable" (audit H1). A query that fails on a working database
    // (a statement timeout, a dropped connection) throws, so the page keeps the list it already shows instead of
    // replacing it with an empty one that says no database is attached.
    let sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
    try {
      const { getSql } = await import("@/lib/db");
      sql = await getSql();
    } catch (error) {
      return { rows: [], total: 0, asOf: null, cover: null, counts: [], categories: [], unavailable: plainUnavailable(error, "The database did not answer.", "bets.functions.ts") };
    }
    const { searchBets } = await import("@/lib/bets.server");
    return { ...(await searchBets(sql, data)), unavailable: null };
  });

/** The forward record of backing the likelier side on one exchange. null when the database is not there. */
/**
 * tabs26: each exchange's record kept in kv for every server instance (stored-answer.server.ts). It changes only when the
 * collector grades, yet every visit counted every stored mark again (2.3 to 6.3 s in the live check). The copy carries the
 * time it was counted, which the page shows; one older than six hours is not served.
 */
export const betRecordAnswer = (venue: "kalshi" | "polymarket") => ({
  name: `bet-record-${venue}`,
  refreshMs: 30 * 60_000,
  maxServeMs: 6 * 3600_000,
  compute: async (): Promise<BetRecord> => {
    const [{ getSql }, { betRecord }] = await Promise.all([import("@/lib/db"), import("@/lib/bets.server")]);
    const asOf = new Date().toISOString();
    return { ...(await betRecord(await getSql(), venue)), asOf };
  },
  keep: (d: BetRecord) => d.logged > 0,
});

export const loadBetRecord = createServerFn({ method: "POST" })
  .validator((input: { venue: string }) => input)
  .handler(async ({ data }): Promise<BetRecord | null> => {
    try {
      const { storedAnswer } = await import("@/lib/stored-answer.server");
      return await storedAnswer(betRecordAnswer(data.venue === "polymarket" ? "polymarket" : "kalshi"));
    } catch {
      return null;
    }
  });

/** Prices that disagree with each other across the two exchanges or within one question. null when the database is not there. */
export const loadBetGaps = createServerFn({ method: "POST" }).handler(async (): Promise<BetGaps | null> => {
  try {
    const { getSql } = await import("@/lib/db");
    // The regular check's kept result when it is recent: opening the fold no longer asks the exchanges per visitor.
    const { pageBetGaps } = await import("@/lib/bets.server");
    const sql = await getSql();
    // kpm5: shown rows only; what the regular check writes down is not changed.
    const { withPairChecks } = await import("@/lib/pair-check.server");
    return await withPairChecks(sql, await pageBetGaps(sql));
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
      const { liveQuotes, loadRefusals } = await import("@/lib/bets.server");
      // Refusals other server instances saw, so an exchange that refused is not asked again from here either.
      await import("@/lib/db").then(async ({ getSql }) => loadRefusals(await getSql())).catch(() => undefined);
      const got = await liveQuotes({ kalshi: Array.isArray(data.kalshi) ? data.kalshi : [], polymarket: Array.isArray(data.polymarket) ? data.polymarket : [] });
      // This server's request counts, for the health page (at most once a minute).
      await Promise.all([import("@/lib/db"), import("@/lib/exchange-pacer")]).then(async ([{ getSql }, { flushCounts }]) => flushCounts(await getSql())).catch(() => undefined);
      return got;
    } catch {
      return null;
    }
  });

export type QuestionsResult = QuestionPage & { unavailable: string | null; /** tabs28: the rows came without their verdicts and moods; loadQuestionMarks gives them. */ marksPending?: boolean; /** kpm2-b: markets of each exchange left out of the ordinary lists as not trading. */ leftOut?: { kalshi: number; polymarket: number } };

/** How long one page of questions is reused on one server instance. */
const QUESTIONS_TTL_MS = 60_000;

/** One page of stored bets gathered into questions, each with its most likely outcome. */
export const loadQuestions = createServerFn({ method: "POST" })
  .validator((input: BetQuery) => input)
  .handler(async ({ data }): Promise<QuestionsResult> => {
    // Only a database that cannot be attached is "unavailable" (audit H1). A query that fails on a working database
    // (a statement timeout, a dropped connection) throws, so the page keeps the list it already shows instead of
    // replacing it with an empty one that says no database is attached.
    let sql: Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
    try {
      const { getSql } = await import("@/lib/db");
      sql = await getSql();
    } catch (error) {
      return { rows: [], total: 0, asOf: null, cover: null, counts: [], categories: [], unavailable: plainUnavailable(error, "The database did not answer.", "bets.functions.ts") };
    }
    const [{ searchQuestions }, { cachedRead }] = await Promise.all([import("@/lib/bets.server"), import("@/lib/store/cached-read.server")]);
    // pipeline2: one page of questions is a pass over every open bet (1.7 s a call, the costliest page statement on
    // 2026-12-19). The same page asked again within a minute on this instance is answered from memory; the bets
    // themselves change twice an hour. A watch list or a search is read fresh.
    // kpm2-b: markets their exchange has said are not trading are left out of the ordinary lists, and marked in a search.
    const off = await import("@/lib/shut-markets.server").then((m) => m.shutIds(sql)).catch(() => ({ kalshi: [] as string[], polymarket: [] as string[], store: {} }));
    const page = data && (data.q || data.keys)
      ? await searchQuestions(sql, data)
      : structuredClone((await cachedRead(sql, `questions:${JSON.stringify(data ?? {})}`, QUESTIONS_TTL_MS, () => searchQuestions(sql, data, { notTrading: off }), Date.now(), { memoryOnly: true })).value); // a copy: the moods and verdicts below are written onto its rows
    // bets4, bets5: each question's stored coverage mood and its verdict, from the board's shared reads. tabs28: only when
    // this server holds them already; otherwise the list answers now and the page asks for them next (loadQuestionMarks).
    const marked = await import("@/lib/bets-board.server").then((m) => m.attachMarksAtHand(sql, page.rows)).catch(() => false);
    const { shutNow } = await import("@/lib/shut-markets");
    for (const r of page.rows) {
      for (const o of r.top) {
        const e = shutNow(off.store, { venue: r.venue, id: o.id, seenAt: o.at });
        if (e) o.shut = e.why;
      }
    }
    return { ...page, unavailable: null, marksPending: !marked, leftOut: { kalshi: off.kalshi.length, polymarket: off.polymarket.length } };
  });

export type QuestionMarks = Record<string, Pick<QuestionRow, "mood" | "verdict" | "clash" | "starts">>;

/** tabs28: the verdicts and coverage moods of the questions on screen, by "venue|key", when the list came without them. Null when they could not be read. */
export const loadQuestionMarks = createServerFn({ method: "POST" })
  .validator((input: { rows: Array<{ venue: string; key: string; ids: string[] }> }) => ({
    rows: (Array.isArray(input?.rows) ? input.rows : []).slice(0, 60).map((r) => ({
      venue: String(r?.venue ?? "").slice(0, 20),
      key: String(r?.key ?? "").slice(0, 200),
      top: (Array.isArray(r?.ids) ? r.ids : []).slice(0, 12).map((id) => ({ id: String(id).slice(0, 200) })),
    })),
  }))
  .handler(async ({ data }): Promise<QuestionMarks | null> => {
    try {
      const [{ getSql }, { questionMarks }] = await Promise.all([import("@/lib/db"), import("@/lib/bets-board.server")]);
      return await questionMarks(await getSql(), data.rows);
    } catch {
      return null;
    }
  });

/** One question in full, with live quotes, sizes, rules and a month of price. null when it is not in the stored list; a reason when the read failed. */
export const loadBetDetail = createServerFn({ method: "POST" })
  .validator((input: { venue: string; key: string }) => input)
  .handler(async ({ data }): Promise<BetDetail | Failed | null> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { betDetail } = await import("@/lib/bet-detail.server");
      return await betDetail(await getSql(), String(data?.venue ?? ""), String(data?.key ?? ""));
    } catch (error) {
      return failedWith(error, "This question");
    }
  });

/** What recent headlines say about one question. The title and outcome names come from the stored question, not from the caller. */
export const loadBetMedia = createServerFn({ method: "POST" })
  .validator((input: { venue: string; key: string }) => input)
  .handler(async ({ data }): Promise<MediaRead | Failed | null> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { betDetail } = await import("@/lib/bet-detail.server");
      const { betMedia } = await import("@/lib/bet-media.server");
      const sql = await getSql();
      const detail = await betDetail(sql, String(data?.venue ?? ""), String(data?.key ?? ""));
      if (!detail) return null;
      const labels = detail.outcomes.slice(0, 30).flatMap((o) => [o.outcome, o.other]).filter(Boolean);
      return await betMedia(sql, detail.venue, String(data.key), detail.title, labels);
    } catch (error) {
      return failedWith(error, "The news search");
    }
  });

/** What outside sources say about one question. The question is read from the stored list, not from the caller. */
export const loadBetOutside = createServerFn({ method: "POST" })
  .validator((input: { venue: string; key: string }) => input)
  .handler(async ({ data }): Promise<OutsideReads | Failed | null> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { betDetail } = await import("@/lib/bet-detail.server");
      const { outsideFor } = await import("@/lib/outside.server");
      const sql = await getSql();
      const detail = await betDetail(sql, String(data?.venue ?? ""), String(data?.key ?? ""));
      return detail ? await outsideFor(sql, String(data.key), detail) : null;
    } catch (error) {
      return failedWith(error, "The outside sources");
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

/** The forward record of outside sources against the exchanges' prices, and the gaps open now. A reason when it could not be read. */
export const loadOutsideRecord = createServerFn({ method: "POST" }).handler(async (): Promise<OutsideRecord | Failed> => {
  try {
    const { getSql } = await import("@/lib/db");
    const { outsideRecord } = await import("@/lib/outside-ledger.server");
    return await outsideRecord(await getSql());
  } catch (error) {
    return failedWith(error, "The forward record");
  }
});

type PicksBoardRead = Awaited<ReturnType<typeof import("@/lib/outside-ledger.server").picksBoard>>;
/**
 * tabs26: the board carries exchange quotes, so its kept copy is `priced`: never served past the ten minutes it always had.
 * New is the refresh behind the answer from five minutes on, so a visitor in a busy spell no longer waits for a rebuild
 * (2.9 to 5.1 s in the live check).
 */
export const betPicksAnswer = (venue: "kalshi" | "polymarket" | "both") => ({
  name: `bet-picks-${venue}`,
  refreshMs: 10 * 60_000,
  priced: true,
  compute: async (): Promise<PicksBoardRead> => {
    const [{ getSql }, { picksBoard }] = await Promise.all([import("@/lib/db"), import("@/lib/outside-ledger.server")]);
    return picksBoard(await getSql(), venue === "both" ? undefined : venue);
  },
});

/** The likeliest winners and the bets an outside source says are priced wrong, for the top of the exchange tabs. */
export const loadPicks = createServerFn({ method: "POST" })
  .validator((input: { venue?: string }) => input)
  .handler(async ({ data }) => {
    try {
      const { storedAnswer } = await import("@/lib/stored-answer.server");
      // Building this board reads up to 900 stored questions. Every quote on it states its own time.
      return await storedAnswer(betPicksAnswer(data.venue === "kalshi" || data.venue === "polymarket" ? data.venue : "both"));
    } catch {
      return null;
    }
  });
