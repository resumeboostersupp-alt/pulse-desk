import { createServerFn } from "@tanstack/react-start";
import type { EveryPage } from "@/lib/screener-every.server";
import { plainUnavailable } from "./plain-unavailable.ts";

// The Screener's "Every stock" view (screener2): one page of every US listing with a stored close, filtered and sorted
// on the server (screener_rows). Store only: no outside request.
export const loadEveryStock = createServerFn({ method: "POST" })
  .validator((input: Record<string, unknown> | undefined) => (input && typeof input === "object" ? input : {}))
  .handler(async ({ data }): Promise<EveryPage | { unavailable: string }> => {
    try {
      const [{ getSql }, e] = await Promise.all([import("@/lib/db"), import("@/lib/screener-every.server")]);
      return await e.everyStockPage(await getSql(), data);
    } catch (error) {
      return { unavailable: plainUnavailable(error, "The database did not answer.", "screener-every.functions.ts") };
    }
  });

// The Screener header's counts (one kv read): how many US listings carry a price and how many were measured.
export const loadEveryCounts = createServerFn({ method: "GET" }).handler(async (): Promise<{ counts: import("@/lib/screener-every.server").EveryCounts | null; recon?: string | null; reconBefore?: string | null }> => {
  try {
    const [{ getSql }, e] = await Promise.all([import("@/lib/db"), import("@/lib/screener-every.server")]);
    const { listDay } = await import("@/lib/buys6/shown"), { readStrictDays } = await import("@/lib/buys6/shown.server"), { lastClosedSession } = await import("@/lib/nyse-calendar");
    const sql = await getSql(), [s, days] = await Promise.all([e.readEveryState(sql), readStrictDays(sql)]);
    // stage B: the completeness line (Data status) and the first reconciliation's, the "before".
    return { counts: e.countsShown(s.counts, listDay(days, lastClosedSession(Date.now(), 15))), recon: e.reconText(s.recon), reconBefore: s.reconFirst && s.reconFirst.at !== s.recon?.at ? e.reconText(s.reconFirst) : null };
  } catch {
    return { counts: null };
  }
});

// screener3: the current screen as a CSV file (at most CSV_MAX rows, in the current order). Store only.
export const loadEveryCsv = createServerFn({ method: "POST" })
  .validator((input: Record<string, unknown> | undefined) => (input && typeof input === "object" ? input : {}))
  .handler(async ({ data }): Promise<{ csv: string; rows: number; total: number; file: string } | { unavailable: string }> => {
    try {
      const [{ getSql }, e] = await Promise.all([import("@/lib/db"), import("@/lib/screener-every.server")]);
      return await e.everyStockCsv(await getSql(), data);
    } catch (error) {
      return { unavailable: plainUnavailable(error, "The database did not answer.", "screener-every.functions.ts") };
    }
  });

// screener3 stage D: the Opportunities view (today's BUYs ordered by agreeing evidence, tradable first). Store only.
export const loadOpportunities = createServerFn({ method: "GET" }).handler(async (): Promise<import("@/lib/screener-opps.server").OppsPage | { unavailable: string }> => {
  try {
    const [{ getSql }, o] = await Promise.all([import("@/lib/db"), import("@/lib/screener-opps.server")]);
    return await o.opportunitiesPage(await getSql());
  } catch (error) {
    return { unavailable: plainUnavailable(error, "The database did not answer.", "screener-every.functions.ts") };
  }
});

// screener4 S4: the "Scans today" view: new and dropped BUYs, the session's movers, before the open and after hours,
// and every scan's timing and coverage judged now. Store only.
export const loadScans = createServerFn({ method: "GET" }).handler(async (): Promise<import("@/lib/screener-scan.server").ScansPage | { unavailable: string }> => {
  try {
    const [{ getSql }, s] = await Promise.all([import("@/lib/db"), import("@/lib/screener-scan.server")]);
    return await s.scansPage(await getSql());
  } catch (error) {
    return { unavailable: plainUnavailable(error, "The database did not answer.", "screener-every.functions.ts") };
  }
});

// screener4 BEST: the Best buys view and the Record tab's report card (screener-best.server.ts). Store only.
export const loadBestBuys = createServerFn({ method: "GET" }).handler(async (): Promise<import("@/lib/screener-best.server").BestPage | { unavailable: string }> => {
  try {
    const [{ getSql }, b] = await Promise.all([import("@/lib/db"), import("@/lib/screener-best.server")]);
    return await b.bestPage(await getSql());
  } catch (error) {
    return { unavailable: plainUnavailable(error, "The database did not answer.", "screener-every.functions.ts") };
  }
});

export const loadBestCard = createServerFn({ method: "GET" }).handler(async (): Promise<import("@/lib/screener-best").BestCard | null | { unavailable: string }> => {
  try {
    const [{ getSql }, b] = await Promise.all([import("@/lib/db"), import("@/lib/screener-best.server")]);
    return await b.readBestCard(await getSql());
  } catch (error) {
    return { unavailable: plainUnavailable(error, "The database did not answer.", "screener-every.functions.ts") };
  }
});
