import { bothCostWords, REAL_COST_TITLE, realCostWords, type RealCost, type SizedQuote } from "@/lib/real-cost";

/** What a bet really costs, in the same words wherever it stands (kpm3-c, lib/real-cost.ts). */
export function RealCostText({ cost, quote, lead = "" }: { cost?: RealCost | null; quote?: SizedQuote; lead?: string }) {
  const words = quote ? bothCostWords(quote) : cost ? realCostWords(cost) : "";
  return words ? <span data-real-cost="" title={REAL_COST_TITLE}>{lead}{words}</span> : null;
}
