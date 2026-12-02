import { createServerFn } from "@tanstack/react-start";
import type { PriceTargetView } from "@/lib/price-target.server";

export type { PriceTargetView } from "@/lib/price-target.server";

/** The 12-month target, ranges and analysts' target for one stock (register 2026-12-02-price-target-12m). */
export const loadPriceTargetView = createServerFn({ method: "GET" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").slice(0, 12) }))
  .handler(async ({ data }): Promise<PriceTargetView> => {
    const { loadPriceTarget } = await import("@/lib/price-target.server");
    return loadPriceTarget(data.symbol);
  });
