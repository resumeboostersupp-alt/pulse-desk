// uiux7 (owner 2026-12-13: "keep upgrading every stock asset and commodities and kalshi and polymarket tabs. make it
// enterprise grade"): one fixed layout for every market page (stock, fund, index, coin, currency pair, future).
// Header (price, change, age, source) → facts row → chart → key figures → the evidence blocks → the sub-tabs.
// Display only: which blocks a kind shows is unchanged from before (desk.tsx's own conditions, moved here); only the
// order is fixed. Pure, tested in market-layout.test.ts.

export type MarketKind = "equity" | "crypto" | "fx" | "futures";

export type MarketBlock =
  | "header" // kind word, symbol and name, watch / hold, price with change, age and source
  | "facts" // kind · exchange · currency, sector, next earnings, share, compare-with
  | "chart"
  | "figures" // one key-figures grid: ranges, volume, this year, size, 52-week closes, averages, swing, Key figures card
  | "lead" // the up-or-down answer of the header test
  | "heading" // models5 "Where prices are heading" (stocks, not funds)
  | "growth" // the growth card's top line (stocks, not funds)
  | "related" // related tickers (any equity with peers or a sector fund)
  | "parts"; // the sub-tabs: signals and tests, company, flows, context and news

export const MARKET_ORDER: readonly MarketBlock[] = ["header", "facts", "chart", "figures", "lead", "heading", "growth", "related", "parts"];

/** The blocks a market page draws, in the fixed order. */
export function marketBlocks(kind: MarketKind, { fund }: { fund: boolean }): MarketBlock[] {
  const stock = kind === "equity" && !fund;
  return MARKET_ORDER.filter((b) => {
    if (b === "heading" || b === "growth") return stock;
    if (b === "related") return kind === "equity";
    return true;
  });
}

const WORD: Record<MarketKind, string> = { equity: "Stock", crypto: "Coin", fx: "Currency pair", futures: "Future" };

/** The kind of market in a reader's word. An index (Yahoo writes it with a leading ^) is "Index"; a fund is "Fund". */
export function marketKindWord(kind: MarketKind, { symbol, fund = false }: { symbol: string; fund?: boolean }): string {
  if (symbol.startsWith("^")) return "Index";
  if (kind === "equity" && fund) return "Fund";
  return WORD[kind] ?? "Market";
}
