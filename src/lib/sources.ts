// Every outside source the site reads, and the free ones it does not read yet.
// Keep this in step with the code: a source added or dropped gets a line here
// and an entry in the changelog.

export type SourceUse = { name: string; gives: string; feeds: string; limit?: string };
export type SourceGap = {
  name: string;
  gives: string;
  /** What it would let the site test or check that it cannot today. */
  adds: string;
  /** next: free, no key, worth doing. key: free but needs an account the owner must create. hard: free but unreliable or blocked for a server. */
  status: "next" | "key" | "hard";
  note?: string;
};

export const SOURCES_USED: Array<{ area: string; sources: SourceUse[] }> = [
  {
    area: "Prices",
    sources: [
      { name: "Yahoo Finance chart and streaming feeds", gives: "Daily, monthly and 5-minute bars; live prices for stocks, funds, futures and currencies", feeds: "Every chart, the entry and exit levels, the stock scan, volume spikes, the winners list, Bitcoin's 15-minute estimate", limit: "Unofficial and unsupported. History holds only companies still listed." },
      { name: "Coinbase", gives: "Live coin trades", feeds: "The live Bitcoin price", limit: "One exchange's price." },
      { name: "Nasdaq stock screener", gives: "The list of US-listed companies with size and sector", feeds: "The 2,400-stock universe", limit: "Today's companies only, which is the source of the missing-companies problem." },
      { name: "Kenneth French data library", gives: "Monthly returns for every US-listed stock since 1926, failures included, sorted into tenths on fifteen measures: past gains over three spans, size, steadiness, market sensitivity, four kinds of cheapness, profitability, balance-sheet growth, accruals and share issuance", feeds: "The outside check on the winners rule and on fourteen other stock rules", limit: "Published with a lag of a few months. Groups of stocks, not single names." },
    ],
  },
  {
    area: "Research data",
    sources: [
      { name: "Open Source Asset Pricing (Chen and Zimmermann)", gives: "Monthly returns for stocks sorted into tenths on 179 published signals, built from the complete record including failed companies", feeds: "The closing test on eight non-price stock signals", limit: "Groups of stocks, not single names. Released once a year, about ten months behind." },
    ],
  },
  {
    area: "Economy",
    sources: [
      { name: "FRED, Federal Reserve Bank of St. Louis", gives: "Rates, inflation, jobs, credit spreads and other series", feeds: "The Macro tab and its thirteen tested states", limit: "The download is flaky from the host, so a saved snapshot is used when it fails." },
      { name: "SEC EDGAR company facts", gives: "Quarterly revenue from company filings", feeds: "The revenue-growth list", limit: "Only revenue is read today." },
    ],
  },
  {
    area: "Event markets",
    sources: [
      { name: "Kalshi", gives: "Prices on every open market, and how weather, economy, politics and sports contracts settled", feeds: "The All bets list, the crowd's odds on every event tab, and the scoring of the crowd against this site's models", limit: "The full list refreshes every few hours." },
      { name: "Polymarket", gives: "Prices on its most traded open events, every subject", feeds: "The All bets list and the Politics tab", limit: "The most traded events only, refreshed every few hours. Shown, not yet graded." },
      { name: "PredictIt", gives: "Prices on US politics", feeds: "The Politics tab" },
    ],
  },
  {
    area: "Weather",
    sources: [
      { name: "Open-Meteo", gives: "Forecasts from the GFS, ECMWF and ICON models, past forecasts, and ensembles", feeds: "This site's temperature odds" },
      { name: "National Weather Service", gives: "The official forecast and conditions", feeds: "The weather card and context" },
      { name: "Iowa Environmental Mesonet", gives: "Official daily station reports, the numbers contracts settle on", feeds: "Station bias correction and grading" },
    ],
  },
  {
    area: "Sports",
    sources: [
      { name: "ESPN", gives: "Box scores, plays, rosters, injuries and betting lines", feeds: "NFL projections, usage, and the game favorites", limit: "Unofficial feed." },
    ],
  },
  {
    area: "News",
    sources: [{ name: "BBC and other public news feeds", gives: "Headlines", feeds: "The News tab and company headlines", limit: "Shown as reading, never scored as a signal." }],
  },
];

export const SOURCES_MISSING: SourceGap[] = [
  { name: "SEC EDGAR, the rest of company facts", gives: "Earnings, margins, debt, cash flow and share counts from filings", adds: "Tests of value, profitability and quality: whether cheap or profitable companies went on to beat the rest. Would also put valuation on each chart.", status: "next", note: "Free and official. History here also covers only companies that still file, so results need the same outside check." },
  { name: "SEC EDGAR insider filings (Form 4)", gives: "Purchases and sales by company officers and directors", adds: "A test of whether insider buying is followed by gains.", status: "next", note: "Free and official. Needs careful parsing; a few days of work." },
  { name: "FINRA short interest and daily short volume", gives: "How heavily each stock is sold short", adds: "A test of whether heavily shorted stocks lag or squeeze.", status: "next", note: "Free files, published twice a month and daily." },
  { name: "CFTC Commitments of Traders", gives: "Weekly positions of funds and producers in futures", adds: "A test of positioning extremes in oil, gold, bonds and currencies, the markets where this site has no rule at all.", status: "next", note: "Free and official." },
  { name: "US Treasury, BLS and EIA releases", gives: "Yields, auction results, jobs and price data, energy inventories, straight from the agencies", adds: "Release times and actual figures for grading the economic contracts, without waiting for FRED.", status: "key", note: "Treasury is open. BLS and EIA are free but need a registered key." },
  { name: "nflverse", gives: "Play-by-play, snap counts, routes and next-gen stats back to 1999", adds: "A longer and richer history for player projections than ESPN's box scores.", status: "next", note: "Free, community-maintained." },
  { name: "NOAA National Blend of Models and station normals", gives: "The Weather Service's own blended forecast and long-run averages", adds: "One more forecast to blend. Earlier blends did not beat the crowd, so the gain may be small.", status: "next" },
  { name: "Binance and Deribit public data", gives: "Funding rates, open interest and option-implied swings for coins", adds: "A market-implied spread for Bitcoin to compare with this site's own range.", status: "hard", note: "Free, but some hosts are blocked by region." },
  { name: "GDELT", gives: "A count and tone score for news about any company or topic", adds: "A test of whether news tone is followed by price moves, instead of only showing headlines.", status: "next", note: "Free. Noisy; most published tests find little." },
  { name: "Yahoo options chains, earnings dates and analyst ratings", gives: "Option prices, the next earnings date, analyst targets", adds: "Market-implied swings for the entry levels, and an earnings-date warning on each chart.", status: "hard", note: "Free to view but the feed needs a session token and breaks often from a server." },
  { name: "Wikipedia page views and Google Trends", gives: "How much attention a company or topic is getting", adds: "A test of attention as a signal.", status: "hard", note: "Wikipedia is open. Trends has no official feed." },
];
