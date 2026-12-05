import { createServerFn } from "@tanstack/react-start";
import type { FundamentalsView } from "@/lib/company-fundamentals.server";

export type { FundamentalsView } from "@/lib/company-fundamentals.server";

/** One company's figures from its SEC filings, with ratios at the price handed in. Display only; null when it could not be read. */
export const loadCompanyFundamentals = createServerFn({ method: "POST" })
  .validator((input: { symbol: string; price?: number | null }) => ({
    symbol: String(input?.symbol ?? "").trim().slice(0, 12),
    price: typeof input?.price === "number" && Number.isFinite(input.price) && input.price > 0 ? input.price : null,
  }))
  .handler(async ({ data }): Promise<FundamentalsView | null> => {
    try {
      const { loadFundamentals } = await import("@/lib/company-fundamentals.server");
      return await loadFundamentals(data.symbol, data.price);
    } catch {
      return null;
    }
  });
