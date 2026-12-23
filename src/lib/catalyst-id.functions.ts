import { createServerFn } from "@tanstack/react-start";
import type { IdIndex, StockIds } from "@/lib/catalyst-id.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { IdChip, IdIndex, StockIds } from "@/lib/catalyst-id.server";

/** One lead identified catalyst per stock over the last two weeks, for list rows. */
export const loadCatalystIdIndex = createServerFn({ method: "GET" }).handler(async (): Promise<{ index: IdIndex | null; unavailable: string | null }> => {
  try {
    const { catalystIndex } = await import("@/lib/catalyst-id.server");
    return { index: await catalystIndex(), unavailable: null };
  } catch (error) {
    return { index: null, unavailable: plainUnavailable(error, "The database did not answer.", "catalyst-id.functions.ts") };
  }
});

/** One stock's identified catalysts. */
export const loadStockCatalystIds = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => input)
  .handler(async ({ data }): Promise<{ ids: StockIds | null; unavailable: string | null }> => {
    try {
      const [{ getSql }, { stockCatalystIds }] = await Promise.all([import("@/lib/db"), import("@/lib/catalyst-id.server")]);
      return { ids: await stockCatalystIds(await getSql(), String(data?.symbol ?? "")), unavailable: null };
    } catch (error) {
      return { ids: null, unavailable: plainUnavailable(error, "The database did not answer.", "catalyst-id.functions.ts") };
    }
  });

/** What the filing history step holds so far (catalysts4 stage B): "history being filled". */
export const loadFilingHistoryCounts = createServerFn({ method: "GET" }).handler(async (): Promise<{ counts: { on: boolean; total: number; first: string | null; last: string | null; companies: number; byType: Record<string, number> } | null }> => {
  try {
    const [{ getSql }, { filingHistoryCounts }] = await Promise.all([import("@/lib/db"), import("@/lib/catalyst-filings.server")]);
    return { counts: await filingHistoryCounts(await getSql()) };
  } catch {
    return { counts: null };
  }
});
