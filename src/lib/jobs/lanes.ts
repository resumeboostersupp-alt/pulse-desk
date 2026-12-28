// The collector's five lanes (backend plan 2026-12-08, phase 1). Pure: which lane runs each collector step, which outside
// hosts each step reaches, the order a lane takes its steps in, and the replay that checks no grading step is starved.
//
// Why lanes. The single collector (ledger.server.ts runCollector) ran 117 steps in one function with ~195 s; 5.7% of
// 529 runs skipped a step for want of time (db-audit 2026-12-08). Each lane is its own Vercel call with its own 270 s
// (function-limits.ts TICK_MS), started together inside the same ten-minute database window (tickWindowOpen), so the
// database is awake no longer than before (owner D8) and each window gets about five times the time.
//
// What does not change. Every step keeps its code, inputs and rules: a lane calls the same function from
// collectorSteps() with a deadline, as the collector did. Only when it runs within the window moves (owner D9), and the
// registered grading steps stay on the single collector until a week of shadow comparison (shadowGradeCompare) says
// the lane plan would have graded every one of them.
//
// Order inside a lane. The grading steps ("grade …", "settle …") go first, in the collector's own order, then the
// collecting steps in the collector's own order. A grading step therefore waits only for other grading steps, never for
// a download: that is why laneSteps needs no alternating order and no grading reserve. Steps that read another step's
// output in the same run stay in that step's lane, after it (spikes and scan wide after scan, the squeeze watch after its
// evidence and the explosive board, the drivers records and the board after the boards they read).
//
// Hosts. Every host a step can reach is listed (traced call by call, 2026-12-08; "@readers" stands for the question
// readers of outside/readers.ts, which the crowd, exams, page answers and the exchanges' outside marks run). Each host
// has exactly one owner lane: the one lane that reaches it, or, for the hosts in SHARED_HOSTS, the lane named there.
// The exchanges (EXCHANGE_HOSTS) are never shared: only the bets lane may reach them, so betsconn's in-process pacer
// stays the only caller. A host reached by two lanes that is not in SHARED_HOSTS fails lanes.test.ts. The runner also
// records the hosts each step actually reached (net-meter.ts), so a host missing from this map shows on the health page.
import { COLLECTOR_BETS_RESERVE_MS, isGradingStep, planStep, STEP_FLOOR_MS } from "../collector-budget.ts";
import { TICK_MS } from "../function-limits.ts";

export type Lane = "grade" | "stocks" | "feeds" | "bets" | "house";
export const LANES: readonly Lane[] = ["grade", "stocks", "feeds", "bets", "house"];
/** What each lane is for, in plain words (health page, /api/jobs). */
export const LANE_ROLE: Readonly<Record<Lane, string>> = {
  grade: "forward records and their grading that read Yahoo closes or the store",
  stocks: "stock scans and listings on Yahoo, Nasdaq, Cboe/OCC, FINRA and SEC, with their own records' grading first",
  feeds: "macro, crypto, news and government feeds",
  bets: "Kalshi and Polymarket (lists, grading, gaps, outside marks), the crowd and sports desks and the stored page answers",
  house: "database upkeep and the daily cross-checks",
};

/** The exchanges' run (ledger.server.ts runBets) as a step of the bets lane. It runs last, with the reserve kept for it. */
export const BETS_STEP = "bets";

/** The question readers (outside/readers.ts, prefiltered per question) an economy or politics question can reach. */
export const READER_HOSTS: readonly string[] = [
  "api.alternative.me", "api.bls.gov", "api.coingecko.com", "api.congress.gov", "api.eia.gov",
  "api.exchange.coinbase.com", "api.govinfo.gov", "api.hyperliquid.xyz", "api.jolpi.ca", "api.manifold.markets",
  "api.nasdaq.com", "api.open-meteo.com", "api.open.fec.gov", "api.smarkets.com", "api.steampowered.com",
  "api.stlouisfed.org", "api.weather.gov", "api.worldbank.org", "apps.bea.gov", "barttorvik.com",
  "bitbo.io", "cdn.cboe.com", "clob.polymarket.com", "data-api.binance.vision", "data-api.ecb.europa.eu",
  "data-api.polymarket.com", "data.cdc.gov", "data.rcc-acis.org", "datasets-server.huggingface.co", "docs.grok.com",
  "earthquake.usgs.gov", "ec.europa.eu", "efts.sec.gov", "en.wikipedia.org", "ensemble-api.open-meteo.com",
  "football-data.co.uk", "gamma-api.polymarket.com", "gasprices.aaa.com", "home.treasury.gov", "huggingface.co",
  "kworb.net", "ll.thespacedevs.com", "markets.newyorkfed.org", "openrouter.ai", "oui.doleta.gov",
  "platform.claude.com", "polling.votehub.com", "query1.finance.yahoo.com", "raw.githubusercontent.com", "rss.marketingtools.apple.com",
  "store.steampowered.com", "tennisabstract.com", "www.alphavantage.co", "www.atlantafed.org", "www.bankofcanada.ca",
  "www.bankofengland.co.uk", "www.billboard.com", "www.bovada.lv", "www.boxofficemojo.com", "www.census.gov",
  "www.clevelandfed.org", "www.deribit.com", "www.dratings.com", "www.eia.gov", "www.freddiemac.com",
  "www.netflix.com", "www.newyorkfed.org", "www.nhc.noaa.gov", "www.okx.com", "www.ons.gov.uk", "www.predictit.org",
  "www.rottentomatoes.com", "www.tsa.gov", "www150.statcan.gc.ca", "xtracker.polymarket.com",
];
/** Readers that answer sports questions only (page answers' props and the exchanges' outside marks reach them). */
export const SPORT_READER_HOSTS: readonly string[] = ["api-web.nhle.com", "api.the-odds-api.com", "clubelo.com", "hn.algolia.com", "moneypuck.com"];

/** Every collector step (and the exchanges' run): its lane and the hosts it can reach. "@readers" = READER_HOSTS and
 *  SPORT_READER_HOSTS; "@readers-economy" = READER_HOSTS less Polymarket's (the economy questions ask Kalshi only). */
export const STEP_PLAN: Readonly<Record<string, { lane: Lane; hosts: readonly string[] }>> = {
  "prices": { lane: "grade", hosts: ["api.exchange.coinbase.com", "query1.finance.yahoo.com"] },
  // bp4 (register 2026-12-26-bp4-btc15-exchange-quote-forward): the btc15 writer asks Kalshi once per write for its own
  // 15-minute Bitcoin price, and the exchanges' hosts belong to the bets lane alone, so the step runs there now.
  "btc": { lane: "bets", hosts: ["api.elections.kalshi.com", "query1.finance.yahoo.com"] },
  "nfl": { lane: "bets", hosts: ["api.the-odds-api.com"] },
  "entries": { lane: "grade", hosts: ["api.exchange.coinbase.com", "query1.finance.yahoo.com"] },
  "crowd": { lane: "bets", hosts: ["@readers", "api.elections.kalshi.com", "api.weather.gov", "previous-runs-api.open-meteo.com", "www.ncei.noaa.gov"] },
  "grade crowd": { lane: "bets", hosts: ["api.elections.kalshi.com"] },
  "grade exams": { lane: "bets", hosts: ["api.elections.kalshi.com"] },
  "settle weather forward": { lane: "bets", hosts: ["api.weather.gov"] },
  "grade props book": { lane: "bets", hosts: ["api.elections.kalshi.com"] },
  "grade btc": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "grade nfl": { lane: "bets", hosts: [] },
  "grade entries": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "exams": { lane: "bets", hosts: ["@readers-economy", "api.elections.kalshi.com"] },
  "weather forward": { lane: "bets", hosts: ["api.elections.kalshi.com", "api.open-meteo.com", "api.weather.gov", "previous-runs-api.open-meteo.com", "www.ncei.noaa.gov"] },
  // bp4: the settlement-day Weather record reads the Weather board answer (stored; refreshed by the crowd step) and the stored METAR read.
  "weather settlement day": { lane: "bets", hosts: ["api.elections.kalshi.com", "api.open-meteo.com", "api.weather.gov", "previous-runs-api.open-meteo.com", "www.ncei.noaa.gov"] },
  // algo9: the morning Weather record reads the same stored board answer as the step before it, in two hours of the day.
  "weather morning": { lane: "bets", hosts: ["api.elections.kalshi.com", "api.open-meteo.com", "api.weather.gov", "previous-runs-api.open-meteo.com", "www.ncei.noaa.gov"] },
  // src7: the more-stations Weather record reads nine more series through the Weather board's own reader (same hosts).
  "weather more": { lane: "bets", hosts: ["api.elections.kalshi.com", "api.open-meteo.com", "api.weather.gov", "previous-runs-api.open-meteo.com", "www.ncei.noaa.gov"] },
  "props book": { lane: "bets", hosts: ["api.elections.kalshi.com", "api.the-odds-api.com", "www.bovada.lv"] },
  "nfl desk": { lane: "bets", hosts: ["api.open-meteo.com", "github.com"] },
  "sports slate": { lane: "bets", hosts: ["api-web.nhle.com"] },
  "dfs": { lane: "bets", hosts: ["www.dailyfantasyfuel.com"] },
  "grade dfs": { lane: "bets", hosts: ["api-web.nhle.com", "github.com"] },
  "props gate": { lane: "bets", hosts: ["api.elections.kalshi.com"] },
  "nflverse props": { lane: "bets", hosts: ["github.com"] },
  "props agree": { lane: "bets", hosts: ["api.elections.kalshi.com", "api.the-odds-api.com"] },
  "nfl role news": { lane: "bets", hosts: ["github.com", "news.google.com", "www.cbssports.com"] },
  "grade nfl role news": { lane: "bets", hosts: [] },
  "nfl injury": { lane: "bets", hosts: ["github.com"] },
  "grade nfl injury": { lane: "bets", hosts: [] },
  "grade props agree": { lane: "bets", hosts: ["api.elections.kalshi.com"] },
  "scan": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "listings": { lane: "stocks", hosts: ["www.nasdaqtrader.com"] },
  "scan wide": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "premarket": { lane: "stocks", hosts: ["data.alpaca.markets"] },
  "after hours": { lane: "stocks", hosts: ["data.alpaca.markets", "query1.finance.yahoo.com"] },
  "grade after hours": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "halts": { lane: "stocks", hosts: ["www.nasdaqtrader.com"] },
  "crypto dev": { lane: "feeds", hosts: ["api.exchange.coinbase.com", "api.github.com", "api.npmjs.org"] },
  // audit19: every host of news-pipeline.ts NEWS_SOURCES (lanes.test.ts / audit19 test); www.newswire.ca was reached
  // undeclared in the first lanes-on window of 12-24 (10:00Z), and six more feeds were missing the same way.
  "news sources": { lane: "feeds", hosts: ["decrypt.co", "search.cnbc.com", "www.benzinga.com", "www.bis.org", "www.boj.or.jp", "www.coindesk.com", "www.consumerfinance.gov", "www.ecb.europa.eu", "www.ema.europa.eu", "www.fda.gov", "www.federalregister.gov", "www.globenewswire.com", "www.gov.uk", "www.justice.gov", "www.nasa.gov", "www.nasdaq.com", "www.newswire.ca", "www.prnewswire.com", "www.rba.gov.au", "www.snb.ch", "www.theblock.co", "www.war.gov"] },
  "news events record": { lane: "feeds", hosts: [] },
  "grade news events": { lane: "feeds", hosts: [] },
  "supply shock": { lane: "bets", hosts: ["news.google.com"] },
  "grade supply shock": { lane: "bets", hosts: [] },
  "fed money": { lane: "feeds", hosts: ["markets.newyorkfed.org", "www.federalreserve.gov"] },
  "french factors": { lane: "feeds", hosts: ["mba.tuck.dartmouth.edu"] },
  "global macro": { lane: "feeds", hosts: ["sdmx.oecd.org", "services9.arcgis.com", "www.jodidata.org"] },
  "model sources": { lane: "feeds", hosts: ["api.worldbank.org", "ourworldindata.org"] },
  "sec history facts": { lane: "stocks", hosts: ["data.sec.gov", "www.sec.gov"] },
  "sec history prices": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "score sec history": { lane: "grade", hosts: [] },
  "cheap": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "grade cheap": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "exploder forward": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "grade exploder forward": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "breakout forward": { lane: "stocks", hosts: ["data.sec.gov", "query1.finance.yahoo.com", "www.sec.gov"] },
  "signals world": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "explosive direction record": { lane: "grade", hosts: ["home.treasury.gov", "publicreporting.cftc.gov", "query1.finance.yahoo.com"] },
  "grade explosive direction": { lane: "grade", hosts: [] },
  "congress lean record": { lane: "grade", hosts: [] },
  "grade congress lean": { lane: "grade", hosts: [] },
  "roll-clean direction record": { lane: "grade", hosts: ["home.treasury.gov", "publicreporting.cftc.gov", "query1.finance.yahoo.com"] },
  // Store only; in the feeds lane because the grade lane has no room left at its declared worst (models6, 2026-12-14).
  "grade roll-clean direction": { lane: "feeds", hosts: [] },
  "explosive forward": { lane: "stocks", hosts: ["api.nasdaq.com", "data.alpaca.markets", "futures.kraken.com", "query1.finance.yahoo.com", "www.deribit.com"] },
  "cheap growth": { lane: "stocks", hosts: ["api.nasdaq.com", "data.sec.gov", "feeds.finance.yahoo.com", "www.sec.gov"] },
  "growth any": { lane: "stocks", hosts: ["api.nasdaq.com"] },
  "sec figures": { lane: "stocks", hosts: ["data.sec.gov", "www.sec.gov"] },
  "price adjustments": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "dividends": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "explosive board": { lane: "stocks", hosts: ["data.alpaca.markets", "feeds.finance.yahoo.com", "query1.finance.yahoo.com"] },
  "grade explosive board": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "squeeze evidence": { lane: "stocks", hosts: ["cdn.finra.org", "www.nasdaqtrader.com", "www.nyse.com"] },
  "squeeze watch": { lane: "stocks", hosts: [] },
  "grade squeeze watch": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "catalyst explode forward": { lane: "stocks", hosts: [] },
  "grade catalyst explode": { lane: "grade", hosts: [] },
  "catalysts6 ipos": { lane: "stocks", hosts: ["data.sec.gov", "www.sec.gov"] },
  "catalysts5 calendar": { lane: "stocks", hosts: [] },
  "catalysts5 forward": { lane: "stocks", hosts: [] },
  "grade catalysts5 forward": { lane: "grade", hosts: [] },
  "grade squeeze v2": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "swing setups": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "grade swing setups": { lane: "stocks", hosts: [] },
  "swing candidates": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "grade swing candidates": { lane: "stocks", hosts: [] },
  "bb squeeze": { lane: "stocks", hosts: [] },
  "explosive closes": { lane: "stocks", hosts: [] },
  "signals today": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] }, // tabs8-c: SPY's two years, once, when no store holds them
  "value view": { lane: "stocks", hosts: [] },
  "grade squeeze v3": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  explosive4: { lane: "stocks", hosts: [] },
  "explosive today": { lane: "stocks", hosts: [] },
  "under10 setup": { lane: "stocks", hosts: [] },
  "grade explosive4": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "drivers record": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "drivers views": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "grade drivers record": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "drivers readings record": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "grade drivers readings": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "grade cheap growth": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "cheap context": { lane: "stocks", hosts: ["cdn.finra.org", "data.sec.gov", "efts.sec.gov", "query1.finance.yahoo.com", "www.sec.gov"] },
  "analyst insider": { lane: "stocks", hosts: ["api.nasdaq.com"] },
  "congress trades": { lane: "stocks", hosts: ["disclosures-clerk.house.gov", "query1.finance.yahoo.com", "raw.githubusercontent.com"] },
  // audit21: and Alpha Vantage's whole-market earnings calendar (outside/alpha-vantage.ts, one request at most every 20
  // hours): the 13th host undeclared since lanes-on, first named in the 19:30Z read of 2026-12-24.
  "catalysts": { lane: "stocks", hosts: ["api.fiscaldata.treasury.gov", "api.nasdaq.com", "apps.bea.gov", "finnhub.io", "www.alphavantage.co", "www.census.gov", "www.fda.gov"] },
  "data quality": { lane: "house", hosts: ["api.exchange.coinbase.com", "data-api.ecb.europa.eu", "data.alpaca.markets", "query1.finance.yahoo.com"] },
  "sweep 3": { lane: "feeds", hosts: ["api.fdic.gov"] },
  "catalyst forward": { lane: "grade", hosts: [] },
  "grade catalyst forward": { lane: "grade", hosts: [] },
  "catalyst size": { lane: "grade", hosts: [] },
  "grade catalyst size": { lane: "grade", hosts: [] },
  "options": { lane: "stocks", hosts: ["cdn.cboe.com", "data.alpaca.markets", "marketdata.theocc.com"] },
  "grade options": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "options flow": { lane: "stocks", hosts: ["api.nasdaq.com", "data.alpaca.markets", "paper-api.alpaca.markets"] },
  "grade options flow": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "grade options cards": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "sentiment": { lane: "stocks", hosts: ["feeds.finance.yahoo.com"] },
  "grade sentiment": { lane: "grade", hosts: [] },
  "sentiment v2": { lane: "grade", hosts: [] },
  "grade sentiment v2": { lane: "grade", hosts: [] },
  "sentiment3 day": { lane: "grade", hosts: [] },
  "grade sentiment3": { lane: "grade", hosts: [] },
  "sentiment4 events": { lane: "grade", hosts: [] },
  "grade sentiment4": { lane: "grade", hosts: [] },
  "sentiment gauges": { lane: "feeds", hosts: ["api.alternative.me", "mastodon.social", "publicreporting.cftc.gov", "query1.finance.yahoo.com", "stablecoins.llama.fi", "www.deribit.com", "www.newyorkfed.org", "www.sca.isr.umich.edu"] },
  "short interest": { lane: "stocks", hosts: ["api.finra.org"] },
  "commodities": { lane: "feeds", hosts: ["home.treasury.gov", "ir.eia.gov", "mpr.datamart.ams.usda.gov", "publicreporting.cftc.gov", "query1.finance.yahoo.com", "thedocs.worldbank.org", "usda.library.cornell.edu", "www.eia.gov", "www.fao.org", "www.worldbank.org"] },
  "shortages": { lane: "feeds", hosts: ["www.eia.gov"] },
  "strategic materials": { lane: "feeds", hosts: ["api.usaspending.gov", "query1.finance.yahoo.com"] },
  "govinfo": { lane: "feeds", hosts: ["api.govinfo.gov"] },
  "macro markets": { lane: "feeds", hosts: ["api.riksbank.se", "data.norges-bank.no", "data.snb.ch", "home.treasury.gov", "markets.newyorkfed.org", "publicreporting.cftc.gov", "query1.finance.yahoo.com", "www.rba.gov.au"] },
  "spikes": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "plays": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "model portfolio": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "grade model portfolio": { lane: "grade", hosts: [] },
  "picks": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "grade picks": { lane: "grade", hosts: [] },
  "grade earnings beat": { lane: "stocks", hosts: ["api.nasdaq.com"] },
  "grade plays": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "challenge": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "board": { lane: "stocks", hosts: ["api.resend.com"] },
  "buying windows": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "coin flow hour": { lane: "feeds", hosts: ["api.exchange.coinbase.com", "www.okx.com"] },
  "grade coin flow": { lane: "feeds", hosts: ["api.exchange.coinbase.com"] },
  "coin drivers day": { lane: "feeds", hosts: ["api.alternative.me", "api.exchange.coinbase.com", "api.llama.fi", "query1.finance.yahoo.com", "stablecoins.llama.fi", "www.deribit.com"] },
  "grade coin drivers": { lane: "feeds", hosts: ["api.exchange.coinbase.com"] },
  "signals coins": { lane: "feeds", hosts: ["api.exchange.coinbase.com", "api.kraken.com", "api.crypto.com", "api.gateio.ws", "api.kucoin.com", "www.bitstamp.net", "www.okx.com"] },
  "factor tilts": { lane: "stocks", hosts: ["query1.finance.yahoo.com"] },
  "store stats": { lane: "grade", hosts: [] },
  "db upkeep": { lane: "house", hosts: [] },
  // datafound stage A (data-status/run.server.ts): store reads only.
  "data status": { lane: "house", hosts: [] },
  "saved copies": { lane: "house", hosts: [] },
  // The daily health check runs every tab's loader with outside requests refused: no host.
  "daily check": { lane: "house", hosts: [] },
  // datafound stage B: store reads only.
  "security master": { lane: "house", hosts: [] },
  "snapshots": { lane: "house", hosts: [] },
  "features": { lane: "house", hosts: [] },
  // datafound stage C (history/).
  "history keep": { lane: "house", hosts: [] },
  // algo2: the learning engine's nightly run (store only).
  "algo engine": { lane: "house", hosts: [] },
  "filing reactions": { lane: "house", hosts: [] },
  "sec filings": { lane: "stocks", hosts: ["data.sec.gov"] },
  "fails to deliver": { lane: "stocks", hosts: ["www.sec.gov"] },
  // smalldeals stage B.
  "small deals": { lane: "stocks", hosts: ["data.sec.gov", "www.sec.gov"] },
  "small deals sample": { lane: "stocks", hosts: ["www.sec.gov"] },
  "small deal prices": { lane: "house", hosts: [] },
  "price audit": { lane: "house", hosts: ["api.exchange.coinbase.com", "data-api.ecb.europa.eu", "pyth-lazer-0.dourolabs.app", "query1.finance.yahoo.com"] },
  "metal base": { lane: "house", hosts: ["pyth-lazer-0.dourolabs.app"] },
  "page answers": { lane: "bets", hosts: ["@readers", "api.elections.kalshi.com", "api.weather.gov", "finance.yahoo.com", "previous-runs-api.open-meteo.com", "www.federalreserve.gov", "www.ncei.noaa.gov"] },
  "keyless feeds": { lane: "stocks", hosts: ["api.finra.org", "esmis.nal.usda.gov", "www.census.gov"] },
  "market wide feeds": { lane: "feeds", hosts: ["data.financialresearch.gov", "stats.bis.org", "www.financialresearch.gov"] },
  "feature store": { lane: "feeds", hosts: ["query1.finance.yahoo.com", "www.deribit.com"] },
  "macro vintages": { lane: "feeds", hosts: ["api.stlouisfed.org"] },
  "nass quick stats": { lane: "feeds", hosts: ["quickstats.nass.usda.gov"] },
  "more keyless feeds": { lane: "feeds", hosts: ["api-pub.bitfinex.com", "api.coingecko.com", "api.collegefootballdata.com", "api.stlouisfed.org", "api.themoviedb.org", "clerk.house.gov", "community-api.coinmetrics.io", "crates.io", "data.cdc.gov", "noaa-nbm-grib2-pds.s3.amazonaws.com", "www.atlantafed.org", "www.deribit.com", "www.senate.gov"] },
  // Feeds round 3 (feed-warm.server.ts): each lane's warm step reads only that lane's warmed feeds (feed-classes.ts
  // warmHosts); the news coverage step reads the store only. audit22: clerk.house.gov (the House votes feed,
  // feed-classes.ts feed:s2-house-votes) is warmed here too: 14 undeclared requests in the 07:00Z read on 2026-12-25.
  "warm feeds": { lane: "feeds", hosts: ["api-pub.bitfinex.com", "api.alternative.me", "api.api-ninjas.com", "api.balldontlie.io", "api.bls.gov", "api.coingecko.com", "api.coinpaprika.com", "api.collegefootballdata.com", "api.data.chicagofed.org", "api.eia.gov", "api.etherscan.io", "api.exchange.coinbase.com", "api.fda.gov", "api.fiscaldata.treasury.gov", "api.gold-api.com", "api.gridirondata.com", "api.hyperliquid.xyz", "api.llama.fi", "api.marketstack.com", "api.massive.com", "api.mysportsfeeds.com", "api.openaq.org", "api.openfigi.com", "api.openweathermap.org", "api.riksbank.se", "api.sleeper.app", "api.stlouisfed.org", "api.synopticdata.com", "api.themoviedb.org", "api.tidesandcurrents.noaa.gov", "api.tomorrow.io", "api.usaspending.gov", "api.weather.gov", "api.weatherapi.com", "apps.bea.gov", "aviationweather.gov", "bitbo.io", "clerk.house.gov", "clinicaltrials.gov", "crates.io", "data-api.ecb.europa.eu", "data.api.xweather.com", "data.cdc.gov", "data.financialresearch.gov", "data.giss.nasa.gov", "data.norges-bank.no", "data.snb.ch", "docs.house.gov", "earthquake.usgs.gov", "eodhd.com", "epoch.ai", "fdo.rocketlaunch.live", "feeds.bbci.co.uk", "firms.modaps.eosdis.nasa.gov", "ftp.cpc.ncep.noaa.gov", "futures.kraken.com", "hn.algolia.com", "home.treasury.gov", "huggingface.co", "ir.eia.gov", "markets.newyorkfed.org", "mastodon.social", "mempool.space", "mpr.datamart.ams.usda.gov", "noaa-nbm-grib2-pds.s3.amazonaws.com", "oui.doleta.gov", "polling.votehub.com", "publicreporting.cftc.gov", "query1.finance.yahoo.com", "quickstats.nass.usda.gov", "raw.githubusercontent.com", "search.cnbc.com", "services.swpc.noaa.gov", "sites.ecmwf.int", "stablecoins.llama.fi", "stats.bis.org", "thedocs.worldbank.org", "ultrasound.money", "usda.library.cornell.edu", "usdmdataservices.unl.edu", "weather.visualcrossing.com", "www.atlantafed.org", "www.bankofcanada.ca", "www.bankofengland.co.uk", "www.bing.com", "www.census.gov", "www.clevelandfed.org", "www.courtlistener.com", "www.cpc.ncep.noaa.gov", "www.dallasfed.org", "www.deribit.com", "www.fao.org", "www.federalreserve.gov", "www.fema.gov", "www.financialresearch.gov", "www.freddiemac.com", "www.ncei.noaa.gov", "www.newyorkfed.org", "www.nhc.noaa.gov", "www.nohrsc.noaa.gov", "www.okx.com", "www.rba.gov.au", "www.sca.isr.umich.edu", "www.spc.noaa.gov", "www.tftc.io", "www.thesportsdb.com", "www.treasurydirect.gov", "www.tsa.gov", "www.worldbank.org"] },
  "warm exchange feeds": { lane: "bets", hosts: ["clob.polymarket.com", "data-api.polymarket.com", "gamma-api.polymarket.com", "github.com"] },
  "warm stock feeds": { lane: "stocks", hosts: ["api.finra.org", "esmis.nal.usda.gov", "www.census.gov", "www.nasdaqtrader.com"] },
  "news coverage": { lane: "feeds", hosts: [] },
  // The evidence block's forward record (evidence.server.ts): reads and writes the store only.
  "confluence record": { lane: "feeds", hosts: [] },
  "verdict snapshot": { lane: "feeds", hosts: [] },
  // models5 stage A: the shown ranges' forward record (Yahoo's daily and monthly charts) and the chance reads (store only).
  "range record": { lane: "grade", hosts: ["query1.finance.yahoo.com"] },
  "chance record": { lane: "grade", hosts: [] },
  // The revenue-growth history test (revgrowth-history.server.ts): the SEC's quarterly data-set zips, one a pass.
  "revgrowth history": { lane: "stocks", hosts: ["www.sec.gov"] },
  // Tiingo, research only (tiingo-research.server.ts): the public ticker list once, then one ticker's bars a request.
  "tiingo history": { lane: "stocks", hosts: ["api.tiingo.com", "apimedia.tiingo.com"] },
  // Marketstack on the paid plan (marketstack.server.ts): its own host, and Yahoo and Alpaca for the accuracy comparison.
  "marketstack": { lane: "stocks", hosts: ["api.marketstack.com", "data.alpaca.markets", "query1.finance.yahoo.com"] },
  // audit19: and bet media's feeds and readers (bet-media/sources.ts, every source not switched off): at 12:00Z on 12-24
  // the exchanges' run had reached www.whitehouse.gov and data.alpaca.markets undeclared since lanes-on.
  "bets": { lane: "bets", hosts: ["@readers", "api.elections.kalshi.com", "api.fiscaldata.treasury.gov", "api.nytimes.com", "content.guardianapis.com", "data.alpaca.markets", "globalvoices.org", "gnews.io", "hn.algolia.com", "news.google.com", "sports.yahoo.com", "theconversation.com", "tools.cdc.gov", "www.bankofengland.co.uk", "www.bing.com", "www.cftc.gov", "www.federalreserve.gov", "www.pewresearch.org", "www.propublica.org", "www.speaker.gov", "www.voanews.com", "www.whitehouse.gov"] },
};

/** The exchanges' own hosts: owned by the bets lane alone, never shared. */
export const EXCHANGE_HOSTS: readonly string[] = ["api.elections.kalshi.com", "gamma-api.polymarket.com", "clob.polymarket.com", "data-api.polymarket.com", "xtracker.polymarket.com"];

/**
 * Hosts more than one lane reaches, each with its owner (the lane with the most direct readers) and why. Of the first 27, 18
 * are reached by a second lane only through the bets lane's question answers, which read a host only when a question
 * names its subject. Making every host single-lane needs those readers to read stored copies (backend plan phase 3),
 * which would change the steps' inputs, so it is an owner decision (D11 in the phase-1 report), not done here.
 */
export const SHARED_HOSTS: Readonly<Record<string, { owner: Lane; lanes: readonly Lane[]; why: string }>> = {
  "api.alternative.me": { owner: "feeds", lanes: ["bets", "feeds"], why: "reached by the bets lane's question answers" },
  "bitbo.io": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step (the Crypto mood block, pipeline13); reached by the bets lane's question answers" },
  "api.bls.gov": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step (feeds round 3); reached by the bets lane's question answers" },
  "api.coingecko.com": { owner: "feeds", lanes: ["bets", "feeds"], why: "reached by the bets lane's question answers" },
  "api.eia.gov": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step (feeds round 3); reached by the bets lane's question answers" },
  "api.exchange.coinbase.com": { owner: "feeds", lanes: ["bets", "feeds", "grade", "house"], why: "read directly by grade (2 steps), house (2 steps); reached by the bets lane's question answers" },
  "hn.algolia.com": { owner: "bets", lanes: ["bets", "feeds"], why: "reached by the bets lane's question answers; read by feeds' warm step for the News tab board (sentiment6), one request a half hour" },
  "api.fiscaldata.treasury.gov": { owner: "stocks", lanes: ["bets", "feeds", "stocks"], why: "read directly by bets (1 step); read by feeds' warm step (feeds round 3)" },
  "api.govinfo.gov": { owner: "feeds", lanes: ["bets", "feeds"], why: "reached by the bets lane's question answers" },
  "api.hyperliquid.xyz": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step (feeds round 3); reached by the bets lane's question answers" },
  "api.nasdaq.com": { owner: "stocks", lanes: ["bets", "stocks"], why: "reached by the bets lane's question answers" },
  "api.stlouisfed.org": { owner: "feeds", lanes: ["bets", "feeds"], why: "reached by the bets lane's question answers" },
  "polling.votehub.com": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step (feeds round 3); reached by the bets lane's question answers" },
  "api.weather.gov": { owner: "bets", lanes: ["bets", "feeds"], why: "read directly by bets (2 weather forward steps, and the climate-report store behind the crowd, weather forward and page answers steps); read by feeds' warm step (feeds round 3)" },
  "api.worldbank.org": { owner: "feeds", lanes: ["bets", "feeds"], why: "reached by the bets lane's question answers" },
  "apps.bea.gov": { owner: "stocks", lanes: ["bets", "feeds", "stocks"], why: "reached by the bets lane's question answers; read by feeds' warm step (feeds round 3)" },
  "cdn.cboe.com": { owner: "stocks", lanes: ["bets", "stocks"], why: "reached by the bets lane's question answers" },
  "data-api.ecb.europa.eu": { owner: "house", lanes: ["bets", "feeds", "house"], why: "reached by the bets lane's question answers; read by feeds' warm step for the Macro tab's central banks (tabs30)" },
  // Only the stocks lane's Marketstack step asks this host (every request counted against the month's stop); the feeds
  // lane's kept copy of foreign closes is filled from that step's store and makes no request of its own.
  "api.marketstack.com": { owner: "stocks", lanes: ["feeds", "stocks"], why: "asked by the stocks lane's Marketstack step only; the feeds lane's copy is filled from its store" },
  "data.alpaca.markets": { owner: "stocks", lanes: ["bets", "house", "stocks"], why: "read directly by house (1 step); bet media's licensed news reader in the exchanges' run (audit19)" },
  "data.cdc.gov": { owner: "feeds", lanes: ["bets", "feeds"], why: "reached by the bets lane's question answers" },
  "earthquake.usgs.gov": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step (feeds round 3); reached by the bets lane's question answers" },
  "efts.sec.gov": { owner: "stocks", lanes: ["bets", "stocks"], why: "reached by the bets lane's question answers" },
  "futures.kraken.com": { owner: "stocks", lanes: ["feeds", "stocks"], why: "read directly by stocks (explosive forward); read by feeds' warm step (feeds round 3)" },
  "home.treasury.gov": { owner: "feeds", lanes: ["bets", "feeds", "grade"], why: "read directly by grade (1 step); reached by the bets lane's question answers" },
  "huggingface.co": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step (feeds round 3); reached by the bets lane's question answers" },
  "markets.newyorkfed.org": { owner: "feeds", lanes: ["bets", "feeds"], why: "reached by the bets lane's question answers" },
  "publicreporting.cftc.gov": { owner: "feeds", lanes: ["feeds", "grade"], why: "read directly by grade (1 step)" },
  "query1.finance.yahoo.com": { owner: "stocks", lanes: ["bets", "feeds", "grade", "house", "stocks"], why: "read directly by feeds (5 steps), grade (18 steps), house (2 steps); reached by the bets lane's question answers" },
  "raw.githubusercontent.com": { owner: "stocks", lanes: ["bets", "feeds", "stocks"], why: "reached by the bets lane's question answers; read by feeds' warm step (feeds round 3)" },
  "www.alphavantage.co": { owner: "stocks", lanes: ["bets", "stocks"], why: "read directly by stocks (catalysts' earnings calendar, audit21); reached by the bets lane's question answers" },
  "www.atlantafed.org": { owner: "feeds", lanes: ["bets", "feeds"], why: "reached by the bets lane's question answers" },
  "www.census.gov": { owner: "stocks", lanes: ["bets", "feeds", "stocks"], why: "reached by the bets lane's question answers; read by feeds' warm step (feeds round 3)" },
  "www.deribit.com": { owner: "feeds", lanes: ["bets", "feeds", "stocks"], why: "read directly by stocks (1 step); reached by the bets lane's question answers" },
  "www.eia.gov": { owner: "feeds", lanes: ["bets", "feeds"], why: "reached by the bets lane's question answers" },
  "www.fda.gov": { owner: "feeds", lanes: ["feeds", "stocks"], why: "read directly by stocks (1 step)" },
  "www.federalreserve.gov": { owner: "feeds", lanes: ["bets", "feeds"], why: "read directly by bets (1 step)" },
  "www.newyorkfed.org": { owner: "feeds", lanes: ["bets", "feeds"], why: "reached by the bets lane's question answers" },
  "www.ncei.noaa.gov": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step (weather live); read directly by bets for a climate-store day the NWS no longer lists (crowd, weather forward and page answers steps, at most once a day per station; weather switch 2026-12-14)" },
  "www.nhc.noaa.gov": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step (feeds round 3); reached by the bets lane's question answers" },
  "oui.doleta.gov": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step for the Macro tab (tabs30, macro extra); reached by the bets lane's question answers" },
  "www.bankofcanada.ca": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step for the Macro tab (tabs30, macro extra); reached by the bets lane's question answers" },
  "www.bankofengland.co.uk": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step for the Macro tab (tabs30, macro extra); reached by the bets lane's question answers" },
  "www.clevelandfed.org": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step for the Macro tab (tabs30, macro extra); reached by the bets lane's question answers" },
  "www.freddiemac.com": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step for the Macro tab (tabs30, macro extra); reached by the bets lane's question answers" },
  "www.tsa.gov": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step for the Macro tab (tabs30, macro extra); reached by the bets lane's question answers" },
  "www.okx.com": { owner: "feeds", lanes: ["bets", "feeds"], why: "reached by the bets lane's question answers" },
  "www.bing.com": { owner: "feeds", lanes: ["bets", "feeds"], why: "read by feeds' warm step for the News tab board; bet media's event search in the exchanges' run (audit19)" },
};

/** The hosts a step can reach, with the reader tokens expanded. */
export function hostsOf(step: string): string[] {
  const plan = STEP_PLAN[step];
  if (!plan) return [];
  const out = new Set<string>();
  for (const h of plan.hosts) {
    if (h === "@readers") [...READER_HOSTS, ...SPORT_READER_HOSTS].forEach((x) => out.add(x));
    else if (h === "@readers-economy") READER_HOSTS.filter((x) => !/polymarket\.com$/.test(x)).forEach((x) => out.add(x));
    else out.add(h);
  }
  return [...out];
}

/** Every host and the lanes whose steps can reach it. */
export function laneReach(): Map<string, Set<Lane>> {
  const reach = new Map<string, Set<Lane>>();
  for (const [step, plan] of Object.entries(STEP_PLAN)) {
    for (const h of hostsOf(step)) {
      let s = reach.get(h);
      if (!s) reach.set(h, (s = new Set()));
      s.add(plan.lane);
    }
  }
  return reach;
}

/** The one lane that owns a host (null for a host no step is known to reach). */
export function hostOwner(host: string): Lane | null {
  const h = host.toLowerCase();
  if (SHARED_HOSTS[h]) return SHARED_HOSTS[h].owner;
  const lanes = laneReach().get(h);
  return lanes && lanes.size === 1 ? [...lanes][0] : null;
}

/** The steps of one lane in the order it takes them: grading first, then collecting, each in the collector's order. */
export function laneSteps(lane: Lane, collectorOrder: readonly string[]): string[] {
  const mine = collectorOrder.filter((s) => STEP_PLAN[s]?.lane === lane && s !== BETS_STEP);
  const out = [...mine.filter(isGradingStep), ...mine.filter((s) => !isGradingStep(s))];
  if (lane === "bets") out.push(BETS_STEP);
  return out;
}

/**
 * The deadline a step of a lane plans against. In the bets lane the collecting steps keep COLLECTOR_BETS_RESERVE_MS
 * back for the exchanges' run after them, the share it had after the single collector; grading steps go first and
 * plan against the whole lane.
 */
export function laneStepDeadline(lane: Lane, step: string, deadline: number): number {
  if (lane !== "bets" || step === BETS_STEP || isGradingStep(step)) return deadline;
  return deadline - COLLECTOR_BETS_RESERVE_MS;
}

/** A lane's own time: the host's limit less the safety margin (TICK_MS, 270 s), counted from when the lane started. */
export const LANE_MS = TICK_MS;

/**
 * Lanes start only in the first thirteen minutes of each half hour. The database window is the first ten (tickWindowOpen);
 * the Watch runs at :07 and :37 and, in the shadow week, first runs the grading collector, so the lanes may start up to
 * three minutes later. Outside this a lane returns at once without touching the database.
 */
export function laneWindowOpen(at: Date): boolean {
  return at.getUTCMinutes() % 30 < 13;
}

/** The window a time belongs to: the start of its half hour, as an ISO string. Lane and step runs are keyed by it. */
export function windowSlot(at: number): string {
  return new Date(Math.floor(at / 1_800_000) * 1_800_000).toISOString();
}

/** Windows a step sits out after `failures` thrown runs in a row: retried next window, then after 2 and 4 (capped). */
export function backoffWindows(failures: number): number {
  if (!(failures > 0)) return 0;
  return Math.min(4, 2 ** (Math.min(failures, 3) - 1)) - 1;
}

/**
 * Declared worst-case time of every grading step, for the starvation replay and the health page's overrun check. Taken
 * from each step's own budget or ceiling where it has one (collector-budget.ts HEAVY_STEPS, the budgetMs a step is
 * given in collectorSteps); otherwise a bound for a step of one or a few outside reads (15 s, one getJson timeout) or of
 * store reads only (5 s). The job runs keep each step's real time, and health names any grading step over its bound.
 */
export const GRADE_MAX_MS: Readonly<Record<string, number>> = {
  "grade crowd": 20_000, "grade exams": 15_000, "settle weather forward": 15_000, "grade props book": 15_000,
  "grade btc": 15_000, "grade nfl": 5_000, "grade entries": 30_000, "grade dfs": 20_000, "grade nfl role news": 5_000, "grade nfl injury": 5_000,
  "grade props agree": 15_000, "grade after hours": 15_000, "grade news events": 5_000, "grade supply shock": 5_000,
  "grade cheap": 15_000, "grade exploder forward": 15_000, "grade explosive direction": 5_000, "grade congress lean": 4_000, "grade roll-clean direction": 5_000,
  "grade explosive board": 20_000, "grade squeeze watch": 15_000, "grade catalyst explode": 5_000, "grade catalysts5 forward": 5_000, "grade squeeze v2": 10_000, "grade swing setups": 5_000, "grade swing candidates": 5_000, "grade squeeze v3": 10_000, "grade explosive4": 12_000,
  "grade drivers record": 15_000, "grade drivers readings": 10_000, "grade cheap growth": 15_000,
  "grade catalyst forward": 5_000, "grade catalyst size": 5_000, "grade options": 15_000, "grade options flow": 15_000,
  "grade options cards": 15_000, "grade sentiment": 5_000, "grade sentiment v2": 5_000, "grade sentiment3": 15_000, "sentiment4 events": 5_000, "grade sentiment4": 10_000, "grade model portfolio": 5_000,
  "grade picks": 5_000, "grade earnings beat": 15_000, "grade plays": 60_000, "grade coin flow": 20_000,
  "grade coin drivers": 15_000,
};

export type ReplayStep = { name: string; startMs: number; ms: number; ran: boolean; note?: string };

/**
 * Replays a lane's plan with given step times: which steps would start, when, and which would be skipped for want of
 * time (planStep, the collector's own rule, against laneStepDeadline). `idle` names heavy steps whose idle check would
 * say there is nothing to do. Pure; the tests and the shadow comparison use it.
 */
export function replayLane(lane: Lane, order: readonly string[], timeOf: (step: string) => number, budgetMs: number = LANE_MS, idle: ReadonlySet<string> = new Set()): ReplayStep[] {
  let t = 0;
  const out: ReplayStep[] = [];
  for (const name of order) {
    const until = laneStepDeadline(lane, name, budgetMs);
    let plan = planStep(name, t, until);
    if (!plan.run && idle.has(name) && planStep(name, t, until, { idle: true }).run) plan = { run: true, until };
    if (!plan.run) {
      out.push({ name, startMs: t, ms: 0, ran: false, note: plan.note });
      continue;
    }
    const ms = Math.max(0, Math.min(timeOf(name), plan.until - t));
    out.push({ name, startMs: t, ms, ran: true });
    t += ms;
  }
  return out;
}

export type ShadowStep = { name: string; lane: Lane; collectorStartMs: number | null; laneStartMs: number | null; ran: boolean; starved: boolean };

/**
 * The shadow week's comparison (owner D9). The grading steps still run on the single collector; for each such run this
 * replays them through the lane plan with the times they really took, and says, step by step, when the collector
 * started each one and when its lane would have (null: it did not run), and whether the lane plan would have skipped it
 * for want of time. A step the collector itself skipped is replayed with its declared bound.
 */
export function shadowGradeCompare(timings: ReadonlyArray<{ name: string; startMs: number; ms: number; note: string }>, collectorOrder: readonly string[], budgetMs: number = LANE_MS): ShadowStep[] {
  const seen = new Map(timings.map((t) => [t.name, t]));
  const out: ShadowStep[] = [];
  for (const lane of LANES) {
    const graders = laneSteps(lane, collectorOrder).filter(isGradingStep);
    const timeOf = (name: string) => {
      const t = seen.get(name);
      return t && !/out of time/.test(t.note) ? t.ms : (GRADE_MAX_MS[name] ?? 15_000);
    };
    for (const r of replayLane(lane, graders, timeOf, budgetMs)) {
      const t = seen.get(r.name);
      const collectorRan = !!t && !/out of time/.test(t.note);
      out.push({ name: r.name, lane, collectorStartMs: collectorRan ? t!.startMs : null, laneStartMs: r.ran ? r.startMs : null, ran: r.ran, starved: !r.ran });
    }
  }
  return out;
}

/** The least time a lane step is started with (collector-budget.ts), re-exported for the runner. */
export { STEP_FLOOR_MS };
