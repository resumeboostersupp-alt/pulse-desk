// Every reading the site holds that could bear on up or down, per asset class (owner 2026-12-07: "Take all data we
// have that goes on sentiment and fundamentals and anything else that might matter"). Display only: the Explosive
// tab's method note. Checked 2026-12-07 against the readers in src/lib and the history cached for the backtests;
// "in test" names the register entry that scored it (or why it could not be).

export type InventoryRow = { cls: string; reading: string; kind: string; source: string; history: string; lag: string; tested: string };

export const INVENTORY_CHECKED = "2026-12-07";

export const INVENTORY: readonly InventoryRow[] = [
  // Coins
  { cls: "Coins", reading: "The move and its volume", kind: "the move, volume", source: "Coinbase 24-hour stats (Binance where Coinbase has none); history: Yahoo daily bars", history: "2016 (BTC) to listing date per coin", lag: "live (rolling 24 hours)", tested: "In both direction tests (the event itself and 'volume confirms')" },
  { cls: "Coins", reading: "3-month trend, year's momentum, over-stretched move", kind: "trend, momentum", source: "Yahoo daily chart, read by the breakout collector after each close", history: "2016 on", lag: "after the close", tested: "In both direction tests: no class passed for coins" },
  { cls: "Coins", reading: "Round-3 signals (leading its class, speeding up, trading picking up and 7 more)", kind: "trend, volume", source: "Yahoo daily chart (breakout collector)", history: "2016 on", lag: "after the close", tested: "2026-12-07-explosive-assets-history: 'trading picking up' passed for bigger jumps, not for direction" },
  { cls: "Coins", reading: "Driver strip: flows, network, liquidity, funding, macro, mood", kind: "sentiment, positioning, fundamentals", source: "Crypto tab's driver snapshot (several free feeds)", history: "daily snapshots from 2026-12; the feeds' own histories are not cached here", lag: "daily", tested: "2026-12-07-crypto-drivers-history: only the 1-day range passed; untested as a direction call here" },
  { cls: "Coins", reading: "Crypto Fear & Greed", kind: "sentiment", source: "alternative.me", history: "2018 on at the source; not cached on this machine", lag: "daily", tested: "Not in the direction tests (no cached history)" },
  { cls: "Coins", reading: "Perpetual funding, open interest", kind: "positioning", source: "Deribit funding, Kraken open interest (BTC, ETH)", history: "2023-03 on, two coins only", lag: "hourly", tested: "2026-12-06-explosive-h8-crypto-flush-history: too few to tell" },
  { cls: "Coins", reading: "Implied volatility (DVOL)", kind: "sentiment (options)", source: "Deribit", history: "2021 on (BTC, ETH)", lag: "daily", tested: "Not tested for direction" },
  { cls: "Coins", reading: "Developer activity", kind: "fundamentals", source: "GitHub commits (Crypto tab)", history: "weekly counts; 12-week windows", lag: "daily read", tested: "2026-12-07-crypto-dev-history: 90 days passed in part (one coin carried it); not a 1-10 day reading" },
  { cls: "Coins", reading: "Supply and unlocks, exchange flows by wallet", kind: "fundamentals, flows", source: "not held (paid sources)", history: "–", lag: "–", tested: "Not testable" },
  // Commodities
  { cls: "Commodities", reading: "The move, 3-month trend, year's momentum, place in the year, over-stretched move", kind: "the move, trend", source: "Yahoo daily closes (Futures tab; breakout collector)", history: "2016 on (continuous front contract)", lag: "after the close", tested: "In both direction tests: the logistic PASSED at 10 sessions (weak: see the figures)" },
  { cls: "Commodities", reading: "Market fear (VIX percentile)", kind: "sentiment", source: "Cboe VIX (Sentiment tab)", history: "1990 on", lag: "after the close", tested: "In both direction tests" },
  { cls: "Commodities", reading: "Oil and gold implied volatility (OVX, GVZ)", kind: "sentiment (options)", source: "Cboe daily files", history: "2009 on (cached)", lag: "after the close", tested: "Not tested for direction" },
  { cls: "Commodities", reading: "Large speculators' positioning", kind: "positioning", source: "CFTC Commitments of Traders (Futures tab)", history: "a year read live; not cached as history", lag: "weekly, published Friday for Tuesday", tested: "Not tested (no point-in-time history cached)" },
  { cls: "Commodities", reading: "Curve shape, inventories (EIA gas storage)", kind: "fundamentals", source: "Commodities tab", history: "gas storage weekly cached; curves not", lag: "weekly", tested: "Not tested for direction; supply-growth test 2026-12-07-sources-owid-commodities did not pass" },
  { cls: "Commodities", reading: "Supply-shock headlines", kind: "news", source: "the site's news collector", history: "from 2026-12-08", lag: "daily", tested: "2026-12-07-commodity-shock-headlines-forward: running" },
  // Currencies
  { cls: "Currencies", reading: "The move, 3-month trend, year's momentum, place in the year, over-stretched move", kind: "the move, trend", source: "Yahoo daily closes (currency futures; spot pairs on the Currencies tab)", history: "2016 on", lag: "after the close", tested: "In both direction tests: no class passed for currencies" },
  { cls: "Currencies", reading: "Policy-rate gap (carry)", kind: "fundamentals", source: "central-bank rates on the Currencies tab", history: "current only; not cached as history", lag: "on change", tested: "Not tested here; growth and inflation gaps (2026-12-07-sources-worldbank-fx) did not pass" },
  { cls: "Currencies", reading: "Hedge-fund positioning", kind: "positioning", source: "CFTC Traders in Financial Futures", history: "read live", lag: "weekly", tested: "Not tested" },
  // Stock indexes
  { cls: "Stock indexes", reading: "The move, trend, momentum, place in the year", kind: "the move, trend", source: "Yahoo daily closes", history: "2016 on", lag: "after the close", tested: "In both direction tests: no class passed for indexes" },
  { cls: "Stock indexes", reading: "VIX family, put/call, breadth, Michigan and NY Fed surveys", kind: "sentiment", source: "Sentiment tab", history: "VIX 1990 on; put/call two years; surveys monthly", lag: "daily to monthly", tested: "2026-12-07-sentiment-gauges-history: 1 of 36 cells passed (short-end fear, contrarian, 60 days)" },
  // Rates
  { cls: "Interest rates", reading: "The move, trend, momentum, place in the year", kind: "the move, trend", source: "Yahoo daily closes", history: "2016 on", lag: "after the close", tested: "In both direction tests: no class passed for rates" },
  { cls: "Interest rates", reading: "Bond implied volatility (VXTLT)", kind: "sentiment (options)", source: "Cboe daily file", history: "2004 on (cached)", lag: "after the close", tested: "Not tested for direction" },
  // Stocks on the Explosive board
  { cls: "Stocks (board)", reading: "Trend, volume, gaps, squeeze setup, exploder score", kind: "trend, volume", source: "Yahoo daily bars, FINRA short volume", history: "2021 on (today's listings)", lag: "after the close", tested: "Size passed (big moves either way); direction filters D1-D6 did not (2026-12-07-explosive-downside-history)" },
  { cls: "Stocks (board)", reading: "Earnings, revenue growth, margins", kind: "fundamentals", source: "SEC filings (company fundamentals)", history: "filed quarters; history test runs on the server", lag: "filing date", tested: "2026-12-07-sec-fundamentals-history: running; PEAD did not pass" },
  { cls: "Stocks (board)", reading: "Short interest, days to cover", kind: "positioning", source: "FINRA", history: "twice-monthly settlement dates", lag: "about 8 business days", tested: "2026-12-06-explosive-h1-days-to-cover: did not pass" },
  { cls: "Stocks (board)", reading: "Options lean (calls vs puts)", kind: "sentiment (options)", source: "OCC volumes", history: "two years", lag: "next morning", tested: "2026-12-05-options-lean-history: passed in part" },
  { cls: "Stocks (board)", reading: "Headline tone, politicians' trades, drivers card", kind: "news, filings", source: "news collector, House disclosures, drivers card", history: "varies", lag: "varies", tested: "All did not pass (headline tone, congress, drivers weighted)" },
  { cls: "Stocks (board)", reading: "Analyst ratings, insider trades", kind: "fundamentals", source: "not held as history (paid or SEC-from-server only)", history: "–", lag: "–", tested: "Not testable" },
];
