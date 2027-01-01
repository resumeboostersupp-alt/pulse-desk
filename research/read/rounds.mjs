// read1: which round of the read program looks at a source (briefs: read2 to read35). First line that fits wins; a host
// that fits none goes to round 35, "what is left", and is counted aloud by list.mjs.
/** Hosts that are written in reader code but are links, sign-in, mail or another program's address: never a source of a figure. */
export const NOT_A_SOURCE = /^(polymarket\.com|kalshi\.com|smarkets\.com|exchange\.coinbase\.com|fiscaldata\.treasury\.gov|www\.eia\.gov|votehub\.com|api\.resend\.com|connectors\.|grok\.com|finnhub\.io|www\.usda\.gov|www\.accessdata\.fda\.gov|open\.fda\.gov|www\.finra\.org|solana\.com|www\.bankless\.com|ethereum\.org|www\.ncpgambling\.org|news\.ycombinator\.com|data\.bls\.gov|data\.bis\.org|www\.weather\.gov|www\.themoviedb\.org|www\.metaculus\.com|www\.formula1\.com|forecast\.weather\.gov|app\.hyperliquid\.xyz|open-meteo\.com|wallbox\.com|data\.ecb\.europa\.eu|www\.nasa\.gov$|sites\.ecmwf\.int)/;
export const ROUNDS = [
  [2, "Kalshi: prices, sizes, fees", /^api\.elections\.kalshi\.com\/trade-api\/v2(\*|\/events|\/markets$|\/markets\/\*\/orderbook|\/markets\/trades|\/series\/\*\/markets)?$/],
  [3, "Kalshi: rules, times, endings", /^api\.elections\.kalshi\.com/],
  [4, "Polymarket", /polymarket\.com/],
  [5, "Games: scores, starts, clubs", /^(api-web\.nhle|api\.college(football|basketball)data|api\.api-ninjas|api\.mysportsfeeds\.com.*games|www\.thesportsdb|api\.jolpi|clubelo|tennisabstract|moneypuck|football-data|site\.api\.espn|sports\.core\.api\.espn|site\.web\.api\.espn|api\.gridirondata|api\.balldontlie|www\.dratings|barttorvik)/],
  [6, "Players and injuries", /^(github\.com\/nflverse|raw\.githubusercontent\.com\/nfl|api\.sleeper|api\.mysportsfeeds|www\.dailyfantasyfuel|www\.cbssports)/],
  [7, "Bookmakers' and other venues' odds", /^(www\.bovada|api\.the-odds-api|api\.smarkets|www\.predictit|api\.manifold|polling\.votehub|www\.metaculus)/],
  [8, "Weather forecasts and station readings", /^(api\.weather\.gov|aviationweather|noaa-nbm|api\.(openweathermap|tomorrow|weatherapi|synopticdata|open-meteo)|(ensemble|previous-runs)-api\.open-meteo|data\.api\.xweather|weather\.visualcrossing|opendata\.dwd|data\.rcc-acis|www\.ncei|archive-api)/],
  [9, "Coins for the coin bets", /^(api\.exchange\.coinbase|www\.deribit\.com\/api\/v2\/public\/(get_index|get_book_summary)|api\.hyperliquid|futures\.kraken\.com\/derivatives\/api\/v3\/tickers)/],
  [11, "Stock prices and volume by the day", /^(query1\.finance\.yahoo\.com\/v7|query1\.finance\.yahoo\.com\/v8|price-supplier\/.*(eod|intraday)|api\.tiingo|eodhd|api\.massive|data\.alpaca\.markets\/v2)/],
  [12, "Splits, payouts, renames, gone stocks", /^(price-supplier|www\.nasdaqtrader\.com.*(symdir|SymDir)|api\.openfigi|apimedia\.tiingo)/],
  [13, "Minute prices, halts and the exchange's calendar", /^(www\.nasdaqtrader|www\.nyse\.com.*halt)/],
  [14, "Company figures", /^data\.sec\.gov\/api\/xbrl/],
  [16, "Insiders, funds, politicians", /^(disclosures-clerk|efdsearch|clerk\.house|www\.senate|www\.sec\.gov.*(13f|form-13|form13|files)|raw\.githubusercontent\.com\/unitedstates|api\.open\.fec|api\.congress)/],
  [15, "Company papers and their times", /^(www\.sec|data\.sec|efts\.sec)/],
  [17, "Short interest and fails", /^(api\.finra|cdn\.finra|www\.nyse)/],
  [18, "Options and volatility", /^(cdn\.cboe|www\.cboe|marketdata\.theocc|data\.alpaca\.markets\/v1beta1\/options|paper-api\.alpaca|api\.nasdaq\.com.*option)/],
  [19, "Earnings dates and forecasts", /^(www\.alphavantage|api\.nasdaq|finance\.yahoo\.com)/],
  [21, "Currencies", /^(data-api\.ecb|www\.ecb\.europa\.eu\/stats|www\.federalreserve\.gov\/releases\/h10|www\.bankofcanada|api\.fiscaldata.*exchange)/],
  [22, "Rates and bonds", /^(home\.treasury|www\.treasurydirect|markets\.newyorkfed|www\.freddiemac|api\.riksbank|data\.norges|data\.snb|www\.rba\.gov\.au\/statistics|www\.bankofengland|www\.atlantafed|stats\.bis|data\.financialresearch|www\.financialresearch|api\.fiscaldata|www\.federalreserve\.gov)/],
  [24, "Oil and gas", /^(ir\.eia|api\.eia|gasprices|www\.jodidata)/],
  [25, "Metals, cash prices", /^(api\.gold-api|pyth|thedocs\.worldbank|www\.worldbank)/],
  [26, "Grains and farm goods", /^(quickstats\.nass|esmis|mpr\.datamart|www\.fao|usdmdata|usda\.library)/],
  [27, "Coins' trading figures", /^(www\.okx|futures\.kraken|www\.deribit|api-pub\.bitfinex|api\.bybit|api\.coin|api\.llama|stablecoins|community-api\.coinmetrics|mempool|ultrasound|api\.etherscan|www\.tftc|bitbo|api\.alternative|api\.crypto|api\.kucoin|api\.gateio|api\.kraken|www\.bitstamp|api\.github|data-api\.binance)/],
  [28, "Futures positions", /^(publicreporting\.cftc|www\.cftc)/],
  [29, "US figures and their corrections", /^(api\.bls|api\.stlouisfed|fred\.stlouisfed|www\.census|www\.dallasfed|api\.data\.chicagofed|www\.chicagofed|www\.clevelandfed|www\.newyorkfed|www\.sca\.isr|apps\.bea|www\.bea|api\.fdic|oui\.doleta|mba\.tuck)/],
  [30, "Foreign figures", /^(sdmx\.oecd|ec\.europa|api\.worldbank|www\.ons|www150\.statcan|ourworldindata)/],
  [32, "Trade, freight and travel", /^(services9|www\.tsa|portwatch)/],
  [33, "Health, hazards and launches", /^(data\.cdc|services\.swpc|earthquake|www\.(spc|nhc|cpc|nohrsc|fema|fda|nasa)|ftp\.cpc|firms|api\.(openaq|fda|tidesandcurrents)|ll\.thespacedevs|fdo\.rocket|clinicaltrials|data\.giss)/],
  [34, "Attention, charts and news with their times", /^(rss|store\.steam|api\.steam|www\.netflix|kworb|api\.themoviedb|www\.rotten|www\.box|www\.billboard|openrouter|huggingface|datasets-server|epoch|crates|api\.npmjs|hn\.algolia|mastodon|lemmy|arena|www\.youtube|api\.gdelt|wikimedia|en\.wikipedia|news\.|www\.(bing|benzinga|coindesk|theblock|prnewswire|globenewswire|newswire|justice|war|gov\.uk|consumerfinance|ema|imf|nasdaq|boj|snb|bis|rba|ecb|federalregister|ftc|courtlistener)|feeds\.|decrypt|api\.nytimes|content\.guardian|gnews|search\.cnbc|liberty|docs\.house|api\.govinfo|www\.govinfo|api\.usaspending|apps\.apple)/],
];
export const roundOf = (address) => ROUNDS.find(([, , re]) => re.test(address)) ?? [35, "What is left"];
