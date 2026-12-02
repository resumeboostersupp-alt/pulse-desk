// Plain-words helpers for the per-stock facts shown beside predictions (see stock-facts.functions.ts). Pure.
import type { ChainSummary } from "./options-activity.ts";

const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** What the options market prices in for a stock, from its stored chain. Null when the chain has no usable move. */
export function optionsSentence(chain: ChainSummary): string | null {
  const m = chain.move;
  if (!m || !(m.move > 0) || !Number.isFinite(m.move)) return null;
  const total = chain.calls + chain.puts;
  const lean = !chain.partial && total >= 100 ? ` Today ${Math.round((chain.calls / total) * 100)}% of the contracts traded were calls (bets on a rise).` : "";
  const from = chain.source === "alpaca" ? "Alpaca, quotes 15 minutes late" : "Cboe";
  return `Options prices imply a move of about ${(m.move * 100).toFixed(1)}% either way by ${day(m.expiry)} (read ${day(chain.at)} from ${from}).${lean} That is the size traders are paying for, not a direction.`;
}

export const FACT_LABELS = { halt: "Trading halt", shortInterest: "Sold short", analystInsider: "Analysts and insiders", options: "Options" } as const;
export const FACT_ORDER = ["halt", "options", "shortInterest", "analystInsider"] as const;
export const FACTS_NOTE = "Facts on record from outside sources. None is used by any rule or ranking here, and none has been tested as a sign of where the price goes.";
