import { createServerFn } from "@tanstack/react-start";

// Marketstack's stored figures, for pages (marketstack.server.ts; marketstack2 round, 2026-12-12). One listing a call,
// no outside request, and nothing is returned until the accuracy comparison has passed for that kind of figure: the
// answer then says `shown: false` and why. Every answer carries the label to print: "Marketstack, end of day".
// There is deliberately no call that returns many listings' history at once: the plan's terms grant use, not passing
// the data on (research/marketstack-terms.md), so no page offers a download of these rows.
const symbolOf = (input: { symbol: string } | undefined) => ({ symbol: String(input?.symbol ?? "").trim().toUpperCase().slice(0, 20) });
const held = (why: string) => ({ source: "Marketstack, end of day" as const, shown: false, why, rows: [] });

export type MarketstackCloseRow = { day: string; close: number; closeAdj: number; volume: number | null };
export type MarketstackDividendRow = { exDay: string; amount: number; payDay: string | null; recordDay: string | null; declaredDay: string | null; frequency: string | null };
export type MarketstackSplitRow = { day: string; factor: number; ratio: string };
export type MarketstackView<Row> = { source: "Marketstack, end of day" | "Marketstack, not yet cross-checked" | string; shown: boolean; why: string | null; checked?: boolean; rows: Row[] };

/**
 * A US stock's latest price from the plan's real-time part (stocks6): the newest 1-minute intraday bar (15-minute when
 * 1-minute is not on the plan), with its time and source. Kept ten minutes for every viewer; gated like every figure here.
 */
export const loadMarketstackLive = createServerFn({ method: "POST" })
  .validator(symbolOf)
  .handler(async ({ data }) => {
    try {
      const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/marketstack.server")]);
      return await m.marketstackLive(await getSql(), data.symbol);
    } catch {
      return { shown: false, why: "not available", price: null, at: null, interval: null, text: null, source: "Marketstack, intraday" as const };
    }
  });

/**
 * The newest Marketstack 1-minute bar (15-minute when 1-minute is not on the plan) of up to 50 US stocks on a page
 * (marketstack2 round 2: the Stocks tab's every-listing pages prefer it to the stored close). Every viewer's copy when
 * fresh, else one request for the rest; each bar carries its own time.
 */
export const loadMarketstackBars = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({ symbols: (Array.isArray(input?.symbols) ? input.symbols : []).slice(0, 50).map((s) => String(s).trim().toUpperCase().slice(0, 12)) }))
  .handler(async ({ data }) => {
    try {
      const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/marketstack.server")]);
      return await m.marketstackBars(await getSql(), data.symbols);
    } catch {
      return { shown: false, why: "not available", source: "Marketstack, intraday", bars: {} as Record<string, { price: number; at: string; interval: "1min" | "15min"; read: string; o: number | null; h: number | null; l: number | null; v: number | null }> };
    }
  });

/** One listing's daily closes, oldest first, up to 15 years (charts2's long charts, universe2's listings). `from`: an optional first day. */
export const loadMarketstackCloses = createServerFn({ method: "POST" })
  .validator((input: { symbol: string; from?: string }) => ({ ...symbolOf(input), from: /^\d{4}-\d{2}-\d{2}$/.test(String(input?.from ?? "")) ? String(input.from) : undefined }))
  .handler(async ({ data }): Promise<MarketstackView<MarketstackCloseRow>> => {
    try {
      const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/marketstack.server")]);
      return await m.marketstackCloses(await getSql(), data.symbol, { from: data.from });
    } catch {
      return held("not available");
    }
  });

/** One listing's dividends, newest first: the Dividends tab's one loader. */
export const loadMarketstackDividends = createServerFn({ method: "POST" })
  .validator(symbolOf)
  .handler(async ({ data }): Promise<MarketstackView<MarketstackDividendRow>> => {
    try {
      const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/marketstack.server")]);
      return await m.marketstackDividends(await getSql(), data.symbol);
    } catch {
      return held("not available");
    }
  });

/** One listing's splits, newest first. */
export const loadMarketstackSplits = createServerFn({ method: "POST" })
  .validator(symbolOf)
  .handler(async ({ data }): Promise<MarketstackView<MarketstackSplitRow>> => {
    try {
      const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/marketstack.server")]);
      return await m.marketstackSplits(await getSql(), data.symbol);
    } catch {
      return held("not available");
    }
  });

/** The newest stored close of up to 200 listings (a page of the Stocks tab). */
export const loadMarketstackLatest = createServerFn({ method: "POST" })
  .validator((input: { symbols: string[] }) => ({ symbols: (Array.isArray(input?.symbols) ? input.symbols : []).slice(0, 200).map((s) => String(s).trim().toUpperCase().slice(0, 20)) }))
  .handler(async ({ data }): Promise<MarketstackView<{ symbol: string; day: string; close: number; volume: number | null }>> => {
    try {
      const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/marketstack.server")]);
      return await m.marketstackLatest(await getSql(), data.symbols);
    } catch {
      return held("not available");
    }
  });

/** How many listings Marketstack's store covers, beside the site's own scan (the listing counts). Counts only. */
export const loadMarketstackCounts = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/marketstack.server")]);
    return await m.marketstackListingCounts(await getSql());
  } catch {
    return null;
  }
});

/** Every Marketstack figure held for one listing (the stock and fund page's "Marketstack facts"). */
export const loadMarketstackFacts = createServerFn({ method: "POST" })
  .validator(symbolOf)
  .handler(async ({ data }) => {
    try {
      const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/marketstack.server")]);
      return await m.marketstackFacts(await getSql(), data.symbol);
    } catch {
      return null;
    }
  });

/** The Sources page's Marketstack view: every endpoint, its last read and row count, where it is shown. */
export const loadMarketstackCoverage = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/marketstack.server")]);
    return await m.marketstackCoverage(await getSql());
  } catch {
    return null;
  }
});

/** Marketstack's stored reference lists: indexes, bonds, commodities, currencies, time zones, funds, exchanges. */
export const loadMarketstackReference = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/marketstack.server")]);
    return await m.marketstackReference(await getSql());
  } catch {
    return null;
  }
});
