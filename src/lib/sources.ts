// What each kind of outside source feeds, and the free ones the site does not read yet.
// The list of every source the site actually reads, one row per host, is CONNECTIONS in connections.ts: the Sources
// tab counts from that list, not from this one. A source added or dropped gets a line here and an entry in the
// changelog, and sources.test.ts fails if SOURCES_MISSING names a source CONNECTIONS already reads.
// SOURCES_MISSING also keeps sources that are built but read nothing yet: switched off until the owner sets a free key
// (status "key"), or blocked from this site's machines (status "hard", e.g. Bybit). Those have a CONNECTIONS row too,
// so each is named in PARTLY_READ in sources.test.ts with the reason it still counts as not used, as is any entry that
// names an unread part of a host the site does read (Kalshi's archive, the Atlanta Fed's probability tracker).
// Dec 2026: fundamentals and insider filings (SEC), Treasury auctions, EIA stocks, station normals, the implied move
// (Alpaca chains, Nasdaq earnings dates and analyst targets) and Wikipedia page views are now read, so they left this list.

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
    area: "Weather, hazards, rates and activity context (added Dec 2026, untested, in no score)",
    sources: [
      { name: "National Weather Service climate reports (CLI, CF6), api.weather.gov", gives: "Each settlement station's daily climate report and the month so far", feeds: "Weather tab context (untested, in no score)", limit: "Open data, free for any use. Keeps about 7 days." },
      { name: "Aviation Weather Center METARs, aviationweather.gov", gives: "Hourly airport readings at the settlement stations", feeds: "Weather tab: running high and low today (context)", limit: "US government. Hourly readings can miss the peak." },
      { name: "NOAA NCEI daily summaries (GHCN-Daily), www.ncei.noaa.gov", gives: "Official daily high, low, rain and snow per station", feeds: "Weather tab context", limit: "NOAA open data. A few days behind." },
      { name: "NOAA Storm Prediction Center storm reports, www.spc.noaa.gov", gives: "Tornado, wind and hail reports, today and yesterday", feeds: "Weather tab hazards (context)", limit: "NOAA. Preliminary, may contain duplicates." },
      { name: "NOAA Space Weather Prediction Center, services.swpc.noaa.gov", gives: "Planetary Kp index and X-ray flares", feeds: "Weather tab hazards (context)", limit: "NOAA." },
      { name: "USGS earthquake catalogue event list, earthquake.usgs.gov", gives: "Quakes of magnitude 4.5 and up in the last 7 days", feeds: "Weather tab hazards (context)", limit: "US government. Magnitudes get revised." },
      { name: "FEMA OpenFEMA disaster declarations, www.fema.gov", gives: "Declarations in the last 60 days", feeds: "Weather tab hazards (context)", limit: "Free with FEMA's citation; not endorsed by FEMA. 200 requests per 5 minutes." },
      { name: "New York Fed Markets API (SOFR, BGCR, TGCR, reverse repo, SOMA), markets.newyorkfed.org", gives: "Overnight repo rates, reverse repo take-up, Fed holdings", feeds: "Macro tab context", limit: "Copying allowed with attribution; terms notice, no-endorsement note and DTCC note shown." },
      { name: "New York Fed Markets API, a year of history (all reference rates with the target range, repo and reverse repo results, SOMA weeks), markets.newyorkfed.org", gives: "SOFR against the fed funds range, reverse repo take-up and counterparties, Treasuries and MBS held week by week", feeds: "Economy tab: Fed and money markets (context)", limit: "Copying allowed with attribution; the New York Fed does not endorse the site. Read every 6 hours by the collector." },
      { name: "Federal Reserve Board Data Download Program (H.4.1 tables 1 and 5, H.8), www.federalreserve.gov", gives: "Fed total assets, bank reserves, the Treasury's account and the reverse repo each Wednesday; commercial banks' deposits, loans and securities each week", feeds: "Economy tab: Fed and money markets (context)", limit: "US government data. Weekly; recent H.8 weeks are revised." },
      { name: "Treasury Fiscal Data (TGA, Debt to the Penny, MTS), api.fiscaldata.treasury.gov", gives: "Treasury cash balance, total debt, monthly deficit", feeds: "Macro tab context", limit: "Free without restriction." },
      { name: "TreasuryDirect securities API, www.treasurydirect.gov", gives: "Auction results for the last 14 days and upcoming auctions", feeds: "Macro tab context", limit: "US government. Terms page not read." },
      { name: "Indeed Hiring Lab job postings index, raw.githubusercontent.com", gives: "US job postings index, all and new postings", feeds: "Macro tab context", limit: "CC BY 4.0; cite Indeed Hiring Lab. One site's postings." },
      { name: "Dallas Fed Weekly Economic Index, www.dallasfed.org", gives: "Weekly activity index scaled to yearly GDP growth", feeds: "Macro tab context", limit: "Site terms not read; authors credited as asked." },
      { name: "Deribit volatility and funding", gives: "DVOL history, realised volatility, perpetual funding for BTC and ETH", feeds: "Crypto tab derivatives panel", limit: "Context only; not used in any score." },
      { name: "Hyperliquid predicted funding", gives: "Next funding on Hyperliquid, Binance and Bybit in one request", feeds: "Crypto tab derivatives panel", limit: "Binance and Bybit figures are as Hyperliquid reports them." },
      { name: "OKX trading statistics", gives: "Long/short account ratio, taker volume, open interest", feeds: "Crypto tab derivatives panel", limit: "OKX's day starts at midnight Hong Kong time." },
      { name: "Kraken Futures", gives: "Perpetual tickers and Bitcoin funding history", feeds: "Crypto tab derivatives panel" },
      { name: "Bitfinex stats", gives: "Margin longs and shorts in BTC and ETH", feeds: "Crypto tab derivatives panel", limit: "One exchange's margin book." },
      { name: "TFTC Bitcoin ETF tracker", gives: "Daily US spot Bitcoin fund flows since 2024-01-11", feeds: "Crypto tab Bitcoin panel", limit: "CC BY 4.0; attribution shown." },
      { name: "mempool.space", gives: "Fees, difficulty adjustment, hashrate", feeds: "Crypto tab Bitcoin panel; coin pages (block height for the halving countdown)" },
      { name: "Coinbase Exchange order book and trades, api.exchange.coinbase.com", gives: "Level-2 book (imbalance within 1% and 2%, depth, spread), the latest 1,000 trades with the taker's side, 24-hour stats, hourly and 5-minute candles", feeds: "Coin pages (order flow) and the hourly order-flow record 2026-12-07-crypto-orderflow-forward", limit: "One venue; read at most once a minute per coin while a page is open, and once an hour for five coins by the collector." },
      { name: "OKX spot taker volume, open interest and funding history, www.okx.com", gives: "Hourly and daily taker buy and sell volume (spot), daily futures open interest, 8-hourly perpetual funding", feeds: "Coin pages and coin price charts (volume delta, open interest, funding panes); the hourly order-flow record", limit: "One venue; OKX's day starts at midnight Hong Kong time." },
      { name: "CoinGecko coin markets (supply)", gives: "Circulating, total and maximum supply and all-venue 24-hour volume for the 250 largest coins", feeds: "Coin pages, supply card", limit: "Free Demo key (COINGECKO_DEMO_API_KEY); read every 6 hours; Data provided by CoinGecko." },
      { name: "Polymarket price history and open interest", gives: "A week of hourly prices and open interest for the busiest markets", feeds: "Polymarket tab", limit: "Not yet graded against outcomes." },
      { name: "Hugging Face trending", gives: "Trending models with likes and downloads", feeds: "News tab, AI panel" },
      { name: "Epoch AI notable models", gives: "Newest notable AI models, dates, compute where known", feeds: "News tab, AI panel", limit: "CC BY 4.0; read weekly." },
      { name: "openFDA", gives: "Original drug approvals (45 days) and newest drug recalls", feeds: "News tab, health panel", limit: "FDA: results unvalidated; not for medical decisions." },
      { name: "Alpaca option chains (implied move)", gives: "The at-the-money straddle for the next monthly expiry", feeds: "The implied-move card on each stock page", limit: "Shown untested, in no score." },
      { name: "Wikipedia page views and GDELT (attention)", gives: "Daily page views and news-volume counts for a company", feeds: "The attention card on each stock page", limit: "GDELT refuses this machine's requests; shown untested, in no score." },
      { name: "nflverse schedules, team statistics, injuries and depth charts", gives: "Games, lines, rest, starting quarterbacks, EPA per play, the injury report and the newest depth chart", feeds: "NFL tab matchup cards, team pages and props context", limit: "CC BY 4.0. The game model built from them did not beat the betting market (2026-12-05-nfl-game-model-history); shown as 'being tested'." },
      { name: "Open-Meteo stadium forecasts", gives: "Temperature, wind and chance of rain or snow at kickoff for outdoor NFL games", feeds: "NFL tab matchup cards and the NFL props weather chips", limit: "Context only; the game model does not use weather." },
      { name: "nflverse player usage", gives: "Snap shares, targets, carries, air yards and Next Gen Stats by player, and what each defense gave up to each position", feeds: "NFL tab usage tables; NFL props usage trends, matchup ranks and the forward record 2026-12-07-props-usage-matchup-forward", limit: "CC BY 4.0; FTN data credited. Shown untested, in no score except that forward record." },
      { name: "CBS Sports fantasy football news (RotoWire player updates), www.cbssports.com", gives: "Player news headlines for all 32 teams from the news sitemap (about 200 a day), and for role claims the item page's first paragraph to see who said it (head coach, coordinator, GM or a reporter)", feeds: "NFL tab 'This week's role news' and the NFL props role-news chips (context; tests 2026-12-07-nfl-role-news-history and -forward)", limit: "Robots allows the news sitemaps and /fantasy/football/news/ pages (not /data/ or /component/). Sitemap at most every 30 minutes, at most 4 item pages a run; the site keeps the headline and link only, with its own short paraphrase. A refusal stops it for good. Untested: no number or lean uses it." },
      { name: "Google News search, news.google.com (role news)", gives: "Headlines from fixed searches per team (offensive coordinator and role, expected snap counts, depth chart starters)", feeds: "NFL role news list and chips (context)", limit: "The site's one Google News reader (bet-media's); each search at most once a day, at most 2 a run; paused for good on a refusal. Headline and link only." },
      { name: "Nasdaq Trader symbol directory", gives: "Every US-listed stock, fund, preferred, note, warrant, unit and right", feeds: "The searchable directory on the Stocks tab and the search box", limit: "Built from the daily files; refreshed by script." },
      { name: "CDC wastewater (NWSS j9g8-acpt)", gives: "Weekly SARS-CoV-2 wastewater samples, share detected, median level", feeds: "News tab, health panel", limit: "Newest week fills in as labs report." },
      { name: "National Weather Service alerts and forecast discussions, api.weather.gov", gives: "Watches, warnings and advisories in force at each Weather-page station, and each forecast office's key messages", feeds: "Weather tab outlooks card (context)", limit: "Open data, free for any use. Alerts kept 10 minutes, discussions an hour." },
      { name: "NOAA Climate Prediction Center 6-10 and 8-14 day outlooks, www.cpc.ncep.noaa.gov", gives: "The chance each station's period is warmer, colder, wetter or drier than normal", feeds: "Weather tab outlooks card (context)", limit: "NOAA open data. Read from the outlook map files once every six hours." },
      { name: "National Hurricane Center tropical weather outlooks, www.nhc.noaa.gov", gives: "The chance a tropical storm forms within 48 hours and 7 days, Atlantic and eastern Pacific", feeds: "Weather tab outlooks card (context)", limit: "NOAA. Issued only when needed outside the season." },
      { name: "NOAA Tides & Currents, api.tidesandcurrents.noaa.gov", gives: "Latest water level against the predicted tide, and the next high and low, at five gauges near the Weather-page cities", feeds: "Weather tab outlooks card (context)", limit: "US government. Readings are preliminary." },
      { name: "Chicago Fed NFCI and CARTS, api.data.chicagofed.org", gives: "Weekly financial conditions index, and the bank's estimate of monthly retail sales", feeds: "Economy tab extras card (context)", limit: "Site terms not read; the bank is named as the source." },
      { name: "New York Fed central bank swap lines, markets.newyorkfed.org", gives: "Dollar swap operations with other central banks", feeds: "Economy tab extras card (context)", limit: "Copying allowed with attribution; terms notice shown." },
      { name: "EIA weekly gas storage and refinery use, api.eia.gov", gives: "Working gas in storage (Lower 48) and the share of refinery capacity in use", feeds: "Economy tab extras card (context)", limit: "Needs EIA_API_KEY; switched off without it. Not yet tried live." },
    ],
  },
  {
    area: "Free-data sweep, one card per tab (added 6 Dec 2026, untested, in no score)",
    sources: [
      { name: "Bureau of Labor Statistics extras (public API v1), api.bls.gov", gives: "Job openings and quits (JOLTS), average hourly earnings, producer prices, import prices, productivity, the employment cost index", feeds: "Economy tab sweep card (context)", limit: "Public domain. One query every 12 hours out of v1's 25 a day per address." },
      { name: "Daily Treasury Statement tax deposits, api.fiscaldata.treasury.gov", gives: "Withheld income and payroll taxes and corporate taxes, day, month and fiscal year to date, against a year earlier", feeds: "Economy tab sweep card (context)", limit: "Free without restriction. Read every 6 hours." },
      { name: "New York Fed primary dealer statistics, markets.newyorkfed.org", gives: "Dealers' weekly net positions in Treasuries, agency MBS and corporate bonds", feeds: "Economy tab sweep card (context)", limit: "Copying allowed with attribution. Series keys checked live; the series request itself has not yet answered from the build machine." },
      { name: "EIA-930 grid monitor, Lower 48 daily demand, api.eia.gov", gives: "Electricity demand per day against the week before and a year earlier", feeds: "Economy tab sweep card (context)", limit: "Needs EIA_API_KEY; switched off without it. Not yet tried live." },
      { name: "Federal Reserve Board H.10 weekly release, www.federalreserve.gov", gives: "Noon buying rates for 23 currencies and the Broad, AFE and EME dollar indexes", feeds: "Currencies tab sweep card (context)", limit: "Public. Weekly, a week behind; read from the release page." },
      { name: "Treasury reporting rates of exchange, api.fiscaldata.treasury.gov", gives: "The quarterly rates US agencies must use, for nine currencies", feeds: "Currencies tab sweep card (context)", limit: "Free without restriction. Quarterly." },
      { name: "NOAA CPC weekly Niño sea-surface temperatures, www.cpc.ncep.noaa.gov", gives: "Weekly temperature anomaly in Niño 1+2, 3, 3.4 and 4", feeds: "Weather tab sweep card (context)", limit: "NOAA open data. One week is not the official ENSO state." },
      { name: "US Drought Monitor statistics, usdmdataservices.unl.edu", gives: "Share of the lower 48 in each drought category, weekly", feeds: "Weather tab sweep card (context)", limit: "Use allowed with the NDMC, USDA, NOAA and NASA credit, shown." },
      { name: "CFTC Disaggregated Commitments of Traders, publicreporting.cftc.gov", gives: "Managed-money and producer positions in crude, natural gas, gold, silver, copper, corn, soybeans and wheat", feeds: "Futures tab sweep card (context)", limit: "Public. Weekly, as of Tuesday." },
      { name: "CoinPaprika global figures, api.coinpaprika.com", gives: "Total crypto market value, volume, Bitcoin's share and the all-time high", feeds: "Crypto tab sweep card (context)", limit: "Keyless use is for personal use only, 20,000 calls a month; 'Powered by CoinPaprika' shown." },
      { name: "Kraken Futures open-interest history, futures.kraken.com", gives: "A month of daily open interest in the BTC and ETH perpetuals", feeds: "Crypto tab sweep card (context)", limit: "One venue." },
      { name: "OKX options put/call ratios, www.okx.com", gives: "Daily put/call ratio of open interest and volume for BTC and ETH options", feeds: "Options tab sweep card (context)", limit: "One venue; OKX's day starts at midnight Hong Kong time." },
      { name: "Polymarket politics trade tape (data API v2), data-api.polymarket.com", gives: "The last day's trades of $1,000 or more in the five busiest politics events", feeds: "Politics tab sweep card (context)", limit: "Traders are not named or kept. Not graded against outcomes." },
      { name: "nflverse ESPN Total QBR, github.com", gives: "Each quarterback's QBR per game and over the season", feeds: "NFL tab sweep card (context)", limit: "CC BY 4.0 via nflverse; QBR is ESPN's measure, credited. About 2.5 MB, read twice a day." },
      { name: "Nasdaq Reg SHO threshold list, www.nasdaqtrader.com", gives: "Nasdaq-listed stocks with persistent failures to deliver, and which joined or left since the day before", feeds: "Under $10 tab sweep card (context)", limit: "Regulatory list Nasdaq must publish. Nasdaq-listed stocks only." },
      { name: "NYSE Reg SHO threshold lists (NYSE, NYSE American, NYSE Arca), www.nyse.com", gives: "NYSE-listed stocks and funds with persistent failures to deliver, each session", feeds: "Squeeze panels on the Explosive and Under $10 tabs and the stock page (squeeze-v2 context, untested, in no score)", limit: "Regulatory lists the exchange must publish; three small files a session, read once after the close." },
    ],
  },
  {
    area: "Commodities tab (added 6 Dec 2026, untested, in no score)",
    sources: [
      { name: "Yahoo Finance futures by contract month, query1.finance.yahoo.com", gives: "Two years of front-month closes for 24 commodities, the next listed contract months (the curve) and ten years of daily closes for month-by-month seasonality", feeds: "Commodities tab cards and spreads (context)", limit: "Unofficial; the same host and client the price board reads. Read at most every 30 minutes (prices), 2 hours (curves) and a day (seasonality)." },
      { name: "EIA weekly petroleum history pages, www.eia.gov", gives: "Commercial crude, Cushing, gasoline and distillate stocks and refinery utilisation, against the same week in the five years before", feeds: "Commodities tab energy cards (context)", limit: "Public domain; no key. Five pages read one at a time, every 6 hours." },
      { name: "EIA Weekly Natural Gas Storage Report, ir.eia.gov", gives: "Working gas in storage by region with EIA's 5-year average and year-ago figure", feeds: "Commodities tab natural gas card (context)", limit: "Public domain; no key. Weekly, Thursdays." },
      { name: "USDA WASDE text edition via ESMIS, usda.library.cornell.edu", gives: "US balance sheets for corn, soybeans, wheat, cotton and sugar (ending stocks, stocks-to-use, production, exports) and US beef and pork supply", feeds: "Commodities tab grain, soft and livestock cards (context)", limit: "Public domain. Monthly; read every 12 hours." },
      { name: "US Treasury daily real yield curve, home.treasury.gov", gives: "5-, 10- and 30-year real (TIPS) yields", feeds: "Commodities tab gold card (context)", limit: "Public. Daily; read every 6 hours." },
      { name: "USDA AMS Livestock Mandatory Reporting data mart, mpr.datamart.ams.usda.gov", gives: "Cash prices: 5-area slaughter steers (daily and weekly), a two-day lean hog price, the boxed beef and pork cutouts, and weekly cheese, butter, whey and nonfat dry milk prices", feeds: "Commodities tab live cattle, lean hog and Class III milk cards, with the cash-minus-futures basis for cattle and hogs (context)", limit: "US government data, no key. Six reports read one at a time every 12 hours on weekdays. The MyMarketNews API itself (marsapi.ams.usda.gov, which also carries grain bids) needs a personal key, which this site does not have." },
      { name: "CFTC Disaggregated Commitments of Traders (24 commodity markets), publicreporting.cftc.gov", gives: "Managed-money, producer and swap-dealer positions with three years of weeks for each market's place in its range", feeds: "Commodities tab cards (context)", limit: "Public. Weekly, as of Tuesday; one request every 12 hours." },
    ],
  },
  {
    area: "Strategic materials tab (added 7 Dec 2026, hand-checked list, untested, in no score)",
    sources: [
      { name: "USAspending.gov award records by recipient, api.usaspending.gov", gives: "Each listed company's federal loans, grants, contracts and stockpile purchases (amount, date signed, paid out so far); once a day, any award with activity since the list was checked", feeds: "Strategic materials tab: government money and the \"new award found\" flag", limit: "Public domain, no key. Three searches a day; the hand-checked list is only changed by a person." },
      { name: "USGS Mineral Commodity Summaries 2026 and the final 2025 List of Critical Minerals, pubs.usgs.gov and www.usgs.gov", gives: "Net import reliance in 2025, the leading producer, export controls by country, and which minerals are critical", feeds: "Strategic materials tab: importance of each material", limit: "US government, public domain. Read by hand on 2026-12-07; USGS publishes no uranium figures." },
      { name: "DOE Critical Materials List, www.energy.gov", gives: "DOE's critical materials (it takes the USGS 2025 list as its critical minerals)", feeds: "Strategic materials tab (context)", limit: "Read by hand on 2026-12-07." },
      { name: "Agency and company releases (DOE, NIST CHIPS, EXIM, and the companies' own news pages)", gives: "Equity stakes, warrants, price floors, offtakes and loan terms that USAspending does not record", feeds: "Strategic materials tab: each row's timeline, with links", limit: "Read by hand on 2026-12-07. Sites that refused this machine (defense.gov and several company sites) are not used." },
      { name: "Yahoo Finance spark closes for the listed tickers, query1.finance.yahoo.com", gives: "Five years of daily closes, for each row's close on the day of the first government action", feeds: "Strategic materials tab: move since the first action", limit: "The Explosive board's reader and refusal records; one request a day. Live prices come from the shared stream." },
    ],
  },
  {
    area: "Crypto drivers (added 7 Dec 2026; the history test's figures are its own, the readings are context)",
    sources: [
      { name: "GitHub REST API, api.github.com", gives: "Each coin's repositories (src/lib/crypto-repos.ts): commits and the people behind them in 12 weeks (counted from the commit list), weekly commits (52 weeks), stars, forks, watchers, pull requests and issues opened and closed in 30 days, releases", feeds: "Crypto tab: developers and community table; coin pages: developer card and What's pushing this coin; test 2026-12-07-crypto-dev-history", limit: "Unauthenticated: 60 requests an hour and 10 searches a minute per address; the collector uses at most 40 an hour: commits daily, the rest every 2 days; a daily-or-better full read can be run with scripts/crypto-dev-seed.mjs" },
      { name: "npm download counts, api.npmjs.org", gives: "Downloads of the developer kits each coin's project publishes, last 28 days against the 28 before", feeds: "Crypto tab and coin pages: developers and community (context)", limit: "Free, no key; each package read weekly, four a run. A download count is a rough adoption sign: build servers and mirrors count too." },
      { name: "ultrasound.money, ultrasound.money/api", gives: "Ether's supply over 30 days (burn against issuance)", feeds: "Ether's coin page (context)", limit: "Unofficial public API; one coin." },
      { name: "DefiLlama chain TVL and fees, api.llama.fi", gives: "Money locked and fees per chain or protocol, daily, for each mapped coin", feeds: "Coin pages and the crypto drivers test", limit: "Free, open API; DefiLlama credited. A token counts its network's use only if it captures it (table on the page)." },
    ],
  },
  {
    area: "Free-data sweep 2 (added 6 Dec 2026, untested, in no score)",
    sources: [
      { name: "University of Michigan Surveys of Consumers, www.sca.isr.umich.edu", gives: "Monthly consumer sentiment and the inflation households expect over one and five to ten years", feeds: "Economy tab and Today (context)", limit: "No terms page found; the survey is credited by name. Read twice a day." },
      { name: "Treasury Fiscal Data interest expense and average interest rates, api.fiscaldata.treasury.gov", gives: "Monthly interest on the public debt, the last 12 months, and the average rate by kind of security", feeds: "Macro tab and Today (context)", limit: "Free without restriction. Accrued interest, not cash paid." },
      { name: "NOAA CPC daily Arctic and North Atlantic Oscillation with GFS forecasts, ftp.cpc.ncep.noaa.gov", gives: "Daily AO and NAO, 7- and 30-day means, and the 15-day forecast", feeds: "Weather tab and Today (context)", limit: "NOAA open data. GFS analysis values, close to but not CPC's official index." },
      { name: "NOAA NOHRSC national snow analysis, www.nohrsc.noaa.gov", gives: "Share of the lower 48 under snow, a month earlier, average depth and water content", feeds: "Weather tab and Today (context)", limit: "Public domain. Modelled, daily." },
      { name: "CFTC Traders in Financial Futures, publicreporting.cftc.gov", gives: "Leveraged funds' and asset managers' net positions in stock-index, Treasury, VIX, bitcoin and seven currency futures, with the year's range", feeds: "Futures, Currencies and Options tabs (context)", limit: "Public. Weekly, as of Tuesday." },
      { name: "Deribit dated futures (basis curve), www.deribit.com", gives: "Each BTC and ETH future's premium to the index, annualised", feeds: "Futures tab (context)", limit: "One venue." },
      { name: "DefiLlama stablecoins, chains and DEX volume, stablecoins.llama.fi and api.llama.fi", gives: "Dollar stablecoin supply and its changes, money locked per chain, decentralised-exchange volume", feeds: "Crypto tab and Today (context)", limit: "Free, open API; DefiLlama credited. No terms page read." },
      { name: "OKX liquidation orders, www.okx.com", gives: "The last 100 forced closes on the BTC and ETH USDT perpetuals, longs against shorts", feeds: "Live tab (context)", limit: "One venue. Kept five minutes." },
      { name: "US House floor schedule, docs.house.gov", gives: "The bills scheduled for the House floor this week", feeds: "Politics tab (context)", limit: "Public domain. Scheduled is not passed." },
      { name: "ESPN Football Power Index, site.web.api.espn.com", gives: "Each team's FPI and ESPN's playoff, division and Super Bowl chances", feeds: "NFL tab (context)", limit: "Unofficial ESPN feed; ESPN's model, credited." },
      { name: "ClinicalTrials.gov API, clinicaltrials.gov", gives: "Industry phase 3 trials whose primary completion falls in the next 30 days", feeds: "Under $10 and Explosive stocks & assets tabs (context)", limit: "Dates are mostly sponsor estimates; not matched to tickers. NLM credited." },
      { name: "USAspending.gov, api.usaspending.gov", gives: "The largest new federal contracts of the last ten days", feeds: "Stocks tab (context)", limit: "Public domain. Reported with a lag; recipients not matched to tickers." },
    ],
  },
  {
    area: "Free-source sweep 3 and data checks (added 7 Dec 2026, untested, in no score)",
    sources: [
      { name: "Daily Fantasy Fuel projections pages, www.dailyfantasyfuel.com", gives: "The current DraftKings and FanDuel slate for NFL, NBA, NHL and MLB: salaries, DFF's own projection, injury status and recent averages (top 25 players only without an account)", feeds: "NFL and Other sports tabs, DFS salaries (context; forward test 2026-12-07-dfs-projection-vs-salary-forward)", limit: "Robots allows these pages; no automated-access clause found in its terms. Read by the collector at most every 2 hours per page; a refusal or bot check stops it for good. DFF's projection is theirs and untested here." },
      { name: "FDIC BankFind Suite, api.fdic.gov", gives: "The latest bank failures with assets and estimated cost, and the banking industry's quarterly deposits, loans, assets and net income from the Call Reports", feeds: "Economy tab banks card (context)", limit: "US government, free, no key. Read every 12 hours. The money fields arrive in thousands of dollars; the quarter's income is year-to-date less the quarter before." },
      { name: "Cross-checks: Coinbase daily candles, ECB reference rates, Alpaca IEX snapshots against Yahoo", gives: "A second read of BTC, ETH and SOL, four currencies, and five large stocks and funds, once a day", feeds: "Sources tab data-quality block and /api/health detail (amber when two sources differ by more than 0.5%)", limit: "Hosts already read elsewhere; Alpaca only with its keys set. A host that refuses is left alone for a day." },
    ],
  },
  {
    area: "Explosive stocks & assets (added 6 Dec 2026)",
    sources: [
      { name: "Nasdaq stock screener, read after each close", gives: "Every US-listed stock's last sale, day change, volume, market value and sector", feeds: "Explosive stocks & assets: eligibility, price bands, relative volume from 25 stored sessions", limit: "One read a session. Last sale may include after-hours trades; no open or average volume." },
      { name: "Nasdaq earnings calendar, api.nasdaq.com", gives: "Companies expected to report on each date", feeds: "Explosive stocks & assets: earnings in the window (spark)", limit: "Seven dates a session. Dates can move." },
      { name: "Nasdaq company financials and revenue pages, any price", gives: "Quarterly revenue, operating cash flow and cash for companies outside the Under $10 group", feeds: "Explosive stocks & assets: business health", limit: "Up to 40 companies a run (8 while the Under $10 group has companies due), each re-read every 7 days. Untested, in no score." },
      { name: "Yahoo Finance daily charts and spark feed, shortlist only", gives: "Two years of daily bars for up to 150 shortlisted stocks a session; six months of closes for grading", feeds: "Explosive stocks & assets: gap, 52-week high, setups; the forward test's outcomes", limit: "One chart every 1.5 seconds after the close; stops on a refusal." },
    ],
  },
  {
    area: "Options flow: big and unusual calls (added 6 Dec 2026)",
    sources: [
      { name: "Nasdaq option chains, api.nasdaq.com", gives: "Every listed contract's last, bid, ask, volume and open interest for a focus list of about 60 stocks a day", feeds: "Options tab: Big and unusual calls today; the Options flow card on each stock page; the forward test 2026-12-07-big-calls-forward", limit: "Delayed composite quotes; no trade tape, so the side is a guess and the premium an estimate. At most 40 chains a pass, 1.1 s apart; stops on a refusal. Untested, in no score." },
      { name: "Deribit public option trades, www.deribit.com", gives: "The last 1,000 BTC and ETH option trades, with the taker's side and block-trade marks", feeds: "Options tab: Big crypto options trades", limit: "A few hours of trades a read, kept 15 minutes. One venue. Untested, in no score." },
    ],
  },
  {
    area: "Prices",
    sources: [
      { name: "Yahoo Finance chart and streaming feeds", gives: "Daily, monthly and 5-minute bars; live prices for stocks, funds, futures and currencies", feeds: "Every chart, the entry and exit levels, the stock scan, volume spikes, the winners list, Bitcoin's 15-minute estimate, the breakout checklist, Breakout watchlist and Explosion radar", limit: "Unofficial and unsupported. History holds only companies still listed." },
      { name: "Coinbase", gives: "Live coin trades", feeds: "The live Bitcoin price", limit: "One exchange's price." },
      { name: "Nasdaq stock screener", gives: "The list of US-listed companies with size and sector", feeds: "The 2,400-stock universe", limit: "Today's companies only, which is the source of the missing-companies problem." },
      { name: "Kenneth French data library", gives: "Monthly returns for every US-listed stock since 1926, failures included, sorted into tenths on fifteen measures: past gains over three spans, size, steadiness, market sensitivity, four kinds of cheapness, profitability, balance-sheet growth, accruals and share issuance", feeds: "The outside check on the winners rule and on fourteen other stock rules", limit: "Published with a lag of a few months. Groups of stocks, not single names." },
      { name: "Kenneth French data library, factor files", gives: "Daily and monthly returns of the five Fama-French factors and momentum", feeds: "What works tab: Factor returns (context)", limit: "Rebuilt from CRSP about once a month, so one to two months behind. Paper long-short portfolios before costs." },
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
      { name: "SEC EDGAR company facts", gives: "Revenue, earnings, margins, debt, cash and share counts from company filings", feeds: "The revenue-growth list, and the fundamentals and valuation card on each stock page", limit: "Only revenue feeds a list; the rest is shown untested, in no score." },
      { name: "SEC EDGAR insider filings (Form 4)", gives: "Purchases and sales by company officers and directors", feeds: "The insider filings card on each stock page", limit: "Shown untested, in no score." },
    ],
  },
  {
    area: "Event markets",
    sources: [
      { name: "Kalshi", gives: "Prices on every open market, and how weather, economy, politics and sports contracts settled", feeds: "The All bets list, the crowd's odds on every event tab, and the scoring of the crowd against this site's models", limit: "The full list refreshes every few hours." },
      { name: "Polymarket", gives: "Prices on its most traded open events, every subject", feeds: "The All bets list and the Politics tab", limit: "The most traded events only, refreshed every few hours. Shown, not yet graded." },
      { name: "Kalshi historical markets and candlesticks", gives: "Hourly candlesticks for a week, each series' settled markets with their results, the last 20 trades, the order book, and series terms (frequency, contract, fee type)", feeds: "The market opened on the Kalshi tab: its chart, depth, recent trades and the series' past results", limit: "Read through the site's paced queue (one reader, 400 ms apart) when a market is opened, kept five minutes: six requests an opened market. Shown, not graded." },
      { name: "Kalshi live quotes for the likeliest winners", gives: "Yes and No bid and ask, sizes at the ask, the close and the expected event time for the favourites shown", feeds: "The spread, fee and break-even line under each of \"The likeliest winners\"", limit: "One request per board build (kept ten minutes), through the paced queue: at most 12 an hour. Nothing is advice." },
      { name: "Kalshi exchange status, schedule and announcements", gives: "Whether the exchange and trading are up, maintenance windows, the exchange's own notices", feeds: "A notice on the Kalshi tab, shown only when something is not normal or announced", limit: "Three requests kept thirty minutes per server: about six an hour." },
      { name: "Polymarket order books (CLOB)", gives: "Best bid and ask with sizes for both outcome tokens, and the Yes token's book", feeds: "The spread line under each Polymarket favourite and the depth chart of an opened Polymarket market", limit: "One books request per board build and one book per opened market. Fee from each market's own listed schedule." },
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
      { name: "GovInfo (US Government Publishing Office), api.govinfo.gov", gives: "Each new Federal Register issue's presidential documents and market-relevant rules and notices (tariffs and Section 232, critical minerals, the Defense Production Act, energy, OFAC sanctions, SEC and CFTC rules, FDA approvals), public laws with the bill each came from, and enrolled bills", feeds: "Executive-order and law questions: a settlement fact when an order or bill number matches exactly, a \"possible match\" on title words only; the Strategic tab's Federal actions; the News tab's Federal Register line", limit: "Built and switched off until DATA_GOV_API_KEY is set on the host (free at api.data.gov/signup; the same key switches on Congress.gov and openFEC); its 1,000 requests an hour are shared with Congress.gov and openFEC, so the collector reads at most every 2 hours on weekdays (about 40 requests a day). Context only; in no score." },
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
    sources: [
      { name: "BBC and other public news feeds", gives: "Headlines", feeds: "The News tab and company headlines", limit: "Shown as reading, never scored as a signal." },
      { name: "Press releases: GlobeNewswire and PR Newswire RSS", gives: "Company releases with their own exchange and ticker", feeds: "News tab stream (press-release lane), asset panels, chart flags, the press-events forward record", limit: "Headline, link and a 300-character summary only. GlobeNewswire's terms page refused this machine, so its terms are unverified." },
      { name: "Regulators: FDA press and MedWatch, FTC, Justice Department, Department of War contracts, NASA, Federal Register API, ECB press", gives: "Approvals, recalls, enforcement, daily contract lists, rules naming companies", feeds: "News tab stream (regulator lane), event chips", limit: "US government work; the War contracts article pages refused this machine, so winners are not named." },
      { name: "Markets news: Nasdaq.com by ticker, Benzinga, CNBC earnings RSS", gives: "Company headlines with ticker lists", feeds: "News tab stream, asset panels", limit: "Benzinga's terms page refused this machine (unverified). Read for headlines only; never scored." },
      { name: "Crypto news: CoinDesk, The Block, Decrypt RSS", gives: "Crypto headlines tagged by coin", feeds: "News tab stream, coin panels", limit: "Headlines and links only; never scored." },
    ],
  },
];

export const SOURCES_MISSING: SourceGap[] = [
  // Built, but reading nothing until the owner sets a free key (each has a row in CONNECTIONS and KEYED).
  { name: "Census Bureau economic indicators (EITS)", gives: "Advance retail sales, housing starts and new-home sales as released", adds: "Actual figures for the release questions the site has no source for.", status: "key", note: "Built and switched off: set CENSUS_API_KEY (free at api.census.gov/data/key_signup.html). Public domain. Built from the documentation, not yet tried live." },
  { name: "USDA NASS Quick Stats", gives: "Weekly national crop condition and harvest progress for corn, soybeans and winter wheat", adds: "Context for grain futures questions.", status: "key", note: "Built and switched off: set NASS_API_KEY (free by email). Pages must carry the NASS not-endorsed notice. Not yet tried live." },
  { name: "TMDB (The Movie Database)", gives: "Films now showing and coming soon in the US, with popularity", adds: "A release calendar beside box-office questions.", status: "key", note: "Built and switched off: set TMDB_API_KEY. Non-commercial use only; TMDB's notice must be shown. Not yet tried live." },
  { name: "CollegeFootballData", gives: "College football lines, calendar and the current poll", adds: "An outside view on college football, which has none today.", status: "key", note: "Built and switched off: set CFBD_API_KEY (free, 1,000 calls a month; the site would use about 180). Not yet tried live." },
  { name: "FINRA OTC Transparency weekly summary", gives: "Weekly off-exchange (ATS) volume by stock", adds: "Dark-pool share per stock beside the daily short-sale volume already read.", status: "key", note: "Built and switched off: set FINRA_CLIENT_ID and FINRA_CLIENT_SECRET (free Public credential at developer.finra.org). FINRA must be named, no fee charged, no onward redistribution. Not yet tried live." },
  // Built or researched, but blocked from this site's machines.
  { name: "Bybit", gives: "Open interest and the long/short account ratio for Bitcoin and Ether", adds: "A second venue's positioning on the Crypto tab.", status: "hard", note: "Built and switched off: Bybit refused this site's machine on 2026-12-05 (it blocks the country). Set PULSE_BYBIT_ON=1 to try it from the server." },
  { name: "Delphi Epidata FluView", gives: "Weekly flu and illness rates with years of history", adds: "One clean source for flu-count questions.", status: "hard", note: "Not built: on 2026-12-05 the API said FluView serves no data after 2026-09-22. CDC wastewater is read instead." },
  { name: "GDELT", gives: "A count and tone score for news about any company or topic", adds: "A test of whether news tone is followed by price moves. The stock page's attention card now shows tone and counts (untested, in no score).", status: "hard", note: "Refused from this host: no live answer has been seen. The card asks it from the server and pauses a day after any refusal." },
  { name: "Google Trends", gives: "How much search attention a company or topic is getting", adds: "A test of attention as a signal. Wikipedia page views are now shown on each stock page (untested, in no score).", status: "hard", note: "No official feed." },
  { name: "BLS release calendar (.ics)", gives: "Machine-readable release times for CPI, jobs and other BLS figures", adds: "Exact release times for the economic questions; the Macro tab says no BLS time is shown today.", status: "hard", note: "The www.bls.gov schedule pages refused this site's reader; the .ics file on the same host has not been tried." },
  { name: "CoinGecko community and developer figures (/coins/{id})", gives: "Telegram and social follower counts and CoinGecko's own developer figures per coin", adds: "A community-size column from one source.", status: "hard", note: "Not used: on 2026-12-07 the keyless answer carried no community or developer figures (both null). Whether the Demo key the site already uses returns them is untested; the site shows GitHub stars and watchers and its own headline counts instead." },
  { name: "crates.io download counts", gives: "Downloads of Rust developer kits (Solana, NEAR, Cosmos and others)", adds: "A second adoption sign beside npm.", status: "hard", note: "Not built: crates.io's data-access policy asks automated readers to put a contact address in the User-Agent, which this site does not send; the owner's decision." },
  { name: "Token unlock calendars (Token Unlocks, DefiLlama unlocks)", gives: "Dates and sizes of scheduled token releases", adds: "An unlock calendar on the Crypto tab.", status: "hard", note: "Not built: no free source; DefiLlama's unlock data is on its paid plan and Token Unlocks is paid. The owner's decision." },
  // Free, no key, not built yet.
  { name: "NBM text bulletins (National Blend of Models, NOMADS)", gives: "Per-station forecast high and low with a spread (TXN, TXNSD)", adds: "A calibrated per-station high with its uncertainty, the shape of the temperature contracts. The blend's plain forecast is already read through Open-Meteo.", status: "hard", note: "NOAA open data. Not built: on 2026-12-05 the NOMADS server answered 200 with an empty body to three requests from this machine (a directory and the day's text folder), and each run's station file is many megabytes with no index to read one station. A copy sits in NOAA's AWS open-data bucket; using it is the owner's call." },
  { name: "Atlanta Fed Market Probability Tracker", gives: "Rate-path odds implied by SOFR options", adds: "A second market-implied view beside the Fed funds futures read on Fed decision questions.", status: "next", note: "Not built: the RSS feed carries only 'updated' notices with no figures, and the data download (mpt_histdata.xlsx, checked 2026-12-05) is a 7.4 MB workbook holding a 68 MB sheet of 329,000 rows, too heavy to read on a page view. Its licence sheet is blank. GDPNow is already read from the same site." },
  { name: "Derivatives open-interest history at Bitfinex", gives: "Open interest in Bitfinex's BTC perpetual over time", adds: "A third venue's open-interest history beside OKX and Kraken.", status: "hard", note: "Not built: /v2/status/deriv/.../hist answers (checked 2026-12-05) but keeps one row a minute, so a month would be 43,000 rows. Bitfinex margin longs and shorts are read instead." },
];
