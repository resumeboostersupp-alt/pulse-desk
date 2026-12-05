# Free data sources for Pulse Desk (researched 2026-12-05)

Research only. No code was changed, no requests were sent from a shell, no accounts were created, and no keys were entered. Every fact below comes from the provider's own documentation, read through WebSearch and WebFetch.

How to read this:
- **V** means the fact was read on the provider's own page.
- **V-search** means the provider's page was quoted in a search result but not opened (often because the page refused the fetcher).
- **U** means unconfirmed.

I checked what the site already reads (`src/lib/sources.ts`, `src/lib/connections.ts`, `src/lib/outside/`) and the earlier note `research/api-options-2026-12-02.md`. Sources already in use, and hosts that are refused, are not proposed again below, except as extra endpoints on a host the site already reads.

**The one rule that covers most of this list.** Pulse Desk is a public page. Many "free" sources allow personal or non-commercial use only, or forbid showing the data to others. The licence column says which ones are safe to display, which need attribution, and which should only feed scores that the page never shows.

---

## 1. Top 40 ranked

Value is 1–5. Effort: S is under a day, M is a few days, L is a week or more.

| # | Source | What it gives | Tab it feeds | Key | Limits | Licence for a public site | Value | Effort |
|---|---|---|---|---|---|---|---|---|
| 1 | **NWS API climate text products** (already-used host api.weather.gov): `/products/types/CLI/locations/{LOC}/latest`, also CF6, DSM; product text at `/products/{id}` | The daily and monthly climate reports that Kalshi temperature contracts settle on | Weather | none; send a User-Agent | Limit not published; retry after about 5 s | NWS says the data is "open data, free to use for any purpose" (V) | **5**: replaces the refused mesonet source for settlement. History is probably only about 7 days (U), so save each report as it is issued. | S |
| 2 | **NBM text bulletins** (NBH/NBS/NBE): `nomads.ncep.noaa.gov/pub/data/nccf/com/blend/prod/blend.YYYYMMDD/CC/text/`, also archived on AWS | Per-station forecast max/min with a spread (TXN, TXNSD) from the National Blend of Models | Weather | none | Not stated | NOAA open data (V-search) | **5**: a calibrated per-station high with uncertainty, exactly the shape of the contracts | M |
| 3 | **Aviation Weather Center** `aviationweather.gov/api/data/metar?ids=KNYC,...&format=json` (also taf, stationinfo) | Hourly METARs at the settlement stations, including the 6-hour max/min groups | Weather | none; custom User-Agent | 100 requests/min, 400 entries per answer; 30 days of history | US government (V) | **4**: tracks the running daily high during the day; server-side only (CORS blocked) | S |
| 4 | **NCEI Access Data Service, daily summaries** (already-used host): `ncei.noaa.gov/access/services/data/v1?dataset=daily-summaries&stations=USW00094728&dataTypes=TMAX,TMIN,PRCP,SNOW` | Official GHCN-Daily max, min, rain and snow per station, back decades | Weather | none | None stated | NOAA open (V) | **4**: a deep settlement archive and backfill for the weather correction; about 1 day behind. Station IDs U. | S |
| 5 | **NY Fed Markets API extras** (already-used host): `/api/rates/secured/{sofr,bgcr,tgcr}/last/n.json`, `/api/rp/...` (repo and reverse repo), `/api/soma/summary.json`, `/api/pd/...` (primary dealers), `/api/fxs/...` (swap lines) | SOFR and repo rates, reverse-repo take-up, Fed balance sheet (QT), dealer positions, central-bank swap lines | Macro, rates | none | None published | Copying allowed with attribution; show a terms-of-use notice and a no-endorsement disclaimer. SOFR/BGCR carry a DTCC note. (V) | **4**: daily liquidity gauges; spec at `markets.newyorkfed.org/static/docs/markets-api.yml` | S |
| 6 | **Treasury Fiscal Data extras** (already-used host): `v1/accounting/dts/operating_cash_balance` and other DTS tables, `v1/accounting/mts/mts_table_1..9`, `v2/accounting/od/debt_to_penny`, `v1/accounting/od/upcoming_auctions` | Treasury General Account balance (daily from 2005), monthly deficit, total debt, auction calendar | Macro, rates | none | None published | "Free, without restriction", commercial use allowed (V) | **4**: TGA liquidity, deficit and debt-ceiling questions | S |
| 7 | **Polymarket price history and Data API v2** (already-used hosts): `clob.polymarket.com/prices-history?market={token}&interval=max&fidelity=` ; `data-api.polymarket.com/v2/oi`, `/v2/live-volume`, `/v2/resolutions`, `/v2/leaderboard` | Full price history per outcome, open interest, resolutions | Bets | none | Not stated | Not stated | **4**: lets the site grade Polymarket against outcomes, which sources.ts says it cannot do yet (V) | S |
| 8 | **Kalshi historical and candlesticks** (allowed host api.elections.kalshi.com): `/historical/markets`, `/historical/trades`, `/series/{s}/markets/{t}/candlesticks`, `/markets/trades`, `/markets/{t}/orderbook` | Settled-market archive, price bars, trade tape, depth | Bets | none for public reads | Basic tier 20 requests/s; unauthenticated limits unpublished | Exchange terms (not re-read) | **4**: the crowd's price path for grading; markets settled before a cutoff move to `/historical` (V docs.kalshi.com) | S |
| 9 | **TFTC "Commoner" Bitcoin ETF tracker**: `tftc.io/bitcoin-etf-flows/data.json`, `/latest.json` | Daily US spot Bitcoin ETF flows from 2024-01-11 | Crypto | none | n/a | **CC BY 4.0**; give the attribution line on the methodology page (V) | **4**: a legally clean replacement or cross-check for the bitbo page read | S |
| 10 | **Deribit extra public methods** (already-used host): `public/get_volatility_index_data` (DVOL), `get_historical_volatility`, `get_funding_rate_history` | Bitcoin and Ether implied-vol index history, realised vol, perpetual funding | Crypto | none | Unauthenticated limit not on the page | Not stated | **4**: an implied-vol time series for coin questions (V docs.deribit.com) | S |
| 11 | **nflverse-data releases** (`github.com/nflverse/nflverse-data/releases/download/{tag}/...`): pbp, player_stats, snap_counts, injuries, depth_charts, nextgen_stats, ftn_charting, rosters | Play-by-play from 1999, snaps, injuries, Next Gen Stats | Sports: NFL and props | none | GitHub asset downloads | CC-BY-4.0; FTN is CC-BY-SA and must credit "FTN Data via nflverse" (V) | **4**: the "nflverse" gap in sources.ts; feeds props | M |
| 12 | **Census economic indicators (EITS)**: `api.census.gov/data/timeseries/eits/{marts,advm3,resconst,ressales,ftd,bfs,...}` | Retail sales, durable goods, housing starts, new-home sales, trade, business formation | Macro, release markets | **free key now required** (api.census.gov/data/key_signup.html) | Not stated | Public domain (V) | **4**: actual figures for the release contracts the site has no source for | M |
| 13 | **BLS release calendar and RSS**: `bls.gov/schedule/news_release/bls.ics` ; `bls.gov/feed/{empsit,cpi,ppi}.rss` | Machine-readable release dates and release alerts | Macro calendar | none | n/a | Public domain (V) | **4**: exact release times for CPI and jobs markets. The www.bls.gov schedule pages were ruled out earlier; check that the .ics answers from the host. | S |
| 14 | **EIA v2 extras** (key exists): `/v2/petroleum/stoc/wstk`, `/petroleum/sum/sndw`, `/petroleum/pnp/wiup`, `/natural-gas/stor/wkly`, `/electricity/rto/region-data` (EIA-930), `/steo` | Weekly oil inventories, refinery use, gas storage, hourly grid load and fuel mix, official outlook | Futures, Macro | existing key | About 40/day used now | Public domain with citation (V route families; leaf routes U) | **4**: weekly inventory and storage releases that move oil and gas | S |
| 15 | **FINRA OTC Transparency** (already-used host api.finra.org): `otcMarket/name/weeklySummary`, `monthlySummary`, `otcBlockSummary`, `thresholdList` | Dark-pool (ATS) and off-exchange volume by ticker, block-trade statistics, OTC threshold list | Stocks | free "Public" credential at developer.finra.org (terms say it is required) | 1,200 requests/min; 5,000 rows per call | Redistribution allowed if FINRA is named, no fee is charged, and onward redistribution is forbidden (V) | **4**: dark-pool share per ticker, publicly displayable | M |
| 16 | **mempool.space REST**: `mempool.space/api/v1/fees/recommended`, `/difficulty-adjustment`, `/mining/hashrate/:period`, `/mining/pools/:period`, `/lightning/statistics/:interval` | Bitcoin fees, hashrate, difficulty, pool shares, Lightning | Crypto | none | Enforced but no number given; 429s, then bans (V) | Terms page text not extracted (U) | **4**: on-chain context for hashrate and fee questions | S |
| 17 | **Bybit v5 market**: `api.bybit.com/v5/market/open-interest`, `/account-ratio`, `/funding/history`, `/tickers` | Open interest and long/short ratio from 2020, funding history | Crypto | none | 600 requests per 5 s per IP (V) | No display terms found | **3**: a second venue for positioning; US access from the host is U | S |
| 18 | **OKX rubik and other public endpoints** (already-used host): `/api/v5/rubik/stat/contracts/long-short-account-ratio`, `/rubik/stat/taker-volume`, `/public/open-interest`, `/public/liquidation-orders`, `/public/funding-rate-history` | Long/short, taker flow, liquidations, funding history | Crypto | none | Per IP | Not stated | **3**: liquidations and positioning on a host the site already reads (names V; exact paths U) | S |
| 19 | **Kraken Futures**: `futures.kraken.com/derivatives/api/v3/tickers`, `/historical-funding-rates?symbol=PF_BTCUSD` | Mark price, open interest, funding and predicted funding, option greeks | Crypto | none | Not stated | Not stated | **3**: a US-reachable derivatives venue (V) | S |
| 20 | **Hyperliquid extras** (already-used host): `predictedFundings`, `fundingHistory`, `candleSnapshot`, `l2Book` | Predicted funding on Hyperliquid **and** on Binance and Bybit, in one call | Crypto | none | Weight limit U | Not stated | **3**: cross-venue funding without the blocked Binance futures host (V) | S |
| 21 | **Bitfinex stats**: `api-pub.bitfinex.com/v2/stats1/pos.size:1m:tBTCUSD:long/hist` (and short); `/v2/book/fUSD/P0` | The classic Bitfinex margin longs/shorts series, and USD lending rates | Crypto | none | stats 15/min (V) | Not stated | **3**: a widely watched positioning series | S |
| 22 | **Delphi Epidata**: `api.delphi.cmu.edu/epidata/` (FluView, NHSN mirrors) | Flu and illness rates and hospital series, years of history | Health / CDC | optional free key | Without a key: 60 requests/hour | Licence per underlying source (V) | **3**: one clean API for flu-count questions | S |
| 23 | **CDC wastewater (NWSS)**: `data.cdc.gov/resource/j9g8-acpt.json` (already-used host) | Weekly wastewater virus levels, which lead case counts | Health | optional Socrata token | IP throttling | US government (V-search; dataset ID U; 2ew6-ywp6 was archived 2025-09) | **3**: a leading signal for count questions | S |
| 24 | **GovInfo API**: `api.govinfo.gov/collections/{FR,BILLS,PLAW,CREC}/{since}`, `/published/{from}/{to}` | Federal Register (executive orders, rules), bill text, public laws | Politics | api.data.gov key (existing DATA_GOV_API_KEY should work, U) | 36,000/hour (V) | US government works (V) | **3**: the way to get Federal Register data, since federalregister.gov shows a bot challenge | S |
| 25 | **NOAA Space Weather Prediction Center**: `services.swpc.noaa.gov/json/` (Kp, solar wind, X-ray flares) | Live geomagnetic and solar-flare readings | Weather / science bets | none | Not stated | NOAA (V) | **3**: settles solar-storm questions | S |
| 26 | **SPC storm reports**: `spc.noaa.gov/climo/reports/{today,yesterday,YYMMDD}_rpts.csv` | Tornado, hail and wind reports; today's list refreshed every 10 min | Weather | none | n/a | NOAA (V-search; doc page refused the fetcher) | **3**: tornado-count questions | S |
| 27 | **USGS ComCat query** (already-used host): `earthquake.usgs.gov/fdsnws/event/1/query` | Event lists with magnitude, place and time, any window | Hazards | none | 20,000 events per query (V) | US government | **3**: settle-grade lists, not only counts | S |
| 28 | **OpenFEMA**: `fema.gov/api/open/v2/DisasterDeclarationsSummaries` | Disaster declarations since 1953 (U) | Hazards / politics | none | 200 requests per 5 min (V) | Free, with citation guidance | **3**: declaration questions | S |
| 29 | **openFDA**: `api.fda.gov/drug/drugsfda.json`, `/drug/enforcement.json` | Drug approvals and recalls | Stocks (biotech), news | optional key | No key: 240/min, 1,000/day (V) | openFDA terms (CC0 U) | **3**: approval events for biotech holdings | S |
| 30 | **Chicago Fed NFCI and CARTS**: chicagofed.org/research/data/{nfci,carts} | Weekly financial conditions; a weekly retail-sales nowcast | Macro | none | n/a | Terms not read | **3**: CARTS is an outside view for retail-sales markets (schedule V; file URLs U) | M |
| 31 | **Dallas Fed Weekly Economic Index**: xlsx on dallasfed.org/research/wei | A weekly real-activity index from 2008 | Macro | none | n/a | Site terms | **3**: a weekly nowcast beside GDPNow (V) | S |
| 32 | **Atlanta Fed Market Probability Tracker**: RSS `atlantafed.org/rss/MarketProbabilityTracker`, plus a data download | Rate-path odds from SOFR options | Fed questions | none | n/a | Terms not read | **3**: a second futures-implied view beside the Fed funds futures read (file format U) | M |
| 33 | **Indeed Hiring Lab job postings**: `github.com/hiring-lab/job_postings_tracker` (aggregate_job_postings_US.csv) | Daily job-postings index from 2020, refreshed weekly | Macro (jobs) | none | GitHub raw | **CC BY 4.0**, cite "Indeed Hiring Lab" (V) | **3**: labour demand ahead of the jobs report | S |
| 34 | **OpenFIGI**: `POST api.openfigi.com/v3/mapping` | Ticker to FIGI mapping, security type | Stocks (data plumbing) | optional free key | No key: 25 requests/min; with key: 250/min (V) | Public domain (V) | **3**: keeps renamed and delisted tickers joined | S |
| 35 | **TreasuryDirect securities**: `treasurydirect.gov/TA_WS/securities/{auctioned,announced,upcoming}?format=json` | Auction results by CUSIP (high yield, bid-to-cover), announcements | Rates | none | 250 results per call (V) | US government; usage terms page not read | **3**: fresher than the auctions_query the site uses, which looked behind | S |
| 36 | **USDA NASS Quick Stats**: `quickstats.nass.usda.gov/api/api_GET/` | Crop progress, condition, yields | Futures (grains) | free key by email | 50,000 records per call | Must show the "uses the NASS API but is not endorsed" notice (V) | **3**: weekly crop condition for grain futures | S |
| 37 | **Epoch AI data**: `epoch.ai/data/ai_models.zip`, `benchmark_data.zip` | Model compute, release dates, benchmark scores, updated near daily | AI | none | n/a | **CC BY** (V) | **3**: a structured record for frontier-release and benchmark questions | S |
| 38 | **Hugging Face trending** (already-used host): `huggingface.co/api/trending?type=model` | Trending models, datasets and spaces | AI | none | HF limits | HF terms | **3**: release attention; replaces Papers with Code, which shut in 2025 (V) | S |
| 39 | **TMDB**: `api.themoviedb.org/3/trending/movie/day`, `/movie/upcoming`, `/movie/now_playing` | Release dates, trending films | Entertainment | free key | Not on the FAQ page | Non-commercial; show the TMDB notice and logo (V) | **3**: release calendar and popularity for box-office questions | S |
| 40 | **CollegeFootballData**: `api.collegefootballdata.com` | College football (and basketball via CBBD) lines, ratings, play-by-play | Sports | free key (collegefootballdata.com/key) | 1,000 calls/month free (V-search) | Commercial use permitted (V) | **3**: college football, which has no outside view today | M |

---

## 2. All other credible sources, by area

Each line gives the endpoint, then the key status, then a note.

### Weather and hazards
- **NWS observations**: `api.weather.gov/stations/{KNYC}/observations/latest`. No key. 7 days of history (V).
- **NWS gridpoint raw grids, alerts and forecast discussions**: `/gridpoints/{wfo}/{x},{y}`, `/alerts/active/area/{ST}`, `/products/types/AFD/locations/{wfo}`. No key (V).
- **NCEI Climate Data Online v2**: `ncei.noaa.gov/cdo-web/api/v2/`. Free token. 5 requests/s and 10,000/day (V-search).
- **NCEI Local Climatological Data v2**: station-year files. No key. Whether the API serves it is U.
- **AWS NODD HRRR**: `s3://noaa-hrrr-bdp-pds`. No key; back to 2014 (V).
- **AWS NODD NBM**: `s3://noaa-nbm-grib2-pds`. No key (V).
- **AWS NODD GFS**: `s3://noaa-gfs-bdp-pds`. No key (bucket name U).
- **CPC 6–10 / 8–14 day outlooks**: `cpc.ncep.noaa.gov/products/GIS/GIS_DATA/us_tempprcpfcst/`. No key (6–10 day V; 8–14 day U).
- **NHC extras**: GIS RSS (`nhc.noaa.gov/gis/rss.php`), the per-storm archive at `nhc.noaa.gov/api/archive/storms/{yr}/{id}/`, and HURDAT2 best-track history (1851 onward). No key (V-search).
- **NOAA Tides & Currents**: `api.tidesandcurrents.noaa.gov/api/prod/datagetter`. No key (V).
- **USGS Water Data OGC API**: `api.waterdata.usgs.gov/ogcapi/v1/`. Key optional (V).
- **NASA FIRMS fire detections**: `firms.modaps.eosdis.nasa.gov/api/area/csv/{MAP_KEY}/...`. Free map key; 5,000 requests per 10 min (V).
- **NASA EONET**: `eonet.gsfc.nasa.gov/api/v3/events`. No key (V).
- **GDACS**: `gdacs.org/gdacsapi/api/events/geteventlist/SEARCH`. No key; attribution required (V-search).
- **US Drought Monitor**: `usdmdataservices.unl.edu/api/USStatistics/...`. No key; weekly, from 2000 (V/U).
- **NOHRSC snow analyses**: `nohrsc.noaa.gov/archived_data`. No key (V).
- **Meteostat bulk dumps**: meteostat.net/docs/data. No key; **CC BY 4.0, commercial use OK** (V).
- **OpenAQ v3**: `api.openaq.org/v3/`. Free key; 60/min (V).
- **AirNow**: `airnowapi.org`. Free key; follow its data-use guidelines (V).
- **Open-Meteo historical-forecast and archive APIs** (provider already used): `historical-forecast-api.open-meteo.com`. No key; non-commercial only (V; hostnames U).

### Health
- **CDC measles data**: CSV links on `cdc.gov/measles/data-research`. Weekly (V-search).
- **CDC NHSN respiratory hospital data**: data.cdc.gov `ua7e-t2fy` (dataset ID U).
- **WHO GHO OData**: `ghoapi.azureedge.net/api`. No key; licence U.

### Macro, Fed and Treasury
- **NY Fed research files**: GSCPI, Multivariate Core Trend, Survey of Consumer Expectations, Household Debt (xlsx on newyorkfed.org). No key; each needs its source line (file URLs U).
- **Fed Board release files**: `federalreserve.gov/releases/h15/data/...` (.txt) and the Data Download Program. No key. **The DDP packages retire 2027-03-31** (V).
- **Treasury TIC major foreign holders**: ticdata.treasury.gov. No key (current filename U).
- **Philadelphia Fed Survey of Professional Forecasters**: xlsx. No key. "All rights reserved", so no reuse licence (V).
- **Philadelphia Fed ADS index**: xlsx. No key (U whether it is discontinued).
- **Kansas City Fed Financial Stress Index**: `kcresearch-share.kansascityfed.org/kc-fsi/kcfsi.csv`. No key (path U).
- **Kansas City Fed LMCI**: xlsx archive. No key (U).
- **Dallas Fed trimmed-mean PCE**: dallasfed.org/research/pce. No key (U).
- **Richmond Fed manufacturing survey**: `richmondfed.org/.../mfg_historicaldata.xlsx`. No key (V).
- **Census international trade**: `api.census.gov/data/timeseries/intltrade/{exports,imports}/...`. Key required (V).
- **CFPB Consumer Credit Trends**: CSV on consumerfinance.gov. No key (V).
- **FDIC BankFind**: `api.fdic.gov/banks`. No key; bank failures (V; paths U).

### Energy, grid and agriculture
- **ERCOT Public API**: `api.ercot.com/api/public-reports/...`. Free registration and subscription key; 30 requests/min (V).
- **CAISO OASIS**: `oasis.caiso.com/oasisapi/SingleZip`. No key (U).
- **ISO-NE web services**: `webservices.iso-ne.com/api/v1.1/`. Free ISO Express account (V).
- **NYISO MIS CSVs**: `mis.nyiso.com/public/csv/...`. No key (U).
- **SPP file browser / FTP**: no key (U).
- **MISO public API**: `public-api.misoenergy.org`. No key (U).
- **EIA wholesale electricity page**: eia.gov/electricity/wholesalemarkets. No key; ISO prices without ISO keys (U).
- **Baker Hughes rig count**: Excel on rigcount.bakerhughes.com. No key; the file URL is not stable (U).
- **USDA AMS MyMarketNews**: `marsapi.ams.usda.gov/services/v1.2/reports`. Free key (V).
- **USDA WASDE**: CSV and text (`usda.gov/oce/commodity/wasde/wasdeMMYY.txt`). No key (U).
- **USDA ERS**: `api.ers.usda.gov`. api.data.gov key (V).

### Shipping and travel
- **IMF PortWatch**: `services9.arcgis.com/.../Daily_Chokepoints_Data` FeatureServer. No key (licence U).
- **Port of Los Angeles TEU**: HTML page. No key (U).
- **OpenSky Network**: `opensky-network.org/api/states/all`, `/flights/arrival`. Free OAuth client; **non-commercial only** (V).
- **airplanes.live**: `api.airplanes.live/v2/`. No key; 1 request/s; non-commercial (V-search).
- **FAA NAS status**: `nasstatus.faa.gov/api/airport-status-information`. No key (U).
- **CBP border wait times RSS**: `bwt.cbp.gov/api/bwtrss/...`. No key (V-search).
- **MTA daily ridership**: `data.ny.gov/resource/sayj-mze2.json`. Optional token (V-search).

### International central banks and statistics
- **Bank of Japan time-series API** (new 2026-02): stat-search.boj.or.jp. No key. You must credit the BOJ and notify it before launching a service (U).
- **Riksbank SWEA**: developer.api.riksbank.se. Anonymous: 5/min and 1,000/day (V).
- **Norges Bank SDMX**: `data.norges-bank.no/api/data/...`. No key (U).
- **Swiss National Bank**: `data.snb.ch/api/cube/{id}/data/csv/en`. No key (U).
- **Reserve Bank of Australia**: `rba.gov.au/statistics/tables/csv/f1-data.csv`. No key; cite the RBA (V).
- **Australian Bureau of Statistics**: `data.api.abs.gov.au/rest/` (SDMX). No key (V).
- **Japan e-Stat**: free appId; visible credit required (V).
- **BIS**: `stats.bis.org/api/v2`. No key; cite the BIS (V).
- **OECD**: `sdmx.oecd.org`. No key; 60 downloads/hour (V).
- **IMF SDMX 3.0**: `api.imf.org/external/sdmx/3.0` (key policy U).
- **DBnomics aggregator**: `api.db.nomics.world/v22/`. No key; licence set per source (V).

### Stocks, options and market structure
- **FINRA otcDailyList and fixed-income aggregates**: api.finra.org. Free credential (V catalog).
- **Nasdaq Trader symbol directory**: `nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt`, `otherlisted.txt`. No key; personal use only (V).
- **Nasdaq Reg SHO threshold list**: `nasdaqtrader.com/dynamic/symdir/regsho/nasdaqth{YYYYMMDD}.txt`. No key (V; filename pattern inferred).
- **NYSE threshold lists**: linked from nyse.com/regulation. No key (U).
- **Cboe daily options statistics**: `cboe.com/us/options/market_statistics/daily/?dt=` (put/call ratios). HTML only; personal use (V).
- **Cboe equities market share**: `cboe.com/us/equities/market_statistics/market/YYYY-MM-DD/`. HTML; personal use (V).
- **OCC series search**: `marketdata.theocc.com/series-search?symbolType=U&symbol=`. No key (U).
- **OCC position limits**: `marketdata.theocc.com/position-limits`. No key (U).
- **OCC OTC and futures open interest**: `marketdata.theocc.com/otc-open-interest`. No key (U).
- **GLEIF**: `api.gleif.org/api/v1/lei-records`. No key; CC0 (V licence).
- **Wikidata SPARQL**: `query.wikidata.org/sparql`. No key; CC0 (V).
- **Interactive Brokers stock-loan file**: FTP user `shortstock`. Terms U (see the earlier note).
- **Nasdaq Data Link**: `data.nasdaq.com/api/v3/`. Free key; mostly government series now (V limits).
- **Massive (formerly Polygon) Stocks Basic**: free key; 5 requests/min, end-of-day only; individual use (V-search).

### Crypto
- **Gate.io futures contract stats and liquidations**: `api.gateio.ws/api/v4/futures/{settle}/contract_stats`, `/liq_orders`. No key (V).
- **Bitstamp**: `bitstamp.net/api/v2/ohlc/{pair}/`. No key; 10,000 requests per 10 min; **commercial use needs a licence** (V).
- **Gemini market data**: `api.gemini.com`. No key (V).
- **Kraken spot OHLC**: `api.kraken.com/0/public/OHLC`. No key; only the last 720 candles (V).
- **dYdX v4 indexer**: `/v4/historicalFunding/{market}`. No key (mainnet host U).
- **CoinMarketCap Basic**: `pro-api.coinmarketcap.com`. Free key; 15,000 credits/month; commercial use for one product included (V).
- **Coin Metrics Community**: `community-api.coinmetrics.io/v4`. No key; 10 requests per 6 s (licence variant U).
- **Solana public RPC**: `api.mainnet.solana.com`. No key; 100 requests per 10 s (V-search).
- **Chainlink price feeds via public RPC**: U.
- **1ML Lightning statistics**: no key (U).
- **Coinbase Exchange product stats** (already-used host): `/products/{id}/stats`. No key (V).
- **SoSoValue ETF flows**: key by request (free availability U).

### Prediction markets
- **Limitless Exchange**: `api.limitless.exchange`. No key for market reads (V).
- **Polymarket Gamma extras**: `/sports`, `/teams`, `/events/results`, `/series`, `/comments`, `/public-search`. No key (V).
- **Manifold bets and positions**: `/v0/bets`, `/v0/market/{id}/positions`, `/v0/market-probs`. No key; 500 requests/min (V).

### Sports
- **OpenF1**: `api.openf1.org/v1/`. No key for history; 30 requests/min; CC BY-NC-SA (V).
- **football-data.org**: `api.football-data.org/v4/`. Free key; 10 requests/min; scores delayed on free (V).
- **openfootball football.json**: raw GitHub. No key; **CC0** (V).
- **StatsBomb open data**: raw GitHub. Credit and logo required (V).
- **TheSportsDB**: `thesportsdb.com/api/v1/json/123/`. Free test key; results capped per call (V).
- **balldontlie**: `api.balldontlie.io`. Free key; 5 requests/min; teams, players and games only (V).
- **SportsGameOdds Amateur**: `api.sportsgameodds.com`. Free key; 2,500 objects/month, including props (V).
- **MLB StatsAPI**: `statsapi.mlb.com/api/v1/`. No key; MLBAM says individual, non-commercial use (U).
- **Baseball Savant CSV**: `baseballsavant.mlb.com/statcast_search/csv`. No key; same MLBAM notice (U).
- **NHL stats REST**: `api.nhle.com/stats/rest/en/...`. No key (U).
- **sportsdataverse-data releases**: GitHub. No key; licence U.
- **Jeff Sackmann tennis_atp / tennis_wta**: GitHub returned 404 on 2026-12-05 (U); CC BY-NC-SA per mirrors.
- **FiveThirtyEight data archive**: GitHub. CC-BY-4.0; frozen since 2023 (V).

### Entertainment and consumer
- **OMDb**: `omdbapi.com`. Free key; 1,000/day; CC BY-NC (V). Gives Rotten Tomatoes and Metacritic fields.
- **Trakt**: `api.trakt.tv/movies/boxoffice`, `/trending`. Free client ID (U).
- **YouTube Data API v3**: `/videos?chart=mostPopular&regionCode=US`. Free key; 10,000 units/day (V).
- **Twitch Helix**: `/helix/games/top`, `/helix/streams`. Free app token (V).
- **IGDB**: `api.igdb.com/v4/`. Twitch client ID; 4 requests/s; non-commercial (V).
- **SteamSpy**: `steamspy.com/api.php?request=top100in2weeks`. No key; about 1 request/s (V).
- **Steam Web API, keyed** (ISteamChartsService): free key; 100,000/day; Valve attribution required (V).
- **NYT Books API**: `api.nytimes.com/svc/books/v3/lists/current/{list}.json`. Existing NYT key (U).
- **Last.fm**: `ws.audioscrobbler.com/2.0/?method=chart.getTopTracks`. Free key (terms U).
- **RocketLaunch.live**: `fdo.rocketlaunch.live/json/launches/next/5`. No key; credit required (V).
- **CelesTrak**: `celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=JSON`. No key; **at most 1 download per 2 h per dataset** (V).

### AI and tech
- **Artificial Analysis Data API**: `artificialanalysis.ai/api/v2/`. Free key; attribution required (V).
- **arXiv API**: `export.arxiv.org/api/query`. No key; 1 request every 3 s (V).
- **Semantic Scholar**: `api.semanticscholar.org/graph/v1/`. Optional key (V).
- **GitHub REST releases**: `api.github.com/repos/{o}/{r}/releases`. 60/hour without a token (V).
- **pypistats**: `pypistats.org/api/packages/{pkg}/recent`. No key (V).
- **npm downloads**: `api.npmjs.org/downloads/point/{period}/{pkg}`. No key (V).
- **Hugging Face daily papers**: `huggingface.co/api/daily_papers` (U).
- **Hacker News Firebase**: `hacker-news.firebaseio.com/v0/topstories.json`. No key; no rate limit (V).
- **Bluesky public AppView**: `public.api.bsky.app/xrpc/app.bsky.feed.searchPosts`. No auth; 3,000 requests per 5 min (V-search).

### Politics, courts and elections
- **Regulations.gov v4**: `api.regulations.gov/v4/documents`. api.data.gov key; displaying the data requires a link to the regulations.gov terms (V).
- **Congress.gov house-vote (beta)**: `/v3/house-vote/{congress}/{session}/{roll}`. Existing key (V-search).
- **House Clerk roll-call XML**: `clerk.house.gov/evs/YYYY/rollNNN.xml`. No key (V-search). Senate XML is U.
- **unitedstates/congress-legislators**: `unitedstates.github.io/congress-legislators/legislators-current.json`. CC0 (V).
- **CourtListener v4**: `courtlistener.com/api/rest/v4/`. Free token; **only 125 requests/day** (V).
- **Oyez**: `api.oyez.org/cases`. No key; terms U.
- **Federal Reserve RSS**: `federalreserve.gov/feeds/press_all.xml`, `press_monetary.xml`, `speeches.xml`. No key (V).
- **MIT Election Lab**: Harvard Dataverse. No key; licence likely CC0 (U).
- **538 polls archive**: GitHub. Static since 538 closed (V).

---

## 3. Do not use (free to look at, but not usable here)

| Source | Reason |
|---|---|
| **Etherscan free tier** | Free users may not show API data to end users (etherscan.io/apiterms). |
| **DefiLlama free API** | Terms forbid republishing in any form without permission (defillama.com/terms 8.4, 8.7, 8.10). Ask first, or use it for back-end scores only. |
| **Binance Vision bulk archive** | CC BY-NC-SA; commercial use excluded; derived data must keep the same licence. |
| **CoinPaprika free** | Personal use only. |
| **blockchain.com charts** | Charts now start at the $99/month Analyst tier. |
| **Dune** | No API on the free plan. |
| **Glassnode** | API for Professional subscribers only. |
| **CoinDesk Data (formerly CryptoCompare)** | Free tier retired 2026-05-21. |
| **CoinCap v3** | Key required; 500 credits/month. |
| **beaconcha.in** | 30-day trial only. |
| **Token Terminal, Flipside, Messari** | API is paid. |
| **Farside Investors** | No reuse licence found; use TFTC instead. |
| **ultrasound.money, L2BEAT** | No official public API. |
| **PJM Data Miner 2** | Redistribution "strictly prohibited" without a PJM licence. |
| **ISM PMI, Conference Board, NAR** | Paid or no feed. |
| **University of Michigan sentiment** | 4-week embargo on the public site; other reuse needs written consent. |
| **Redfin Data Center** | Terms restrict automated access. |
| **Zillow Research** | Attribution required; CSV paths change; page refused the fetcher. Treat as unconfirmed. |
| **Freightos/Baltic FBX** | Licensed indices. |
| **iShares, SPDR, Vanguard and Invesco holdings files** | iShares terms forbid automated copying; SSGA forbids public use without permission. |
| **OTC Markets** | Needs a paid distribution agreement. |
| **NYSE TAQ, MIAX data, Nasdaq Daily Market Summary** | Sold or approval-gated. |
| **Twelve Data, FMP, Finnhub, marketstack, Massive, EODHD free tiers** | Personal or non-display licences (Twelve Data: "not licensed for commercial use"; display needs a business plan). |
| **Tradier sandbox** | Now tied to a brokerage account. |
| **IEX Cloud** | Shut down 2024-08-31. |
| **NewsAPI.org** | Free plan "cannot be used in a staging or production environment." |
| **Mediastack, TheNewsAPI, Currents** | Tiny quotas or non-commercial. |
| **Synoptic Data** | Public map display needs written consent. |
| **OpenSecrets API** | New registrations ended in 2025. |
| **Google Trends API** | Allow-list alpha only. |
| **Pinnacle API** | Closed to the public since 2025-07-23. |
| **odds-api.io** | New free keys paused since 2026-08; plans from £49/month. |
| **Good Judgment** | The FutureFirst API is paid; GJ Open has no API. |
| **OpenF1 live data** | Paid (€9.90/month); history is free. |
| **Papers with Code** | Shut down July 2025. |
| **FlixPatrol, DataGolf, KenPom, Silver Bulletin, JustWatch, Goodreads, Spotify Charts, AP, Reuters, Decision Desk HQ, Ballotpedia, Cook, ProMED, X** | Paid, closed, or no API. |
| **Federal Register (federalregister.gov)** | Served an anti-bot "unblock" page, so the fetcher stopped. Use GovInfo instead. |

**Licence warnings on sources already in use** (worth knowing, not new):
- **Box Office Mojo** runs under the IMDb Conditions of Use, which forbid "data mining, robots, screen scraping."
- **api.nasdaq.com** and **Nasdaq Trader**: nasdaq.com terms bar automated capture, and Nasdaq Trader content needs written consent to display.
- **Yahoo query1**: the terms (secondhand) ban automated means.
- **Open-Meteo**: free tier is non-commercial only. Ads or subscriptions would make the site commercial.
- **Cboe website**: personal, non-commercial use only.
- **Steam Web API**: data licensed for personal use, and Valve attribution is required.
- **MLB StatsAPI**: individual, non-commercial use.

---

## 4. Existing sources not fully used

- **Kalshi** (api.elections.kalshi.com/trade-api/v2):
  - `/historical/markets`, `/historical/trades`, `/historical/cutoff`
  - `/series/{s}/markets/{t}/candlesticks` and the batch and event candlesticks
  - `/markets/trades`, `/markets/{t}/orderbook`
  - `/events/{e}/metadata`, event forecast-percentile history
  - `/exchange/schedule`, `/exchange/status`, live sports data
- **Polymarket**:
  - CLOB: `/prices-history`
  - Data API v2: `/v2/oi`, `/v2/live-volume`, `/v2/resolutions`, `/v2/leaderboard`, `/v2/positions?market=`, `/v2/prices-history`
  - Gamma: `/sports`, `/events/results`, `/series`, `/comments`, `/market-clarifications`, `/public-search`
- **Manifold**: `/v0/bets` (rebuild price history from it), `/v0/market/{id}/positions`, `/v0/market-probs`, and the bulk data dumps.
- **NWS api.weather.gov**:
  - `/products/types/{CLI,CF6,DSM,AFD}/locations/{loc}/latest`
  - `/stations/{id}/observations/latest`
  - `/gridpoints/{wfo}/{x},{y}` (raw grids)
  - `/alerts/active/count`
- **NCEI Access Data Service**: `dataset=daily-summaries` (GHCN-Daily) and `global-summary-of-the-year`. The site uses only the normals dataset.
- **Open-Meteo**: historical-forecast API (past model runs from 2022, for skill checks), plus the archive, air-quality, flood and seasonal APIs.
- **NHC**: GIS RSS, the per-storm archive API, HURDAT2.
- **USGS**: `/fdsnws/event/1/query` event lists (the site uses only `/count`).
- **NY Fed Markets**: SOFR, BGCR, TGCR, OBFR, the all-rates endpoint, repo and reverse repo, SOMA, primary dealers, FX swaps, securities lending.
- **Treasury Fiscal Data**: DTS (TGA), MTS tables 1–9, debt_to_penny, rates_of_exchange, upcoming_auctions.
- **BLS**: `bls.ics` calendar and the RSS feeds. Also series beyond CPI and jobs: JOLTS (JT), PPI (WP), ECI (CI), import prices (EI), state unemployment (LA). Series IDs are from the BLS catalogue and were not checked this session.
- **BEA**: Regional (state GDP and income), ITA (trade), GDPbyIndustry, NIUnderlyingDetail (not checked this session).
- **EIA (key exists)**: weekly petroleum stocks and supply, refinery utilisation, natural-gas storage, EIA-930 hourly grid data, STEO.
- **Census**: the EITS and international-trade APIs. The site reads only the calendar page, and a key is now required.
- **Atlanta Fed**: Market Probability Tracker RSS and data.
- **Fed Board**: press and monetary RSS feeds. H.15, H.4.1 and H.8 release files, which are unstable after the DDP retires in 2027.
- **FINRA api.finra.org**: weeklySummary, weeklySummaryHistoric, monthlySummary, otcBlockSummary, blocksSummary, thresholdList, otcDailyList, regShoDaily. FINRA's terms say a free Public credential is required.
- **marketdata.theocc.com**: series-search, position-limits, otc-open-interest, futures open interest (all U).
- **Nasdaq Trader**: symbol directory files, Nasdaq Reg SHO threshold list, TradingSystemAddsDeletes.
- **Coinbase Exchange**: `/products/{id}/stats` (30-day volume), `/trades`, `/book`.
- **data-api.binance.vision**: `/api/v3/depth`, `/aggTrades`, `/ticker` (rolling window), `/ticker/bookTicker`, `/uiKlines`, `/exchangeInfo`, and the `wss://data-stream.binance.vision` socket.
- **OKX**: open interest, funding-rate history, liquidation orders, option summary, and the rubik stats (long/short, taker volume, open interest and volume, put/call).
- **Deribit**: get_volatility_index_data (DVOL), get_historical_volatility, get_funding_rate_history, get_funding_chart_data, get_mark_price_history, get_index_chart_data.
- **Hyperliquid**: predictedFundings (includes Binance and Bybit), fundingHistory, candleSnapshot, l2Book, allMids, perpsAtOpenInterestCap.
- **CoinGecko Demo**: /derivatives, /global/decentralized_finance_defi, /companies/public_treasury/{coin}. Whether the Demo plan includes them is U.
- **ESPN** (undocumented, U):
  - site API: team injuries, news and rosters
  - core API: seasons/{y}/powerindex (FPI/BPI), athlete statistics, competition win-probability series
- **nflverse**: every nflverse-data release tag. The site reads only `nfldata/games.csv`.
- **NHL**: `api.nhle.com/stats/rest/en/{skater,goalie,team}/summary` (U).
- **Steam**: ISteamChartsService with a free key; `store.steampowered.com/api/featuredcategories` (U).
- **Apple marketing RSS**: top-paid apps, music, podcasts, books and audiobooks feeds on the same host.
- **Hugging Face**: `/api/trending`, `/api/daily_papers` (U).
- **Hacker News**: the Firebase API (top stories, item scores) beside Algolia.
- **NYT key**: the Books API best-seller lists (U).
- **Congress.gov key**: the house-vote beta endpoint. The existing api.data.gov key should also cover GovInfo, Regulations.gov and USDA ERS (U whether one key works for all).
- **CDC data.cdc.gov**: NWSS wastewater (`j9g8-acpt`), NHSN hospital data.
- **Alpaca (keys)**: `/v1beta1/screener/stocks/movers`, `/most-actives`, `/v1beta1/corporate-actions`, `/v1beta1/news`. The endpoints are confirmed; whether the free plan includes them is U.
- **Alpha Vantage (key)**: MARKET_STATUS is free (V). LISTING_STATUS, IPO_CALENDAR, TOP_GAINERS_LOSERS, INSIDER_TRANSACTIONS and NEWS_SENTIMENT may be premium (U); they share the 25-a-day allowance.

---

## Gaps not closed

- OCC website terms (www.theocc.com is refused).
- IBKR FTP terms.
- A daily stock-option open-interest file at OCC.
- Whether the NWS API keeps CLI products longer than about 7 days.
- The three-letter CLI location codes for each settlement station, and the GHCN station IDs.
- The OKX rubik exact paths.
- Bybit reachability from US hosts.
- The current CDC NWSS dataset ID.
- Whether FINRA's otcMarket datasets answer without a credential.
- Pages that refused the fetcher: MusicBrainz, Massey Ratings, the Federal Register developer pages, the SPC and NHC doc pages, the OpenSky terms, the Zillow and Realtor.com data pages, RBNZ.
