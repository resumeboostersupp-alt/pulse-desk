import { createServerFn } from "@tanstack/react-start";
import type { StockTrend, TrendsPage } from "@/lib/trends/page";

/** "Company documents": what the stored reports show now (store reads only). `page` is null until it is first worked out. */
export const loadTrendsFn = createServerFn({ method: "POST" }).handler(async (): Promise<{ page: TrendsPage | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { readPage }] = await Promise.all([import("@/lib/db"), import("@/lib/trends/store.server")]);
    const page = await readPage(await getSql());
    return { page, unavailable: page ? null : "This list has not been worked out yet. It is made once a day from the reports the site has read." };
  } catch {
    return { page: null, unavailable: "The list could not be read. Try again in a moment." };
  }
});

/** The one line on a stock page. `known` is false until the list is first worked out. */
export const loadStockTrendFn = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").trim().toUpperCase().slice(0, 12) }))
  .handler(async ({ data }): Promise<{ known: boolean; trend: StockTrend | null }> => {
    if (!/^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(data.symbol)) return { known: false, trend: null };
    try {
      const [{ getSql }, { readStock }] = await Promise.all([import("@/lib/db"), import("@/lib/trends/store.server")]);
      const got = await readStock(await getSql(), data.symbol);
      return { known: got != null, trend: got?.trend ?? null };
    } catch {
      return { known: false, trend: null };
    }
  });
