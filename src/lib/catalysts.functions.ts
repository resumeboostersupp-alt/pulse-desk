import { createServerFn } from "@tanstack/react-start";
import type { CatalystIndex, StockCatalysts } from "@/lib/catalysts.server";
import type { WindowTally } from "@/lib/catalyst-window";
import type { ForwardTally } from "@/lib/catalyst-size";
import { plainUnavailable } from "./plain-unavailable.ts";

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
    return { index: null, unavailable: plainUnavailable(error, "The database did not answer.", "catalysts.functions.ts") };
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
      return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "catalysts.functions.ts") };
    }
  });

export const loadCatalystWindowFn = createServerFn({ method: "GET" }).handler(async (): Promise<{ tally: WindowTally | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { loadCatalystWindowTally }] = await Promise.all([import("@/lib/db"), import("@/lib/catalyst-window.server")]);
    return { tally: await loadCatalystWindowTally(await getSql()), unavailable: null };
  } catch (error) {
    return { tally: null, unavailable: plainUnavailable(error, "The database did not answer.", "catalysts.functions.ts") };
  }
});

/** The forward record of register 2026-12-07-catalyst-size-forward, tallied (kv "catalyst-size-forward"). */
export const loadCatalystSizeTallyFn = createServerFn({ method: "GET" }).handler(async (): Promise<{ tally: ForwardTally | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { loadSizeTally }] = await Promise.all([import("@/lib/db"), import("@/lib/catalyst-size.server")]);
    return { tally: await loadSizeTally(await getSql()), unavailable: null };
  } catch (error) {
    return { tally: null, unavailable: plainUnavailable(error, "The database did not answer.", "catalysts.functions.ts") };
  }
});
