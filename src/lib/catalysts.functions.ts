import { createServerFn } from "@tanstack/react-start";
import type { CatalystIndex, StockCatalysts } from "@/lib/catalysts.server";
import type { WindowTally } from "@/lib/catalyst-window";

export type { CatalystIndex, StockCatalysts, Lite } from "@/lib/catalysts.server";

/**
 * Upcoming catalysts, read from the site's kv store (catalysts.server.ts). The list pages read one index row; the
 * stock page may read one stale stock from Nasdaq itself, under the shared refusal rule. No database: the reason.
 */
export type CatalystIndexLoad = { index: CatalystIndex; unavailable: null } | { index: null; unavailable: string };

export const loadCatalystIndexFn = createServerFn({ method: "GET" }).handler(async (): Promise<CatalystIndexLoad> => {
  try {
    const [{ getSql }, { loadCatalystIndex }] = await Promise.all([import("@/lib/db"), import("@/lib/catalysts.server")]);
    return { index: await loadCatalystIndex(await getSql()), unavailable: null };
  } catch (error) {
    return { index: null, unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});

export type StockCatalystsLoad = { view: StockCatalysts; unavailable: null } | { view: null; unavailable: string };

export const loadStockCatalystsFn = createServerFn({ method: "GET" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").slice(0, 12) }))
  .handler(async ({ data }): Promise<StockCatalystsLoad> => {
    try {
      const [{ getSql }, { loadStockCatalysts }] = await Promise.all([import("@/lib/db"), import("@/lib/catalysts.server")]);
      return { view: await loadStockCatalysts(await getSql(), data.symbol), unavailable: null };
    } catch (error) {
      return { view: null, unavailable: error instanceof Error ? error.message : "The database did not answer." };
    }
  });

export const loadCatalystWindowFn = createServerFn({ method: "GET" }).handler(async (): Promise<{ tally: WindowTally | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { loadCatalystWindowTally }] = await Promise.all([import("@/lib/db"), import("@/lib/catalyst-window.server")]);
    return { tally: await loadCatalystWindowTally(await getSql()), unavailable: null };
  } catch (error) {
    return { tally: null, unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
