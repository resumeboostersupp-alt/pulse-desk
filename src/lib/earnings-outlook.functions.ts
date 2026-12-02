import { createServerFn } from "@tanstack/react-start";
import type { EarningsOutlook } from "@/lib/earnings-outlook.server";

export type { EarningsOutlook } from "@/lib/earnings-outlook.server";

/** One company's chance of beating analysts' forecast at its next report, with its record (register 2026-12-02-earnings-beat). */
export const loadEarningsOutlookView = createServerFn({ method: "GET" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").slice(0, 12) }))
  .handler(async ({ data }): Promise<EarningsOutlook> => {
    const { loadEarningsOutlook } = await import("@/lib/earnings-outlook.server");
    return loadEarningsOutlook(data.symbol);
  });
