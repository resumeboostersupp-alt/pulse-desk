import { createServerFn } from "@tanstack/react-start";
import type { DriversView } from "@/lib/drivers.server";
import type { DriverInput } from "@/lib/drivers-live";

export type { DriversView } from "@/lib/drivers.server";

/**
 * "What's pushing this stock" (registers 2026-12-07-drivers-ensemble-history and -forward): the stored readings of the
 * Explosive or Under $10 list, assembled from what other readers already wrote. No new host is read on a page view.
 */
export type DriversLoad = { view: DriversView; tally: Tally | null; unavailable: null } | { view: null; tally: null; unavailable: string };
type Tally = Awaited<ReturnType<typeof import("@/lib/drivers.server").readDriversTally>>;

export const loadDriversView = createServerFn({ method: "POST" })
  .validator((input: { list: string }) => ({ list: input?.list === "under10" ? ("under10" as const) : ("explosive" as const) }))
  .handler(async ({ data }): Promise<DriversLoad> => {
    try {
      const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/drivers.server")]);
      const sql = await getSql();
      const [view, tally] = await Promise.all([m.readDriversView(sql, data.list), m.readDriversTally(sql).catch(() => null)]);
      return { view, tally, unavailable: null };
    } catch (error) {
      return { view: null, tally: null, unavailable: error instanceof Error ? error.message : "The database did not answer." };
    }
  });

export type DriversStockLoad = { input: DriverInput | null; notes: string[]; unavailable: string | null };

/** One stock's page: its list rows when it is on one, plus its own catalysts and options lean. */
export const loadDriversForStock = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: typeof input?.symbol === "string" && /^[A-Za-z][A-Za-z0-9.\-]{0,9}$/.test(input.symbol) ? input.symbol.toUpperCase() : "" }))
  .handler(async ({ data }): Promise<DriversStockLoad> => {
    if (!data.symbol) return { input: null, notes: [], unavailable: "Not a stock symbol." };
    try {
      const [{ getSql }, { readDriversStock }] = await Promise.all([import("@/lib/db"), import("@/lib/drivers.server")]);
      const r = await readDriversStock(await getSql(), data.symbol);
      return { input: r.input, notes: r.notes, unavailable: null };
    } catch (error) {
      return { input: null, notes: [], unavailable: error instanceof Error ? error.message : "The database did not answer." };
    }
  });
