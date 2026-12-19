/** Whether a US symbol is a fund (ETF, leveraged fund or note) by the site's own listing list and its added funds. */
import { EVERY_US_LISTING } from "../every-stock-data.ts";
import { ADDED_ETFS } from "../market-lists.ts";

let funds: Set<string> | null = null;
export function isFundSymbol(s: string): boolean {
  if (!funds) {
    funds = new Set(EVERY_US_LISTING.filter((r) => r[3] === "f" || r[3] === "l" || r[3] === "n").map((r) => r[0]));
    for (const e of ADDED_ETFS) funds.add(e.symbol);
  }
  return funds.has(s);
}
