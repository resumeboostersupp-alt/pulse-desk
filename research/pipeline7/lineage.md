# pipeline7: every source, stage by stage (read 2026-12-21, 07:37 and 08:00 UTC)

How each column was judged, and what it does not prove:

- **Read**: the state in `/api/feeds` (07:37Z). FAIL means paused after a refusal, or past twice its cadence.
- **Shape**: the hourly feed monitor's parse and validity check (07:08Z: 386 kept answers checked, nothing flagged). It is a pass for the whole set, not a separate reading per feed; "nothing kept" means there was no answer to check.
- **Stored**: a kept copy with a read time exists.
- **Code that names it**: the first non-test file holding the key, found by text search. It shows the feed has a reader; it is not proof that every figure made from it is right.
- **Screen**: the tab whose own freshness check names the feed (07:37Z: 35 of 35 tabs fresh). "No tab check" means no tab's freshness check names it: its display was **not** checked here one by one. The live check of build 76ab651 (07:23Z) found nothing broken on 522 page loads.

Totals over the 191 feed families (433 feeds): read 183 pass, 8 fail; stored 187 pass, 4 with some or all copies never kept; 18 named by a tab check, 173 not.

## A. Stored market data (traced row by row)

| Source | Read | Parse | Validate | Store | Derive | Route / screen |
|---|---|---|---|---|---|---|
| Yahoo spark, nightly scan (`screen_days`, 46,958 rows) | pass | pass | **FAIL**, fixed here: a missing session was not noticed | **FAIL**, fixed here: 68 closes read before the official one were kept (74 flagged; 6 are SITM's split) | **FAIL**, fixed here: 115 day, 91 five-day and 44 twenty-day returns counted over a missing session | Screener, breadth, swing: right after the first repair run |
| Yahoo two-year closes (`closes_daily`, 1,215,467 rows) | **FAIL** in part: 232 of 2,470 stocks lack one or two sessions Yahoo's answer left out | pass | pass (0 off-session, 0 future, 0 placeholder) | filled here from stored Marketstack bars where they check out | **FAIL**, fixed here: EMBJ's 4-for-1 never applied | Screen everything, breadth and the swing drawer now read it |
| Splits (`price_adjustments`, 1 row) | pass | pass | pass | **FAIL**, fixed here: Marketstack's list held 122 more; those Yahoo's list also holds are recorded | `screen_days_adj` was right for one stock only | read by Screen everything, breadth and charts |
| Yahoo wide daily read (`universe_names`, `universe_bars`) | pass | **FAIL**, fixed here: Asia-Pacific closes dated a day early (by exchange opening times; to be confirmed on the server) | pass | pass | **FAIL**, fixed here: 538 of 25,985 Screener rows built from an earlier read of the session | Screener, market page |
| Marketstack daily bars (`marketstack_eod`) | pass | pass | 10 bad closes (AMX, RCI, WEX on 2026-11-30 and others), left: shown on no page | pass | the gap fill refuses a bar that jumps | not shown |
| Marketstack dividends | pass | pass | 18 of 2,000 apart from the Dividends tab, each with a cause or named unexplained; left | pass | compared nightly | not shown; the tab shows Yahoo's amount |
| Yahoo dividends (`dividend_profiles`) | pass | pass | pass | pass | pass: 0 of 2,009 trailing yields, 0 of 1,764 forward, 0 of 5,728 returns apart | Dividends |
| SEC figures (`kv sec-fundamentals`), Undervalued (`value_rows`) | pass | pass | pass | pass | P/E sign and close 0 apart; **FAIL** until the next rebuild: 38 of 1,080 yields written by the code before audit1's fix | Undervalued |
| FINRA short interest | pass | pass | pass (floor of 1 day is FINRA's own) | pass | checked nightly from now on | Short interest |
| Kalshi and Polymarket lists, best bets (`estimates`) | pass | pass | pass | pass | 0 of 160 leg costs and row costs apart; 3 of 53 fees are 0 on Kalshi (fee-free series by the site's stored rate; not confirmed with Kalshi) | Best bets |

## B. Outside sources by the source watch (08:00Z, 246 sources)

169 ok, 53 not probed, 18 needs key, 4 refusing, 2 down. Those not answering:

| Source | State | Last answered |
|---|---|---|
| Pyth Pro (real-time stocks, currencies, yields) | refusing | 2026-12-14 11:43 |
| US Energy Information Administration | refusing | 2026-12-18 14:28 |
| European Central Bank data | down | 2026-12-21 05:10 |
| Tennis Abstract (Elo) | refusing | 2026-12-03 16:30 |
| OECD SDMX API (leading indicators, unemployment, consumer prices) | down | 2026-12-07 16:05 |
| EIA weekly retail gasoline and diesel | refusing | 2026-12-18 14:28 |

"Not probed" sources are ones the watch does not ask itself; most are read by a collector step, whose feed is in section C.

## C. Every feed

| Feed | Feeds | Source | Read | Shape | Stored | Code that names it | Screen |
|---|---:|---|---|---|---|---|---|
| `activity-index:dallas-wei` | 1 | activity-index | pass | pass | pass | `components/activity-index.tsx` | no tab check |
| `activity-index:indeed` | 1 | activity-index | pass | pass | pass | `components/activity-index.tsx` | no tab check |
| `feed:atlanta-mpt` | 1 | Atlanta Fed Market Probability Tracker | pass | pass | pass | `sources3.server.ts` | no tab check |
| `feed:bitfinex-margin` | 1 | Bitfinex | pass | pass | pass | `crypto-derivatives.server.ts` | no tab check |
| `feed:bitfinex-oi-days` | 1 | Bitfinex | pass | pass | pass | `feed-monitors.server.ts` | no tab check |
| `feed:bls-dates-fred` | 1 | FRED (BLS release dates) | pass | pass | pass | `sources3.server.ts` | no tab check |
| `feed:catalysts5-trials` | 1 | ClinicalTrials.gov | pass | pass | pass | `free-sweep-2.server.ts` | no tab check |
| `feed:cdc-nhsn-resp` | 1 | CDC NHSN hospital respiratory data | pass | pass | pass | `sources3.server.ts` | no tab check |
| `feed:cdc-nwss` | 1 | CDC wastewater (NWSS) | pass | pass | pass | `health-signals.server.ts` | no tab check |
| `feed:census-currentdata` | 1 | US Census Bureau | pass | pass | pass | `keyed-sources.server.ts` | no tab check |
| `feed:cfbd` | 1 | CollegeFootballData | pass | pass | pass | `keyed-sources.server.ts` | no tab check |
| `feed:chicagofed` | 1 | Federal Reserve Bank of Chicago | pass | pass | pass | `economy-extras.server.ts` | no tab check |
| `feed:coin-daily:*` | 174 | Coinbase Exchange | pass | pass; 3 never kept | 171 of 174 kept | `crypto-drivers.server.ts` | no tab check |
| `feed:coin-deribit-funding7d` | 1 | Deribit | pass | pass | pass | `coin-desk.server.ts` | no tab check |
| `feed:coin-drivers-fng` | 1 | alternative.me | pass | pass | pass | `crypto-drivers.server.ts` | no tab check |
| `feed:coin-drivers-macro` | 1 | Yahoo | pass | pass | pass | `crypto-drivers.server.ts` | no tab check |
| `feed:coin-drivers-stables` | 1 | DefiLlama | pass | pass | pass | `crypto-drivers.server.ts` | no tab check |
| `feed:coin-eth-supply` | 1 | ultrasound.money | pass | pass | pass | `crypto-drivers.server.ts` | no tab check |
| `feed:coin-history:*` | 14 | OKX | FAIL (2 paused of 14) | pass; 1 never kept | 13 of 14 kept | `chart-catalysts.server.ts` | no tab check |
| `feed:coin-network:*` | 44 | DefiLlama | pass | pass | pass | `crypto-drivers.server.ts` | no tab check |
| `feed:coin-supply` | 1 | CoinGecko | pass | pass | pass | `coin-desk.server.ts` | no tab check |
| `feed:coin-tape:*` | 14 | Coinbase Exchange | pass | pass; 3 never kept | 11 of 14 kept | `coin-desk.server.ts` | no tab check |
| `feed:coingecko-community` | 1 | CoinGecko | pass | pass | pass | `sources3.server.ts` | no tab check |
| `feed:commod-cash` | 1 | the site itself | pass | pass | pass | `mars-cash.server.ts` | no tab check |
| `feed:commod-cftc` | 1 | CFTC Commitments of Traders (Disaggregated, futures only) | pass | pass | pass | `commodities.server.ts` | pass: commodities |
| `feed:commod-curve` | 1 | Yahoo Finance (listed contract months) | pass | pass | pass | `commodities.server.ts` | pass: commodities |
| `feed:commod-eia-days` | 1 | US Energy Information Administration (weekly days of supply) | FAIL (1 paused) | pass | pass | `read-clock.ts` | no tab check |
| `feed:commod-eia-gas` | 1 | US Energy Information Administration (weekly natural gas storage) | pass | pass | pass | `commodities.server.ts` | no tab check |
| `feed:commod-eia-petroleum` | 1 | US Energy Information Administration (weekly petroleum) | FAIL (1 paused) | nothing kept | nothing kept | `commodities.server.ts` | no tab check |
| `feed:commod-fao` | 1 | FAO Food Price Index | pass | pass | pass | `commodities.server.ts` | no tab check |
| `feed:commod-pink` | 1 | World Bank Commodity Price Data (Pink Sheet) | pass | pass | pass | `commodities.server.ts` | no tab check |
| `feed:commod-prices` | 1 | Yahoo Finance (front-month futures) | pass | pass | pass | `commodities.server.ts` | pass: commodities |
| `feed:commod-real-yields` | 1 | US Treasury (daily real yield curve) | pass | pass | pass | `backdrop.server.ts` | no tab check |
| `feed:commod-season` | 1 | Yahoo Finance (ten years of daily closes) | pass | pass | pass | `commodities.server.ts` | no tab check |
| `feed:commod-sensitivity` | 1 | Yahoo Finance (daily closes of the listed companies, funds and futures) | pass | pass | pass | `commodity-companies.server.ts` | no tab check |
| `feed:commod-shock-news` | 1 | the site itself | FAIL (1 late) | pass | pass | `supply-shock.server.ts` | no tab check |
| `feed:commod-wasde` | 1 | USDA World Agricultural Supply and Demand Estimates | pass | pass | pass | `commodities.server.ts` | no tab check |
| `feed:congress-house-index` | 1 | the site itself | pass | pass | pass | `congress-trades.server.ts` | no tab check |
| `feed:congress-legislators` | 1 | the site itself | pass | pass | pass | `congress-trades.server.ts` | no tab check |
| `feed:cpc-outlooks` | 1 | NOAA Climate Prediction Center | pass | pass | pass | `weather-outlooks.server.ts` | no tab check |
| `feed:crates-io-days` | 1 | crates.io | pass | pass | pass | `sources3.server.ts` | no tab check |
| `feed:crypto-dev` | 1 | the site itself | pass | pass | pass | `crypto-dev-actions.ts` | no tab check |
| `feed:deribit-big-trades` | 1 | Deribit | pass | pass | pass | `options-flow-crypto.server.ts` | no tab check |
| `feed:deribit-oi-days` | 1 | Deribit | pass | pass | pass | `feed-monitors.server.ts` | no tab check |
| `feed:deribit-options-summary` | 1 | Deribit | pass | pass | pass | `options-flow-crypto.server.ts` | pass: options |
| `feed:deribit-vol` | 1 | Deribit | pass | pass | pass | `crypto-derivatives.server.ts` | pass: crypto |
| `feed:econ-calendar` | 1 | BEA release dates and the Census economic indicator calendar | pass | pass | pass | `econ-calendar.server.ts` | pass: econ |
| `feed:eia-weekly` | 1 | US Energy Information Administration | FAIL (1 paused) | pass | pass | `economy-extras.server.ts` | no tab check |
| `feed:epoch-models` | 1 | Epoch AI | pass | pass | pass | `ai-attention.server.ts` | no tab check |
| `feed:factor-tilts` | 1 | the site itself | pass | pass | pass | `backdrop.server.ts` | no tab check |
| `feed:fed-board-h41-h8` | 1 | the site itself | pass | pass | pass | `fed-money.server.ts` | no tab check |
| `feed:fed-nyfed-money` | 1 | the site itself | pass | pass | pass | `fed-money.server.ts` | no tab check |
| `feed:fed-path` | 1 | Fed funds futures (CME, via Yahoo Finance) and the New York Fed | pass | pass | pass | `econ-calendar.server.ts` | pass: econ |
| `feed:finra-otc-weekly` | 1 | FINRA | pass | pass | pass | `cheap-context.server.ts` | no tab check |
| `feed:french-factors` | 1 | the site itself | pass | pass | pass | `fed-money.server.ts` | no tab check |
| `feed:govinfo` | 1 | the site itself | pass | pass | pass | `govinfo.server.ts` | no tab check |
| `feed:hf-trending` | 1 | Hugging Face | pass | pass | pass | `ai-attention.server.ts` | pass: events |
| `feed:hyperliquid-funding` | 1 | Hyperliquid | pass | pass | pass | `crypto-derivatives.server.ts` | no tab check |
| `feed:imf-portwatch` | 1 | the site itself | pass | pass | pass | `backdrop.server.ts` | no tab check |
| `feed:jodi-oil` | 1 | the site itself | pass | pass | pass | `backdrop.server.ts` | no tab check |
| `feed:kraken-futures` | 1 | Kraken Futures | pass | pass | pass | `crypto-derivatives.server.ts` | no tab check |
| `feed:listed-directory` | 1 | the site itself | pass | pass | pass | `snapshots.server.ts` | no tab check |
| `feed:live-now-intraday` | 1 | the site itself | pass | pass | pass | `live-now.server.ts` | no tab check |
| `feed:macro-cftc-tff` | 1 | the site itself | pass | pass | pass | `macro-markets.server.ts` | no tab check |
| `feed:macro-fin-curve` | 1 | the site itself | pass | pass | pass | `macro-markets.server.ts` | pass: futures |
| `feed:macro-rate-aud` | 1 | the site itself | pass | pass | pass | `backdrop.server.ts` | no tab check |
| `feed:macro-rate-chf` | 1 | the site itself | pass | pass | pass | `backdrop.server.ts` | no tab check |
| `feed:macro-rate-nok` | 1 | the site itself | pass | pass | pass | `backdrop.server.ts` | no tab check |
| `feed:macro-rate-sek` | 1 | the site itself | pass | pass | pass | `backdrop.server.ts` | no tab check |
| `feed:macro-rate-usd` | 1 | the site itself | pass | pass | pass | `backdrop.server.ts` | no tab check |
| `feed:macro-tsy-curve` | 1 | the site itself | pass | pass | pass | `backdrop.server.ts` | pass: macro |
| `feed:mempool-network` | 1 | mempool.space | pass | pass | pass | `bitcoin-network.server.ts` | pass: crypto |
| `feed:model-owid` | 1 | the site itself | pass | pass | pass | `components/model-sources.tsx` | no tab check |
| `feed:model-worldbank` | 1 | the site itself | pass | pass | pass | `components/model-sources.tsx` | no tab check |
| `feed:nass-crops` | 1 | USDA NASS Crop Progress | pass | pass | pass | `explosive-board.server.ts` | no tab check |
| `feed:nbm-text` | 1 | NOAA National Blend of Models (AWS open data) | pass | pass | pass | `sources3.server.ts` | no tab check |
| `feed:news-crypto` | 1 | the site itself | pass | pass | pass | `news-pipeline.server.ts` | no tab check |
| `feed:news-markets` | 1 | the site itself | pass | pass | pass | `news-pipeline.server.ts` | no tab check |
| `feed:news-moves` | 1 | Yahoo Finance (15-minute prices) | pass | pass | pass | `news-moves.server.ts` | no tab check |
| `feed:news-press` | 1 | the site itself | pass | pass | pass | `news-pipeline.server.ts` | no tab check |
| `feed:news-regulator` | 1 | the site itself | pass | pass | pass | `news-pipeline.server.ts` | no tab check |
| `feed:nfl-injury` | 1 | the site itself | pass | pass | pass | `nfl-injury.server.ts` | no tab check |
| `feed:nfl-role-news` | 1 | the site itself | pass | pass | pass | `nfl-role-news.server.ts` | no tab check |
| `feed:nhc-two` | 1 | National Hurricane Center | pass | pass | pass | `weather-outlooks.server.ts` | no tab check |
| `feed:noaa-tides` | 1 | NOAA Tides & Currents | pass | pass | pass | `weather-outlooks.server.ts` | no tab check |
| `feed:nws-afd` | 1 | National Weather Service forecast discussions | pass | pass | pass | `weather-outlooks.server.ts` | no tab check |
| `feed:nws-alerts` | 1 | National Weather Service alerts | pass | pass | pass | `weather-outlooks.server.ts` | pass: weather |
| `feed:nyfed-swaps` | 1 | New York Fed | pass | pass | pass | `economy-extras.server.ts` | no tab check |
| `feed:oecd-macro` | 1 | the site itself | pass | pass | pass | `backdrop.server.ts` | no tab check |
| `feed:okx-positioning` | 1 | OKX | pass | pass | pass | `crypto-derivatives.server.ts` | no tab check |
| `feed:openfda` | 1 | openFDA | pass | pass | pass | `health-signals.server.ts` | no tab check |
| `feed:politics-history` | 1 | Polymarket (price history) | pass | pass | pass | `politics-extra.server.ts` | pass: politics |
| `feed:polymarket-big-trades` | 1 | Polymarket | pass | pass | pass | `bets-board.server.ts` | no tab check |
| `feed:polymarket-closed` | 1 | Polymarket | pass | pass | pass | `bets-board.server.ts` | no tab check |
| `feed:polymarket-history` | 1 | Polymarket | pass | pass | pass | `polymarket-history.server.ts` | pass: polymarket |
| `feed:s2-coinmetrics` | 1 | Coin Metrics Community (on-chain) | pass | pass | pass | `sources2.server.ts` | no tab check |
| `feed:s2-house-votes` | 1 | U.S. House (roll-call votes) | pass | pass | pass | `sources2.server.ts` | no tab check |
| `feed:s2-senate-votes` | 1 | U.S. Senate (roll-call votes) | pass | pass | pass | `sources2.server.ts` | no tab check |
| `feed:s4-apininjas-nfl` | 1 | API-Ninjas (NFL games) | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-bdl-games` | 1 | BALLDONTLIE | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-bdl-tier` | 1 | BALLDONTLIE (tier check) | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-cfbd-ref` | 1 | CollegeFootballData | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-eia-retail` | 1 | US Energy Information Administration | FAIL (1 paused) | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-eodhd-eod` | 1 | EODHD (spot checks, research only) | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-era5-daily` | 1 | Copernicus Climate Change Service (Climate Pulse, ERA5) | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-funding-deribit` | 1 | the site itself | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-funding-hyperliquid` | 1 | the site itself | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-funding-kraken` | 1 | the site itself | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-gistemp` | 1 | NASA GISS (GISTEMP v4) | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-gold-api` | 1 | Gold-API | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-gridiron-players` | 1 | GridIron Data | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-marketstack-eod` | 1 | Marketstack, end of day | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-massive-minutes` | 1 | Massive (minute bars, research only) | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-msf-games` | 1 | MySportsFeeds | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-msf-injuries` | 1 | MySportsFeeds (injuries) | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-nbm-nbp` | 1 | NOAA National Blend of Models, probabilistic bulletin (AWS open data) | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-owm-forecast` | 1 | OpenWeatherMap | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-synoptic-obs` | 1 | Synoptic Data | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-thesportsdb-events` | 1 | TheSportsDB | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-tomorrow-forecast` | 1 | Tomorrow.io | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-vc-forecast` | 1 | Visual Crossing | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-weatherapi-forecast` | 1 | WeatherAPI.com | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s4-xweather-forecast` | 1 | Xweather | pass | pass | pass | `sources4.server.ts` | no tab check |
| `feed:s5-courtlistener` | 1 | CourtListener | pass | pass | pass | `components/sources5-readings.tsx` | no tab check |
| `feed:s5-etherscan-chain` | 1 | Etherscan (powered by Etherscan.io APIs) | pass | pass | pass | `components/etherscan-readings.tsx` | no tab check |
| `feed:s5-etherscan-stables` | 1 | Etherscan (powered by Etherscan.io APIs) | pass | pass | pass | `components/etherscan-readings.tsx` | no tab check |
| `feed:s5-firms` | 1 | NASA FIRMS | pass | pass | pass | `components/sources5-readings.tsx` | no tab check |
| `feed:s5-openaq` | 1 | OpenAQ | pass | pass | pass | `components/sources5-readings.tsx` | no tab check |
| `feed:s5-openfigi` | 1 | OpenFIGI | pass | pass | pass | `components/sources5-readings.tsx` | no tab check |
| `feed:sec-history` | 1 | the site itself | pass | pass | pass | `components/model-sources.tsx` | no tab check |
| `feed:sentiment-mastodon` | 1 | Mastodon (mastodon.social tags) | pass | pass | pass | `sentiment-gauges.server.ts` | no tab check |
| `feed:sentiment-sce` | 1 | New York Fed Survey of Consumer Expectations | pass | pass | pass | `sentiment-gauges.server.ts` | no tab check |
| `feed:sentiment-vix` | 1 | Yahoo Finance (Cboe indexes) | pass | pass | pass | `sentiment-gauges.server.ts` | no tab check |
| `feed:sports-nhl` | 1 | the site itself | pass | pass | pass | `dfs.server.ts` | no tab check |
| `feed:squeeze-shortvol` | 1 | the site itself | pass | pass | pass | `explosive4.server.ts` | no tab check |
| `feed:squeeze-threshold` | 1 | the site itself | pass | pass | pass | `squeeze-evidence.server.ts` | no tab check |
| `feed:sweep-bls-extras` | 1 | Bureau of Labor Statistics | pass | pass | pass | `free-sweep.server.ts` | no tab check |
| `feed:sweep-cftc-mm` | 1 | CFTC Commitments of Traders (Disaggregated) | pass | pass | pass | `explosive-board.server.ts` | no tab check |
| `feed:sweep-cpc-nino` | 1 | NOAA Climate Prediction Center | pass | pass | pass | `explosive-board.server.ts` | no tab check |
| `feed:sweep-dts-taxes` | 1 | US Treasury, Daily Treasury Statement | pass | pass | pass | `free-sweep.server.ts` | no tab check |
| `feed:sweep-eia930` | 1 | US Energy Information Administration (EIA-930) | FAIL (1 paused) | pass | pass | `free-sweep.server.ts` | no tab check |
| `feed:sweep-h10` | 1 | Federal Reserve Board (H.10) | pass | pass | pass | `fed-money.server.ts` | pass: fx |
| `feed:sweep-kraken-oi` | 1 | Kraken Futures | pass | pass | pass | `explosive-board.server.ts` | no tab check |
| `feed:sweep-nyfed-pd` | 1 | New York Fed | pass | pass | pass | `fed-money.server.ts` | no tab check |
| `feed:sweep-okx-putcall` | 1 | OKX | pass | pass | pass | `free-sweep.server.ts` | no tab check |
| `feed:sweep-paprika` | 1 | CoinPaprika | pass | pass | pass | `crypto-drivers.server.ts` | no tab check |
| `feed:sweep-poly-politics` | 1 | Polymarket | pass | pass | pass | `free-sweep.server.ts` | no tab check |
| `feed:sweep-qbr` | 1 | nflverse (ESPN Total QBR) | pass | pass | pass | `free-sweep.server.ts` | no tab check |
| `feed:sweep-regsho` | 1 | Nasdaq Trader (Reg SHO threshold list) | pass | pass | pass | `explosive-board.server.ts` | no tab check |
| `feed:sweep-treasury-fx` | 1 | US Treasury, reporting rates of exchange | pass | pass | pass | `free-sweep.server.ts` | no tab check |
| `feed:sweep-usdm` | 1 | US Drought Monitor | pass | pass | pass | `explosive-board.server.ts` | no tab check |
| `feed:sweep2-deribit-basis` | 1 | Deribit | pass | pass | pass | `explosive-board.server.ts` | no tab check |
| `feed:sweep2-house-floor` | 1 | US House, Majority Leader's floor schedule | pass | pass | pass | `free-sweep-2.server.ts` | no tab check |
| `feed:sweep2-interest` | 1 | US Treasury Fiscal Data | pass | pass | pass | `free-sweep-2.server.ts` | no tab check |
| `feed:sweep2-llama-defi` | 1 | DefiLlama | pass | pass | pass | `free-sweep-2.server.ts` | no tab check |
| `feed:sweep2-llama-stables` | 1 | DefiLlama | pass | pass | pass | `explosive-board.server.ts` | no tab check |
| `feed:sweep2-okx-liq` | 1 | OKX | pass | pass | pass | `explosive-board.server.ts` | no tab check |
| `feed:sweep2-snow` | 1 | NOAA NOHRSC | pass | pass | pass | `free-sweep-2.server.ts` | no tab check |
| `feed:sweep2-tele` | 1 | NOAA Climate Prediction Center | pass | pass | pass | `free-sweep-2.server.ts` | no tab check |
| `feed:sweep2-tff` | 1 | CFTC Traders in Financial Futures | pass | pass | pass | `explosive-board.server.ts` | no tab check |
| `feed:sweep2-trials` | 1 | ClinicalTrials.gov | pass | pass | pass | `free-sweep-2.server.ts` | no tab check |
| `feed:sweep2-umich` | 1 | University of Michigan Surveys of Consumers | pass | pass | pass | `free-sweep-2.server.ts` | no tab check |
| `feed:sweep2-usaspending` | 1 | USAspending.gov | pass | pass | pass | `free-sweep-2.server.ts` | no tab check |
| `feed:sweep3-fdic` | 1 | the site itself | pass | pass | pass | `sweep3.server.ts` | no tab check |
| `feed:tftc-etf-flows` | 1 | TFTC ETF tracker | pass | pass | pass | `bitcoin-network.server.ts` | no tab check |
| `feed:tmdb-films` | 1 | TMDB | pass | pass | pass | `keyed-sources.server.ts` | no tab check |
| `feed:votehub-polls` | 1 | VoteHub (public poll list) | pass | pass | pass | `bets8.server.ts` | pass: politics |
| `hazards:openfema` | 1 | hazards | pass | pass | pass | `components/hazards.tsx` | no tab check |
| `hazards:spc-today` | 1 | hazards | pass | pass | pass | `components/hazards.tsx` | no tab check |
| `hazards:spc-yesterday` | 1 | hazards | pass | pass | pass | `hazards.server.ts` | no tab check |
| `hazards:swpc-flares` | 1 | hazards | pass | pass | pass | `hazards.server.ts` | no tab check |
| `hazards:swpc-kp` | 1 | hazards | pass | pass | pass | `components/hazards.tsx` | no tab check |
| `hazards:usgs-events` | 1 | hazards | pass | pass | pass | `components/hazards.tsx` | no tab check |
| `market-wide:bis-cbpol` | 1 | market-wide | pass | pass | pass | `components/market-wide.tsx` | no tab check |
| `market-wide:ofr-fsi` | 1 | market-wide | pass | pass | pass | `components/market-wide.tsx` | no tab check |
| `market-wide:ofr-mmf` | 1 | market-wide | pass | pass | pass | `components/market-wide.tsx` | no tab check |
| `nass-qs:herds` | 1 | nass-qs | pass | pass | pass | `nass-quickstats.server.ts` | no tab check |
| `nass-qs:prices` | 1 | nass-qs | pass | pass | pass | `components/after-hours.tsx` | no tab check |
| `nass-qs:stocks` | 1 | nass-qs | pass | pass | pass | `components/after-hours.tsx` | no tab check |
| `rates-extra:fiscal-debt` | 1 | rates-extra | pass | pass | pass | `rates-extra.server.ts` | no tab check |
| `rates-extra:fiscal-mts` | 1 | rates-extra | pass | pass | pass | `rates-extra.server.ts` | no tab check |
| `rates-extra:fiscal-tga` | 1 | rates-extra | pass | pass | pass | `components/rates-extra.tsx` | no tab check |
| `rates-extra:nyfed-rrp` | 1 | rates-extra | pass | pass | pass | `read-clock.ts` | no tab check |
| `rates-extra:nyfed-secured` | 1 | rates-extra | pass | pass | pass | `components/rates-extra.tsx` | pass: macro |
| `rates-extra:nyfed-soma` | 1 | rates-extra | pass | pass | pass | `rates-extra.server.ts` | no tab check |
| `rates-extra:td-auctioned` | 1 | rates-extra | pass | pass | pass | `components/rates-extra.tsx` | no tab check |
| `rates-extra:td-upcoming` | 1 | rates-extra | pass | pass | pass | `rates-extra.server.ts` | no tab check |
| `weather-live:cf6` | 1 | weather-live | pass | pass | pass | `components/weather-live-sources.tsx` | no tab check |
| `weather-live:cli` | 1 | weather-live | pass | pass | pass | `components/weather-live-sources.tsx` | no tab check |
| `weather-live:metar` | 1 | weather-live | pass | pass | pass | `components/weather-live-sources.tsx` | pass: weather |
| `weather-live:ncei` | 1 | weather-live | FAIL (1 late) | pass | pass | `components/weather-live-sources.tsx` | no tab check |
