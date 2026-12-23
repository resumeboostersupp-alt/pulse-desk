// Small-company deals: the server functions the tab and the company block call (smalldeals stage C). Store only: no
// host is contacted; the rows are what the "small deals" step stored. `unavailable` carries the reason when the
// store did not answer.
import { createServerFn } from "@tanstack/react-start";
import type { DealsLoad } from "@/lib/smalldeals/view.server";
import type { DealRow } from "@/lib/smalldeals/deals-view";
import { plainUnavailable } from "../plain-unavailable.ts";

export type { DealRow } from "@/lib/smalldeals/deals-view";
export type SmallDealsLoad = { load: DealsLoad | null; unavailable: string | null };

export const loadSmallDeals = createServerFn({ method: "GET" }).handler(async (): Promise<SmallDealsLoad> => {
  try {
    const { getSql } = await import("@/lib/db");
    const { loadDeals } = await import("@/lib/smalldeals/view.server");
    return { load: await loadDeals(await getSql()), unavailable: null };
  } catch (error) {
    return { load: null, unavailable: plainUnavailable(error, "The database did not answer.", "deals.functions.ts") };
  }
});

export type CompanyDeals = { rows: DealRow[]; empty: string | null };

export const loadSmallDealsFor = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").trim().toUpperCase().slice(0, 20) }))
  .handler(async ({ data }): Promise<CompanyDeals | null> => {
    if (!data.symbol) return { rows: [], empty: null };
    try {
      const { getSql } = await import("@/lib/db");
      return await (await import("@/lib/smalldeals/view.server")).loadCompanyDeals(await getSql(), data.symbol);
    } catch {
      return null;
    }
  });
