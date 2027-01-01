// Every kept feed's class and cadence (feeds round 3, owner 2026-12-08: "We need to make sure our feeds are always live").
// Pure: no database, no request. feed-cadence.ts judges with it, feed-warm.server.ts warms with it, and
// feed-classes.test.ts reads the source tree so that every feed key a reader writes has a row here.
//
// Two classes:
//   WARMED   the collector keeps it fresh on its own cadence (the warm steps in feed-warm.server.ts, plus the steps that
//            already read it). Weather, NWS, METAR, climate reports, hazards, tides, rates, fiscal figures, the exchange
//            history feeds, and every feed a tab's top summary or a question reader depends on. A warmed feed must never
//            be late: it is judged by wall-clock age against its WARMED cadence, and only warmed feeds count in the
//            header's "N feeds late".
//   ON-VIEW  read when a page asks for it: per-symbol tapes and histories (coin-tape:ALGO), and feeds whose answer
//            depends on what the page asked (news-moves holds the quotes of the symbols on the News page). Judged by
//            "fresh when viewed": the reader reads through when its copy is older than its cadence, so wall-clock age
//            says nothing. Such a feed is only a problem when its reads fail (failing) or come back empty.
//   RETIRED  a key a reader no longer writes (host refused for good, feed removed): never judged, never warmed.
//
// The warmed cadence is the feed's own refresh time, but never under the collector's half-hour beat (WARM_BEAT_MS): the
// Watch nudges the collector at :07 and :37, so a 10-minute feed can only be warmed every 30 minutes; a page view still
// reads it through when it is older than its own 10 minutes.

import { readEveryMs } from "./read-clock.ts";

export type FeedClass = "warmed" | "on-view" | "retired";
/** The collector lane a warm job runs in (jobs/lanes.ts): the lane that owns its hosts. */
export type WarmLane = "feeds" | "bets" | "stocks";

export type FeedRule = {
  /** The kv key, or a prefix ending in ":" when `prefix` is set (per-symbol feeds). */
  key: string;
  prefix?: boolean;
  cls: FeedClass;
  /** The reader's own refresh time in ms (its "every"). */
  everyMs: number;
  /** Warmed only: the lane whose warm step reads it, and the hosts it reaches (for the lane's host map). */
  lane?: WarmLane;
  hosts?: readonly string[];
  /** Warmed only: the warm job that reads it (feed-warm.server.ts WARM_JOBS); several keys can share one job. */
  job?: string;
  /** Why it is in this class, when it is not obvious. */
  why?: string;
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** How often the collector runs (the GitHub Watch at :07 and :37): the shortest cadence a warmed feed can keep. */
export const WARM_BEAT_MS = 30 * MIN;
/** The "always live" target: share of the last 24 hours a warmed feed is within its cadence. */
export const LIVE_TARGET = 0.99;
/** How many half-hour samples the always-live monitor keeps (24 hours). */
export const LIVE_SAMPLES = 48;

/** sentiment6: the coins whose tapes the collector keeps (the largest by market value); every other coin's tape is on view. */
export const WARM_TAPE_COINS = ["BTC", "ETH", "SOL", "XRP", "DOGE"] as const;

const w = (key: string, everyMs: number, job: string, hosts: readonly string[], lane: WarmLane = "feeds", why?: string): FeedRule => ({ key, cls: "warmed", everyMs, job, hosts, lane, ...(why ? { why } : {}) });
const v = (key: string, everyMs: number, why: string, prefix = false): FeedRule => ({ key, cls: "on-view", everyMs, why, ...(prefix ? { prefix } : {}) });
const r = (key: string, everyMs: number, why: string): FeedRule => ({ key, cls: "retired", everyMs, why });

const NWS = ["api.weather.gov"];
const DERIBIT = ["www.deribit.com"];
const OKX = ["www.okx.com"];
const LLAMA = ["api.llama.fi", "stablecoins.llama.fi"];
const PM = ["gamma-api.polymarket.com", "clob.polymarket.com", "data-api.polymarket.com"];
const YAHOO = ["query1.finance.yahoo.com"];

export const FEED_RULES: readonly FeedRule[] = [
  // ---- weather, climate, hazards, tides (Weather tab, weather questions)
  w("feed:nws-alerts", 10 * MIN, "weather outlooks", NWS),
  w("feed:nws-afd", HOUR, "weather outlooks", NWS),
  w("feed:cpc-outlooks", 6 * HOUR, "weather outlooks", ["www.cpc.ncep.noaa.gov"]),
  w("feed:nhc-two", 3 * HOUR, "weather outlooks", ["www.nhc.noaa.gov"]),
  w("feed:noaa-tides", 30 * MIN, "weather outlooks", ["api.tidesandcurrents.noaa.gov"]),
  w("weather-live:cli", HOUR, "weather live", NWS),
  w("weather-live:cf6", 3 * HOUR, "weather live", NWS),
  w("weather-live:metar", 10 * MIN, "weather live", ["aviationweather.gov"]),
  w("weather-live:ncei", 6 * HOUR, "weather live", ["www.ncei.noaa.gov"]),
  w("hazards:spc-today", 15 * MIN, "hazards", ["www.spc.noaa.gov"]),
  w("hazards:spc-yesterday", 3 * HOUR, "hazards", ["www.spc.noaa.gov"]),
  w("hazards:swpc-kp", 30 * MIN, "hazards", ["services.swpc.noaa.gov"]),
  w("hazards:swpc-flares", 30 * MIN, "hazards", ["services.swpc.noaa.gov"]),
  w("hazards:usgs-events", 15 * MIN, "hazards", ["earthquake.usgs.gov"]),
  w("hazards:openfema", 6 * HOUR, "hazards", ["www.fema.gov"]),
  w("feed:sweep-cpc-nino", 12 * HOUR, "weather sweep", ["www.cpc.ncep.noaa.gov"]),
  w("feed:sweep-usdm", 12 * HOUR, "weather sweep", ["usdmdataservices.unl.edu"]),
  w("feed:sweep2-tele", 6 * HOUR, "teleconnections", ["ftp.cpc.ncep.noaa.gov"]),
  w("feed:sweep2-snow", 6 * HOUR, "snow", ["www.nohrsc.noaa.gov"]),
  // ---- rates, fiscal, Fed (Economy, Macro, Futures)
  w("rates-extra:nyfed-secured", 2 * HOUR, "rates extra", ["markets.newyorkfed.org"]),
  w("rates-extra:nyfed-rrp", 2 * HOUR, "rates extra", ["markets.newyorkfed.org"]),
  w("rates-extra:nyfed-soma", 12 * HOUR, "rates extra", ["markets.newyorkfed.org"]),
  w("rates-extra:fiscal-tga", 3 * HOUR, "rates extra", ["api.fiscaldata.treasury.gov"]),
  w("rates-extra:fiscal-debt", 3 * HOUR, "rates extra", ["api.fiscaldata.treasury.gov"]),
  w("rates-extra:fiscal-mts", 12 * HOUR, "rates extra", ["api.fiscaldata.treasury.gov"]),
  w("rates-extra:td-auctioned", HOUR, "rates extra", ["www.treasurydirect.gov"]),
  w("rates-extra:td-upcoming", 2 * HOUR, "rates extra", ["www.treasurydirect.gov"]),
  w("activity-index:indeed", 12 * HOUR, "activity index", ["raw.githubusercontent.com"]),
  w("activity-index:dallas-wei", 12 * HOUR, "activity index", ["www.dallasfed.org"]),
  w("market-wide:ofr-fsi", 12 * HOUR, "market wide", ["www.financialresearch.gov"], "feeds", "read by the market wide feeds step"),
  w("market-wide:ofr-mmf", 24 * HOUR, "market wide", ["data.financialresearch.gov"], "feeds", "read by the market wide feeds step"),
  w("market-wide:bis-cbpol", 12 * HOUR, "market wide", ["stats.bis.org"], "feeds", "read by the market wide feeds step"),
  w("nass-qs:prices", 24 * HOUR, "nass", ["quickstats.nass.usda.gov"], "feeds", "read by the nass quick stats step"),
  w("nass-qs:stocks", 72 * HOUR, "nass", ["quickstats.nass.usda.gov"], "feeds", "read by the nass quick stats step"),
  w("nass-qs:herds", 24 * HOUR, "nass", ["quickstats.nass.usda.gov"], "feeds", "read by the nass quick stats step"),
  w("feed:econ-calendar", 12 * HOUR, "econ calendar", ["www.census.gov"]),
  // tabs30 (2026-12-22, owner: "We must ensure no staleness"): the Macro tab's outside sections (macro-extra.server.ts),
  // read by the collector, never by a page view. Before, only a visit asked, so a night with no visit left every one of
  // them 7 hours old. Cadence = the section's FRESH_MS. AAA's gas page is refused for good and has no rule.
  w("macro-extra:nowcast", 30 * MIN, "macro extra", ["www.clevelandfed.org"]),
  w("macro-extra:bls", 6 * HOUR, "macro extra", ["api.bls.gov"]),
  w("macro-extra:claims", 3 * HOUR, "macro extra", ["oui.doleta.gov", "api.stlouisfed.org"]),
  w("macro-extra:yields", 30 * MIN, "macro extra", ["home.treasury.gov"]),
  w("macro-extra:banks", 30 * MIN, "macro extra", ["data-api.ecb.europa.eu", "www.bankofengland.co.uk"]),
  w("macro-extra:boe", 30 * MIN, "macro extra", ["www.bankofengland.co.uk"]),
  w("macro-extra:mortgage", 30 * MIN, "macro extra", ["www.freddiemac.com"]),
  w("macro-extra:tsa", 30 * MIN, "macro extra", ["www.tsa.gov"]),
  w("macro-extra:eia", 3 * HOUR, "macro extra", ["api.eia.gov"]),
  w("macro-extra:stocks", 6 * HOUR, "macro extra", ["api.eia.gov"]),
  w("macro-extra:auctions", 2 * HOUR, "macro extra", ["api.fiscaldata.treasury.gov"]),
  v("macro-extra:releases", 6 * HOUR, "worked out by the macro extra job from FRED's kept copy of BEA's dates (feed:bea-fred), which is judged by itself; it asks no host"),
  v("macro-extra:energyFred", 3 * HOUR, "FRED's copy of EIA's prices, read by the macro extra job only while EIA's own are not fresh"),
  // fresh1 (2026-12-14): every half hour (was 2 hours): the futures move all day; 7 requests a read (6 Yahoo, 1 NY Fed).
  w("feed:fed-path", 30 * MIN, "fed path", [...YAHOO, "markets.newyorkfed.org"]),
  w("feed:chicagofed", 12 * HOUR, "economy extras", ["api.data.chicagofed.org"]),
  w("feed:nyfed-swaps", 6 * HOUR, "economy extras", ["markets.newyorkfed.org"]),
  w("feed:eia-weekly", 6 * HOUR, "economy extras", ["api.eia.gov"]),
  w("feed:macro-cftc-tff", 12 * HOUR, "macro markets", ["publicreporting.cftc.gov"], "feeds", "read by the macro markets step"),
  w("feed:macro-fin-curve", 2 * HOUR, "macro markets", YAHOO, "feeds", "read by the macro markets step"),
  w("feed:macro-tsy-curve", 6 * HOUR, "macro markets", ["home.treasury.gov"], "feeds", "read by the macro markets step"),
  w("feed:macro-rate-usd", 12 * HOUR, "macro markets", ["markets.newyorkfed.org"]),
  w("feed:macro-rate-chf", 12 * HOUR, "macro markets", ["data.snb.ch"]),
  w("feed:macro-rate-nok", 12 * HOUR, "macro markets", ["data.norges-bank.no"]),
  w("feed:macro-rate-sek", 12 * HOUR, "macro markets", ["api.riksbank.se"]),
  w("feed:macro-rate-aud", 12 * HOUR, "macro markets", ["www.rba.gov.au"]),
  w("feed:sweep-bls-extras", 12 * HOUR, "bls extras", ["api.bls.gov"]),
  w("feed:sweep-dts-taxes", 6 * HOUR, "tax receipts", ["api.fiscaldata.treasury.gov"]),
  w("feed:sweep-nyfed-pd", DAY, "primary dealers", ["markets.newyorkfed.org"]),
  w("feed:sweep-eia930", 6 * HOUR, "grid demand", ["api.eia.gov"]),
  w("feed:sweep-h10", 12 * HOUR, "fx sweep", ["www.federalreserve.gov"]),
  w("feed:sweep-treasury-fx", DAY, "fx sweep", ["api.fiscaldata.treasury.gov"]),
  w("feed:sweep-cftc-mm", 12 * HOUR, "futures sweep", ["publicreporting.cftc.gov"]),
  w("feed:sweep2-umich", 12 * HOUR, "umich", ["www.sca.isr.umich.edu"]),
  w("feed:sweep2-interest", 12 * HOUR, "interest cost", ["api.fiscaldata.treasury.gov"]),
  w("feed:sweep2-tff", 12 * HOUR, "tff sweep", ["publicreporting.cftc.gov"]),
  w("feed:sweep2-house-floor", 3 * HOUR, "house floor", ["docs.house.gov"]),
  w("feed:sweep2-trials", 12 * HOUR, "trials", ["clinicaltrials.gov"]),
  w("feed:catalysts5-trials", 12 * HOUR, "trials", ["clinicaltrials.gov"]),
  w("feed:sweep2-usaspending", 12 * HOUR, "awards", ["api.usaspending.gov"]),
  w("feed:sentiment-sce", DAY, "sentiment sce", ["www.newyorkfed.org"]),
  // ---- commodities (read by the commodities step; listed so the check knows their cadence and class)
  w("feed:commod-prices", 30 * MIN, "commodities", YAHOO, "feeds", "read by the commodities step"),
  w("feed:commod-curve", 2 * HOUR, "commodities", YAHOO, "feeds", "read by the commodities step"),
  w("feed:commod-season", DAY, "commodities", YAHOO, "feeds", "read by the commodities step"),
  w("feed:commod-cftc", 12 * HOUR, "commodities", ["publicreporting.cftc.gov"], "feeds", "read by the commodities step"),
  w("feed:commod-eia-petroleum", 6 * HOUR, "commodities", ["ir.eia.gov"], "feeds", "read by the commodities step"),
  w("feed:commod-eia-days", 6 * HOUR, "shortages", ["www.eia.gov"], "feeds", "read by the shortages step"),
  w("feed:commod-sensitivity", 20 * HOUR, "commodity companies", YAHOO, "feeds", "daily closes for the commodity companies list"),
  w("feed:commod-eia-gas", 6 * HOUR, "commodities", ["ir.eia.gov"], "feeds", "read by the commodities step"),
  w("feed:commod-wasde", 12 * HOUR, "commodities", ["usda.library.cornell.edu"], "feeds", "read by the commodities step"),
  w("feed:commod-real-yields", 6 * HOUR, "commodities", ["home.treasury.gov"], "feeds", "read by the commodities step"),
  w("feed:commod-pink", 7 * DAY, "commodities", ["www.worldbank.org", "thedocs.worldbank.org"], "feeds", "monthly file; read by the commodities step"),
  w("feed:commod-fao", 7 * DAY, "commodities", ["www.fao.org"], "feeds", "monthly file; read by the commodities step"),
  w("feed:commod-cash", 60 * HOUR, "commodities", ["mpr.datamart.ams.usda.gov"], "feeds", "USDA cash reports: read every 12 hours on weekdays, 60 over a weekend; held to the weekend cadence so a Sunday is not late"),
  w("feed:census-currentdata", 12 * HOUR, "keyless", ["www.census.gov"], "stocks", "read by the keyless feeds step"),
  w("feed:nass-crops", 12 * HOUR, "keyless", ["esmis.nal.usda.gov"], "stocks", "read by the keyless feeds step"),
  w("feed:finra-otc-weekly", 24 * HOUR, "keyless", ["api.finra.org"], "stocks", "read by the keyless feeds step"),
  // ---- crypto market structure (Crypto board, coin desk)
  w("feed:deribit-vol", 15 * MIN, "crypto derivatives", DERIBIT),
  w("feed:hyperliquid-funding", 10 * MIN, "crypto derivatives", ["api.hyperliquid.xyz"]),
  w("feed:okx-positioning", 30 * MIN, "crypto derivatives", OKX),
  w("feed:kraken-futures", HOUR, "crypto derivatives", ["futures.kraken.com"]),
  w("feed:bitfinex-margin", 15 * MIN, "crypto derivatives", ["api-pub.bitfinex.com"]),
  w("feed:deribit-big-trades", 15 * MIN, "crypto options", DERIBIT),
  w("feed:deribit-options-summary", 30 * MIN, "crypto options", DERIBIT),
  w("feed:coin-deribit-funding7d", 30 * MIN, "coin funding", DERIBIT),
  w("feed:coin-supply", 6 * HOUR, "coin supply", ["api.coingecko.com"], "feeds", "CoinGecko demo key: 4 reads a day"),
  w("feed:mempool-network", 15 * MIN, "bitcoin network", ["mempool.space"]),
  w("feed:tftc-etf-flows", 3 * HOUR, "etf flows", ["www.tftc.io"]),
  w("feed:coin-drivers-fng", 6 * HOUR, "coin drivers", ["api.alternative.me"]),
  // pipeline13 (2026-12-22): the Crypto tab's mood block, read by the collector, never by a page view (crypto-mood.server.ts).
  w("feed:crypto-mood-fng", HOUR, "crypto mood", ["api.alternative.me"]),
  w("feed:crypto-mood-flows", HOUR, "crypto mood", ["bitbo.io"]),
  w("feed:coin-drivers-stables", 12 * HOUR, "coin drivers", ["stablecoins.llama.fi"]),
  w("feed:coin-drivers-macro", 6 * HOUR, "coin drivers macro", YAHOO, "feeds", "read by the coin drivers day step too"),
  w("feed:coin-eth-supply", 6 * HOUR, "coin drivers", ["ultrasound.money"]),
  w("feed:sweep-paprika", 30 * MIN, "crypto sweep", ["api.coinpaprika.com"]),
  w("feed:sweep-kraken-oi", 3 * HOUR, "crypto sweep", ["futures.kraken.com"]),
  w("feed:sweep-okx-putcall", 3 * HOUR, "options sweep", OKX),
  w("feed:sweep2-deribit-basis", 30 * MIN, "basis", DERIBIT),
  w("feed:sweep2-llama-stables", 6 * HOUR, "defi", LLAMA),
  w("feed:sweep2-llama-defi", 6 * HOUR, "defi", LLAMA),
  w("feed:sweep2-okx-liq", 5 * MIN, "liquidations", OKX),
  w("feed:deribit-oi-days", 12 * HOUR, "sources3", DERIBIT, "feeds", "read by the more keyless feeds step"),
  w("feed:bitfinex-oi-days", 6 * HOUR, "sources3", ["api-pub.bitfinex.com"], "feeds", "read by the more keyless feeds step"),
  w("feed:crates-io-days", 24 * HOUR, "sources3", ["crates.io"], "feeds", "read by the more keyless feeds step"),
  w("feed:coingecko-community", 24 * HOUR, "sources3", ["api.coingecko.com"], "feeds", "read by the more keyless feeds step"),
  // ---- sentiment, attention, health, other context
  w("feed:sentiment-vix", 90 * MIN, "sentiment", YAHOO, "feeds", "read by the sentiment gauges step"),
  w("feed:sentiment-mastodon", 12 * HOUR, "sentiment", ["mastodon.social"], "feeds", "read by the sentiment gauges step (3 hours while tags are due)"),
  w("feed:hf-trending", HOUR, "ai attention", ["huggingface.co"]),
  w("feed:epoch-models", 7 * DAY, "ai attention", ["epoch.ai"]),
  w("feed:openfda", 6 * HOUR, "health signals", ["api.fda.gov"]),
  w("feed:cdc-nwss", 12 * HOUR, "health signals", ["data.cdc.gov"]),
  w("feed:cdc-nhsn-resp", 12 * HOUR, "sources3", ["data.cdc.gov"], "feeds", "read by the more keyless feeds step"),
  w("feed:bls-dates-fred", 12 * HOUR, "sources3", ["api.stlouisfed.org"], "feeds", "read by the more keyless feeds step"),
  w("feed:atlanta-mpt", 24 * HOUR, "sources3", ["www.atlantafed.org"], "feeds", "read by the more keyless feeds step"),
  w("feed:nbm-text", 6 * HOUR, "sources3", ["noaa-nbm-grib2-pds.s3.amazonaws.com"], "feeds", "read by the more keyless feeds step"),
  w("feed:s2-senate-votes", 12 * HOUR, "sources3", ["www.senate.gov"], "feeds", "read by the more keyless feeds step (sources2)"),
  w("feed:s2-house-votes", 6 * HOUR, "sources3", ["clerk.house.gov"], "feeds", "read by the more keyless feeds step (sources2 round 2)"),
  w("feed:s2-coinmetrics", 24 * HOUR, "sources3", ["community-api.coinmetrics.io"], "feeds", "read by the more keyless feeds step (sources2 round 2)"),
  w("feed:tmdb-films", 6 * HOUR, "sources3", ["api.themoviedb.org"], "feeds", "read by the more keyless feeds step"),
  w("feed:cfbd", 12 * HOUR, "sources3", ["api.collegefootballdata.com"], "feeds", "read by the more keyless feeds step"),
  // ---- sources round 4 (2026-12-08): every reader is a ReaderSpec run by the warm job "sources4" (sources4.server.ts)
  w("feed:s4-bdl-games", 6 * HOUR, "sources4", ["api.balldontlie.io"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-bdl-tier", 7 * DAY, "sources4", ["api.balldontlie.io"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-synoptic-obs", 30 * MIN, "sources4", ["api.synopticdata.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-cfbd-ref", 12 * HOUR, "sources4", ["api.collegefootballdata.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-gold-api", HOUR, "sources4", ["api.gold-api.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-eia-retail", 12 * HOUR, "sources4", ["api.eia.gov"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-gistemp", DAY, "sources4", ["data.giss.nasa.gov"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-era5-daily", DAY, "sources4", ["sites.ecmwf.int"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-funding-deribit", 6 * HOUR, "sources4", DERIBIT, "feeds", "read by the sources round 4 job"),
  w("feed:s4-funding-hyperliquid", 6 * HOUR, "sources4", ["api.hyperliquid.xyz"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-funding-kraken", 6 * HOUR, "sources4", ["futures.kraken.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-nbm-nbp", 6 * HOUR, "sources4", ["noaa-nbm-grib2-pds.s3.amazonaws.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-owm-forecast", 12 * HOUR, "sources4", ["api.openweathermap.org"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-weatherapi-forecast", 12 * HOUR, "sources4", ["api.weatherapi.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-vc-forecast", 12 * HOUR, "sources4", ["weather.visualcrossing.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-marketstack-eod", 12 * HOUR, "sources4", ["api.marketstack.com"], "feeds", "filled by the sources round 4 job from the Marketstack step's own store: no request of its own"),
  // ---- unlock round (2026-12-09): read under personal-use terms by the same job; Tomorrow.io is on, the rest wait for keys
  w("feed:s4-tomorrow-forecast", 12 * HOUR, "sources4", ["api.tomorrow.io"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-xweather-forecast", 12 * HOUR, "sources4", ["data.api.xweather.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-msf-games", 6 * HOUR, "sources4", ["api.mysportsfeeds.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-msf-injuries", 12 * HOUR, "sources4", ["api.mysportsfeeds.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-gridiron-players", DAY, "sources4", ["api.gridirondata.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-massive-minutes", 12 * HOUR, "sources4", ["api.massive.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-eodhd-eod", 12 * HOUR, "sources4", ["eodhd.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-apininjas-nfl", 12 * HOUR, "sources4", ["api.api-ninjas.com"], "feeds", "read by the sources round 4 job"),
  w("feed:s4-thesportsdb-events", DAY, "sources4", ["www.thesportsdb.com"], "feeds", "read by the sources round 4 job"),
  // ---- sources round 5 (2026-12-20): OpenFIGI reads without a key; the other three wait for theirs (sources5.server.ts)
  w("feed:s5-openfigi", 6 * HOUR, "sources5", ["api.openfigi.com"], "feeds", "read by the sources round 5 job"),
  w("feed:s5-firms", 3 * HOUR, "sources5", ["firms.modaps.eosdis.nasa.gov"], "feeds", "read by the sources round 5 job"),
  w("feed:s5-openaq", 3 * HOUR, "sources5", ["api.openaq.org"], "feeds", "read by the sources round 5 job"),
  w("feed:s5-courtlistener", 2 * HOUR, "sources5", ["www.courtlistener.com"], "feeds", "read by the sources round 5 job"),
  // ---- free sources round 1 (2026-12-24): keyless; Sleeper and the Chicago Fed only while the site is non-commercial
  w("feed:s1-cflmi", 12 * HOUR, "src1", ["api.data.chicagofed.org"], "feeds", "read by the free sources round 1 job"),
  w("feed:s1-sleeper-trending", 2 * HOUR, "src1", ["api.sleeper.app"], "feeds", "read by the free sources round 1 job"),
  w("feed:s1-sleeper-players", DAY, "src1", ["api.sleeper.app"], "feeds", "read by the free sources round 1 job; Sleeper asks for the players file once a day at most"),
  w("feed:s1-rocketlaunch", 3 * HOUR, "src1", ["fdo.rocketlaunch.live"], "feeds", "read by the free sources round 1 job"),
  // ---- free sources round 2 (2026-12-25): GFS MOS station bulletins from the already-declared api.weather.gov
  w("feed:s2-mos", 6 * HOUR, "src2", ["api.weather.gov"], "feeds", "read by the free sources round 2 job"),
  // ---- bp5 (2026-12-26): the blend's station bulletin for the Weather board's seven stations, once a UTC day (owner 12-26 item 5)
  w("feed:bp5-nbm", DAY, "bp5 nbm", ["noaa-nbm-grib2-pds.s3.amazonaws.com"], "feeds", "read once a day by the bp5 job, off until the dry read and mode=bp5-nbm-on"),
  // ---- algo6 (2026-12-28): GFS rain and wind for the Weather board's seven stations, read only by a shadow challenger
  w("feed:algo6-air", 6 * HOUR, "algo6 air", ["previous-runs-api.open-meteo.com"], "feeds", "read every six hours by the algo6 job, off until the dry read and mode=algo6-air-on"),
  // ---- algo8 (2026-12-28): the run times of the board's three models, stored on each Weather row; no chance reads them
  w("feed:algo8-runs", 2 * HOUR, "algo8 runs", ["api.open-meteo.com"], "feeds", "read every two hours by the algo8 job, off until the dry read and mode=algo8-runs-on"),
  // ---- src21 (2026-12-28): BEA's dates and figures from FRED, Canada's policy rate from the BIS, in place of two stopped hosts
  w("feed:bea-fred", 12 * HOUR, "src21 bea", ["api.stlouisfed.org"], "feeds", "read every 12 hours by the src21 job, off until the dry read and mode=src21-on&feed=bea"),
  w("feed:bis-canada", 12 * HOUR, "src21 canada", ["stats.bis.org"], "feeds", "read every 12 hours by the src21 job, off until the dry read and mode=src21-on&feed=canada"),
  // ---- sent1 (2026-12-30): public posts, public comments and central banks' speeches (voices/store.server.ts)
  w("feed:voices-mastodon", 30 * MIN, "voices mastodon", ["mastodon.social"], "feeds", "seven public tag pages each half hour, off until the dry read and mode=voices-on&feed=mastodon"),
  w("feed:voices-lemmy", 30 * MIN, "voices lemmy", ["lemmy.world"], "feeds", "one public community page each half hour, off until the dry read and mode=voices-on&feed=lemmy"),
  w("feed:voices-speeches", 6 * HOUR, "voices speeches", ["www.bis.org", "www.federalreserve.gov"], "feeds", "two feeds of speeches every six hours, off until the dry read and mode=voices-on&feed=speeches"),
  w("feed:voices-writing", 12 * HOUR, "voices writing", ["libertystreeteconomics.newyorkfed.org", "www.federalreserve.gov", "www.ecb.europa.eu"], "feeds", "sent3: three feeds of articles every twelve hours, off until the dry read and mode=voices-on&feed=writing"),
  // ---- sent7 (2027-01-01): the European Commission's surveys of managers (sent7/managers.server.ts)
  w("feed:managers-ec", DAY, "managers survey", ["ec.europa.eu"], "feeds", "one request a day, off until the dry read and mode=managers-survey-on"),
  // ---- src22 (2026-12-30): station forecasts of the German weather service; the CFTC's weekly positions since 2006
  w("feed:src22-dwd-stations", 6 * HOUR, "src22 stations", ["opendata.dwd.de"], "feeds", "read every six hours by the src22 job, off until the dry read and mode=src22-on&feed=stations"),
  w("feed:src22-cftc-history", 12 * HOUR, "src22 positions", ["publicreporting.cftc.gov"], "feeds", "read every 12 hours by the src22 job, off until the dry read and mode=src22-on&feed=positions"),
  // etherscan1 (2026-12-20): its own job, so its 30-minute gas read never waits behind the sources round 5 readers.
  w("feed:s5-etherscan-chain", 30 * MIN, "etherscan", ["api.etherscan.io"], "feeds", "read by the Etherscan job"),
  w("feed:s5-etherscan-stables", 3 * HOUR, "etherscan", ["api.etherscan.io"], "feeds", "read by the Etherscan job"),
  w("feed:votehub-polls", 6 * HOUR, "polls", ["polling.votehub.com"]),
  w("feed:sweep-regsho", 6 * HOUR, "cheap sweep", ["www.nasdaqtrader.com"], "stocks"),
  w("feed:sweep-qbr", 12 * HOUR, "nfl sweep", ["github.com"], "bets"),
  // ---- the exchanges' history feeds: only the bets lane may reach Polymarket
  w("feed:polymarket-history", 30 * MIN, "polymarket history", PM, "bets"),
  w("feed:politics-history", 3 * HOUR, "politics history", PM, "bets"),
  w("feed:sweep-poly-politics", HOUR, "politics sweep", PM, "bets"),
  w("feed:polymarket-big-trades", 15 * MIN, "polymarket big trades", PM, "bets"),
  // sentiment6: the News tab board (its keyless readers; the keyed searches stay with the page view) and the five largest
  // coins' tapes are kept by the collector, so a page view needs no request and the copy is judged by its cadence.
  w("feed:news-board", 30 * MIN, "news board", ["feeds.bbci.co.uk", "hn.algolia.com", "www.bing.com"]),
  ...WARM_TAPE_COINS.map((c) => w(`feed:coin-tape:${c}`, MIN, "coin tapes", ["api.exchange.coinbase.com"], "feeds", "a largest coin's tape: kept by the collector every half hour; its page still reads through after a minute")),
  // ---- on view: per symbol, or the page's own question
  v("feed:coin-tape:", MIN, "one coin's trade tape, read when its page is open", true),
  v("feed:coin-history:", 30 * MIN, "one coin's OKX history, read when its page is open", true),
  v("feed:coin-daily:", 6 * HOUR, "one coin's daily candles, read by its page and once a day by the coin drivers step", true),
  v("feed:coin-network:", 12 * HOUR, "one coin's chain figures, read by its page and once a day by the coin drivers step", true),
  v("feed:polymarket-closed", HOUR, "17 exchange requests a read: read when the Bets page asks, so the exchange share stays with the lists and grading"),
  r("feed:commod-petroleum-fred", 6 * HOUR, "Retired 2026-12-21 (commodities4): FRED carries none of the four series, so the read never filled; the tab shows the Macro tab's kept EIA copy. Was: EIA's weekly petroleum series through FRED (sources3): read by the Commodities feeds only while EIA's own copy is missing or over ten days old"),
  v("feed:news-moves", 30 * MIN, "the quotes of the symbols on the News page; the list is the page's own"),
  // ---- retired
  r("feed:bybit-positioning", 30 * MIN, "Bybit refused this site (2026-12-05); switched off, never asked"),
  // Feed audit round 5 (2026-12-09): two kept copies no reader writes any more (no source file names them).
  // Their keys are joined here rather than written whole: the source scans (feeds3.test.ts, feed-max-age.test.ts) take
  // every whole feed key in the code for one a reader writes, and these two are written by nothing.
  { key: ["feed", "coin-dev", ""].join(":"), prefix: true, cls: "retired", everyMs: DAY, why: "per-coin developer copies from before the Crypto developers tab kept one store; no reader writes them" },
  r(["feed", "sweep2-fpi"].join(":"), DAY, "an early sweep-2 copy; no reader writes it"),
];

/** The rule for one kv key: an exact key first, then the longest matching prefix. Null when no rule names it. */
export function ruleFor(key: string): FeedRule | null {
  let best: FeedRule | null = null;
  for (const rule of FEED_RULES) {
    if (!rule.prefix && rule.key === key) return rule;
    if (rule.prefix && key.startsWith(rule.key) && (!best || rule.key.length > best.key.length)) best = rule;
  }
  return best;
}

/** The cadence a warmed feed is held to: its own, never under the collector's beat. */
export const warmedCadenceMs = (rule: Pick<FeedRule, "everyMs">): number => Math.max(rule.everyMs, WARM_BEAT_MS);

/**
 * The cadence a reader should expect for a kept feed's figures (fresh1, 2026-12-14): a warmed feed's warmed cadence,
 * an on-view feed's own refresh time, null for a retired or unknown key. The page's as-of line is judged against it.
 */
export function expectedCadenceMs(key: string): number | null {
  const rule = ruleFor(key);
  if (!rule || rule.cls === "retired") return null;
  return rule.cls === "warmed" ? warmedCadenceMs(rule) : rule.everyMs;
}

/**
 * The warmed rules, grouped by warm job (in rule order). Given `now`, a rule's refresh time is the one its reader uses
 * at that moment (read-clock.ts: sooner inside a release window or while its market trades), so the warm step calls
 * the job when its reader would read.
 */
export function warmJobs(now?: number): Map<string, FeedRule[]> {
  const out = new Map<string, FeedRule[]>();
  for (const base of FEED_RULES) {
    const job = base.job;
    if (base.cls !== "warmed" || !job) continue;
    const every = now == null ? base.everyMs : readEveryMs(base.key, base.everyMs, now);
    const rule = every === base.everyMs ? base : { ...base, everyMs: every };
    const list = out.get(job) ?? [];
    list.push(rule);
    out.set(job, list);
  }
  return out;
}

/** Every host a lane's warm step can reach (for jobs/lanes.ts STEP_PLAN). */
export function warmHosts(lane: WarmLane): string[] {
  return [...new Set(FEED_RULES.filter((r) => r.cls === "warmed" && r.lane === lane).flatMap((r) => r.hosts ?? []))].sort();
}
