// Lineage on screen (pipeline4 item 4, owner 2026-12-20): where a figure comes from, in one hover or tap note, from one
// helper. Each figure names the source in a visitor's words, how it is worked out, and the stored dataset it is read
// from (an id in data-status/registry.ts, whose row on Data status shows that store's freshness). The registry is not
// imported here: it is 74 KB of SQL and this note ships with every page (<ReadAt from="…"> adds it to its title);
// lineage.test.ts holds each figure to its registry row instead. Pure.

export type FigureLineage = { label: string; dataset: string; source: string; how: string };

export const FIGURES = {
  "live-price": { label: "Price", dataset: "live-quotes", source: "Yahoo Finance; coins from Coinbase", how: "the newest price the half-hourly collector stored" },
  "day-change": { label: "Day change", dataset: "live-quotes", source: "Yahoo Finance", how: "the price against the previous session's official close" },
  "stock-close": { label: "Close", dataset: "screen-days", source: "Yahoo Finance", how: "the session's official close from the nightly scan" },
  "return-5d-20d": { label: "5- and 20-day return", dataset: "screen-days", source: "Yahoo Finance", how: "the last close against the close 5 and 20 sessions before" },
  "52w-place": { label: "Place in the 52-week range", dataset: "closes-daily", source: "Yahoo Finance", how: "where the last close sits between the year's lowest and highest close" },
  "split-adjusted": { label: "Split-adjusted history", dataset: "price-adjustments", source: "Yahoo Finance's split events", how: "closes before each recorded split divided by its ratio" },
  "market-value": { label: "Market value", dataset: "universe-names", source: "Yahoo Finance closes and SEC filings", how: "the newest close times the filed share count" },
  "short-share": { label: "Short share", dataset: "short-interest", source: "FINRA", how: "shares sold short over the share count, as of FINRA's settlement day" },
  "days-to-cover": { label: "Days to cover", dataset: "short-interest", source: "FINRA", how: "shares sold short over the average daily volume FINRA reports" },
  "insider-buys": { label: "Insider buys", dataset: "insider-trades", source: "SEC Form 4", how: "open-market purchases on Form 4, summed per filer" },
  "congress-trade": { label: "Politician's trade", dataset: "congress", source: "the House Clerk's disclosures", how: "the disclosed range and date, as the filing states it" },
  "earnings-date": { label: "Next earnings date", dataset: "earnings-calendar", source: "Alpha Vantage and Yahoo Finance", how: "the company's announced date, else the dated estimate" },
  "dividend-yield": { label: "Dividend yield", dataset: "dividends", source: "Yahoo Finance's dividend events", how: "the past year's regular payments over the price; specials shown apart" },
  "value-score": { label: "Undervalued score", dataset: "value-rows", source: "SEC filings and Yahoo Finance closes", how: "the registered valuation and quality ranks, over the stored SEC copies" },
  "bet-price": { label: "Bet price", dataset: "bets-lists", source: "Kalshi and Polymarket", how: "the exchange's last price, read as a chance" },
  "cross-venue-gap": { label: "Gap between exchanges", dataset: "cross-venue", source: "Kalshi and Polymarket", how: "the two exchanges' prices for one question, after fees" },
  "bet-record": { label: "Bet record", dataset: "bet-marks", source: "Kalshi and Polymarket", how: "each stored call against its settled outcome" },
  "headline": { label: "Headline", dataset: "news", source: "the publisher's feed", how: "the publisher's own feed, stored as read" },
  "poll-average": { label: "Poll average", dataset: "poll-store", source: "VoteHub", how: "the day's average of the stored polls" },
  "gasoline-price": { label: "Gasoline price", dataset: "macro-eia-fred", source: "EIA through FRED", how: "EIA's weekly retail price through FRED" },
  "crude-stocks": { label: "Crude stocks", dataset: "petroleum-kept", source: "EIA (the Macro tab's kept copy of EIA's API)", how: "EIA's weekly commercial crude inventory (excluding the SPR), newest week and the one before" },
  "station-high": { label: "Station high", dataset: "climate-reports", source: "the National Weather Service", how: "the National Weather Service's daily climate report for the station" },
  "dfs-salary": { label: "Fantasy salary", dataset: "dfs", source: "the published slate file", how: "the slate file as published" },
  "sec-filing": { label: "Filing", dataset: "sec-filings", source: "SEC EDGAR", how: "the SEC EDGAR filing list, dated as filed" },
} as const satisfies Record<string, FigureLineage>;

export type FigureId = keyof typeof FIGURES;

/** "Day change: the price against the previous session's official close. From Yahoo Finance, read 3 min ago. How fresh each store is: Sources › Data status." */
export function lineageNote(id: FigureId, o: { readAt?: string | null } = {}): string {
  const f: FigureLineage = FIGURES[id];
  return `${f.label}: ${f.how}. From ${f.source}${o.readAt ? `, read ${o.readAt}` : ""}. How fresh each store is: Sources › Data status.`;
}
