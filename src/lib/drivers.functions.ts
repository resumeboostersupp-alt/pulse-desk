import { createServerFn } from "@tanstack/react-start";
import type { DriversView } from "@/lib/drivers.server";
import type { DriverInput } from "@/lib/drivers-live";
import { unpackDriversView, type PackedDriversView } from "@/lib/drivers-pack";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { DriversView } from "@/lib/drivers.server";

/**
 * "What's pushing this stock" (registers 2026-12-07-drivers-ensemble-history and -forward): the stored readings of the
 * Explosive or Under $10 list, assembled from what other readers already wrote. No new host is read on a page view.
 * The view is stored by the collector (step "drivers views") and sent packed: each shared catalyst once.
 */
export type DriversLoad = { view: DriversView; tally: Tally | null; unavailable: null } | { view: null; tally: null; unavailable: string };
/** What the server sends: the view packed (drivers-pack.ts); the page unpacks it with unpackDriversLoad. */
export type DriversWire = { view: PackedDriversView; tally: Tally | null; unavailable: null } | { view: null; tally: null; unavailable: string };

export function unpackDriversLoad(w: DriversWire): DriversLoad {
  return w.view ? { view: unpackDriversView(w.view), tally: w.tally, unavailable: null } : w;
}
type Tally = Awaited<ReturnType<typeof import("@/lib/drivers.server").readDriversTally>>;

export const loadDriversView = createServerFn({ method: "POST" })
  .validator((input: { list: string }) => ({ list: input?.list === "under10" ? ("under10" as const) : ("explosive" as const) }))
  .handler(async ({ data }): Promise<DriversWire> => {
    try {
      const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/drivers.server")]);
      const sql = await getSql();
      // One kv read when the collector's copy is fresh (collectDriversViews); otherwise assembled here and stored.
      const [page, tally] = await Promise.all([m.loadDriversPage(sql, data.list), m.readDriversTally(sql).catch(() => null)]);
      return { view: page.view, tally, unavailable: null };
    } catch (error) {
      return { view: null, tally: null, unavailable: plainUnavailable(error, "The database did not answer.", "drivers.functions.ts") };
    }
  });

export type DriversStockLoad = { input: DriverInput | null; notes: string[]; unavailable: string | null };

/** One stock's page: its list rows when it is on one, plus its own catalysts and options lean. */
export const loadDriversForStock = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: typeof input?.symbol === "string" && /^[A-Za-z][A-Za-z0-9.-]{0,9}$/.test(input.symbol) ? input.symbol.toUpperCase() : "" }))
  .handler(async ({ data }): Promise<DriversStockLoad> => {
    if (!data.symbol) return { input: null, notes: [], unavailable: "Not a stock symbol." };
    try {
      const [{ getSql }, { readDriversStock }] = await Promise.all([import("@/lib/db"), import("@/lib/drivers.server")]);
      const r = await readDriversStock(await getSql(), data.symbol);
      return { input: r.input, notes: r.notes, unavailable: null };
    } catch (error) {
      return { input: null, notes: [], unavailable: plainUnavailable(error, "The database did not answer.", "drivers.functions.ts") };
    }
  });
