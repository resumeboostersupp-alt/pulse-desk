import { createServerFn } from "@tanstack/react-start";
import type { FundamentalsView } from "@/lib/company-fundamentals.server";

export type { FundamentalsView } from "@/lib/company-fundamentals.server";

/** One company's figures from its SEC filings, with ratios at the price handed in. Display only; null when it could not be read. */
export const loadCompanyFundamentals = createServerFn({ method: "POST" })
  .validator((input: { symbol: string; price?: number | null }) => ({
    symbol: String(input?.symbol ?? "").trim().slice(0, 12),
    price: typeof input?.price === "number" && Number.isFinite(input.price) && input.price > 0 ? input.price : null,
  }))
  .handler(async ({ data }): Promise<(FundamentalsView & { cash?: CashView | null }) | null> => {
    try {
      const { loadFundamentals } = await import("@/lib/company-fundamentals.server");
      const view = await loadFundamentals(data.symbol, data.price);
      // The cash pile from the stored Nasdaq figures (the Explosive and Under $10 readers), beside the SEC's figures.
      let cash: CashView | null = null;
      try {
        const [{ getSql }, { pileFor }] = await Promise.all([import("@/lib/db"), import("@/lib/financials-fresh.server")]);
        cash = await pileFor(await getSql(), view.symbol, new Date().toISOString().slice(0, 10));
      } catch {
        cash = null;
      }
      // sig19: the tag figures kept for the total-revenue rule are not for the page.
      const shown = view.data ? { ...view.data, revTags: undefined } : null;
      return { ...view, data: shown, cash };
    } catch {
      return null;
    }
  });

/** The stored Nasdaq cash pile for the stock page (null when the company has not been read). */
export type CashView = { pile: import("@/lib/cash-pile").CashPile | null; quarterEnd: string | null; newerReported: string | null; readAt: string | null };
