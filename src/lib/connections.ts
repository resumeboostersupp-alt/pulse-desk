// Every outside source this site reads, in one list, so a page can say which of them answer right now.
//
// Pure: no request is made here. The probing lives in connections.server.ts, which reads this list, sends each
// probe once (at most six at a time, never two to one host at once), and keeps the result for 30 minutes.
//
// A probe is the lightest real request that proves a source answers: the same endpoint the code already asks,
// with the smallest page size it takes. Placeholders in braces ({year}, {quarter}, ...) are filled from the clock
// by probeUrl() below, for sources whose address names a date.
//
// Keys: a source that needs one names its environment variable in `needsKey`. Nothing in this file or in any result
// holds a key's value; the checker reads it from process.env at request time and reports only whether it is set.

import { gatedHost } from "./ingest/refused-hosts.ts";

/**
 * Why a connection is not probed because its host is on the refused-host gate (ingest/refused-hosts.ts), or null. The
 * gate says no route asks a gated host; the connection check was one that still did (Wikipedia, refused 2026-12-09, was
 * probed every pass and alarmed daily; actionsgreen, 2026-12-14).
 */
export function gateNote(c: { host: string }): string | null {
  const g = gatedHost(c.host);
  return g ? (g.ownerPause ? `Not asked: ${c.host} is ${g.why}, so no request is made to it by any route until the owner lifts the pause.` : `Not asked: ${c.host} is on the refused list (${g.why}), so no request is made to it by any route until the owner clears it.`) : null;
}

export type Connection = {
  /** Stable id, kebab-case, unique. */
  id: string;
  /** The source as a reader would know it. */
  name: string;
  /** The host the probe asks; probes to one host never overlap. */
  host: string;
  /** The probe's address, https only, never holding a key. May hold placeholders (see probeUrl). */
  probe: string;
  /** POST only where the source takes nothing else (Hyperliquid, ACIS, Statistics Canada, the Labor Department). */
  method?: "GET" | "POST";
  body?: string;
  contentType?: string;
  /** User-Agent the site's own code sends to this host, when it is not the plain "PulseDesk/1.0". */
  ua?: string;
  /** Statuses that count as answering. Default [200]. */
  answers?: number[];
  /** The environment variable holding this source's key, or null when it needs none. */
  needsKey: string | null;
  /** How a key travels on the probe: as this query parameter, or in this header. Only with needsKey. */
  keyIn?: { query: string } | { header: string; prefix?: string };
  /** The file that reads this source (the first, when several do). */
  file: string;
  /** Asked only through the site's paced queue (bets-guard hostTurn) and never while it is cooling off. */
  paced?: true;
  /** When set, never probed from this server; the reason is shown instead. */
  noProbe?: string;
  /** A rationed source: probed at most once in this many hours, else its last result is shown again. */
  everyHours?: number;
};

const MOZ = "Mozilla/5.0 (compatible; PulseDesk/1.0)";

export const CONNECTIONS: Connection[] = [
  // ------------------------------------------------------------ the two exchanges and other betting venues
  { id: "kalshi", name: "Kalshi (exchange API)", host: "api.elections.kalshi.com", probe: "https://api.elections.kalshi.com/trade-api/v2/events?status=open&limit=1", needsKey: null, file: "src/lib/bets.server.ts", paced: true },
  { id: "polymarket-gamma", name: "Polymarket (market list)", host: "gamma-api.polymarket.com", probe: "https://gamma-api.polymarket.com/events?closed=false&limit=1", needsKey: null, file: "src/lib/bets.server.ts" },
  { id: "polymarket-clob", name: "Polymarket (order books)", host: "clob.polymarket.com", probe: "https://clob.polymarket.com/book?token_id=0", answers: [200, 400, 404], needsKey: null, file: "src/lib/outside/polymarket-book.ts" },
  { id: "polymarket-data", name: "Polymarket (holders and trades)", host: "data-api.polymarket.com", probe: "https://data-api.polymarket.com/v2/trades?limit=1", answers: [200, 400], needsKey: null, file: "src/lib/outside/polymarket-flow.ts" },
  { id: "polymarket-xtracker", name: "Polymarket post counter (XTracker)", host: "xtracker.polymarket.com", probe: "https://xtracker.polymarket.com/api/users", needsKey: null, file: "src/lib/outside/post-counter.ts" },
  { id: "predictit", name: "PredictIt", host: "www.predictit.org", probe: "https://www.predictit.org/api/marketdata/all/", needsKey: null, file: "src/lib/outside/predictit.ts" },
  { id: "manifold", name: "Manifold Markets", host: "api.manifold.markets", probe: "https://api.manifold.markets/v0/search-markets?term=fed&limit=1&filter=open&sort=liquidity", needsKey: null, file: "src/lib/outside/manifold.ts" },
  { id: "smarkets", name: "Smarkets", host: "api.smarkets.com", probe: "https://api.smarkets.com/v3/events/?type_domain=politics&type=politics&state=upcoming&limit=1", needsKey: null, file: "src/lib/outside/smarkets.ts" },
  { id: "hyperliquid", name: "Hyperliquid", host: "api.hyperliquid.xyz", probe: "https://api.hyperliquid.xyz/info", method: "POST", body: '{"type":"meta"}', contentType: "application/json", needsKey: null, file: "src/lib/outside/perps.ts" },
  { id: "bovada", name: "Bovada (bookmaker lines)", host: "www.bovada.lv", probe: "https://www.bovada.lv/services/sports/event/coupon/events/A/description/football/nfl?marketFilterId=def&preMatchOnly=true&lang=en", needsKey: null, file: "src/lib/outside/bookmaker-lines.ts" },

  // ------------------------------------------------------------ markets and prices
  { id: "yahoo-chart", name: "Yahoo Finance (prices)", host: "query1.finance.yahoo.com", probe: "https://query1.finance.yahoo.com/v8/finance/chart/SPY?interval=1d&range=5d", ua: MOZ, needsKey: null, file: "src/lib/market.functions.ts" },
  { id: "yahoo-rss", name: "Yahoo Finance (headlines)", host: "feeds.finance.yahoo.com", probe: "https://feeds.finance.yahoo.com/rss/2.0/headline?s=SPY&region=US&lang=en-US", ua: MOZ, needsKey: null, file: "src/lib/market.functions.ts" },
  { id: "yahoo-earnings", name: "Yahoo Finance (earnings calendar)", host: "finance.yahoo.com", probe: "https://finance.yahoo.com/calendar/earnings?day={today}", ua: MOZ, needsKey: null, file: "src/lib/market.functions.ts", everyHours: 6 },
  { id: "nasdaq", name: "Nasdaq (earnings dates)", host: "api.nasdaq.com", probe: "https://api.nasdaq.com/api/analyst/AAPL/earnings-date", ua: MOZ, needsKey: null, file: "src/lib/outside/earnings-calendar.ts", noProbe: "Not asked: api.nasdaq.com refused this site on 2026-12-08 and is on the refused list (ingest/refused-hosts.ts), so no request is made to it by any route until the owner clears it." },
  { id: "nasdaq-analyst-insider", name: "Nasdaq (analyst forecast changes and insider trades)", host: "api.nasdaq.com", probe: "https://api.nasdaq.com/api/analyst/AAPL/estimate-momentum", ua: MOZ, needsKey: null, file: "src/lib/analyst-insider.server.ts", noProbe: "Not probed: the same host is already probed by the Nasdaq earnings-dates entry, and this source pauses itself after any refusal." },
  { id: "nasdaq-option-chain", name: "Nasdaq (option chains, big and unusual calls)", host: "api.nasdaq.com", probe: "https://api.nasdaq.com/api/quote/AAPL/option-chain?assetclass=stocks&limit=10", ua: MOZ, needsKey: null, file: "src/lib/options-flow.server.ts", noProbe: "Not probed: the same host is already probed by the Nasdaq earnings-dates entry, and this reader pauses itself after any refusal." },
  { id: "nasdaqtrader-halts", name: "Nasdaq Trader (trading halts)", host: "www.nasdaqtrader.com", probe: "https://www.nasdaqtrader.com/rss.aspx?feed=tradehalts", needsKey: null, file: "src/lib/halts.server.ts", noProbe: "Not probed here: the halts collector is the only reader of this host, and the Trading halts section says whether its last read was accepted." },
  { id: "cboe-csv", name: "Cboe (volatility index history)", host: "cdn.cboe.com", probe: "https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX1D_History.csv", needsKey: null, file: "src/lib/outside/cboe.ts" },
  { id: "cboe-page", name: "Cboe (index dashboard)", host: "www.cboe.com", probe: "https://www.cboe.com/us/indices/dashboard/vix1d/", ua: MOZ, needsKey: null, file: "src/lib/outside/cboe.ts", everyHours: 6 },
  { id: "occ", name: "OCC (daily options volume)", host: "marketdata.theocc.com", probe: "https://marketdata.theocc.com/volume-query?reportDate={prevWeekday}&format=csv&volumeQueryType=O&symbolType=ALL&symbol=&reportType=D&accountType=ALL&productKind=ALL&porc=BOTH", needsKey: null, file: "src/lib/options-activity.server.ts", everyHours: 12 },
  { id: "finra", name: "FINRA (daily short volume)", host: "cdn.finra.org", probe: "https://cdn.finra.org/equity/regsho/daily/CNMSshvol{prevWeekday}.txt", needsKey: null, file: "src/lib/outside/finra-short.ts" },
  { id: "nyse-regsho", name: "NYSE (Reg SHO threshold lists)", host: "www.nyse.com", probe: "https://www.nyse.com/api/regulatory/threshold-securities/download?selectedDate={weekAgo}&market=NYSE", needsKey: null, file: "src/lib/squeeze-evidence.server.ts", noProbe: "Not probed here: the squeeze evidence step is the only reader of this host (three small files a day), and it pauses itself for a day after any refusal." },
  { id: "finra-short-interest", name: "FINRA (short interest, twice a month)", host: "api.finra.org", probe: "https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest?limit=1", needsKey: null, file: "src/lib/short-interest.server.ts" },
  { id: "cftc", name: "CFTC (Commitments of Traders)", host: "publicreporting.cftc.gov", probe: "https://publicreporting.cftc.gov/resource/6dca-aqww.json?$limit=1", needsKey: null, file: "src/lib/outside/cftc.ts" },
  { id: "sec-efts", name: "SEC EDGAR full-text search", host: "efts.sec.gov", probe: "https://efts.sec.gov/LATEST/search-index?q=%22Apple%22&forms=8-K", needsKey: "SEC_CONTACT", file: "src/lib/outside/edgar-search.ts", noProbe: "Not probed: the SEC asks automated clients to declare a contact address and to keep requests to what is needed." },
  { id: "sec-data", name: "SEC company facts", host: "data.sec.gov", probe: "https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json", needsKey: "SEC_CONTACT", file: "src/lib/market.functions.ts", noProbe: "Not probed: the SEC asks automated clients to declare a contact address and to keep requests to what is needed." },
  // Form 4 documents live on www.sec.gov (the filing list itself is on data.sec.gov, above).
  { id: "sec-archives", name: "SEC EDGAR filing documents (insider Form 4)", host: "www.sec.gov", probe: "https://www.sec.gov/Archives/edgar/data/320193/", needsKey: "SEC_CONTACT", file: "src/lib/outside/sec-form4.ts", noProbe: "Not probed: the SEC asks automated clients to declare a contact address and to keep requests to what is needed." },
  { id: "openfigi", name: "OpenFIGI (ticker mapping)", host: "api.openfigi.com", probe: "https://api.openfigi.com/v3/mapping", method: "POST", body: '[{"idType":"TICKER","idValue":"AAPL","exchCode":"US"}]', contentType: "application/json", needsKey: null, file: "src/lib/sources5.server.ts", noProbe: "Not probed: the sources round 5 reader asks it 3 times every 6 hours without a key (25 a minute allowed), so a check would only take from that." },
  { id: "wikimedia-pageviews", name: "Wikimedia page views (attention card)", host: "wikimedia.org", probe: "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/Apple_Inc./daily/2026110100/2026110200", needsKey: null, file: "src/lib/attention.server.ts", noProbe: "Not probed and not read: Wikimedia refused this site (2026-12-08), so it is never asked again." },
  { id: "gdelt", name: "GDELT news tone and counts (no longer asked)", host: "api.gdeltproject.org", probe: "https://api.gdeltproject.org/api/v2/doc/doc?query=%22Apple%22&mode=timelinetone&timespan=30d&format=json", needsKey: null, file: "src/lib/attention.server.ts", noProbe: "Not probed and not read: GDELT refused this site, and since 2026-12-08 nothing asks it. GDELT refused this site; coverage and tone now come from the site's own count of the headlines its news pipeline keeps (GNews, press-release, regulator and markets feeds: house-news.ts and the coverage engine, coverage.ts)." },

  // ------------------------------------------------------------ crypto
  { id: "deribit", name: "Deribit", host: "www.deribit.com", probe: "https://www.deribit.com/api/v2/public/get_index_price?index_name=btc_usd", needsKey: null, file: "src/lib/outside/deribit.ts" },
  { id: "okx", name: "OKX (funding rates)", host: "www.okx.com", probe: "https://www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP", needsKey: null, file: "src/lib/outside/crypto-funding.ts" },
  { id: "coinbase", name: "Coinbase Exchange (prices, 24-hour figures and candles)", host: "api.exchange.coinbase.com", probe: "https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400", needsKey: null, file: "src/lib/outside/crypto-funding.ts" },
  { id: "binance", name: "Binance (no longer asked)", host: "data-api.binance.vision", probe: "https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=1", needsKey: null, file: "src/lib/outside/binance.ts" },
  { id: "fear-greed", name: "Alternative.me Fear & Greed", host: "api.alternative.me", probe: "https://api.alternative.me/fng/?limit=1", needsKey: null, file: "src/lib/outside/crypto-sentiment.ts" },
  { id: "bitbo", name: "Bitbo (bitcoin ETF flows)", host: "bitbo.io", probe: "https://bitbo.io/treasuries/etf-flows/", needsKey: null, file: "src/lib/outside/etf-flows.ts", everyHours: 12 },
  { id: "tftc", name: "TFTC (bitcoin ETF flows tracker)", host: "www.tftc.io", probe: "https://www.tftc.io/bitcoin-etf-flows/data.json", needsKey: null, file: "src/lib/outside/tftc-etf-flows.ts", everyHours: 6 },
  { id: "mempool", name: "mempool.space (fees, difficulty, hashrate)", host: "mempool.space", probe: "https://mempool.space/api/v1/fees/recommended", needsKey: null, file: "src/lib/outside/mempool-network.ts" },
  { id: "kraken-futures", name: "Kraken Futures (tickers and funding)", host: "futures.kraken.com", probe: "https://futures.kraken.com/derivatives/api/v3/tickers", needsKey: null, file: "src/lib/outside/kraken-futures.ts" },
  { id: "bitfinex", name: "Bitfinex (margin longs and shorts)", host: "api-pub.bitfinex.com", probe: "https://api-pub.bitfinex.com/v2/stats1/pos.size:1m:tBTCUSD:long/last", needsKey: null, file: "src/lib/outside/bitfinex-margin.ts" },
  { id: "bybit", name: "Bybit (open interest and account ratio)", host: "api.bybit.com", probe: "https://api.bybit.com/v5/market/open-interest?category=linear&symbol=BTCUSDT&intervalTime=1d&limit=1", needsKey: null, file: "src/lib/outside/bybit-positioning.ts", noProbe: "Bybit refuses this server's country; switched off unless PULSE_BYBIT_ON=1" },

  // ------------------------------------------------------------ sources that need a free key
  { id: "pyth-pro", name: "Pyth Pro (real-time stocks, currencies, yields)", host: "pyth-lazer-0.dourolabs.app", probe: "https://pyth-lazer-0.dourolabs.app/v1/latest_price", method: "POST", body: '{"channel":"fixed_rate@200ms","formats":[],"parsed":true,"jsonBinaryEncoding":"hex","symbols":["FX.EUR/USD"],"properties":["price","exponent"]}', contentType: "application/json", needsKey: "PYTH_DATA_KEY", keyIn: { header: "Authorization", prefix: "Bearer " }, file: "src/lib/pyth.server.ts" },
  { id: "the-odds-api", name: "The Odds API", host: "api.the-odds-api.com", probe: "https://api.the-odds-api.com/v4/sports", needsKey: "THE_ODDS_API_KEY", keyIn: { header: "x-api-key" }, file: "src/lib/outside/the-odds-api.ts", everyHours: 12 },
  { id: "eia", name: "US Energy Information Administration", host: "api.eia.gov", probe: "https://api.eia.gov/v2/", needsKey: "EIA_API_KEY", keyIn: { query: "api_key" }, file: "src/lib/outside/eia-energy.ts", everyHours: 12 },
  { id: "bea-api", name: "Bureau of Economic Analysis API (no longer asked)", host: "apps.bea.gov", probe: "https://apps.bea.gov/api/data/?method=GETDATASETLIST&ResultFormat=JSON", needsKey: null, file: "src/lib/outside/bea-releases.ts", everyHours: 12 },
  { id: "bls-keyed", name: "Bureau of Labor Statistics (registered key)", host: "api.bls.gov", probe: "https://api.bls.gov/publicAPI/v2/timeseries/data/", needsKey: "BLS_API_KEY", file: "src/lib/outside/bls-keyed.ts", noProbe: "Not probed on its own: the key travels in a request body, and the Bureau of Labor Statistics row above already shows whether the source answers." },
  { id: "congress", name: "Congress.gov", host: "api.congress.gov", probe: "https://api.congress.gov/v3/bill?limit=1&format=json", needsKey: "DATA_GOV_API_KEY", keyIn: { header: "X-Api-Key" }, file: "src/lib/outside/congress-bills.ts", everyHours: 12 },
  { id: "govinfo", name: "GovInfo (Federal Register, public laws)", host: "api.govinfo.gov", probe: "https://api.govinfo.gov/collections", needsKey: "DATA_GOV_API_KEY", keyIn: { header: "X-Api-Key" }, file: "src/lib/govinfo.server.ts", everyHours: 12 },
  { id: "fec", name: "Federal Election Commission", host: "api.open.fec.gov", probe: "https://api.open.fec.gov/v1/candidates/totals/?per_page=1", needsKey: "DATA_GOV_API_KEY", keyIn: { header: "X-Api-Key" }, file: "src/lib/outside/fec-totals.ts", everyHours: 12 },
  { id: "alpha-vantage", name: "Alpha Vantage", host: "www.alphavantage.co", probe: "https://www.alphavantage.co/query", needsKey: "ALPHA_VANTAGE_API_KEY", file: "src/lib/outside/alpha-vantage.ts", noProbe: "Not probed: every request counts against 25 a day, which the earnings reads need." },
  { id: "alpaca", name: "Alpaca market data (free plan)", host: "data.alpaca.markets", probe: "https://data.alpaca.markets/v2/stocks/snapshots?symbols=SPY&feed=iex", needsKey: "ALPACA_KEY_ID", file: "src/lib/outside/alpaca.ts", noProbe: "Not probed here: it needs two keys (ALPACA_KEY_ID and ALPACA_SECRET_KEY) sent as headers. The Options page says whether its last read was accepted." },
  { id: "alpaca-options", name: "Alpaca option chains (free plan)", host: "data.alpaca.markets", probe: "https://data.alpaca.markets/v1beta1/options/snapshots/SPY?feed=indicative&limit=1", needsKey: "ALPACA_SECRET_KEY", file: "src/lib/outside/alpaca.ts", noProbe: "Not probed here: it needs two keys (ALPACA_KEY_ID and ALPACA_SECRET_KEY) sent as headers. The Options page says whether its last read was accepted." },
  { id: "coingecko", name: "CoinGecko", host: "api.coingecko.com", probe: "https://api.coingecko.com/api/v3/ping", needsKey: "COINGECKO_DEMO_API_KEY", keyIn: { header: "x-cg-demo-api-key" }, file: "src/lib/outside/coingecko.ts", everyHours: 12 },
  { id: "nyt", name: "New York Times Article Search", host: "api.nytimes.com", probe: "https://api.nytimes.com/svc/search/v2/articlesearch.json", needsKey: "NYT_API_KEY", file: "src/lib/outside/nyt-news.ts", noProbe: "Not probed: requests are rationed and kept for headlines." },
  { id: "gnews", name: "GNews", host: "gnews.io", probe: "https://gnews.io/api/v4/search", needsKey: "GNEWS_API_KEY", file: "src/lib/outside/gnews-news.ts", noProbe: "Not probed: 100 requests a day, kept for headlines." },
  { id: "guardian", name: "The Guardian Open Platform (headlines)", host: "content.guardianapis.com", probe: "https://content.guardianapis.com/search?page-size=1", needsKey: "GUARDIAN_API_KEY", keyIn: { query: "api-key" }, file: "src/lib/outside/guardian-news.ts", everyHours: 12 },
  { id: "tiingo", name: "Tiingo (research scripts only)", host: "api.tiingo.com", probe: "https://api.tiingo.com/api/test", needsKey: "TIINGO_API_TOKEN", file: "src/lib/outside/tiingo.ts", noProbe: "Not probed by the connection check: its licence is internal use only, so it is asked only by the research history step (switched on by hand), and /api/health?detail=1 says whether a key was found." },
  { id: "census-currentdata", name: "Census Bureau economic indicators (Time Series downloads)", host: "www.census.gov", probe: "https://www.census.gov/econ_getzippedfile/?programCode=RESSALES", needsKey: null, file: "src/lib/outside/census-currentdata.ts", everyHours: 12 },
  { id: "esmis-crop-progress", name: "USDA NASS Crop Progress (weekly report on ESMIS)", host: "esmis.nal.usda.gov", probe: "https://esmis.nal.usda.gov/publication/crop-progress", needsKey: null, file: "src/lib/outside/esmis-crop-progress.ts", everyHours: 12 },
  // Feeds round 2 (2026-12-08): the owner's Quick Stats key. Probe: get_counts (a row count, not the rows) for one narrow query.
  { id: "nass-quickstats", name: "USDA NASS Quick Stats (API, owner's key)", host: "quickstats.nass.usda.gov", probe: "https://quickstats.nass.usda.gov/api/get_counts/?source_desc=SURVEY&commodity_desc=CORN&statisticcat_desc=PRICE%20RECEIVED&agg_level_desc=NATIONAL&year=2025", needsKey: "NASS_API_KEY", keyIn: { query: "key" }, file: "src/lib/nass-quickstats.server.ts", everyHours: 12 },
  { id: "tmdb", name: "TMDB (films now showing and upcoming)", host: "api.themoviedb.org", probe: "https://api.themoviedb.org/3/movie/upcoming?region=US&language=en-US&page=1", needsKey: "TMDB_API_KEY", file: "src/lib/outside/keyed-sources.ts", noProbe: "Not probed here: the key may be a v3 key sent in the address or a v4 token sent as a Bearer header. Its panel says whether its last read was accepted." },
  { id: "cfbd", name: "CollegeFootballData (lines and rankings)", host: "api.collegefootballdata.com", probe: "https://api.collegefootballdata.com/calendar?year={year}", needsKey: "CFBD_API_KEY", file: "src/lib/outside/keyed-sources.ts", noProbe: "Not probed: the key is sent as a Bearer token and the free plan allows 1,000 calls a month, kept for the lines and rankings." },
  // FINRA's OTC weekly summary, keyless since 2026-12-07 (src/lib/outside/finra-ats.ts). Not probed on its own: the
  // short-interest row above already asks api.finra.org, and one reader per host is the rule.
  { id: "finra-otc-weekly", name: "FINRA OTC Transparency (weekly ATS and off-exchange volume)", host: "api.finra.org", probe: "https://api.finra.org/data/group/otcMarket/name/weeklySummary", method: "POST", body: '{"limit":1}', contentType: "application/json", needsKey: null, file: "src/lib/outside/finra-ats.ts", noProbe: "Not probed on its own: the short-interest row above asks the same api.finra.org. Read keyless about 21 times a day (newest published weeks for Tier 1 and Tier 2); its panel on the Stocks tab says when it last read and any pause after a refusal." },
  // ------------------------------------------------------------ rates and the economy
  { id: "fred-api", name: "FRED (official API)", host: "api.stlouisfed.org", probe: "https://api.stlouisfed.org/fred/series/observations?series_id=DGS10&file_type=json&sort_order=desc&limit=1", needsKey: "FRED_API_KEY", keyIn: { query: "api_key" }, file: "src/lib/fred.ts" },
  { id: "fred-csv", name: "FRED (public CSV)", host: "fred.stlouisfed.org", probe: "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10", needsKey: null, file: "src/lib/fred.ts", noProbe: "Not probed (feeds round 2, 2026-12-08): FRED’s public files are on the site’s refused-host list and have not answered this deployment since 2026-12-02; every FRED series is read through the keyed FRED API (api.stlouisfed.org) and src/lib/fred.ts no longer asks this host." },
  { id: "treasury-fiscal", name: "US Treasury Fiscal Data", host: "api.fiscaldata.treasury.gov", probe: "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates?filter=security_desc:eq:Treasury%20Bills&sort=-record_date&page%5Bsize%5D=1", needsKey: null, file: "src/lib/bets.server.ts" },
  { id: "treasury-yields", name: "US Treasury (par yield curve)", host: "home.treasury.gov", probe: "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rate-archives/par-yield-curve-rates-{year}.csv", needsKey: null, file: "src/lib/outside/treasury-yields.ts" },
  { id: "bls", name: "Bureau of Labor Statistics", host: "api.bls.gov", probe: "https://api.bls.gov/publicAPI/v1/timeseries/data/CUUR0000SA0", needsKey: null, file: "src/lib/outside/bls.ts", everyHours: 12 },
  { id: "nyfed-markets", name: "New York Fed (effective fed funds rate)", host: "markets.newyorkfed.org", probe: "https://markets.newyorkfed.org/api/rates/unsecured/effr/last/1.json", needsKey: null, file: "src/lib/outside/fed-futures.ts" },
  { id: "nyfed-nowcast", name: "New York Fed Staff Nowcast", host: "www.newyorkfed.org", probe: "https://www.newyorkfed.org/medialibrary/Research/Interactives/Data/NowCast/data/{quarter}.csv", answers: [200, 404], needsKey: null, file: "src/lib/outside/nowcast-ny.ts" },
  { id: "atlanta-gdpnow", name: "Atlanta Fed GDPNow", host: "www.atlantafed.org", probe: "https://www.atlantafed.org/en/rss/GDPNow", needsKey: null, file: "src/lib/outside/gdpnow.ts" },
  { id: "cleveland-nowcast", name: "Cleveland Fed inflation nowcast", host: "www.clevelandfed.org", probe: "https://www.clevelandfed.org/-/media/files/webcharts/inflationnowcasting/nowcast_month.json", needsKey: null, file: "src/lib/outside/cleveland-nowcast.ts" },
  { id: "fed-board", name: "Federal Reserve Board (FOMC calendar)", host: "www.federalreserve.gov", probe: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", needsKey: null, file: "src/lib/market.functions.ts", everyHours: 6 },
  { id: "freddie-mac", name: "Freddie Mac mortgage rates", host: "www.freddiemac.com", probe: "https://www.freddiemac.com/pmms/docs/PMMS_history.csv", needsKey: null, file: "src/lib/outside/mortgage-rates.ts" },
  { id: "aaa-gas", name: "AAA gas prices", host: "gasprices.aaa.com", probe: "https://gasprices.aaa.com/", needsKey: null, file: "src/lib/outside/gas-prices.ts", everyHours: 12, noProbe: "Not probed (feeds round 2, 2026-12-08): AAA’s page refused this deployment (403) from 2026-12-05 and a refusal is never asked again; gas questions show EIA’s weekly average (through the FRED API) instead." },
  { id: "dol-claims", name: "Labor Department jobless claims", host: "oui.doleta.gov", probe: "https://oui.doleta.gov/unemploy/wkclaims/report.asp", method: "POST", body: "level=us&final_yr={nextYear}&strtdate={year}&enddate={year}&filetype=xml", contentType: "application/x-www-form-urlencoded", needsKey: null, file: "src/lib/outside/jobless-claims.ts", everyHours: 6 },
  { id: "tsa", name: "TSA checkpoint numbers", host: "www.tsa.gov", probe: "https://www.tsa.gov/travel/passenger-volumes", needsKey: null, file: "src/lib/outside/tsa.ts", everyHours: 6 },
  { id: "bea", name: "BEA release dates (no longer asked)", host: "apps.bea.gov", probe: "https://apps.bea.gov/API/signup/release_dates.json", needsKey: null, file: "src/lib/outside/release-calendar.ts" },
  { id: "census", name: "Census Bureau release calendar", host: "www.census.gov", probe: "https://www.census.gov/economic-indicators/calendar-listview.html", needsKey: null, file: "src/lib/outside/release-calendar-read.ts", everyHours: 6 },
  { id: "bank-of-canada", name: "Bank of Canada (no longer asked)", host: "www.bankofcanada.ca", probe: "https://www.bankofcanada.ca/valet/observations/V39079/json?recent=1", needsKey: null, file: "src/lib/outside/central-banks.ts" },
  { id: "ecb", name: "European Central Bank data", host: "data-api.ecb.europa.eu", probe: "https://data-api.ecb.europa.eu/service/data/EST/B.EU000A2X2A25.WT?lastNObservations=1&format=jsondata&detail=dataonly", needsKey: null, file: "src/lib/outside/central-banks.ts" },
  { id: "snb-data", name: "Swiss National Bank (data portal, policy rate)", host: "data.snb.ch", probe: "https://data.snb.ch/api/cube/snbgwdzid/data/csv/en?fromDate={weekAgo}", needsKey: null, file: "src/lib/macro-markets.server.ts" },
  { id: "norges-bank-data", name: "Norges Bank (key policy rate)", host: "data.norges-bank.no", probe: "https://data.norges-bank.no/api/data/IR/B.KPRA.SD.R?format=csv&startPeriod={weekAgo}&locale=en", needsKey: null, file: "src/lib/macro-markets.server.ts" },
  { id: "riksbank-api", name: "Sveriges Riksbank (policy rate)", host: "api.riksbank.se", probe: "https://api.riksbank.se/swea/v1/Observations/Latest/SECBREPOEFF", needsKey: null, file: "src/lib/macro-markets.server.ts" },
  { id: "rba-tables", name: "Reserve Bank of Australia (cash rate, table F1)", host: "www.rba.gov.au", probe: "https://www.rba.gov.au/statistics/tables/csv/f1-data.csv", needsKey: null, file: "src/lib/macro-markets.server.ts" },
  { id: "bank-of-england", name: "Bank of England (rates and yield curves)", host: "www.bankofengland.co.uk", probe: "https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom={boeWeekAgo}&Dateto=now&SeriesCodes=IUDBEDR&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N", needsKey: null, file: "src/lib/outside/central-banks.ts" },
  { id: "eurostat", name: "Eurostat", host: "ec.europa.eu", probe: "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/une_rt_m?geo=EA20&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT&lastTimePeriod=1", needsKey: null, file: "src/lib/outside/world-data.ts" },
  { id: "ons", name: "Office for National Statistics (UK)", host: "www.ons.gov.uk", probe: "https://www.ons.gov.uk/economy/grossdomesticproductgdp/timeseries/ihyq/qna/data", needsKey: null, file: "src/lib/outside/world-data.ts", everyHours: 6 },
  { id: "statcan", name: "Statistics Canada", host: "www150.statcan.gc.ca", probe: "https://www150.statcan.gc.ca/t1/wds/rest/getDataFromVectorsAndLatestNPeriods", method: "POST", body: '[{"vectorId":2062815,"latestN":1}]', contentType: "application/json", needsKey: null, file: "src/lib/outside/world-data.ts" },
  { id: "world-bank", name: "World Bank", host: "api.worldbank.org", probe: "https://api.worldbank.org/v2/country/US/indicator/NY.GDP.MKTP.KD.ZG?format=json&mrv=1", needsKey: null, file: "src/lib/outside/world-data.ts" },
  { id: "owid-energy", name: "Our World in Data (world oil and gas production)", host: "ourworldindata.org", probe: "https://ourworldindata.org/grapher/fossil-fuels.csv?fuel=oil&metric=production&per_capita=total&v=1&csvType=full&useColumnShortNames=true", needsKey: null, file: "src/lib/outside/owid.ts", everyHours: 24 },
  { id: "treasurydirect", name: "TreasuryDirect (auction results and upcoming auctions)", host: "www.treasurydirect.gov", probe: "https://www.treasurydirect.gov/TA_WS/securities/upcoming?format=json", needsKey: null, file: "src/lib/outside/rates-feeds.ts" },
  // Feeds round 2 (2026-12-08): market-wide context, read by the collector's "market wide feeds" step (market-wide.server.ts).
  { id: "ofr-fsi", name: "Office of Financial Research (Financial Stress Index)", host: "www.financialresearch.gov", probe: "https://www.financialresearch.gov/financial-stress-index/", needsKey: null, file: "src/lib/market-wide.server.ts", everyHours: 12 },
  { id: "ofr-api", name: "Office of Financial Research (Short-term Funding Monitor API)", host: "data.financialresearch.gov", probe: "https://data.financialresearch.gov/v1/metadata/mnemonics?dataset=mmf", needsKey: null, file: "src/lib/market-wide.server.ts", everyHours: 12 },
  { id: "bis-stats", name: "Bank for International Settlements (central bank policy rates)", host: "stats.bis.org", probe: "https://stats.bis.org/api/v1/data/WS_CBPOL/D.US?lastNObservations=1&format=csv&detail=dataonly", needsKey: null, file: "src/lib/market-wide.server.ts", everyHours: 12 },
  // The index is one xlsx file; only the status is read, and it is checked at most once a day.
  { id: "dallas-fed", name: "Dallas Fed Weekly Economic Index", host: "www.dallasfed.org", probe: "https://www.dallasfed.org/-/media/documents/research/wei/weekly-economic-index.xlsx", needsKey: null, file: "src/lib/outside/activity-feeds.ts", everyHours: 24 },
  { id: "chicago-fed", name: "Chicago Fed (NFCI and CARTS)", host: "api.data.chicagofed.org", probe: "https://api.data.chicagofed.org/CARTS/recent_monthly_values.csv", needsKey: null, file: "src/lib/outside/chicago-fed.ts" },

  // ------------------------------------------------------------ weather and the natural world
  { id: "open-meteo", name: "Open-Meteo (forecast models)", host: "api.open-meteo.com", probe: "https://api.open-meteo.com/v1/forecast?latitude=40.71&longitude=-74.01&daily=temperature_2m_max&forecast_days=1", needsKey: null, file: "src/lib/outside/weather-models.ts" },
  { id: "open-meteo-ensemble", name: "Open-Meteo (ensembles)", host: "ensemble-api.open-meteo.com", probe: "https://ensemble-api.open-meteo.com/v1/ensemble?latitude=40.71&longitude=-74.01&daily=temperature_2m_max&models=gfs_seamless&forecast_days=1", needsKey: null, file: "src/lib/outside/weather-models.ts" },
  { id: "open-meteo-previous", name: "Open-Meteo (previous runs)", host: "previous-runs-api.open-meteo.com", probe: "https://previous-runs-api.open-meteo.com/v1/forecast?latitude=40.71&longitude=-74.01&hourly=temperature_2m_previous_day1&past_days=1&forecast_days=1", needsKey: null, file: "src/lib/weather.functions.ts" },
  { id: "nws", name: "National Weather Service", host: "api.weather.gov", probe: "https://api.weather.gov/points/40.71,-74.01", ua: "PulseDesk/1.0 (research)", needsKey: null, file: "src/lib/outside/nws.ts" },
  { id: "acis", name: "ACIS station history (NOAA regional climate centers)", host: "data.rcc-acis.org", probe: "https://data.rcc-acis.org/StnData", method: "POST", body: '{"sid":"KNYC","sdate":"{weekAgo}","edate":"{today}","elems":[{"name":"maxt"}]}', contentType: "application/json", needsKey: null, file: "src/lib/outside/climatology.ts" },
  { id: "nhc", name: "National Hurricane Center", host: "www.nhc.noaa.gov", probe: "https://www.nhc.noaa.gov/CurrentStorms.json", needsKey: null, file: "src/lib/outside/hurricanes.ts" },
  { id: "usgs", name: "USGS earthquakes", host: "earthquake.usgs.gov", probe: "https://earthquake.usgs.gov/fdsnws/event/1/count?format=geojson&minmagnitude=7", needsKey: null, file: "src/lib/outside/usgs-quakes.ts" },
  { id: "cdc", name: "CDC NNDSS weekly counts", host: "data.cdc.gov", probe: "https://data.cdc.gov/resource/x9gk-5huc.json?$limit=1", needsKey: null, file: "src/lib/outside/cdc-counts.ts" },
  { id: "launch-library", name: "Launch Library 2 (The Space Devs)", host: "ll.thespacedevs.com", probe: "https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=1&mode=list", needsKey: null, file: "src/lib/outside/launches.ts", everyHours: 6 },
  { id: "aviation-weather", name: "Aviation Weather Center (METARs)", host: "aviationweather.gov", probe: "https://aviationweather.gov/api/data/metar?ids=KNYC&format=json&hours=1", needsKey: null, file: "src/lib/outside/metar.ts" },
  { id: "ncei", name: "NOAA NCEI (daily summaries and climate normals)", host: "www.ncei.noaa.gov", probe: "https://www.ncei.noaa.gov/access/services/data/v1?dataset=daily-summaries&stations=USW00094728&dataTypes=TMAX&startDate={weekAgo}&endDate={today}&format=json&units=standard", needsKey: null, file: "src/lib/outside/ncei-daily.ts" },
  { id: "spc", name: "NOAA Storm Prediction Center (storm reports)", host: "www.spc.noaa.gov", probe: "https://www.spc.noaa.gov/climo/reports/yesterday.csv", needsKey: null, file: "src/lib/outside/hazard-feeds.ts" },
  { id: "swpc", name: "NOAA Space Weather Prediction Center", host: "services.swpc.noaa.gov", probe: "https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json", needsKey: null, file: "src/lib/outside/hazard-feeds.ts" },
  { id: "fema", name: "OpenFEMA (disaster declarations)", host: "www.fema.gov", probe: "https://www.fema.gov/api/open/v2/DisasterDeclarationsSummaries?$select=disasterNumber&$top=1", needsKey: null, file: "src/lib/outside/hazard-feeds.ts" },
  // The 6-10 and 8-14 day outlooks are KML files of about 1 MB; the probe asks one of them at most once a day.
  { id: "cpc", name: "NOAA Climate Prediction Center (6-10 and 8-14 day outlooks)", host: "www.cpc.ncep.noaa.gov", probe: "https://www.cpc.ncep.noaa.gov/products/predictions/610day/610temp_latest.kml", needsKey: null, file: "src/lib/outside/cpc-outlooks.ts", everyHours: 24 },
  { id: "noaa-tides", name: "NOAA Tides & Currents (water levels)", host: "api.tidesandcurrents.noaa.gov", probe: "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=water_level&station=8518750&date=latest&datum=MLLW&units=english&time_zone=gmt&format=json&application=PulseDesk", needsKey: null, file: "src/lib/outside/tides.ts" },

  // ------------------------------------------------------------ sports
  { id: "espn-site", name: "ESPN (scoreboards)", host: "site.api.espn.com", probe: "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard", needsKey: null, file: "src/lib/outside/espn.ts", noProbe: "Not probed (feeds round 2, 2026-12-08): ESPN refuses this site (403 to its robots file and API), and the site never asks a refusing host again. Nothing reads it." },
  { id: "espn-core", name: "ESPN (predictor and odds)", host: "sports.core.api.espn.com", probe: "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl", needsKey: null, file: "src/lib/outside/espn.ts", noProbe: "Not probed (feeds round 2, 2026-12-08): ESPN refuses this site (403 to its robots file and API), and the site never asks a refusing host again. Nothing reads it." },
  { id: "nflverse", name: "nflverse game data (GitHub)", host: "raw.githubusercontent.com", probe: "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv", needsKey: null, file: "src/lib/outside/nfl-lines.ts" },
  // Release files are megabytes; only the status is read, and it is checked at most once a day.
  { id: "nflverse-releases", name: "nflverse release files (GitHub: snaps, player stats, Next Gen)", host: "github.com", probe: "https://github.com/nflverse/nflverse-data/releases/download/nextgen_stats/ngs_passing.csv.gz", needsKey: null, file: "src/lib/outside/nflverse-usage.ts", everyHours: 24 },
  // Free sources round 6 (2026-12-26; src6/exam-injuries.server.ts): the props gate's exam weeks' injury lists, read by the
  // collector's "nfl injury" step once a completed exam week is missing (one read a week), after the freeze, switch-guarded.
  { id: "nflverse-exam-injuries", name: "nflverse injury report for the props gate's exam weeks (GitHub release file)", host: "github.com", probe: "https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_2026.csv.gz", needsKey: null, file: "src/lib/src6/exam-injuries.server.ts", noProbe: "Not probed: the host is probed by the nflverse release files row; the file is read once a completed exam week is missing (one read a week), the first read is the dry route /api/jobs?mode=src6-exam-injuries&dry=1, and every read shares the nflverse readers' one-day pause after a refusal." },
  { id: "nhl", name: "NHL schedule API", host: "api-web.nhle.com", probe: "https://api-web.nhle.com/v1/schedule/{today}", needsKey: null, file: "src/lib/outside/hockey-model.ts" },
  { id: "moneypuck", name: "MoneyPuck", host: "moneypuck.com", probe: "https://moneypuck.com/", needsKey: null, file: "src/lib/outside/hockey-model.ts", everyHours: 12 },
  { id: "dratings", name: "DRatings", host: "www.dratings.com", probe: "https://www.dratings.com/predictor/nba-basketball-predictions/", needsKey: null, file: "src/lib/outside/basketball-model.ts", everyHours: 12 },
  { id: "barttorvik", name: "Bart Torvik (college basketball; no longer asked)", host: "barttorvik.com", probe: "https://barttorvik.com/{hoopsSeason}_super_sked.json", needsKey: null, file: "src/lib/outside/college-hoops.ts" },
  { id: "clubelo", name: "ClubElo", host: "clubelo.com", probe: "https://clubelo.com/Fixtures", needsKey: null, file: "src/lib/outside/clubelo.ts", everyHours: 6 },
  { id: "football-data", name: "Football-Data.co.uk", host: "football-data.co.uk", probe: "https://football-data.co.uk/fixtures.csv", needsKey: null, file: "src/lib/outside/soccer-odds.ts" },
  { id: "tennis-abstract", name: "Tennis Abstract (Elo)", host: "tennisabstract.com", probe: "https://tennisabstract.com/reports/atp_elo_ratings.html", needsKey: null, file: "src/lib/outside/tennis-elo.ts", everyHours: 12 },
  { id: "jolpica", name: "Jolpica F1 (Ergast)", host: "api.jolpi.ca", probe: "https://api.jolpi.ca/ergast/f1/current.json", needsKey: null, file: "src/lib/outside/motorsport.ts" },

  // ------------------------------------------------------------ culture, tech and news
  { id: "apple-charts", name: "Apple App Store charts", host: "rss.marketingtools.apple.com", probe: "https://rss.marketingtools.apple.com/api/v2/us/apps/top-free/50/apps.json", needsKey: null, file: "src/lib/outside/app-ranks.ts" },
  { id: "netflix", name: "Netflix Top 10", host: "www.netflix.com", probe: "https://www.netflix.com/tudum/top10/data/all-weeks-global.tsv", needsKey: null, file: "src/lib/outside/netflix-top10.ts" },
  { id: "steam-api", name: "Steam (player counts)", host: "api.steampowered.com", probe: "https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=730", needsKey: null, file: "src/lib/outside/steam-charts.ts" },
  { id: "steam-store", name: "Steam store search", host: "store.steampowered.com", probe: "https://store.steampowered.com/api/storesearch/?cc=us&l=en&term=portal", needsKey: null, file: "src/lib/outside/steam-charts.ts" },
  { id: "box-office-mojo", name: "Box Office Mojo", host: "www.boxofficemojo.com", probe: "https://www.boxofficemojo.com/year/{year}/", needsKey: null, file: "src/lib/outside/box-office.ts", everyHours: 12 },
  { id: "rotten-tomatoes", name: "Rotten Tomatoes", host: "www.rottentomatoes.com", probe: "https://www.rottentomatoes.com/search?search=dune", needsKey: null, file: "src/lib/outside/rotten-tomatoes.ts", everyHours: 12 },
  { id: "kworb", name: "Kworb (Spotify charts)", host: "kworb.net", probe: "https://kworb.net/spotify/country/us_daily.html", needsKey: null, file: "src/lib/outside/charts.ts", everyHours: 12 },
  { id: "billboard", name: "Billboard charts", host: "www.billboard.com", probe: "https://www.billboard.com/charts/hot-100/", needsKey: null, file: "src/lib/outside/charts.ts", everyHours: 12 },
  { id: "lmarena-dataset", name: "LMArena leaderboard (Hugging Face datasets server)", host: "datasets-server.huggingface.co", probe: "https://datasets-server.huggingface.co/filter?dataset=lmarena-ai/leaderboard-dataset&config=text&split=latest&where=%22category%22%3D'overall'&offset=0&length=1", needsKey: null, file: "src/lib/outside/ai-leaderboard.ts" },
  { id: "huggingface", name: "Hugging Face model list", host: "huggingface.co", probe: "https://huggingface.co/api/models?author=moonshotai&sort=createdAt&direction=-1&limit=1", needsKey: null, file: "src/lib/outside/ai-releases.ts" },
  // The notable-models CSV is about 2.3 MB and changes weekly; only the status is read, at most once a day.
  { id: "epoch", name: "Epoch AI (notable AI models)", host: "epoch.ai", probe: "https://epoch.ai/data/notable_ai_models.csv", needsKey: null, file: "src/lib/outside/ai-attention.ts", everyHours: 24 },
  { id: "openfda", name: "openFDA (drug approvals and recalls)", host: "api.fda.gov", probe: "https://api.fda.gov/drug/enforcement.json?sort=report_date:desc&limit=1", needsKey: null, file: "src/lib/outside/health-signals.ts" },
  { id: "openrouter-api", name: "OpenRouter model list", host: "openrouter.ai", probe: "https://openrouter.ai/api/v1/models", needsKey: null, file: "src/lib/outside/ai-releases.ts" },
  { id: "anthropic-docs", name: "Anthropic models page", host: "platform.claude.com", probe: "https://platform.claude.com/docs/en/models/overview", needsKey: null, file: "src/lib/outside/ai-releases.ts", everyHours: 6 },
  { id: "xai-docs", name: "xAI models page", host: "docs.grok.com", probe: "https://docs.grok.com/developers/models", needsKey: null, file: "src/lib/outside/ai-releases.ts", everyHours: 6 },
  { id: "hn-algolia", name: "Hacker News search (Algolia)", host: "hn.algolia.com", probe: "https://hn.algolia.com/api/v1/search_by_date?query=openai&hitsPerPage=1", needsKey: null, file: "src/lib/outside/hackernews.ts" },
  { id: "votehub", name: "VoteHub polls", host: "polling.votehub.com", probe: "https://polling.votehub.com/polls?poll_type=approval&from_date={weekAgo}&limit=1", needsKey: null, file: "src/lib/outside/polls-api.ts" },
  { id: "wikipedia", name: "Wikipedia (poll tables)", host: "en.wikipedia.org", probe: "https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=opinion%20polling&srlimit=1&format=json", needsKey: null, file: "src/lib/outside/wikipedia-polls.ts" },
  { id: "google-news", name: "Google News RSS", host: "news.google.com", probe: "https://news.google.com/rss/search?q=federal%20reserve%20when:14d&hl=en-US&gl=US&ceid=US:en", needsKey: null, file: "src/lib/outside/google-news.server.ts", noProbe: "Not probed: one reader per host (media5). The probe asked every 30 minutes on top of four readers and the host answered 429 on 2026-12-08 (and again on 12-15 and 12-22). The shared reader's own state (paused until, used today of its cap) is on Data status under request budgets." },
  { id: "cbs-fantasy-news", name: "CBS Sports fantasy news (sitemap and player updates)", host: "www.cbssports.com", probe: "https://www.cbssports.com/news-fantasy-sitemap.xml", needsKey: null, file: "src/lib/nfl-role-news.server.ts", noProbe: "Not probed: one reader per host. The collector reads the sitemap at most every 30 minutes and a few item pages a run, pauses the host for good on any refusal, and the NFL tab's role-news list says when it last read." },
  { id: "bing-news", name: "Bing News RSS", host: "www.bing.com", probe: "https://www.bing.com/news/search?q=federal%20reserve&format=rss", needsKey: null, file: "src/lib/outside/news-feeds.ts" },
  { id: "cnbc", name: "CNBC RSS", host: "search.cnbc.com", probe: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114", needsKey: null, file: "src/lib/outside/news-feeds.ts" },
  { id: "bbc", name: "BBC Business RSS", host: "feeds.bbci.co.uk", probe: "https://feeds.bbci.co.uk/news/business/rss.xml", ua: MOZ, needsKey: null, file: "src/lib/market.functions.ts" },

  // ------------------------------------------------------------ free-data sweep, 2026-12-06 (new hosts only; the
  // sweep's other readers ask hosts already listed above: BLS, Treasury Fiscal Data, the New York Fed, the Fed Board,
  // CPC, CFTC, Kraken Futures, OKX, Polymarket, GitHub and Nasdaq Trader; EIA-930 uses the EIA row and its key)
  { id: "coinpaprika", name: "CoinPaprika (global crypto market figures)", host: "api.coinpaprika.com", probe: "https://api.coinpaprika.com/v1/global", needsKey: null, file: "src/lib/outside/crypto-sweep.ts", everyHours: 6 },
  { id: "drought-monitor", name: "US Drought Monitor statistics", host: "usdmdataservices.unl.edu", probe: "https://usdmdataservices.unl.edu/api/USStatistics/GetDroughtSeverityStatisticsByAreaPercent?aoi=us&startdate=11/1/{year}&enddate=11/8/{year}&statisticsType=1", needsKey: null, file: "src/lib/outside/weather-sweep.ts", everyHours: 12 },

  // ------------------------------------------------------------ free-data sweep 2, 2026-12-06 (new hosts only; the
  // sweep's other readers ask hosts already listed above: Treasury Fiscal Data (interest expense, average rates),
  // CFTC (Traders in Financial Futures), Deribit (dated futures) and OKX (liquidations))
  { id: "defillama-stablecoins", name: "DefiLlama (stablecoin supply)", host: "stablecoins.llama.fi", probe: "https://stablecoins.llama.fi/stablecoinchains", needsKey: null, file: "src/lib/outside/crypto-sweep2.ts", everyHours: 6 },
  { id: "defillama-api", name: "DefiLlama (chains and DEX volume)", host: "api.llama.fi", probe: "https://api.llama.fi/v2/chains", needsKey: null, file: "src/lib/outside/crypto-sweep2.ts", everyHours: 6 },
  // ------------------------------------------------------------ crypto drivers, 2026-12-06 (new hosts only; the drivers
  // panel's other readers ask hosts already listed: Coinbase, OKX, Deribit, DefiLlama, alternative.me, Yahoo, CoinPaprika)
  { id: "github-api", name: "GitHub REST API (each coin's repositories: weekly commits, contributors, stars, pull requests, issues, releases)", host: "api.github.com", probe: "https://api.github.com/rate_limit", needsKey: null, file: "src/lib/crypto-dev.server.ts", everyHours: 24 },
  { id: "npm-downloads", name: "npm download counts (developer kits each coin's project publishes)", host: "api.npmjs.org", probe: "https://api.npmjs.org/downloads/point/last-week/ethers", needsKey: null, file: "src/lib/crypto-dev.server.ts", everyHours: 24 },
  { id: "ultrasound-money", name: "ultrasound.money (ether supply: burn against issuance)", host: "ultrasound.money", probe: "https://ultrasound.money/api/v2/fees/supply-over-time", needsKey: null, file: "src/lib/crypto-drivers.server.ts", everyHours: 24 },
  { id: "umich-sca", name: "University of Michigan Surveys of Consumers", host: "www.sca.isr.umich.edu", probe: "https://www.sca.isr.umich.edu/files/tbmics.csv", needsKey: null, file: "src/lib/outside/macro-sweep2.ts", everyHours: 12 },
  { id: "cpc-teleconnections", name: "NOAA CPC daily AO and NAO with GFS forecasts", host: "ftp.cpc.ncep.noaa.gov", probe: "https://ftp.cpc.ncep.noaa.gov/cwlinks/norm.daily.ao.gfs.z1000.120days.csv", needsKey: null, file: "src/lib/outside/weather-sweep2.ts", everyHours: 12 },
  { id: "nohrsc", name: "NOAA NOHRSC national snow analysis", host: "www.nohrsc.noaa.gov", probe: "https://www.nohrsc.noaa.gov/nsa/", needsKey: null, file: "src/lib/outside/weather-sweep2.ts", everyHours: 12 },
  { id: "house-floor", name: "US House floor schedule (docs.house.gov)", host: "docs.house.gov", probe: "https://docs.house.gov/floor/", needsKey: null, file: "src/lib/outside/politics-sweep2.ts", everyHours: 6 },
  // Politicians' trades (2026-12-07): the House Clerk's yearly index and each Periodic Transaction Report PDF, and the
  // public-domain congress-legislators files for members and committee seats. Non-commercial use only (5 U.S.C. 13107).
  { id: "house-ptr", name: "US House financial disclosures (periodic transaction reports)", host: "disclosures-clerk.house.gov", probe: "https://disclosures-clerk.house.gov/public_disc/financial-pdfs/{year}FD.zip", needsKey: null, file: "src/lib/congress-trades.server.ts", noProbe: "Not probed: the collector reads this host's index once a day and each new report once, pauses itself for a day after any refusal, and the Politicians' trades section says when the index was last read." },
  { id: "senate-ptr", name: "US Senate eFD periodic transaction reports (owner accepted the agreement, 2026-12-14)", host: "efdsearch.senate.gov", probe: "https://efdsearch.senate.gov/search/home/", needsKey: null, file: "src/lib/senate-trades.server.ts", noProbe: "Not probed: the Senate reader is the only client of this host (one reader per host); it runs once a day from senate-ptr.yml on the deployed server and holds itself after any refusal until a person clears it." },
  { id: "congress-legislators", name: "congress-legislators (members and committee seats, GitHub)", host: "raw.githubusercontent.com", probe: "https://raw.githubusercontent.com/unitedstates/congress-legislators/gh-pages/committees-current.json", needsKey: null, file: "src/lib/congress-trades.server.ts", noProbe: "Not probed: the same host is already probed by the nflverse entry; the collector reads these files once a day and the section says when." },
  { id: "espn-fpi", name: "ESPN Football Power Index", host: "site.web.api.espn.com", probe: "https://site.web.api.espn.com/apis/fitt/v3/sports/football/nfl/powerindex?region=us&lang=en", needsKey: null, file: "src/lib/outside/nfl-sweep2.ts", everyHours: 6, noProbe: "Not probed (feeds round 2, 2026-12-08): ESPN refuses this site (403 to its robots file and API), and the site never asks a refusing host again. Nothing reads it." },
  { id: "clinicaltrials", name: "ClinicalTrials.gov (phase 3 trials finishing soon)", host: "clinicaltrials.gov", probe: "https://clinicaltrials.gov/api/v2/studies?pageSize=1&fields=NCTId", needsKey: null, file: "src/lib/outside/stocks-sweep2.ts", everyHours: 6 },
  { id: "usaspending", name: "USAspending.gov (new federal contracts)", host: "api.usaspending.gov", probe: "https://api.usaspending.gov/api/v2/references/toptier_agencies/", needsKey: null, file: "src/lib/outside/stocks-sweep2.ts", everyHours: 12 },

  // ------------------------------------------------------------ free-source sweep 3, 2026-12-07 (new hosts only; the
  // data-quality cross-checks read hosts already listed: Coinbase, Yahoo, the ECB and Alpaca)
  { id: "fdic", name: "FDIC BankFind Suite (bank failures, industry totals)", host: "api.fdic.gov", probe: "https://api.fdic.gov/banks/failures?limit=1&fields=NAME,FAILDATE", needsKey: null, file: "src/lib/outside/fdic.ts", everyHours: 12 },
  // ------------------------------------------------------------ Fed and money markets, factor returns, 2026-12-07 (the
  // New York Fed and Board hosts are already probed above; the Ken French library is new to the site's server)
  { id: "nyfed-money", name: "New York Fed (a year of reference rates and repo results, SOMA history)", host: "markets.newyorkfed.org", probe: "https://markets.newyorkfed.org/api/soma/summary.json", needsKey: null, file: "src/lib/fed-money.server.ts", noProbe: "Not probed: the same host is probed by the effective fed funds entry, and this reader shares that host's pause record." },
  { id: "fed-board-ddp", name: "Federal Reserve Board Data Download Program (H.4.1 and H.8)", host: "www.federalreserve.gov", probe: "https://www.federalreserve.gov/datadownload/Output.aspx?rel=H41&series=f52e72511be65e16f71d4f5858951312&lastobs=1&from=&to=&filetype=csv&label=include&layout=seriescolumn&type=package", needsKey: null, file: "src/lib/fed-money.server.ts", noProbe: "Not probed: the same host is probed by the FOMC calendar entry, and this reader shares the H.10 feed's pause record for the host." },
  { id: "ken-french", name: "Kenneth R. French data library (factor returns)", host: "mba.tuck.dartmouth.edu", probe: "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Momentum_Factor_CSV.zip", needsKey: null, file: "src/lib/outside/french-factors.ts", everyHours: 12 },

  // ------------------------------------------------------------ global macro, 2026-12-07 (OpenBB's keyless providers,
  // read directly: OECD, IMF PortWatch, JODI; the IMF's own site refused the first request and TMX's terms forbid reuse)
  { id: "oecd-sdmx", name: "OECD SDMX API (leading indicators, unemployment, consumer prices)", host: "sdmx.oecd.org", probe: "https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI,/USA.M.LI...AA...H?startPeriod={monthsAgo3}&format=csvfile", ua: "PulseDesk/1.0 (personal research)", needsKey: null, file: "src/lib/outside/oecd.ts", everyHours: 24 },
  { id: "imf-portwatch", name: "IMF PortWatch (daily chokepoint transits, ArcGIS layer)", host: "services9.arcgis.com", probe: "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query?where=1%3D1&outFields=date&returnGeometry=false&resultRecordCount=1&f=json", needsKey: null, file: "src/lib/outside/portwatch.ts", everyHours: 12 },
  { id: "jodi", name: "JODI-Oil World Database (monthly oil files)", host: "www.jodidata.org", probe: "https://www.jodidata.org/oil/database/data-downloads.aspx", needsKey: null, file: "src/lib/outside/jodi.ts", everyHours: 24 },
  // ------------------------------------------------------------ Commodities round 2, 2026-12-07: monthly world prices
  { id: "world-bank-cmo-page", name: "World Bank commodity markets page (link to the Pink Sheet file)", host: "www.worldbank.org", probe: "https://www.worldbank.org/en/research/commodity-markets", needsKey: null, file: "src/lib/commodities.server.ts", everyHours: 24 },
  { id: "world-bank-pink", name: "World Bank Pink Sheet monthly prices (xlsx)", host: "thedocs.worldbank.org", probe: "https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Historical-Data-Monthly.xlsx", needsKey: null, file: "src/lib/outside/world-prices.ts", noProbe: "Not probed: a 590 KB workbook whose address changes each year; the site reads it once a month through the link on the World Bank's page, which is probed above." },
  // USDA cash prices (2026-12-07, mars-cash.server.ts): the keyless Livestock Mandatory Reporting data mart; one reader.
  { id: "usda-mpr-datamart", name: "USDA AMS Livestock Mandatory Reporting data mart (cash cattle, hogs, beef, pork, dairy)", host: "mpr.datamart.ams.usda.gov", probe: "https://mpr.datamart.ams.usda.gov/ws/report/v1/hogs/LM_HG201?filter=%7B%22filters%22%3A%5B%7B%22fieldName%22%3A%22Report%20date%22%2C%22operatorType%22%3A%22EQUAL%22%2C%22values%22%3A%5B%2212%2F07%2F2026%22%5D%7D%5D%7D", needsKey: null, file: "src/lib/mars-cash.server.ts", everyHours: 12 },
  { id: "fao-ffpi", name: "FAO Food Price Index (monthly CSV)", host: "www.fao.org", probe: "https://www.fao.org/media/docs/worldfoodsituationlibraries/wfs-library/food_price_indices_data.csv", needsKey: null, file: "src/lib/outside/world-prices.ts", everyHours: 24 },
  { id: "imf-datamapper", name: "IMF DataMapper API (World Economic Outlook)", host: "www.imf.org", probe: "https://www.imf.org/external/datamapper/api/v1/NGDP_RPCH", needsKey: null, file: "src/lib/global-macro.server.ts", noProbe: "Not probed and not read: www.imf.org answered 403 to this site's first request on 2026-12-07, so the World Economic Outlook figures are left out rather than read from another host." },
  // Sentiment gauges (2026-12-07, sentiment-gauges.server.ts). The Cboe indexes come through the Yahoo chart reader above.
  { id: "nyfed-sce", name: "New York Fed Survey of Consumer Expectations (households expecting stocks to rise)", host: "www.newyorkfed.org", probe: "https://www.newyorkfed.org/medialibrary/interactives/sce/sce/downloads/data/frbny-sce-data.xlsx", needsKey: null, file: "src/lib/sentiment-gauges.server.ts", noProbe: "Not probed: a 1.3 MB workbook read once a day at most; the same host is probed by the Staff Nowcast entry, and the reader pauses itself for a day after any refusal." },
  { id: "mastodon-tags", name: "Mastodon (mastodon.social public tag counts)", host: "mastodon.social", probe: "https://mastodon.social/api/v1/timelines/tag/StockMarket?limit=1", needsKey: null, file: "src/lib/sentiment-gauges.server.ts", everyHours: 6 },
  // ------------------------------------------------------------ news pipeline, 2026-12-07 (media round 2: press releases,
  // regulators, markets and crypto feeds; robots.txt read for each; the pipeline is each host's only reader and pauses a
  // refused host until a person clears it; probed at most every six hours so the check adds little to the feed's own reads)
  { id: "globenewswire", name: "GlobeNewswire press releases (RSS)", host: "www.globenewswire.com", probe: "https://www.globenewswire.com/RssFeed/orgclass/1/feedTitle/GlobeNewswire%20-%20News%20about%20Public%20Companies", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 6, noProbe: "Not probed (feeds round 2, 2026-12-08): GlobeNewswire refused the news pipeline (403) on 2026-12-07 and a refusal is never asked again." },
  { id: "prnewswire", name: "PR Newswire press releases (RSS)", host: "www.prnewswire.com", probe: "https://www.prnewswire.com/rss/news-releases-list.rss", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 6 },
  { id: "fda-rss", name: "FDA press announcements and MedWatch alerts (RSS)", host: "www.fda.gov", probe: "https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/press-releases/rss.xml", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 6 },
  { id: "ftc-rss", name: "FTC press releases (RSS)", host: "www.ftc.gov", probe: "https://www.ftc.gov/feeds/press-release.xml", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 6, noProbe: "Not probed (feeds round 2, 2026-12-08): ftc.gov answers every automated request, robots.txt included, with a blank 404 page; the feed was taken out of the news pipeline." },
  { id: "doj-rss", name: "Justice Department press releases (RSS)", host: "www.justice.gov", probe: "https://www.justice.gov/news/rss?type=press_release&m=1", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 6 },
  { id: "war-contracts", name: "Department of War daily contracts (RSS)", host: "www.war.gov", probe: "https://www.war.gov/DesktopModules/ArticleCS/RSS.ashx?ContentType=400&Site=945&max=10", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 6 },
  { id: "nasa-rss", name: "NASA news releases (RSS)", host: "www.nasa.gov", probe: "https://www.nasa.gov/news-release/feed/", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 6 },
  // The event cards' general-news feeds (bet-media/sources.ts): only the ones switched on are listed here, so nothing else is probed.
  { id: "whitehouse-rss", name: "White House news (RSS)", host: "www.whitehouse.gov", probe: "https://www.whitehouse.gov/news/feed/", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 6 },
  { id: "fed-press-rss", name: "Federal Reserve press releases (RSS)", host: "www.federalreserve.gov", probe: "https://www.federalreserve.gov/feeds/press_all.xml", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 6 },
  { id: "speaker-rss", name: "Speaker of the House press (RSS)", host: "www.speaker.gov", probe: "https://www.speaker.gov/feed/", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 6 },
  { id: "cdc-newsroom-rss", name: "CDC newsroom (syndication feed)", host: "tools.cdc.gov", probe: "https://tools.cdc.gov/api/v2/resources/media/132608.rss", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 12 },
  { id: "senate-votes", name: "U.S. Senate roll-call votes (XML, sources2)", host: "www.senate.gov", probe: "https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_{senateCongress}_{senateSession}.xml", needsKey: null, file: "src/lib/sources2.server.ts", everyHours: 12 },
  { id: "house-votes", name: "U.S. House roll-call votes (Office of the Clerk XML, sources2 round 2)", host: "clerk.house.gov", probe: "https://clerk.house.gov/evs/{year}/roll001.xml", needsKey: null, file: "src/lib/sources2.server.ts", everyHours: 6 },
  { id: "coinmetrics-community", name: "Coin Metrics Community (bitcoin and ether on-chain figures; CC BY-NC 4.0, sources2 round 2)", host: "community-api.coinmetrics.io", probe: "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=CapMVRVCur&frequency=1d&page_size=1", needsKey: null, file: "src/lib/sources2.server.ts", everyHours: 24 },
  { id: "cftc-press-rss", name: "CFTC press releases (RSS)", host: "www.cftc.gov", probe: "https://www.cftc.gov/RSS/RSSGP/rssgp.xml", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 12 },
  { id: "boe-news-rss", name: "Bank of England news (RSS; personal, non-commercial use)", host: "www.bankofengland.co.uk", probe: "https://www.bankofengland.co.uk/rss/news", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 12 },
  { id: "globalvoices-rss", name: "Global Voices (RSS; Creative Commons Attribution)", host: "globalvoices.org", probe: "https://globalvoices.org/feed/", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 12 },
  // owneryes 2026-12-14: switched on by the owner (personal, non-commercial).
  { id: "propublica-rss", name: "ProPublica (RSS; behind the non-commercial switch)", host: "www.propublica.org", probe: "https://www.propublica.org/feeds/propublica/main", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 12 },
  { id: "conversation-atom", name: "The Conversation US (Atom; behind the non-commercial switch)", host: "theconversation.com", probe: "https://theconversation.com/us/articles.atom", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 12 },
  { id: "voa-usa-rss", name: "Voice of America USA (RSS; stale since 2025-03, behind the non-commercial switch)", host: "www.voanews.com", probe: "https://www.voanews.com/api/zqboml-vomx-tpeivmy", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 24 },
  { id: "yahoo-sports-rss", name: "Yahoo Sports (RSS; shown as provided, behind the non-commercial switch)", host: "sports.yahoo.com", probe: "https://sports.yahoo.com/rss/", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 6 },
  // media1 2026-12-21: politics feeds for the event cards (Pew read behind the non-commercial switch; Ballotpedia and Emerson wait for the owner).
  { id: "pew-research-rss", name: "Pew Research Center (RSS; licensed for RSS use with attribution, behind the non-commercial switch)", host: "www.pewresearch.org", probe: "https://www.pewresearch.org/feed/", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 24 },
  { id: "ballotpedia-news-rss", name: "Ballotpedia News (RSS; off until the owner names it in BET_NEWS_ON)", host: "news.ballotpedia.org", probe: "https://news.ballotpedia.org/feed/", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 24 },
  { id: "emerson-polls-rss", name: "Emerson College Polling releases (RSS; off until the owner names it in BET_NEWS_ON)", host: "emersoncollegepolling.com", probe: "https://emersoncollegepolling.com/feed/", needsKey: null, file: "src/lib/bet-media/media.server.ts", everyHours: 24 },
  { id: "federal-register", name: "Federal Register API (documents)", host: "www.federalregister.gov", probe: "https://www.federalregister.gov/api/v1/documents.json?per_page=1&order=newest", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 6 },
  { id: "ecb-press", name: "European Central Bank press (RSS)", host: "www.ecb.europa.eu", probe: "https://www.ecb.europa.eu/rss/press.html", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 6 },
  { id: "bis-press", name: "BIS press releases (RSS)", host: "www.bis.org", probe: "https://www.bis.org/doclist/all_pressrels.rss", needsKey: null, file: "src/lib/news-pipeline.server.ts", noProbe: "Not probed: one reader per host (media5). The news pipeline reads the feed at most every 4 hours and its sources table says when it last read." },
  { id: "rba-media", name: "Reserve Bank of Australia media releases (RSS)", host: "www.rba.gov.au", probe: "https://www.rba.gov.au/rss/rss-cb-media-releases.xml", needsKey: null, file: "src/lib/news-pipeline.server.ts", noProbe: "Not probed: one reader per host (media5). The news pipeline reads the feed at most every 4 hours and its sources table says when it last read." },
  { id: "boj-news", name: "Bank of Japan what's new (RSS)", host: "www.boj.or.jp", probe: "https://www.boj.or.jp/en/rss/whatsnew.xml", needsKey: null, file: "src/lib/news-pipeline.server.ts", noProbe: "Not probed: one reader per host (media6). The news pipeline reads the feed at most every 4 hours and its sources table says when it last read." },
  { id: "snb-press", name: "Swiss National Bank press releases (RSS)", host: "www.snb.ch", probe: "https://www.snb.ch/public/rss/en/pressrel", needsKey: null, file: "src/lib/news-pipeline.server.ts", noProbe: "Not probed: one reader per host (media6). The news pipeline reads the feed at most every 4 hours and its sources table says when it last read." },
  { id: "cfpb-news", name: "Consumer Financial Protection Bureau newsroom (RSS)", host: "www.consumerfinance.gov", probe: "https://www.consumerfinance.gov/about-us/newsroom/feed/", needsKey: null, file: "src/lib/news-pipeline.server.ts", noProbe: "Not probed: one reader per host (media6). The news pipeline reads the feed at most every 3 hours and its sources table says when it last read." },
  { id: "newswire-ca", name: "Cision Canada newswire (RSS)", host: "www.newswire.ca", probe: "https://www.newswire.ca/rss/news-releases-list.rss", needsKey: null, file: "src/lib/news-pipeline.server.ts", noProbe: "Not probed: one reader per host (media7). The news pipeline reads the feed at most every 15 minutes and its sources table says when it last read." },
  { id: "ema-medicines", name: "European Medicines Agency new medicines and opinions (RSS)", host: "www.ema.europa.eu", probe: "https://www.ema.europa.eu/en/new-human-medicine-new.xml", needsKey: null, file: "src/lib/news-pipeline.server.ts", noProbe: "Not probed: one reader per host (media7). The news pipeline reads the feed at most every 6 hours and its sources table says when it last read." },
  { id: "ukgov-regulators", name: "UK regulators on GOV.UK: CMA, MHRA, Serious Fraud Office, Ofgem (Atom)", host: "www.gov.uk", probe: "https://www.gov.uk/search/news-and-communications.atom?organisations%5B%5D=competition-and-markets-authority", needsKey: null, file: "src/lib/news-pipeline.server.ts", noProbe: "Not probed: one reader per host (media7). The news pipeline reads the feed at most every 3 hours and its sources table says when it last read." },
  // weak47: it answered none of 44 asks on 2026-12-28, so the check tries it once a week.
  { id: "nasdaq-rss", name: "Nasdaq.com news by ticker (RSS)", host: "www.nasdaq.com", probe: "https://www.nasdaq.com/feed/rssoutbound?symbol=AAPL", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 168 },
  { id: "benzinga", name: "Benzinga news (RSS)", host: "www.benzinga.com", probe: "https://www.benzinga.com/feed", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 6 },
  { id: "coindesk", name: "CoinDesk (RSS)", host: "www.coindesk.com", probe: "https://www.coindesk.com/arc/outboundfeeds/rss/", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 6 },
  { id: "theblock", name: "The Block (RSS)", host: "www.theblock.co", probe: "https://www.theblock.co/rss.xml", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 6 },
  { id: "decrypt", name: "Decrypt (RSS)", host: "decrypt.co", probe: "https://decrypt.co/feed", needsKey: null, file: "src/lib/news-pipeline.server.ts", everyHours: 6 },
  // ------------------------------------------------------------ sources round 3, 2026-12-08 (sources3.server.ts): each read
  // only by the collector's "more keyless feeds" step; page views read the kept copies.
  { id: "deribit-oi", name: "Deribit open interest (futures and perpetual, in place of Bybit)", host: "www.deribit.com", probe: "https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=future", needsKey: null, file: "src/lib/outside/deribit-oi.ts", everyHours: 12 },
  { id: "bitfinex-oi", name: "Bitfinex perpetual open interest (daily close)", host: "api-pub.bitfinex.com", probe: "https://api-pub.bitfinex.com/v2/status/deriv?keys=tBTCF0:USTF0", needsKey: null, file: "src/lib/outside/bitfinex-oi.ts", everyHours: 12 },
  { id: "cdc-nhsn", name: "CDC NHSN hospital respiratory data (flu, COVID-19, RSV admissions)", host: "data.cdc.gov", probe: "https://data.cdc.gov/resource/ua7e-t2fy.json?$limit=1", needsKey: null, file: "src/lib/outside/nhsn-resp.ts", everyHours: 12 },
  { id: "fred-bls-dates", name: "FRED release dates (BLS schedule, in place of www.bls.gov)", host: "api.stlouisfed.org", probe: "https://api.stlouisfed.org/fred/release/dates?release_id=10&file_type=json&limit=1", needsKey: "FRED_API_KEY", keyIn: { query: "api_key" }, file: "src/lib/outside/bls-dates-fred.ts", everyHours: 12 },
  { id: "fred-bea", name: "FRED (BEA release dates and figures, in place of bea.gov)", host: "api.stlouisfed.org", probe: "https://api.stlouisfed.org/fred/release?release_id=53&file_type=json", needsKey: "FRED_API_KEY", keyIn: { query: "api_key" }, file: "src/lib/src21/feeds.server.ts", everyHours: 12 },
  { id: "bis-canada", name: "Bank for International Settlements (Canada's policy rate, in place of bankofcanada.ca)", host: "stats.bis.org", probe: "https://stats.bis.org/api/v1/data/WS_CBPOL/D.CA?lastNObservations=1&format=csv&detail=dataonly", needsKey: null, file: "src/lib/src21/feeds.server.ts", everyHours: 12 },
  { id: "liberty-street", name: "Liberty Street Economics (New York Fed economists, RSS)", host: "libertystreeteconomics.newyorkfed.org", probe: "https://libertystreeteconomics.newyorkfed.org/feed/", ua: "PulseDesk/1.0 (personal research)", needsKey: null, file: "src/lib/voices/items.ts", noProbe: "Not probed: its reader (feed:voices-writing) is off until its dry read, and its own row says whether the host answers once it is on." },
  { id: "eurostat-managers", name: "Eurostat (European Commission surveys of managers, CC BY 4.0)", host: "ec.europa.eu", probe: "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/ei_bssi_m_r2?geo=EA21&s_adj=SA&indic=BS-ICI-BAL&lastTimePeriod=1", needsKey: null, file: "src/lib/sent7/managers.server.ts", noProbe: "Not probed: the Eurostat row above asks the same host; this reader is off until its dry read, and its own row says whether the host answers once it is on." },
  { id: "lemmy-comments", name: "Lemmy (lemmy.world public comments)", host: "lemmy.world", probe: "https://lemmy.world/api/v3/comment/list?community_name=stocks&sort=New&limit=1", ua: "PulseDesk/1.0 (personal research)", needsKey: null, file: "src/lib/voices/store.server.ts", everyHours: 12 },
  { id: "dwd-mosmix", name: "Deutscher Wetterdienst (MOSMIX station forecasts)", host: "opendata.dwd.de", probe: "https://opendata.dwd.de/weather/local_forecasts/mos/MOSMIX_L/single_stations/72509/kml/MOSMIX_L_LATEST_72509.kmz", ua: "PulseDesk/1.0 (+https://pulse-desk-kappa-two.vercel.app)", needsKey: null, file: "src/lib/src22/mosmix.ts", everyHours: 12 },
  { id: "atlanta-mpt", name: "Atlanta Fed Market Probability Tracker", host: "www.atlantafed.org", probe: "https://www.atlantafed.org/research-and-data/data/market-probability-tracker", needsKey: null, file: "src/lib/outside/atlanta-mpt.ts", noProbe: "Not probed: the tracker's page is about 3 MB and is read once a day by the collector; the same host is probed by the GDPNow entry." },
  { id: "noaa-nbm-aws", name: "NOAA National Blend of Models text bulletins (AWS open data)", host: "noaa-nbm-grib2-pds.s3.amazonaws.com", probe: "https://noaa-nbm-grib2-pds.s3.amazonaws.com/?list-type=2&max-keys=1", needsKey: null, file: "src/lib/outside/nbm-text.ts", everyHours: 6 },
  { id: "crates-io", name: "crates.io download counts (Rust kits)", host: "crates.io", probe: "https://crates.io/api/v1/crates?ids%5B%5D=bitcoin&per_page=1", ua: "PulseDesk/1.0 (https://pulse-desk-kappa-two.vercel.app)", needsKey: null, file: "src/lib/outside/crates-io.ts", everyHours: 24 },
  { id: "coingecko-community", name: "CoinGecko community and developer figures (/coins/{id})", host: "api.coingecko.com", probe: "https://api.coingecko.com/api/v3/ping", needsKey: "COINGECKO_DEMO_API_KEY", keyIn: { header: "x-cg-demo-api-key" }, file: "src/lib/outside/coingecko-community.ts", noProbe: "Not probed: the CoinGecko entry above already probes this host with the same Demo key, and the key's monthly calls are kept for reads." },
  // ------------------------------------------------------------ sources round 4 (2026-12-08): research/sources4-verdicts.md
  { id: "balldontlie", name: "BALLDONTLIE (NBA and NFL games)", host: "api.balldontlie.io", probe: "https://api.balldontlie.io/v1/games?per_page=1", needsKey: "BALLDONTLIE_API_KEY", file: "src/lib/sources4.server.ts", noProbe: "Not probed: the free plan allows 5 requests a minute, kept for the games reader." },
  { id: "synoptic", name: "Synoptic Data (5-minute airport observations, research only)", host: "api.synopticdata.com", probe: "https://api.synopticdata.com/v2/stations/latest?stid=KNYC&vars=air_temp", needsKey: "SYNOPTIC_TOKEN", file: "src/lib/sources4.server.ts", noProbe: "Not probed: the token travels in the address, and every request counts against the account." },
  { id: "cfbd-reference", name: "CollegeFootballData (ratings, every book's line, pregame win chance)", host: "api.collegefootballdata.com", probe: "https://api.collegefootballdata.com/ratings/elo?year={year}", needsKey: "CFBD_API_KEY", file: "src/lib/sources4.server.ts", noProbe: "Not probed: the free plan allows 1,000 calls a month, kept for the readers." },
  { id: "cbbd", name: "CollegeBasketballData (switched off)", host: "api.collegebasketballdata.com", probe: "https://api.collegebasketballdata.com/teams", needsKey: "CFBD_API_KEY", file: "src/lib/bp15/cbb.server.ts", noProbe: "Not asked: this reader is built but switched off (bp15)." },
  { id: "gold-api", name: "Gold-API (spot gold, silver, platinum, palladium)", host: "api.gold-api.com", probe: "https://api.gold-api.com/price/XAU", needsKey: null, file: "src/lib/sources4.server.ts", everyHours: 6 },
  { id: "nasa-gistemp", name: "NASA GISTEMP (global monthly temperature)", host: "data.giss.nasa.gov", probe: "https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv", needsKey: null, file: "src/lib/sources4.server.ts", everyHours: 24 },
  { id: "climate-pulse-era5", name: "Copernicus Climate Pulse (ERA5 daily global mean)", host: "sites.ecmwf.int", probe: "https://sites.ecmwf.int/data/climatepulse/data/series/era5_daily_series_2t_global.csv", needsKey: null, file: "src/lib/sources4.server.ts", noProbe: "Not probed: the file is 1.2 MB; the reader asks for it once a day, conditionally." },
  { id: "eia-retail-fuel", name: "EIA weekly retail gasoline and diesel", host: "api.eia.gov", probe: "https://api.eia.gov/v2/petroleum/pri/gnd/data/?frequency=weekly&length=1", needsKey: "EIA_API_KEY", keyIn: { query: "api_key" }, file: "src/lib/sources4.server.ts", everyHours: 12 },
  { id: "openweathermap", name: "OpenWeatherMap (5-day forecast for the settlement stations)", host: "api.openweathermap.org", probe: "https://api.openweathermap.org/data/2.5/forecast?lat=40.78&lon=-73.97&cnt=1", needsKey: "OPENWEATHERMAP_API_KEY", keyIn: { query: "appid" }, file: "src/lib/sources4.server.ts", everyHours: 24 },
  { id: "weatherapi", name: "WeatherAPI.com (3-day forecast for the settlement stations)", host: "api.weatherapi.com", probe: "https://api.weatherapi.com/v1/forecast.json?q=40.78,-73.97&days=1", needsKey: "WEATHERAPI_KEY", file: "src/lib/sources4.server.ts", noProbe: "Not probed: the key travels in the address under the name \"key\"; the reader reports its own reads." },
  { id: "visual-crossing", name: "Visual Crossing (timeline forecast for the settlement stations)", host: "weather.visualcrossing.com", probe: "https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services/timeline/40.78,-73.97/today?unitGroup=us&include=days", needsKey: "VISUALCROSSING_API_KEY", file: "src/lib/sources4.server.ts", noProbe: "Not probed: every answer counts against 1,000 records a day." },
  { id: "marketstack", name: "Marketstack (end-of-day prices, world exchanges)", host: "api.marketstack.com", probe: "https://api.marketstack.com/v2/eod/latest?symbols=SHEL.XLON", needsKey: "MARKETSTACK_API_KEY", file: "src/lib/marketstack.server.ts", noProbe: "Not probed by the connection check: every request is counted against the plan's monthly stop (97,000), so it is asked only by its own step; /api/jobs?marketstack=probe says what the key can do and /api/health?detail=1 shows used and allowed." },
  // ------------------------------------------------------------ unlock round (2026-12-09): research/unlock-verdicts.md. None is probed: every request counts against a small free allowance, and each reader reports its own reads.
  { id: "tomorrow-io", name: "Tomorrow.io (hourly forecast for the settlement stations, shown on no page)", host: "api.tomorrow.io", probe: "https://api.tomorrow.io/v4/weather/forecast?location=40.78,-73.97&timesteps=1h", needsKey: "TOMORROW_API_KEY", file: "src/lib/sources4.server.ts", noProbe: "Not probed: the key travels in the address and the free plan's hourly allowance is kept for the reader." },
  { id: "xweather", name: "Xweather (daily forecast for the settlement stations)", host: "data.api.xweather.com", probe: "https://data.api.xweather.com/forecasts/40.78,-73.97?filter=day&limit=1", needsKey: "XWEATHER_CLIENT_ID", file: "src/lib/sources4.server.ts", noProbe: "Not probed: it needs two credentials in the address (XWEATHER_CLIENT_ID and XWEATHER_CLIENT_SECRET)." },
  { id: "mysportsfeeds", name: "MySportsFeeds (NFL games, box scores and injuries, shown on no page)", host: "api.mysportsfeeds.com", probe: "https://api.mysportsfeeds.com/v2.1/pull/nfl/injuries.json", needsKey: "MYSPORTSFEEDS_API_KEY", file: "src/lib/sources4.server.ts", noProbe: "Not probed: personal access is granted on request and every request is kept for the reader." },
  { id: "gridiron", name: "GridIron Data (NFL players' injury status, shown on no page)", host: "api.gridirondata.com", probe: "https://api.gridirondata.com/api/v1/players", needsKey: "GRIDIRON_API_KEY", file: "src/lib/sources4.server.ts", noProbe: "Not probed: the free plan allows 250 requests a month at most (perhaps 50); the reader uses one a day." },
  { id: "massive", name: "Massive, formerly Polygon.io (minute bars, research only)", host: "api.massive.com", probe: "https://api.massive.com/v2/aggs/ticker/SPY/range/1/minute/2026-12-07/2026-12-07", needsKey: "MASSIVE_API_KEY", file: "src/lib/sources4.server.ts", noProbe: "Not probed: the free plan allows about 5 calls a minute, kept for the reader." },
  { id: "eodhd", name: "EODHD (end-of-day spot checks, research only)", host: "eodhd.com", probe: "https://eodhd.com/api/eod/SHEL.LSE?fmt=json", needsKey: "EODHD_API_KEY", file: "src/lib/sources4.server.ts", noProbe: "Not probed: the free plan allows 20 calls a day, and the key travels in the address." },
  { id: "api-ninjas", name: "API-Ninjas (NFL games, cross-check only)", host: "api.api-ninjas.com", probe: "https://api.api-ninjas.com/v1/americanfootballgames?league=nfl", needsKey: "API_NINJAS_KEY", file: "src/lib/sources4.server.ts", noProbe: "Not probed: the free plan's calls are kept for the reader." },
  { id: "thesportsdb", name: "TheSportsDB (last results per league, cross-check only)", host: "www.thesportsdb.com", probe: "https://www.thesportsdb.com/api/v1/json/eventspastleague.php?id=4391", needsKey: "THESPORTSDB_KEY", file: "src/lib/sources4.server.ts", noProbe: "Not probed: the key is part of the address." },
  // Sources round 5 (2026-12-20): off until each key is saved (sources5.server.ts).
  { id: "nasa-firms", name: "NASA FIRMS (fire detections, the lower 48 states)", host: "firms.modaps.eosdis.nasa.gov", probe: "https://firms.modaps.eosdis.nasa.gov/api/area/", needsKey: "NASA_FIRMS_MAP_KEY", file: "src/lib/sources5.server.ts", noProbe: "Not probed: the map key is part of the address." },
  { id: "openaq", name: "OpenAQ v3 (PM2.5 near the followed cities)", host: "api.openaq.org", probe: "https://api.openaq.org/v3/locations?coordinates=40.78,-73.97&radius=25000&limit=1&parameters_id=2", needsKey: "OPENAQ_API_KEY", file: "src/lib/sources5.server.ts", noProbe: "Not probed: every request counts against the key's hourly allowance, kept for the reader." },
  { id: "etherscan", name: "Etherscan (Ethereum gas, supply, stablecoin mints)", host: "api.etherscan.io", probe: "https://api.etherscan.io/v2/api?chainid=1&module=gastracker&action=gasoracle", needsKey: "ETHERSCAN_API_KEY", file: "src/lib/etherscan.server.ts", noProbe: "Not probed: the key is part of the address, and the free plan is for personal use; the reader's own reads are the check." },
  { id: "courtlistener", name: "CourtListener (federal dockets naming followed companies)", host: "www.courtlistener.com", probe: "https://www.courtlistener.com/api/rest/v4/search/?type=d&q=caseName%3A%22Apple%20Inc%22", needsKey: "COURTLISTENER_API_TOKEN", file: "src/lib/sources5.server.ts", noProbe: "Not probed: the token allows 125 requests a day, kept for the reader." },
  // Free sources round 1 (2026-12-24; src1.server.ts): keyless; none probed here, so the dry route is each new host's first request.
  { id: "chicagofed-cflmi", name: "Chicago Fed Labor Market Indicators (unemployment rate forecast)", host: "api.data.chicagofed.org", probe: "https://api.data.chicagofed.org/CFLMI/table.csv", needsKey: null, file: "src/lib/src1.server.ts", noProbe: "Not probed: the same host's NFCI file is probed by the Chicago Fed row, and the reader's twice-daily read is the check." },
  { id: "sleeper", name: "Sleeper (NFL trending adds and drops, injury status)", host: "api.sleeper.app", probe: "https://api.sleeper.app/v1/players/nfl/trending/add?lookback_hours=24&limit=1", needsKey: null, file: "src/lib/src1.server.ts", noProbe: "Not probed: a new source (free sources round 1); its first request is the dry route /api/jobs?mode=src1-probe, and the reader's own reads are the check after that." },
  // Free sources round 2 (2026-12-25; src2.server.ts): a new product on the already-probed api.weather.gov host.
  { id: "nws-mos", name: "NWS GFS MOS station bulletins (MAV), retired", host: "api.weather.gov", probe: "https://api.weather.gov/products/types/MAV/locations/LAX/latest", needsKey: null, file: "src/lib/src2.server.ts", noProbe: "Not probed: retired (src4, 2026-12-25). The dry probe found 338 product types on api.weather.gov and no MOS or blend text type among them, so the reader never asks." },
  // Free sources round 4 (2026-12-25; src4/gate-archive.ts): Kalshi's archive routes for the props gate's T-6h quote,
  // on the already-probed exchange host, through the exchange pacer's queue.
  { id: "kalshi-archive-candles", name: "Kalshi archive (archived markets and their hourly candles, props gate)", host: "api.elections.kalshi.com", probe: "https://api.elections.kalshi.com/trade-api/v2/historical/cutoff", needsKey: null, file: "src/lib/props-gate.server.ts", noProbe: "Not probed: the host is probed by the Kalshi row (paced); every archive read goes through the same Kalshi queue; the archive's first requests are the dry route /api/jobs?mode=src4-gate-probe&dry=1, and the props gate's own reads (switch src4-gate-archive) are the check after that." },
  { id: "rocketlaunch", name: "RocketLaunch.Live (next five launches)", host: "fdo.rocketlaunch.live", probe: "https://fdo.rocketlaunch.live/json/launches/next/5", needsKey: null, file: "src/lib/src1.server.ts", noProbe: "Not probed: a new source (free sources round 1); its first request is the dry route /api/jobs?mode=src1-probe, and the reader's own reads are the check after that." },
];

/** A free source that needs a sign-up, and what setting its key gives the site. */
export type KeyedSource = { env: string; name: string; signup: string; freeTier: string; unlocks: string };

export const KEYED: KeyedSource[] = [
  {
    env: "FRED_API_KEY",
    name: "FRED (Federal Reserve Bank of St. Louis)",
    signup: "https://fredaccount.stlouisfed.org/apikeys",
    // Docs: https://fred.stlouisfed.org/docs/api/fred/series_observations.html (api_key is a required query
    // parameter; no header form). Terms: https://fred.stlouisfed.org/docs/api/terms_of_use.html (a page using it must
    // show "This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.").
    freeTier: "Free with a FRED account; FRED limits bandwidth at its discretion (commonly about 120 requests a minute per key). Pages using it must show the FRED attribution notice.",
    unlocks: "Macro series come from the official API, which answers from any host, instead of the public CSV that some cloud hosts are refused.",
  },
  // ---- APPEND NEW KEYED SOURCES BELOW THIS LINE ----
  { env: "ALPACA_KEY_ID", name: "Alpaca market data: key ID", signup: "https://app.alpaca.markets/signup", freeTier: "Free Basic plan with an Alpaca account (a paper-trading account is enough; no deposit): live stock prices from the IEX exchange only, option quotes 15 minutes late, 200 requests a minute. Needs ALPACA_SECRET_KEY as well. Alpaca's terms are for personal use.", unlocks: "Option chains for the Options page's watch list (largest contracts and the implied move), and a second source for live stock prices when Yahoo gives no answer." },
  { env: "ALPACA_SECRET_KEY", name: "Alpaca market data: secret key", signup: "https://app.alpaca.markets/signup", freeTier: "Shown once, beside the key ID, when the key is generated on Alpaca's dashboard. Both are needed.", unlocks: "The same as ALPACA_KEY_ID: neither works without the other." },
  { env: "THE_ODDS_API_KEY", name: "The Odds API (bookmakers' prices)", signup: "https://the-odds-api.com/#get-access", freeTier: "Free Starter plan, no card: 500 credits a month. The site spends at most 15 a day and stops for the month when the allowance runs low.", unlocks: "A margin-free consensus line across many bookmakers for NFL, NBA, MLB, NHL, college games and the main soccer leagues, beside each game's price." },
  { env: "EIA_API_KEY", name: "US Energy Information Administration", signup: "https://www.eia.gov/opendata/register.php", freeTier: "Free; public-domain data, EIA to be named as the source. About 40 requests a day here.", unlocks: "Official weekly gasoline and diesel prices and daily oil and natural-gas prices on the questions that settle on them." },
  { env: "BLS_API_KEY", name: "Bureau of Labor Statistics (registered key)", signup: "https://data.bls.gov/registrationEngine/", freeTier: "Free; raises the allowance from 25 to 500 queries a day. Renew once a year.", unlocks: "Jobs and inflation figures stop running out of the day's allowance." },
  { env: "DATA_GOV_API_KEY", name: "api.data.gov (Congress.gov and the Federal Election Commission)", signup: "https://api.data.gov/signup/", freeTier: "Free; 1,000 requests an hour.", unlocks: "A bill's latest action on 'will it pass' questions, and candidates' fundraising totals on election questions." },
  { env: "ALPHA_VANTAGE_API_KEY", name: "Alpha Vantage", signup: "https://www.alphavantage.co/support/#api-key", freeTier: "Free for personal, non-commercial use: 25 requests a day. The site uses at most 20.", unlocks: "A company's whole record of beating or missing earnings estimates, on earnings questions." },
  { env: "COINGECKO_DEMO_API_KEY", name: "CoinGecko (Demo key)", signup: "https://www.coingecko.com/en/developers/dashboard", freeTier: "Free Demo plan: 10,000 calls a month, attribution required. The site uses at most 300 a day.", unlocks: "Bitcoin dominance, market caps and coin rankings on the questions that settle on them." },
  { env: "NYT_API_KEY", name: "New York Times Article Search", signup: "https://developer.nytimes.com/get-started", freeTier: "Free; about 500 requests a day. The site uses at most 400.", unlocks: "New York Times headlines in the media box under each bet." },
  { env: "PYTH_DATA_KEY", name: "Pyth Pro", signup: "https://www.pyth.network/pricing", freeTier: "The owner's Pyth Pro key; the browser gets a token of at most fifteen minutes from the site, never the key.", unlocks: "A second real-time stream behind Yahoo's: US stocks and funds (including overnight trading) and the main currency pairs." },
  { env: "GNEWS_API_KEY", name: "GNews", signup: "https://gnews.io/register", freeTier: "Free for personal, non-commercial projects: 100 requests a day, articles 12 hours behind.", unlocks: "Headlines from many more outlets in the media box under each bet." },
  { env: "TIINGO_API_TOKEN", name: "Tiingo (research only)", signup: "https://www.tiingo.com/", freeTier: "Internal use only on every plan (read 2026-12-09): free is 50 requests an hour, 1,000 a day, 500 different symbols a month. Its data may not be shown on the site.", unlocks: "Daily prices for companies that no longer trade, for testing stock rules without survivor bias. Kept by the site for its own tests only, never on a page." },
  { env: "SEC_CONTACT", name: "SEC EDGAR (a contact address, not a key)", signup: "https://www.sec.gov/os/accessing-edgar-data", freeTier: "No sign-up. The SEC asks automated readers to name a contact email in each request.", unlocks: "Company filings and filed figures are requested the way the SEC asks, instead of with a placeholder address." },
  { env: "GUARDIAN_API_KEY", name: "The Guardian Open Platform", signup: "https://open-platform.theguardian.com/access/", freeTier: "Free developer key for non-commercial use: 1 call a second, 500 a day. The site uses at most 450. Read section 6 of its terms before setting the key: it is reported to bar text analysis of its content.", unlocks: "Guardian headlines in the media box under each bet." },
  { env: "TMDB_API_KEY", name: "TMDB (The Movie Database)", signup: "https://www.themoviedb.org/settings/api", freeTier: "Free for non-commercial use; the v3 API key or the v4 read token both work. Pages must carry TMDB's not-endorsed notice.", unlocks: "Films now showing and coming soon in the US, for box-office questions. Its host has answered the site's reads (2026-12-21)." },
  { env: "CFBD_API_KEY", name: "CollegeFootballData", signup: "https://collegefootballdata.com/key", freeTier: "Free: 1,000 calls a month. The site uses about 180.", unlocks: "College football lines and the current poll, which have no outside view today. Its host has answered the site's reads (2026-12-21)." },
  { env: "NASS_API_KEY", name: "USDA NASS Quick Stats", signup: "https://quickstats.nass.usda.gov/api", freeTier: "Free; at most 50,000 rows a call. Public-domain data; pages must say the product uses the NASS API but is not endorsed or certified by NASS. About 9 requests a day here.", unlocks: "Prices received by farmers, quarterly grain stocks and the hog and cattle-on-feed counts on the Commodities tab (the keyless ESMIS Crop Progress reader is separate)." },
  // Sources round 4 (2026-12-08). Terms as read on each provider's own pages: research/sources4-verdicts.md.
  { env: "BALLDONTLIE_API_KEY", name: "BALLDONTLIE", signup: "https://app.balldontlie.io", freeTier: "Free: 5 requests a minute; teams, players and games. Injuries, standings, stats, box scores and odds need a paid tier per league. Commercial use and display allowed. Also looked for under BALLDONTLIE_KEY, BDL_API_KEY, BALLDONTLIE_DATA, BASKETBALL_DATA, BASKETBALL_API_KEY.", unlocks: "NBA and NFL schedules, live state and final scores, and a record of which paid endpoints the key returns. Built from the documentation; not yet tried live." },
  { env: "SYNOPTIC_TOKEN", name: "Synoptic Data", signup: "https://synopticdata.com", freeTier: "Open Access is for accredited US educational institutions; its terms limit public data to internal use unless Synoptic consents in writing. Also looked for under SYNOPTIC_API_TOKEN, SYNOPTIC_API_KEY, SYNOPTIC_DATA, AIRPORTWEATHER_DATA, AIRPORT_WEATHER_DATA, AIRPORT_WEATHER_API_KEY.", unlocks: "The running high and low between hourly reports at the nine settlement stations, kept for research only and shown on no page. Built from the documentation; not yet tried live." },
  { env: "OPENWEATHERMAP_API_KEY", name: "OpenWeatherMap", signup: "https://home.openweathermap.org/users/sign_up", freeTier: "Free: 60 calls a minute, 1,000,000 a month; commercial use permitted with the credit \"Weather data provided by OpenWeather\". Also looked for under OPENWEATHER_API_KEY.", unlocks: "A third forecast of each settlement station's daily high and low, as a candidate model input that waits for its registered test. Built from the documentation; not yet tried live." },
  { env: "WEATHERAPI_KEY", name: "WeatherAPI.com", signup: "https://www.weatherapi.com/signup.aspx", freeTier: "Free: 100,000 calls a month, 3 forecast days; free for commercial use with a credit by name; forecasts kept 24 hours at most.", unlocks: "Another forecast of the stations' daily high and low (candidate input). Built from the documentation; not yet tried live." },
  { env: "VISUALCROSSING_API_KEY", name: "Visual Crossing", signup: "https://www.visualcrossing.com/sign-up", freeTier: "Free: 1,000 records a day; commercial use allowed with credit.", unlocks: "Another forecast of the stations' daily high and low (candidate input). Built from the documentation; not yet tried live." },
  { env: "MARKETSTACK_API_KEY", name: "Marketstack", signup: "https://marketstack.com/pricing", freeTier: "The owner's Professional plan ($49.99 a month, 2026-12-09): 100,000 requests a month, billed per request past that; the site stops at 97,000. Also looked for under MARKETSTACK_ACCESS_KEY and MARKETSTACK_DATA.", unlocks: "End-of-day prices and 15 years of daily history for US listings and foreign listings, dividends and splits, read by its own collector step. Built from the documentation; not yet tried live." },
  // Unlock round (owner 2026-12-09: the site is personal and non-commercial). Terms: research/unlock-verdicts.md; the
  // owner's sign-up table: research/owner-keys.md. Each is read under its personal-use terms and switches off with
  // SITE_NONCOMMERCIAL=0.
  { env: "TOMORROW_API_KEY", name: "Tomorrow.io", signup: "https://www.tomorrow.io/weather-api/", freeTier: "Free account: commercial use barred, the feed may not be stored, \"Powered by Tomorrow.io\" beside any data shown. Also looked for under TOMORROWIO_API_KEY and Tomorrow_DATA (the saved name).", unlocks: "A fourth outside forecast of each settlement station's high and low, kept a day at most and shown on no page. Its host has answered the site's reads (2026-12-21)." },
  { env: "XWEATHER_CLIENT_ID", name: "Xweather (needs XWEATHER_CLIENT_SECRET too)", signup: "https://www.xweather.com/pricing/weather-api-pay-as-you-go", freeTier: "Free developer tier: 15,000 accesses a month, non-commercial use only, credit \"Powered by Vaisala Xweather\".", unlocks: "One more forecast of the stations' daily high and low (candidate input). Built from the documentation; not yet tried live." },
  { env: "MYSPORTSFEEDS_API_KEY", name: "MySportsFeeds", signup: "https://www.mysportsfeeds.com/contact-us/", freeTier: "Personal, private use: free or from $5 a month, given on request; two most recent seasons.", unlocks: "NFL games, each finished game's box score and the injury list, for the site's own NFL models (shown on no page). Built without its documentation (behind a sign-in); to be checked on the first read." },
  { env: "GRIDIRON_API_KEY", name: "GridIron Data", signup: "https://www.gridirondata.com", freeTier: "Free: 250 requests a month on its pages (50 by a reported change log); not for a product that earns money.", unlocks: "Each NFL player's injury status once a day (shown on no page). Built from the documentation; not yet tried live." },
  { env: "MASSIVE_API_KEY", name: "Massive (formerly Polygon.io)", signup: "https://massive.com/pricing", freeTier: "Free Stocks Basic: end of day, 2 years, about 5 calls a minute; personal, non-commercial use; no sharing. Also looked for under POLYGON_API_KEY.", unlocks: "One-minute bars for twelve heavily traded names, kept as a daily summary for research (shown on no page). Built from the documentation; not yet tried live." },
  { env: "EODHD_API_KEY", name: "EODHD", signup: "https://eodhd.com/pricing", freeTier: "Free: 20 calls a day, 1 year of history; private, non-commercial use; display prohibited.", unlocks: "The latest close of twelve foreign listings as a check on the site's other reads (shown on no page). Built from the documentation; not yet tried live." },
  { env: "API_NINJAS_KEY", name: "API-Ninjas", signup: "https://api-ninjas.com/pricing", freeTier: "Free: 3,000 calls a month; personal, non-commercial use; output may not be passed to anyone else.", unlocks: "NFL final scores as a cross-check (shown on no page). Built from the documentation; not yet tried live." },
  { env: "THESPORTSDB_KEY", name: "TheSportsDB", signup: "https://www.thesportsdb.com/pricing", freeTier: "Free key: 30 requests a minute, one row an answer; for developing and testing.", unlocks: "The last final score in four leagues as a cross-check (shown on no page). Built from the documentation; not yet tried live." },
  // Sources round 5 (2026-12-20; research/sources5/audit.md).
  { env: "NASA_FIRMS_MAP_KEY", name: "NASA FIRMS", signup: "https://firms.modaps.eosdis.nasa.gov/api/map_key/", freeTier: "Free map key: 5,000 transactions in 10 minutes.", unlocks: "Satellite fire detections over the lower 48 states and near each followed city, every 3 hours (Hazards block). Built from its API page; not yet tried live." },
  { env: "OPENAQ_API_KEY", name: "OpenAQ", signup: "https://explore.openaq.org/register", freeTier: "Free key: 60 requests a minute, 2,000 an hour; source attribution required.", unlocks: "The newest PM2.5 reading at the monitor nearest each followed city, every 3 hours (Hazards block). Not yet tried live: its addresses are from general knowledge of v3." },
  { env: "ETHERSCAN_API_KEY", name: "Etherscan", signup: "https://etherscan.io/apis", freeTier: "Free: 3 calls a second, up to 100,000 a day; licensed for personal and research use; \"Powered by Etherscan.io APIs\" wherever shown.", unlocks: "Ethereum gas (safe, standard, fast), supply and the day's burn every 30 minutes, and the day's large USDT and USDC mints and burns every 3 hours (Crypto tab and the ETH coin page, context only). Built from its API documentation; not yet tried live." },
  { env: "COURTLISTENER_API_TOKEN", name: "CourtListener", signup: "https://www.courtlistener.com/sign-in/", freeTier: "Free token: 5 requests a minute, 50 an hour, 125 a day.", unlocks: "New federal dockets naming a followed company by its exact legal name, every 2 hours (Catalysts tab, context only). Not yet tried live: its search fields are from general knowledge of v4." },
  // Each new entry: { env, name, signup, freeTier, unlocks }, and a matching row in CONNECTIONS with needsKey set to
  // the same env name, so the check reports "needs key" until it is set.
];

// ------------------------------------------------------------------ pure helpers

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The last weekday before this day (UTC), as YYYYMMDD: FINRA's daily file for it is out by then. */
function prevWeekday(now: number): string {
  const d = new Date(now - 86400000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  return ymd(d).replace(/-/g, "");
}

/** Fills a probe's placeholders from the clock (UTC). Unknown placeholders are left as they are. */
export function fillProbe(text: string, now: number): string {
  const d = new Date(now);
  const year = d.getUTCFullYear();
  const weekAgo = new Date(now - 7 * 86400000);
  const values: Record<string, string> = {
    today: ymd(d),
    weekAgo: ymd(weekAgo),
    year: String(year),
    nextYear: String(year + 1),
    lastYear: String(year - 1),
    // dataaudit8 H3: a month three back (YYYY-MM), for an SDMX startPeriod.
    monthsAgo3: (() => { const m = new Date(Date.UTC(year, d.getUTCMonth() - 3, 1)); return `${m.getUTCFullYear()}-${pad(m.getUTCMonth() + 1)}`; })(),
    quarter: `${year}Q${Math.floor(d.getUTCMonth() / 3) + 1}`,
    hoopsSeason: String(d.getUTCMonth() >= 7 ? year + 1 : year),
    prevWeekday: prevWeekday(now),
    boeWeekAgo: `${pad(weekAgo.getUTCDate())}/${MONTHS[weekAgo.getUTCMonth()]}/${weekAgo.getUTCFullYear()}`,
    // The Senate's session file: the Congress in session this year, and its session (odd year 1, even year 2).
    senateCongress: String(Math.floor((year - 1789) / 2) + 1),
    senateSession: year % 2 === 1 ? "1" : "2",
  };
  return text.replace(/\{([A-Za-z0-9]+)\}/g, (all, name: string) => values[name] ?? all);
}

/** The probe address for a connection at this time. Never holds a key. */
export const probeUrl = (c: Connection, now: number): string => fillProbe(c.probe, now);

/** The host of an address, or "" when it is not one. */
export function hostOfUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

export const UPPER_SNAKE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/;

/** Everything wrong with a list of connections, as plain sentences; empty when it is sound. */
export function listProblems(list: Connection[], keyed: KeyedSource[] = KEYED, now = Date.UTC(2026, 11, 2)): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const c of list) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.id)) out.push(`${c.id}: id is not kebab-case`);
    if (ids.has(c.id)) out.push(`${c.id}: id appears twice`);
    ids.add(c.id);
    const url = probeUrl(c, now);
    if (!url.startsWith("https://")) out.push(`${c.id}: probe is not https`);
    if (/\{[A-Za-z]+\}/.test(url)) out.push(`${c.id}: probe has an unknown placeholder`);
    if (hostOfUrl(url) !== c.host) out.push(`${c.id}: probe host is not ${c.host}`);
    if (/api_key=|apikey=|[?&]key=|token=/i.test(url)) out.push(`${c.id}: probe carries a key`);
    if (c.needsKey != null && !UPPER_SNAKE.test(c.needsKey)) out.push(`${c.id}: needsKey is not UPPER_SNAKE`);
    if ((c.needsKey != null && !c.keyIn) && !c.noProbe) out.push(`${c.id}: needsKey without keyIn`);
    if (c.needsKey == null && c.keyIn) out.push(`${c.id}: keyIn without needsKey`);
    if (c.body != null && c.method !== "POST") out.push(`${c.id}: a body without POST`);
    if (!c.file.startsWith("src/lib/")) out.push(`${c.id}: file is not under src/lib`);
    if (c.everyHours != null && !(c.everyHours > 0)) out.push(`${c.id}: everyHours must be positive`);
  }
  const envs = new Set<string>();
  for (const k of keyed) {
    if (!UPPER_SNAKE.test(k.env)) out.push(`${k.env}: env is not UPPER_SNAKE`);
    if (envs.has(k.env)) out.push(`${k.env}: listed twice in KEYED`);
    envs.add(k.env);
    if (!k.signup.startsWith("https://")) out.push(`${k.env}: signup page is not https`);
    if (!list.some((c) => c.needsKey === k.env)) out.push(`${k.env}: no connection reads it`);
  }
  for (const c of list) if (c.needsKey && !envs.has(c.needsKey)) out.push(`${c.id}: ${c.needsKey} is not listed in KEYED`);
  return out;
}

// ------------------------------------------------------------------ results

export type ConnState = "ok" | "down" | "refusing" | "needs key" | "cooling off" | "not probed";

/** One source's answer to the check. Holds no key and no address with one in it. */
export type ConnResult = {
  id: string;
  name: string;
  host: string;
  file: string;
  /** The env variable it needs, or null. */
  needsKey: string | null;
  /** Whether that variable is set (never its value); null when no key is needed. */
  keySet: boolean | null;
  state: ConnState;
  /** True only when the source answered with an expected status just now (or at `at`). */
  ok: boolean;
  /** HTTP status, 0 for no answer (timeout, dropped connection), null when no request was sent. */
  status: number | null;
  /** Milliseconds until the answer's headers, null when no request was sent. */
  ms: number | null;
  /** ISO time this result is from. */
  at: string;
  /** One plain sentence. */
  note: string;
  /** weak47: what the source answered when it was last really asked, kept while it is not asked. */
  last?: { state: ConnState; status: number; at: string };
};

/** weak47: the last real answer a result carries: its own when a request was sent, else the one it kept. */
export const lastAnswer = (r: ConnResult | undefined): ConnResult["last"] => (r == null ? undefined : r.status != null ? { state: r.state, status: r.status, at: r.at } : r.last);
/** That answer in words, for a source that is not asked just now. */
export const lastWords = (l: ConnResult["last"]): string => (l ? ` When last asked, on ${l.at.slice(0, 10)}, it ${l.state === "ok" ? "answered normally" : l.status === 0 ? "did not answer" : `answered ${l.status}`}.` : " No earlier answer is kept.");

export type ConnCounts = { total: number; ok: number; down: number; refusing: number; needsKey: number; coolingOff: number; notProbed: number };

export type ConnReport = {
  /** ISO time the check ran. */
  at: string;
  /** False when this report was read back from the 30-minute store rather than probed for this call. */
  fresh: boolean;
  counts: ConnCounts;
  results: ConnResult[];
  /** Every sign-up source and whether its key is set (never its value). */
  keyed: Array<KeyedSource & { set: boolean }>;
};

/** Counts by state. */
export function summarise(results: Array<Pick<ConnResult, "state">>): ConnCounts {
  const counts: ConnCounts = { total: results.length, ok: 0, down: 0, refusing: 0, needsKey: 0, coolingOff: 0, notProbed: 0 };
  for (const r of results) {
    if (r.state === "ok") counts.ok++;
    else if (r.state === "down") counts.down++;
    else if (r.state === "refusing") counts.refusing++;
    else if (r.state === "needs key") counts.needsKey++;
    else if (r.state === "cooling off") counts.coolingOff++;
    else counts.notProbed++;
  }
  return counts;
}

/** What an answer's status means for a source that expects `answers`. */
export function stateFor(status: number, answers: number[] = [200]): { state: ConnState; ok: boolean; note: string } {
  if (status === 429 || status === 403) return { state: "refusing", ok: false, note: `Refused (${status}); not asked again until the next check after it cools off.` };
  if (status === 0) return { state: "down", ok: false, note: "No answer within 8 seconds, or the connection failed." };
  if (answers.includes(status)) return { state: "ok", ok: true, note: `Answered ${status}.` };
  return { state: "down", ok: false, note: `Answered ${status}, which is not an expected answer.` };
}

/**
 * Runs `work` on every item, at most `limit` at once and never two items with the same host at once. Results come
 * back in the items' order. `work` must not throw; one that does gives `onError(item)`.
 */
export async function runPool<T, R>(items: T[], limit: number, hostOf: (item: T) => string, work: (item: T) => Promise<R>, onError: (item: T) => R): Promise<R[]> {
  const out = new Array<R>(items.length);
  const waiting = items.map((_, i) => i);
  const busy = new Set<string>();
  let running = 0;
  return new Promise((resolve) => {
    if (!items.length) return resolve(out);
    let left = items.length;
    const pump = () => {
      for (let k = 0; k < waiting.length && running < Math.max(1, limit); ) {
        const i = waiting[k];
        const host = hostOf(items[i]);
        if (busy.has(host)) {
          k++;
          continue;
        }
        waiting.splice(k, 1);
        busy.add(host);
        running++;
        Promise.resolve()
          .then(() => work(items[i]))
          .catch(() => onError(items[i]))
          .then((r) => {
            out[i] = r;
            busy.delete(host);
            running--;
            left--;
            if (left === 0) resolve(out);
            else pump();
          });
      }
    };
    pump();
  });
}

/**
 * How long an unrationed source's "ok" probe stands (apiaudit 2026-12-08). The check ran about 110 keyless probes
 * every 30 minutes whenever the Model page or /api/sources was asked (up to ~5,000 requests a day) to learn that
 * hosts the readers use anyway still answer. An answer of "ok" now stands two hours; a source that was down, or any
 * other state, is still probed again at the next check, so a failure is seen as soon as before and a recovery within
 * 30 minutes. The source watch's alarm needs a day of failures, so two hours cannot delay it.
 */
export const OK_STANDS_HOURS = 2;

/** Whether a kept result for a rationed, refusing or recently-ok source may stand in for a new probe. */
export function mayReuse(prev: ConnResult | undefined, c: Connection, now: number): boolean {
  if (!prev) return false;
  const age = now - Date.parse(prev.at);
  if (!Number.isFinite(age) || age < 0) return false;
  if (prev.state === "refusing") return age < 6 * 3600000;
  if (c.everyHours && prev.status != null) return age < c.everyHours * 3600000;
  if (prev.state === "ok" && prev.status != null) return age < OK_STANDS_HOURS * 3600000;
  return false;
}

const isObj = (x: unknown): x is Record<string, unknown> => x != null && typeof x === "object" && !Array.isArray(x);
const STATES = new Set<string>(["ok", "down", "refusing", "needs key", "cooling off", "not probed"]);

/** A kept report as read back from the kv table, checked field by field. */
export function isConnReport(x: unknown): x is ConnReport {
  if (!isObj(x) || typeof x.at !== "string" || !Array.isArray(x.results) || !isObj(x.counts) || !Array.isArray(x.keyed)) return false;
  return x.results.every((r) => isObj(r) && typeof r.id === "string" && typeof r.at === "string" && typeof r.state === "string" && STATES.has(r.state) && typeof r.ok === "boolean");
}

/**
 * What the Model page does with the kept connection report (tabs upgrade 2026-12-07): "inline" checks now (no copy,
 * a copy past `serveMinutes`, or a key set since), "serve" answers the copy, "serve+refresh" answers the copy and starts
 * one fresh check after the answer (copy past `keepMinutes`, no check already running here).
 */
export function pageConnectionPlan(input: { hasCopy: boolean; ageMinutes: number; keyAdded: boolean; running: boolean; keepMinutes: number; serveMinutes: number }): "inline" | "serve" | "serve+refresh" {
  const { hasCopy, ageMinutes, keyAdded, running, keepMinutes, serveMinutes } = input;
  if (!hasCopy || !Number.isFinite(ageMinutes) || ageMinutes < 0 || ageMinutes >= serveMinutes || keyAdded) return "inline";
  return ageMinutes >= keepMinutes && !running ? "serve+refresh" : "serve";
}

