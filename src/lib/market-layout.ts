// uiux7 (owner 2026-12-13: "keep upgrading every stock asset and commodities and kalshi and polymarket tabs. make it
// enterprise grade"): one fixed layout for every market page (stock, fund, index, coin, currency pair, future).
// Header (price, change, age, source) → facts row → chart → key figures → the evidence blocks → the sub-tabs.
// Display only: which blocks a kind shows is unchanged from before (desk.tsx's own conditions, moved here); only the
// order is fixed. Pure, tested in market-layout.test.ts.

import { marketFor } from "./ranges.ts";

export type MarketKind = "equity" | "crypto" | "fx" | "futures";

export type MarketBlock =
  | "header" // kind word, symbol and name, watch / hold, price with change, age and source
  | "signal" // signals1: the Signal card (one reading, its rule's record, six indicator chips)
  | "facts" // kind · exchange · currency, sector, next earnings, share, compare-with
  | "chart"
  | "range" // nextlevel bet 9: the passed range forecast (how far, not which way), under the price
  | "figures" // one key-figures grid: ranges, volume, this year, size, 52-week closes, averages, swing, Key figures card
  | "lead" // the up-or-down answer of the header test
  | "heading" // models5 "Where prices are heading" (stocks, not funds)
  | "growth" // the growth card's top line (stocks, not funds)
  | "related" // related tickers (any equity with peers or a sector fund)
  | "parts"; // the sub-tabs: signals and tests, company, flows, context and news

// nextlevel bet 9 (integrator go 2026-12-14): the page leads with what passed a test, the range, under the price and
// its facts; the up-or-down line (no tested direction) follows "Where prices are heading".
// signals1 (owner 2026-12-14: "We need to give buying signals and indicators that are easy to read"): the Signal card
// sits right under the header on every market page, with its rule's record beside the reading.
// charts1 (owner 2026-12-22, "Please make the charts really good"; brief item 7, chart first): the chart sits right
// under the facts row, so its span buttons and plot are the first thing under the price; the passed range follows it.
export const MARKET_ORDER: readonly MarketBlock[] = ["header", "signal", "facts", "chart", "range", "figures", "heading", "lead", "growth", "related", "parts"];

/**
 * The passed range a market page leads with: a stock's own conformal range (2026-12-12-m5-conformal-stocks-history),
 * or for a fund, coin, currency pair or future the asset range (2026-12-12-m5-conformal-assets-history) where its
 * market is one of those tested. Null: no passed range for this market, and nothing is drawn.
 */
export function rangeSourceFor(kind: MarketKind, { fund, id }: { fund: boolean; id: string }): "stock" | "asset" | null {
  if (kind === "equity" && !fund && !id.startsWith("^")) return "stock";
  return marketFor(id) ? "asset" : null;
}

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

/**
 * tabs20: the market section's height while no market is open yet (the server's page, and the board's first read on
 * /?tab=markets): a screen on a phone, where the Prices list sits under the section; nothing on a computer, where the
 * list is beside it.
 */
export const MARKET_WAIT_HOLD = "min-h-[100dvh] lg:min-h-0";
