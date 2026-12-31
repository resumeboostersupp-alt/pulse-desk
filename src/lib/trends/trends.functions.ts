import { createServerFn } from "@tanstack/react-start";
import { SHOWN, isShown, type NumbersMeta, type NumbersRow, type Shown, type StockNumbers } from "@/lib/trends/numbers-page";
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

/** earn8, "What the numbers show" for one stock. `known` is false while it is off or not yet worked out. */
export const loadStockNumbersFn = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").trim().toUpperCase().slice(0, 12) }))
  .handler(async ({ data }): Promise<{ known: boolean; stock: StockNumbers | null }> => {
    if (!/^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(data.symbol)) return { known: false, stock: null };
    try {
      const [{ getSql }, { readStockNumbers }] = await Promise.all([import("@/lib/db"), import("@/lib/trends/numbers.server")]);
      const got = await readStockNumbers(await getSql(), data.symbol);
      return { known: got != null, stock: got?.stock ?? null };
    } catch {
      return { known: false, stock: null };
    }
  });

/** earn8: the companies that show one trend. `meta` is null while it is off or not yet worked out. */
export const loadNumbersFn = createServerFn({ method: "POST" })
  .validator((input: { kind: string }) => ({ kind: isShown(String(input?.kind)) ? (input.kind as Shown) : SHOWN[0] }))
  .handler(async ({ data }): Promise<{ meta: NumbersMeta | null; kind: Shown; rows: NumbersRow[] }> => {
    try {
      const [{ getSql }, { readKind, readMeta }] = await Promise.all([import("@/lib/db"), import("@/lib/trends/numbers.server")]), sql = await getSql(), meta = await readMeta(sql);
      return { meta, kind: data.kind, rows: meta ? await readKind(sql, data.kind) : [] };
    } catch {
      return { meta: null, kind: data.kind, rows: [] };
    }
  });
