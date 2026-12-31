// card1: names, days and small words the page needs too; the sums are in coins.ts, which the page never loads. Pure.
import type { CoinRead } from "../kpm158/question.ts";

export const COIN_RULE_ID = "2026-12-31-card1-coin-cards-rule";
export const COIN_CARDS_ID = "2026-12-31-card1-coin-cards-forward";
export const COIN_JUDGE = { on: "2028-01-08", eventBy: "2027-12-15", units: 100, days: 60, t: 2.5 } as const;

export type CoinFacts = {
  coin: "BTC" | "ETH"; name: string; /** the coin's price when we looked, and its minute */ price: number; at: string;
  /** Whose price settles it. */ source: CoinRead["source"];
  /** The card holds only while the coin is above `from` and below `to`; null = no such end. */ from: number | null; to: number | null;
};
export const COIN_NAME = { BTC: "Bitcoin", ETH: "Ether" } as const;

export const NY = "America/New_York";
export const nyDay = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: NY });
/** "5 p.m.", "12 noon", "11:59 p.m." */
export function clockWords(t: number): string {
  const [h, m, ap] = new Date(t).toLocaleTimeString("en-US", { timeZone: NY, hour: "numeric", minute: "2-digit" }).split(/[:\s]/);
  if (m === "00" && h === "12") return ap === "PM" ? "12 noon" : "midnight";
  return `${h}${m === "00" ? "" : `:${m}`} ${ap === "PM" ? "p.m." : "a.m."}`;
}
export const dollars = (x: number) => `$${x.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
