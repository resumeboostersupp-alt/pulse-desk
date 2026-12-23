import { createServerFn } from "@tanstack/react-start";
import type { CongressBuy, CongressFilters, CongressLean, CongressMember, CongressPage, CongressStock, CongressSummary, LeanFilters } from "@/lib/congress-trades.server";
import type { StockActivity } from "@/lib/congress-signals";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { CongressBuy, CongressFilters, CongressPage, CongressSummary, TradeView, SeatView, ScannedView, CongressMeta, CongressStock, CongressMember, MostTraded, MemberRow, LateRow, StockMemberRow } from "@/lib/congress-trades.server";
export type { StockActivity, StockSum, MemberSum, GroupSum, Cluster } from "@/lib/congress-signals";
export type { CongressLean, LeanFilters } from "@/lib/congress-trades.server";
export type { StockLean, LeanBrief, MemberLean } from "@/lib/congress-lean";

/**
 * Politicians' trades (House): the stored rows, filtered on the server (congress-trades.server.ts). Never reads the
 * House or GitHub itself; the collector does. No database on this host: the reason is returned.
 */
export type CongressLoad = { page: CongressPage; unavailable: null } | { page: null; unavailable: string };

/**
 * tabs29: the tab's first answers (no filter on) are kept, as the bets record's are (stored-answer.server.ts). Every cold
 * server put the whole 2022-2026 record together again for them, 1.6 to 3.4 s in the live checks. The trades come from the
 * collector's own runs and the answer carries when it was put together; a copy older than three hours is not shown. Any
 * filter, page or one stock's list is read as before. No price is in them: the page lays live prices over the rows.
 */
/** The tab's first page of trades, and Today's five newest buys (their kept answers: congress-answers.server.ts). */
export const CONGRESS_FIRST: CongressFilters = { limit: 40, offset: 0 };
export const CONGRESS_TODAY: CongressFilters = { limit: 5, offset: 0, buysOnly: true };
/** The kept answer a set of trade filters is, or null when it is some other list. Pure. */
export function keptCongressList(f: CongressFilters): "page" | "today" | null {
  const { limit, offset, buysOnly, ...rest } = f;
  if (offset || Object.values(rest).some((v) => v != null && v !== false && v !== "")) return null;
  return limit === CONGRESS_FIRST.limit && !buysOnly ? "page" : limit === CONGRESS_TODAY.limit && buysOnly ? "today" : null;
}

const str = (v: unknown, max = 80) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export const loadCongressTrades = createServerFn({ method: "GET" })
  .validator((input: CongressFilters | undefined): CongressFilters => ({
    party: str(input?.party, 2),
    committee: str(input?.committee, 12),
    member: str(input?.member, 12),
    buysOnly: input?.buysOnly === true,
    tx: input?.tx === "buy" || input?.tx === "sell" || input?.tx === "other" ? input.tx : null,
    assetType: typeof input?.assetType === "string" && /^(stock|option|fund|bond|crypto|other)$/.test(input.assetType) ? input.assetType : null,
    allAssets: input?.allAssets === true,
    who: typeof input?.who === "string" && /^(own|spouse|joint|child|managed)$/.test(input.who) ? input.who : null,
    lateOnly: input?.lateOnly === true,
    fastOnly: input?.fastOnly === true,
    overlapOnly: input?.overlapOnly === true,
    ticker: str(input?.ticker, 12),
    panel: input?.panel === true,
    amountMin: typeof input?.amountMin === "number" && Number.isFinite(input.amountMin) ? input.amountMin : null,
    from: day(input?.from),
    to: day(input?.to),
    q: str(input?.q, 60),
    offset: typeof input?.offset === "number" ? Math.max(0, Math.trunc(input.offset)) : 0,
    limit: typeof input?.limit === "number" ? Math.min(200, Math.max(1, Math.trunc(input.limit))) : 60,
  }))
  .handler(async ({ data }): Promise<CongressLoad> => {
    try {
      const kept = keptCongressList(data);
      if (kept) return { page: await (await import("@/lib/stored-answer.server")).storedAnswer(kept === "page" ? (await import("@/lib/congress-answers.server")).congressPageAnswer : (await import("@/lib/congress-answers.server")).congressTodayAnswer), unavailable: null };
      const { getSql } = await import("@/lib/db");
      const { loadCongressPageFrom } = await import("@/lib/congress-trades.server");
      return { page: await loadCongressPageFrom(await getSql(), data), unavailable: null };
    } catch (error) {
      return { page: null, unavailable: plainUnavailable(error, "The database did not answer.", "congress-trades.functions.ts") };
    }
  });

/** Per stock: members' buys disclosed in the last 90 days (null when none), for chips on stock rows. */
export const loadCongressBuys = createServerFn({ method: "GET" })
  .validator((input: { symbols: string[] }) => ({ symbols: Array.isArray(input?.symbols) ? input.symbols.map(String).filter((s) => /^[A-Za-z0-9.-]{1,12}$/.test(s)).slice(0, 300) : [] }))
  .handler(async ({ data }): Promise<Record<string, CongressBuy | null>> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { congressBuysFrom } = await import("@/lib/congress-trades.server");
      return await congressBuysFrom(await getSql(), data.symbols);
    } catch {
      return Object.fromEntries(data.symbols.map((s) => [s.toUpperCase(), null]));
    }
  });

/** The forward record's tally (register 2026-12-07-congress-trades-forward). */
export const loadCongressForward = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { getSql } = await import("@/lib/db");
    const { forwardTally } = await import("@/lib/congress-trades.server");
    return await forwardTally(await getSql());
  } catch {
    return null;
  }
});

export type CongressSummaryLoad = { summary: CongressSummary; unavailable: null } | { summary: null; unavailable: string };

/** By stock, by member, by committee and sector, most bought and sold this month, recent clusters. */
export const loadCongressSummary = createServerFn({ method: "GET" })
  .validator((input: { days?: number } | undefined) => ({ days: typeof input?.days === "number" && Number.isFinite(input.days) ? Math.min(3650, Math.max(7, Math.trunc(input.days))) : 90 }))
  .handler(async ({ data }): Promise<CongressSummaryLoad> => {
    try {
      if (data.days === 90) return { summary: await (await import("@/lib/stored-answer.server")).storedAnswer((await import("@/lib/congress-answers.server")).congressSummaryAnswer), unavailable: null };
      const { getSql } = await import("@/lib/db");
      const { loadCongressSummaryFrom } = await import("@/lib/congress-trades.server");
      return { summary: await loadCongressSummaryFrom(await getSql(), { days: data.days }), unavailable: null };
    } catch (error) {
      return { summary: null, unavailable: plainUnavailable(error, "The database did not answer.", "congress-trades.functions.ts") };
    }
  });

/** Per stock: distinct members buying and selling in the last 90 days (null when none), for chips on stock rows. */
export const loadCongressActivity = createServerFn({ method: "GET" })
  .validator((input: { symbols: string[] }) => ({ symbols: Array.isArray(input?.symbols) ? input.symbols.map(String).filter((s) => /^[A-Za-z0-9.-]{1,12}$/.test(s)).slice(0, 300) : [] }))
  .handler(async ({ data }): Promise<Record<string, StockActivity | null>> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { congressActivityFrom } = await import("@/lib/congress-trades.server");
      return await congressActivityFrom(await getSql(), data.symbols);
    } catch {
      return Object.fromEntries(data.symbols.map((s) => [s.toUpperCase(), null]));
    }
  });

export type CongressStockLoad = { stock: CongressStock; unavailable: null } | { stock: null; unavailable: string };

/** One stock: every member who traded it, net buys and sales, first and last disclosure, the chart's marks, its rows. */
export const loadCongressStock = createServerFn({ method: "GET" })
  .validator((input: { ticker: string }) => ({ ticker: typeof input?.ticker === "string" && /^[A-Za-z0-9.-]{1,12}$/.test(input.ticker.trim()) ? input.ticker.trim().toUpperCase() : "" }))
  .handler(async ({ data }): Promise<CongressStockLoad> => {
    if (!data.ticker) return { stock: null, unavailable: "No ticker given." };
    try {
      const { getSql } = await import("@/lib/db");
      const { loadCongressStockFrom } = await import("@/lib/congress-trades.server");
      return { stock: await loadCongressStockFrom(await getSql(), data.ticker), unavailable: null };
    } catch (error) {
      return { stock: null, unavailable: plainUnavailable(error, "The database did not answer.", "congress-trades.functions.ts") };
    }
  });

/** One member's profile card (party, state, committees, trades, lateness, managed share). Null when none stored. */
export const loadCongressMember = createServerFn({ method: "GET" })
  .validator((input: { bioguide: string }) => ({ bioguide: typeof input?.bioguide === "string" && /^[A-Z]\d{6}$/.test(input.bioguide.trim()) ? input.bioguide.trim() : "" }))
  .handler(async ({ data }): Promise<CongressMember | null> => {
    if (!data.bioguide) return null;
    try {
      const { getSql } = await import("@/lib/db");
      const { loadCongressMemberFrom } = await import("@/lib/congress-trades.server");
      return await loadCongressMemberFrom(await getSql(), data.bioguide);
    } catch {
      return null;
    }
  });

export type CongressLeanLoad = { lean: CongressLean; unavailable: null } | { lean: null; unavailable: string };

/** What recent trades point to: the 10 most bought and the 10 most sold stocks by the score (congress-lean.ts), optionally on a filtered view. */
export const loadCongressLean = createServerFn({ method: "GET" })
  .validator((input: LeanFilters | undefined): LeanFilters => ({
    party: str(input?.party, 2),
    committee: str(input?.committee, 12),
    ownOnly: input?.ownOnly === true,
    minMembers: typeof input?.minMembers === "number" && Number.isFinite(input.minMembers) ? Math.min(50, Math.max(1, Math.trunc(input.minMembers))) : null,
    minDollars: typeof input?.minDollars === "number" && Number.isFinite(input.minDollars) ? Math.max(0, input.minDollars) : null,
    sector: str(input?.sector, 60),
  }))
  .handler(async ({ data }): Promise<CongressLeanLoad> => {
    try {
      if (!Object.values(data).some((v) => v != null && v !== false)) return { lean: await (await import("@/lib/stored-answer.server")).storedAnswer((await import("@/lib/congress-answers.server")).congressLeanAnswer), unavailable: null };
      const { getSql } = await import("@/lib/db");
      const { loadCongressLeanFrom } = await import("@/lib/congress-trades.server");
      return { lean: await loadCongressLeanFrom(await getSql(), data), unavailable: null };
    } catch (error) {
      return { lean: null, unavailable: plainUnavailable(error, "The database did not answer.", "congress-trades.functions.ts") };
    }
  });

/** The Senate's PTRs from eFD (owneryes, 2026-12-14): stored rows only; the deployed server's daily job reads eFD. */
export type { SenatePage, SenateTradeView } from "@/lib/senate-trades.server";
export const loadSenateTrades = createServerFn({ method: "GET" }).handler(async (): Promise<import("@/lib/senate-trades.server").SenatePage | null> => {
  try {
    const { getSql } = await import("@/lib/db");
    const { loadSenatePage } = await import("@/lib/senate-trades.server");
    return await loadSenatePage(await getSql());
  } catch {
    return null;
  }
});
