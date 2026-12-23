import { createServerFn } from "@tanstack/react-start";
import type { SqueezeLoad, SqueezeViewRow } from "@/lib/squeeze.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { SqueezeLoad, SqueezeView, SqueezeViewRow } from "@/lib/squeeze.server";

/**
 * The short squeeze watch (register 2026-12-07-squeeze-watch-forward; history 2026-12-07-squeeze-setup-history): one kv
 * read per page view, precomputed by the collector step "squeeze watch" from what other readers stored. No outside host
 * is asked on a page view.
 */
export type SqueezeWatchLoad = { load: SqueezeLoad; unavailable: null } | { load: null; unavailable: string };

export const loadSqueezeWatchView = createServerFn({ method: "GET" }).handler(async (): Promise<SqueezeWatchLoad> => {
  try {
    const [{ getSql }, { readSqueezeView }] = await Promise.all([import("@/lib/db"), import("@/lib/squeeze.server")]);
    return { load: await readSqueezeView(await getSql()), unavailable: null };
  } catch (error) {
    return { load: null, unavailable: plainUnavailable(error, "The database did not answer.", "squeeze.functions.ts") };
  }
});

export type SqueezeStockLoad = { row: SqueezeViewRow | null; siDate: string | null; day: string | null; unavailable: string | null };

/** One stock's squeeze panel (the stock page): the stored view's row, or FINRA and catalysts alone when not on a list. */
export const loadSqueezeForStock = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: typeof input?.symbol === "string" && /^[A-Za-z][A-Za-z0-9.-]{0,9}$/.test(input.symbol) ? input.symbol.toUpperCase() : "" }))
  .handler(async ({ data }): Promise<SqueezeStockLoad> => {
    if (!data.symbol) return { row: null, siDate: null, day: null, unavailable: "Not a stock symbol." };
    try {
      const [{ getSql }, { readSqueezeFor }] = await Promise.all([import("@/lib/db"), import("@/lib/squeeze.server")]);
      return { ...(await readSqueezeFor(await getSql(), data.symbol)), unavailable: null };
    } catch (error) {
      return { row: null, siDate: null, day: null, unavailable: plainUnavailable(error, "The database did not answer.", "squeeze.functions.ts") };
    }
  });
