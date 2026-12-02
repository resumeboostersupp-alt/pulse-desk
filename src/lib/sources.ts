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
    area: "Outside views shown beside each bet and holding",
    sources: [
      { name: "Cboe volatility indexes (VIX1D, VIX9D, VIX)", gives: "The options market's expected S&P 500 swing over the next one, nine and thirty days", feeds: "S&P 500 level questions: the expected move, and a bell-curve chance for the leading outcome", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "Deribit", gives: "Bitcoin's and Ethereum's option-implied swing and index price", feeds: "Coin price questions: the expected move and a bell-curve chance for the leading outcome", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "OKX and Coinbase", gives: "Futures funding rates and daily coin prices", feeds: "Coin price questions: how traders are positioned, and recent swings beside the implied one", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "Fed funds futures (via Yahoo) and the New York Fed", gives: "What futures price in for the Fed's rate, and the current rate", feeds: "Fed decision questions: the chance of a move that futures imply", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "Cleveland Fed inflation nowcast", gives: "A daily-updated estimate of this month's inflation figures", feeds: "Inflation questions: where the estimate falls among the outcomes", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "Atlanta Fed GDPNow", gives: "A running estimate of this quarter's growth", feeds: "Growth questions", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "Bureau of Labor Statistics", gives: "The latest published inflation, unemployment and payroll figures", feeds: "Economic release questions: the last two published figures", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "PredictIt, Smarkets and Manifold", gives: "Prices on the same question at two other real-money sites and one play-money site", feeds: "Any question they also list, matched strictly by names, numbers and dates", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "ESPN model and sportsbook lines", gives: "ESPN's win chance and the bookmakers' line with the margin taken off", feeds: "Questions on who wins a named game", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "National Weather Service forecast and daily climate report", gives: "The official forecast high and the report contracts settle on", feeds: "Daily temperature questions", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "Open-Meteo models and ensembles (HRRR, AIFS, NBM, GFS, ECMWF, ICON)", gives: "Each model's forecast high and the spread of ensemble runs", feeds: "Daily temperature questions: the share of runs in each range", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "Wikipedia poll tables", gives: "The latest published polls for an election", feeds: "Election questions: the average of the newest polls", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "SEC filings search", gives: "Recent notices of material events naming a company", feeds: "Company questions and stock holdings", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "Hacker News", gives: "Recent technology stories about the question's subject", feeds: "Technology and AI questions", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "Deribit option chain", gives: "The chance the options market itself puts on a coin finishing above or between levels on a date", feeds: "Coin price questions; the one new source admitted to the forward record", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "ClubElo, Tennis Abstract Elo and MoneyPuck", gives: "Rating models' win chances for soccer clubs, tennis players and NHL games", feeds: "Match questions, as context only", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "Bank of Canada, ECB and Bank of England", gives: "Current policy rates and when they last changed", feeds: "Rate-decision questions outside the US", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "US Treasury daily yields and Freddie Mac's weekly mortgage survey", gives: "The latest yields and mortgage rate, with how often past moves of this size happened", feeds: "Yield and mortgage-rate questions", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "TSA checkpoint counts", gives: "Daily passenger numbers", feeds: "Traveller-count questions", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "USGS earthquakes, National Hurricane Center, Launch Library", gives: "Counts so far and what is scheduled or active", feeds: "Earthquake, storm and rocket-launch questions", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "LMArena leaderboard", gives: "Which AI model leads now and by how much", feeds: "Best-AI-model questions", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "Station climate records (ACIS)", gives: "Thirty years of same-date temperatures; also the settled highs behind the weather correction", feeds: "Temperature questions more than a few days ahead", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "Polymarket order book and trade data", gives: "How much money stands behind a price, how concentrated holders are, the day's largest trades", feeds: "Every Polymarket question, as a guide to how much weight the price deserves", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "CFTC Commitments of Traders", gives: "Weekly futures positions by trader type", feeds: "Background on fund holdings with a matching futures market", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "FINRA daily short-sale volume", gives: "The share of recent off-exchange trading that was short sales", feeds: "Background on stock and fund holdings", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "Google News, Bing News and CNBC feeds", gives: "Recent headlines about a question", feeds: "The media box under each question", limit: "Shown beside the exchange's price as an outside view. Not tested against the price here, so it does not change the prediction." },
      { name: "football-data.co.uk", gives: "Betfair Exchange and bookmaker-average odds for European league soccer", feeds: "A second real-money price on 90-minute results. Written about twice a week, so shown with its age and not scored." },
      { name: "Bovada (public odds page data)", gives: "One sportsbook's current winner line for UFC, boxing, cricket, esports and non-European soccer", feeds: "A second price on fights and games ESPN's odds do not cover. Scored in the paper-trade record.", limit: "One request per sport every ten minutes" },
      { name: "Hyperliquid", gives: "Its outcome markets, and prices, funding and open interest for eleven more coins", feeds: "A second real-money price on soccer results and season winners; context on coin questions. Not scored: it tracks Polymarket too closely to be independent." },
      { name: "New York Fed Staff Nowcast and T-Rank", gives: "A second growth nowcast; college basketball ratings and game win chances", feeds: "Context on GDP questions and college basketball games" },
      { name: "AAA, Department of Labor, CDC, Rotten Tomatoes, Netflix, Steam, VoteHub, bitbo.io, OpenRouter, alternative.me", gives: "The figure a question settles on, or the nearest official count: gas prices, jobless claims, case counts, review scores, Top 10 ranks, player counts, poll averages, Bitcoin fund flows, model usage share, the Fear and Greed index", feeds: "Shown on the questions that settle on them, with which range today's figure falls in" },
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
  { name: "US Treasury, BLS and EIA releases", gives: "Yields, auction results, jobs and price data, energy inventories, straight from the agencies", adds: "Release times and actual figures for grading the economic contracts, without waiting for FRED.", status: "key", note: "Treasury is open and BLS answers a few requests a day without a key (now used). EIA is free but needs a registered key." },
  { name: "nflverse", gives: "Play-by-play, snap counts, routes and next-gen stats back to 1999", adds: "A longer and richer history for player projections than ESPN's box scores.", status: "next", note: "Free, community-maintained." },
  { name: "NOAA National Blend of Models and station normals", gives: "The Weather Service's own blended forecast and long-run averages", adds: "One more forecast to blend. Earlier blends did not beat the crowd, so the gain may be small.", status: "next" },
  { name: "GDELT", gives: "A count and tone score for news about any company or topic", adds: "A test of whether news tone is followed by price moves, instead of only showing headlines.", status: "next", note: "Free. Noisy; most published tests find little." },
  { name: "Yahoo options chains, earnings dates and analyst ratings", gives: "Option prices, the next earnings date, analyst targets", adds: "Market-implied swings for the entry levels, and an earnings-date warning on each chart.", status: "hard", note: "Free to view but the feed needs a session token and breaks often from a server." },
  { name: "Wikipedia page views and Google Trends", gives: "How much attention a company or topic is getting", adds: "A test of attention as a signal.", status: "hard", note: "Wikipedia is open. Trends has no official feed." },
];
