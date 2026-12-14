// The live prices of the model rule's funds (fresh1, 2026-12-14): one shared list for the Today action card, the
// Today readings and the Model portfolio page, so the "room to its level" follows the live price (roomToLevel in
// portfolio-readings.ts) instead of the last daily close. Streams while shown; the poll fills gaps.
import { useMemo } from "react";
import { useLivePrices } from "@/lib/use-live-prices";
import type { PortfolioNow } from "@/lib/portfolio-readings";

/** symbol -> live price, empty until the stream or the poll answers. */
export function useFundPrices(portfolio: PortfolioNow | null | undefined): ReadonlyMap<string, number> {
  const symbols = useMemo(() => (portfolio?.funds ?? []).map((f) => f.symbol), [portfolio]);
  const live = useLivePrices(symbols, []);
  return useMemo(() => {
    const out = new Map<string, number>();
    for (const [id, p] of live.prices) if (p.price > 0) out.set(id, p.price);
    return out;
  }, [live.prices]);
}
