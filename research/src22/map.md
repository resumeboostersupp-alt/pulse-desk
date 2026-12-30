# What each tab and each open test reads

Written by page.mjs from map.json (map.mjs builds it from the code; hand.json holds the backups). Ages as the site gave them at 2026-12-30T00:36:39.683Z.

- 49 tabs, 336 open tests, 286 inputs. 260 inputs have no backup anyone has written down.
- "Reads" means the code of the tab or test can reach the input. A test that shares a file with others is counted for everything that file reads, so the counts of tests are upper bounds. 97 tests name no input the script could find: read their register entry.
- What breaks when an input stops: the tabs and the tests on its line. The full lists are in map.json.

## Inputs, most used first

| Input | Publisher | Every | Age | State | Tabs | Tests | Backup | Really tried |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| data:forward-ledger | the site's own models | - | not in the public answer | - | 40 | 205 | none written down | no |
| data:closes-daily | Yahoo spark (two years); gaps filled from Marketstack (switched off) | - | not in the public answer | - | 31 | 131 | Marketstack fills gaps, switched off | compared, not switched |
| data:marketstack-eod | Marketstack (owner's paid Professional plan) | - | not in the public answer | - | 31 | 113 | Yahoo closes | compared, not switched |
| data:screen-days | Yahoo spark | - | not in the public answer | - | 31 | 112 | Marketstack daily rows | compared, not switched |
| data:universe-bars | Yahoo's spark feed (the whole-universe daily read's own answers) and the nightly scans' closes and volumes | - | not in the public answer | - | 30 | 107 | Marketstack daily rows | compared, not switched |
| data:dividends | Yahoo chart events | - | not in the public answer | - | 27 | 105 | Marketstack dividends | no |
| data:screener-rows | built from universe_names, universe_bars, screen_days and the stored Signal readings (no outside request) | - | not in the public answer | - | 26 | 107 | none written down | no |
| feed:bls-dates-fred | FRED (BLS release dates) | 12 h | 2.5 h | ok | 22 | 76 | the stored calendar for the year | no |
| data:news | about thirty publisher and government feeds | - | not in the public answer | - | 21 | 95 | about thirty feeds stand in for each other | yes |
| data:bets-lists | Kalshi and Polymarket public APIs | - | not in the public answer | - | 19 | 132 | none: each exchange is the only publisher of its own prices | no |
| feed:bea-fred | FRED (BEA release dates and figures) | 12 h | 6.0 h | ok | 17 | 74 | none | no |
| feed:bis-canada | Bank for International Settlements (central bank policy rates) | 12 h | 6.0 h | ok | 17 | 74 | this is the backup of the Bank of Canada, itself without one | yes |
| feed:sweep2-deribit-basis | Deribit | 30 min | 0.4 h | ok | 17 | 73 | none written down | no |
| feed:sweep2-llama-stables | DefiLlama | 6 h | 2.5 h | ok | 17 | 73 | none written down | no |
| feed:sweep2-okx-liq | OKX | 5 min | 0.5 h | ok | 17 | 72 | none written down | no |
| feed:sweep2-tff | CFTC Traders in Financial Futures | 12 h | 11.5 h | ok | 17 | 72 | feed:macro-cftc-tff reads the same report; feed:src22-cftc-history will hold every week | compared 2026-12-30 |
| data:bet-marks | Kalshi and Polymarket | - | not in the public answer | - | 16 | 166 | none written down | no |
| feed:tftc-etf-flows | TFTC ETF tracker | 3 h | 2.0 h | ok | 16 | 75 | none written down | no |
| feed:catalysts5-trials | ClinicalTrials.gov | 12 h | 10.0 h | ok | 16 | 70 | none written down | no |
| data:eps-estimates | Alpha Vantage earnings calendar (the read the Catalysts step already makes; no extra request) | - | not in the public answer | - | 15 | 73 | none written down | no |
| feed:sweep-cpc-nino | NOAA Climate Prediction Center | 12 h | 7.0 h | ok | 15 | 72 | none written down | no |
| feed:sweep-usdm | US Drought Monitor | 12 h | 7.0 h | ok | 15 | 72 | none written down | no |
| feed:sweep2-umich | University of Michigan Surveys of Consumers | 12 h | 7.0 h | ok | 15 | 71 | none written down | no |
| feed:sweep2-house-floor | US House, Majority Leader's floor schedule | 3 h | 2 days | late | 15 | 70 | none written down | no |
| feed:sweep2-interest | US Treasury Fiscal Data | 12 h | 2.0 h | ok | 15 | 70 | none written down | no |
| feed:sweep2-llama-defi | DefiLlama | 6 h | 2.5 h | ok | 15 | 70 | none written down | no |
| feed:sweep2-snow | NOAA NOHRSC | 6 h | 5.0 h | ok | 15 | 70 | none written down | no |
| feed:sweep2-tele | NOAA Climate Prediction Center | 6 h | 2.5 h | ok | 15 | 70 | none written down | no |
| feed:sweep2-trials | ClinicalTrials.gov | 12 h | 0.4 h | ok | 15 | 70 | none written down | no |
| feed:sweep2-usaspending | USAspending.gov | 12 h | 0.4 h | ok | 15 | 70 | none written down | no |
| data:universe-names | Yahoo (nightly scans and a daily read), Marketstack's directory and, in rotation, its closes | - | not in the public answer | - | 13 | 86 | none written down | no |
| data:congress | House Clerk disclosures (public) | - | not in the public answer | - | 13 | 75 | none written down | no |
| feed:hyperliquid-funding | Hyperliquid | 10 min | 0.5 h | ok | 13 | 74 | none written down | no |
| feed:sweep-cftc-mm | CFTC Commitments of Traders (Disaggregated) | 12 h | 11.5 h | ok | 13 | 72 | none written down | no |
| feed:sweep-kraken-oi | Kraken Futures | 3 h | 2.0 h | ok | 13 | 72 | none written down | no |
| feed:sweep-regsho | Nasdaq Trader (Reg SHO threshold list) | 6 h | 1.4 h | ok | 13 | 72 | none written down | no |
| feed:macro-tsy-curve | home.treasury.gov | 6 h | 0.5 h | ok | 12 | 71 | none written down | no |
| feed:sweep-paprika | CoinPaprika | 30 min | 0.4 h | ok | 12 | 71 | feed:coingecko-community | no |
| feed:commod-real-yields | US Treasury (daily real yield curve) | 6 h | 0.5 h | ok | 12 | 70 | none written down | no |
| data:outside-views | public forecasters and crowd sites | - | not in the public answer | - | 11 | 118 | none written down | no |
| data:bet-trades | Kalshi and Polymarket | - | not in the public answer | - | 11 | 85 | none written down | no |
| feed:congress-legislators | see the reader | - | not in the public answer | - | 11 | 73 | none written down | no |
| feed:macro-rate-aud | www.rba.gov.au | 12 h | 8.0 h | ok | 11 | 72 | none written down | no |
| feed:macro-rate-chf | data.snb.ch | 12 h | 4.5 h | ok | 11 | 72 | none written down | no |
| feed:macro-rate-nok | data.norges-bank.no | 12 h | 8.0 h | ok | 11 | 72 | none written down | no |
| feed:macro-rate-sek | api.riksbank.se | 12 h | 8.0 h | ok | 11 | 72 | none written down | no |
| feed:macro-rate-usd | markets.newyorkfed.org | 12 h | 7.5 h | ok | 11 | 72 | none written down | no |
| feed:nass-crops | USDA NASS Crop Progress | 12 h | 2.4 h | ok | 11 | 72 | none written down | no |
| feed:okx-positioning | OKX | 30 min | 0.5 h | ok | 11 | 72 | none written down | no |
| data:marketstack-asof | Marketstack's intraday/latest (one request a half hour, marketstack.yml) and its index, bond and commodity reads | - | not in the public answer | - | 11 | 70 | none written down | no |
| feed:finra-otc-weekly | FINRA | 24 h | 6.0 h | ok | 11 | 70 | none written down | no |
| feed:macro-cftc-tff | publicreporting.cftc.gov | 12 h | 7.5 h | ok | 10 | 73 | feed:sweep2-tff reads the same report | no |
| feed:commod-cftc | CFTC Commitments of Traders (Disaggregated, futures only) | 12 h | 7.0 h | ok | 10 | 72 | none written down | no |
| feed:commod-eia-gas | US Energy Information Administration (weekly natural gas storage) | 6 h | 1.5 h | ok | 10 | 72 | none written down | no |
| feed:deribit-vol | Deribit | 15 min | 0.5 h | ok | 10 | 71 | none written down | no |
| data:cross-venue | computed from the two lists | - | not in the public answer | - | 9 | 83 | none written down | no |
| data:marketstack-history | Marketstack (owner's paid plan) | - | not in the public answer | - | 9 | 80 | none written down | no |
| data:snapshots | copies of kv stores | - | not in the public answer | - | 9 | 77 | none written down | no |
| feed:cfbd | CollegeFootballData | 12 h | 0.5 h | ok | 9 | 74 | none written down | no |
| feed:tmdb-films | TMDB | 6 h | 4.0 h | ok | 9 | 74 | none written down | no |
| feed:kraken-futures | Kraken Futures | 1 h | 1.1 h | ok | 9 | 72 | none written down | no |
| feed:sweep-h10 | Federal Reserve Board (H.10) | 12 h | 1.1 h | ok | 9 | 71 | feed:macro and ECB fixings, set at another hour | no |
| data:small-deals | SEC EDGAR daily index, filing lists and deal papers (public domain), read on the deployed server only | - | not in the public answer | - | 9 | 70 | none written down | no |
| feed:coin-history: | OKX | 30 min | not in the public answer | - | 9 | 70 | none written down | no |
| feed:fed-nyfed-money | see the reader | - | not in the public answer | - | 9 | 70 | none written down | no |
| feed:sweep-nyfed-pd | New York Fed | 24 h | 6.5 h | ok | 9 | 70 | none written down | no |
| macro-extra:stocks | api.eia.gov | 6 h | 11 days | paused | 9 | 70 | none exists: only the EIA publishes it | yes, and it failed |
| feed:sweep-bls-extras | Bureau of Labor Statistics | 12 h | 2.0 h | ok | 9 | 1 | none written down | no |
| feed:sweep-treasury-fx | US Treasury, reporting rates of exchange | 24 h | 6.5 h | ok | 9 | 1 | none written down | no |
| feed:sweep-dts-taxes | US Treasury, Daily Treasury Statement | 6 h | 2.5 h | ok | 9 | 0 | none written down | no |
| feed:sweep-eia930 | US Energy Information Administration (EIA-930) | 6 h | 11 days | paused | 9 | 0 | none written down | no |
| feed:sweep-okx-putcall | OKX | 3 h | 2.0 h | ok | 9 | 0 | none written down | no |
| feed:sweep-poly-politics | Polymarket | 1 h | 1.1 h | ok | 9 | 0 | none written down | no |
| feed:sweep-qbr | nflverse (ESPN Total QBR) | 12 h | 0.5 h | ok | 9 | 0 | none written down | no |
| data:price-adjustments | the scan's own jump check and Yahoo events | - | not in the public answer | - | 8 | 85 | none written down | no |
| feed:deribit-oi-days | Deribit | 12 h | 0.5 h | ok | 8 | 74 | feed:bitfinex-oi-days, feed:okx-positioning, feed:sweep-kraken-oi | no |
| feed:atlanta-mpt | Atlanta Fed Market Probability Tracker | 24 h | 10.0 h | ok | 8 | 73 | none written down | no |
| feed:bitfinex-oi-days | Bitfinex | 6 h | 3.0 h | ok | 8 | 73 | none written down | no |
| feed:cdc-nhsn-resp | CDC NHSN hospital respiratory data | 12 h | 0.5 h | ok | 8 | 73 | none written down | no |
| feed:coingecko-community | CoinGecko | 24 h | 12.5 h | ok | 8 | 73 | none written down | no |
| feed:crates-io-days | crates.io | 24 h | 12.5 h | ok | 8 | 73 | none written down | no |
| feed:nbm-text | NOAA National Blend of Models (AWS open data) | 6 h | 3.0 h | ok | 8 | 73 | feed:s4-nbm-nbp | no |
| feed:s2-coinmetrics | Coin Metrics Community (on-chain) | 24 h | 22.5 h | ok | 8 | 73 | none written down | no |
| data:media6-features | the site's own stored headlines (news_items), through /api/jobs?mode=media6-features (media6-features.yml) | - | not in the public answer | - | 8 | 72 | none written down | no |
| feed:oecd-macro | see the reader | - | not in the public answer | - | 8 | 71 | none written down | no |
| feed:cpc-outlooks | NOAA Climate Prediction Center | 6 h | 1.1 h | ok | 8 | 70 | none written down | no |
| feed:fed-board-h41-h8 | see the reader | - | not in the public answer | - | 8 | 70 | FRED carries the same series | no |
| feed:french-factors | see the reader | - | not in the public answer | - | 8 | 70 | none written down | no |
| feed:imf-portwatch | see the reader | - | not in the public answer | - | 8 | 70 | none written down | no |
| feed:jodi-oil | see the reader | - | not in the public answer | - | 8 | 70 | none written down | no |
| feed:live-now-intraday | see the reader | - | not in the public answer | - | 8 | 70 | none written down | no |
| data:value-rows | the site's own stores (SEC copies, closes, Dividends month bars, context tables) | - | not in the public answer | - | 7 | 96 | none written down | no |
| data:bet-media | publisher and government feeds | - | not in the public answer | - | 7 | 82 | none written down | no |
| data:saved-snapshots | the GitHub jobs under-10-snapshot, explosive-snapshot and macro, through /api/jobs | - | not in the public answer | - | 7 | 80 | none written down | no |
| feed:commod-prices | Yahoo Finance (front-month futures) | 30 min | 0.5 h | ok | 7 | 74 | none written down | no |
| feed:commod-curve | Yahoo Finance (listed contract months) | 2 h | 0.5 h | ok | 7 | 72 | none written down | no |
| feed:commod-pink | World Bank Commodity Price Data (Pink Sheet) | 168 h | 29.9 h | ok | 7 | 71 | none written down | no |
| feed:commod-season | Yahoo Finance (ten years of daily closes) | 24 h | 15.0 h | ok | 7 | 71 | none written down | no |
| feed:commod-cash | mpr.datamart.ams.usda.gov | 60 h | 6.0 h | ok | 7 | 70 | none written down | no |
| feed:commod-eia-petroleum | US Energy Information Administration (weekly petroleum) | 6 h | 6 days | paused | 7 | 70 | none exists | yes, and it failed |
| feed:commod-fao | FAO Food Price Index | 168 h | 3 days | ok | 7 | 70 | none written down | no |
| feed:commod-wasde | USDA World Agricultural Supply and Demand Estimates | 12 h | 1.5 h | ok | 7 | 70 | none written down | no |
| strategic:usaspending | see the reader | - | not in the public answer | - | 7 | 70 | none written down | no |
| data:filings | SEC EDGAR filing lists and documents, read on the deployed server only through the site's one SEC helper; features computed in GitHub Actions (filings-features.yml) | - | not in the public answer | - | 7 | 11 | none written down | no |
| feed:eia-weekly | US Energy Information Administration | 6 h | 11 days | paused | 6 | 73 | none written down | no |
| feed:census-currentdata | US Census Bureau | 12 h | 2.4 h | ok | 6 | 71 | none written down | no |
| feed:macro-fin-curve | query1.finance.yahoo.com | 2 h | 0.5 h | ok | 6 | 71 | none written down | no |
| feed:bitfinex-margin | Bitfinex | 15 min | 0.5 h | ok | 6 | 70 | none written down | no |
| feed:bybit-positioning | Bybit | 30 min | not in the public answer | - | 6 | 70 | none written down | no |
| data:bet-stance | this site's matched headlines; open NLI models run in GitHub Actions (sentiment4, 2026-12-14) | - | not in the public answer | - | 5 | 103 | none written down | no |
| feed:polymarket-big-trades | Polymarket | 15 min | 0.5 h | ok | 5 | 84 | none written down | no |
| feed:polymarket-closed | Polymarket | 1 h | not in the public answer | - | 5 | 84 | none written down | no |
| data:pit-store | Yahoo, Deribit, BIS, OFR, CFTC, FRED vintages | - | not in the public answer | - | 5 | 78 | none written down | no |
| feed:s1-cflmi | Federal Reserve Bank of Chicago (Labor Market Indicators) | 12 h | 11.0 h | ok | 5 | 75 | none written down | no |
| feed:s1-rocketlaunch | RocketLaunch.Live | 3 h | 2.0 h | ok | 5 | 75 | none written down | no |
| feed:s1-sleeper-players | Sleeper | 24 h | 11.0 h | ok | 5 | 75 | none written down | no |
| feed:s1-sleeper-trending | Sleeper | 2 h | 1.1 h | ok | 5 | 75 | none written down | no |
| data:listings | Nasdaq Trader symbol files and the scans | - | not in the public answer | - | 5 | 74 | none written down | no |
| feed:coin-drivers-fng | alternative.me | 6 h | 2.0 h | ok | 5 | 71 | none written down | no |
| feed:coin-daily: | Coinbase Exchange | 6 h | not in the public answer | - | 5 | 70 | none written down | no |
| feed:coin-deribit-funding7d | Deribit | 30 min | 0.4 h | ok | 5 | 70 | none written down | no |
| feed:coin-drivers-macro | Yahoo | 6 h | 4.5 h | ok | 5 | 70 | none written down | no |
| feed:coin-drivers-stables | DefiLlama | 12 h | 4.5 h | ok | 5 | 70 | none written down | no |
| feed:coin-eth-supply | ultrasound.money | 6 h | 1.1 h | ok | 5 | 70 | none written down | no |
| feed:coin-network: | DefiLlama | 12 h | not in the public answer | - | 5 | 70 | none written down | no |
| feed:coin-supply | CoinGecko | 6 h | 2.5 h | ok | 5 | 70 | none written down | no |
| feed:coin-tape: | Coinbase Exchange | 1 min | not in the public answer | - | 5 | 70 | none written down | no |
| feed:coin-tape:BTC | Coinbase Exchange | 1 min | 0.5 h | ok | 5 | 70 | none written down | no |
| feed:coin-tape:DOGE | Coinbase Exchange | 1 min | 0.5 h | ok | 5 | 70 | none written down | no |
| feed:coin-tape:ETH | Coinbase Exchange | 1 min | 0.5 h | ok | 5 | 70 | none written down | no |
| feed:coin-tape:SOL | Coinbase Exchange | 1 min | 0.5 h | ok | 5 | 70 | none written down | no |
| feed:coin-tape:XRP | Coinbase Exchange | 1 min | 0.5 h | ok | 5 | 70 | none written down | no |
| feed:mempool-network | mempool.space | 15 min | 0.4 h | ok | 5 | 70 | none written down | no |
| data:insider-trades | SEC Form 4 documents, as the insider-filings reader reads them | - | not in the public answer | - | 4 | 87 | none written down | no |
| data:sec-filings | SEC EDGAR filing lists the site's existing readers already fetch; the backfill of the other listed companies is built, off: owner decision | - | not in the public answer | - | 4 | 85 | none written down | no |
| data:short-interest-history | copied from the stored FINRA reports | - | not in the public answer | - | 4 | 85 | none written down | no |
| feed:s5-courtlistener | CourtListener | 2 h | 2.0 h | ok | 4 | 0 | none written down | no |
| feed:s5-etherscan-chain | Etherscan (powered by Etherscan.io APIs) | 30 min | 0.4 h | ok | 4 | 0 | none written down | no |
| feed:s5-etherscan-stables | Etherscan (powered by Etherscan.io APIs) | 3 h | 0.4 h | ok | 4 | 0 | none written down | no |
| feed:s5-firms | NASA FIRMS | 3 h | 2.0 h | ok | 4 | 0 | none written down | no |
| feed:s5-openaq | OpenAQ | 3 h | 2.0 h | ok | 4 | 0 | none written down | no |
| feed:s5-openfigi | OpenFIGI | 6 h | 4.0 h | ok | 4 | 0 | none written down | no |
| data:live-quotes | Yahoo (no fallback), Coinbase, Pyth; Alpaca IEX as a check | - | not in the public answer | - | 3 | 81 | Coinbase and Pyth for coins; none for stocks (Alpaca only checks) | partly |
| data:senate | Senate eFD disclosures (public) | - | not in the public answer | - | 3 | 81 | none written down | no |
| feed:s4-gold-api | Gold-API | 1 h | 0.5 h | ok | 3 | 80 | none written down | no |
| feed:sentiment-vix | Yahoo Finance (Cboe indexes) | 1.5 h | 0.4 h | ok | 3 | 76 | none written down | no |
| data:security-master | the listing master, the SEC ticker list and Marketstack's queue, already stored | - | not in the public answer | - | 3 | 75 | none written down | no |
| data:stopped-listings | the listing changes, the stored closes and the stored SEC filing lists; no request of its own | - | not in the public answer | - | 3 | 74 | none written down | no |
| data:outside-asof | community-api.coinmetrics.io (Coin Metrics Community, CC BY-NC 4.0; sources2 round 2) | - | not in the public answer | - | 3 | 73 | none written down | no |
| feed:s2-house-votes | U.S. House (roll-call votes) | 6 h | 0.5 h | ok | 3 | 73 | none written down | no |
| feed:s2-mos | NOAA National Weather Service (GFS MOS) | 6 h | 6.0 h | ok | 3 | 73 | none written down | no |
| feed:s2-senate-votes | U.S. Senate (roll-call votes) | 12 h | 10.0 h | ok | 3 | 73 | none written down | no |
| feed:sentiment-mastodon | Mastodon (mastodon.social tags) | 12 h | 2.0 h | ok | 3 | 71 | none written down | no |
| feed:sentiment-sce | New York Fed Survey of Consumer Expectations | 24 h | 5.0 h | ok | 3 | 71 | none written down | no |
| data:revgrowth | SEC financial statement data sets (public) | - | not in the public answer | - | 3 | 70 | none written down | no |
| feed:sports-nhl | see the reader | - | not in the public answer | - | 2 | 71 | none written down | no |
| data:dfs | public slate files | - | not in the public answer | - | 2 | 70 | none written down | no |
| data:ipo-calendar | SEC EDGAR daily index and filing lists (public domain), read on the deployed server only | - | not in the public answer | - | 2 | 70 | none written down | no |
| feed:commod-sensitivity | Yahoo Finance (daily closes of the listed companies, funds and futures) | 20 h | 12.0 h | ok | 2 | 70 | none written down | no |
| data:halts-history | copied from the stored halts (Nasdaq Trader feed) | - | not in the public answer | - | 2 | 3 | none written down | no |
| macro-extra:claims | oui.doleta.gov, api.stlouisfed.org | 3 h | 7 days | paused | 2 | 1 | FRED (ICSA), the same figure | in use |
| feed:news-board | feeds.bbci.co.uk, hn.algolia.com, www.bing.com | 30 min | 33.5 h | paused | 2 | 0 | none written down | no |
| macro-extra:auctions | api.fiscaldata.treasury.gov | 2 h | 1.1 h | ok | 2 | 0 | none written down | no |
| macro-extra:banks | data-api.ecb.europa.eu, www.bankofengland.co.uk | 30 min | 0.5 h | ok | 2 | 0 | none written down | no |
| macro-extra:bls | api.bls.gov | 6 h | 5.5 h | ok | 2 | 0 | none written down | no |
| macro-extra:boe | www.bankofengland.co.uk | 30 min | 0.5 h | ok | 2 | 0 | none written down | no |
| macro-extra:eia | api.eia.gov | 3 h | 11 days | paused | 2 | 0 | none written down | no |
| macro-extra:energyFred | see the reader | 3 h | not in the public answer | - | 2 | 0 | none written down | no |
| macro-extra:gas | see the reader | - | not in the public answer | - | 2 | 0 | none written down | no |
| macro-extra:mortgage | www.freddiemac.com | 30 min | 0.5 h | ok | 2 | 0 | none written down | no |
| macro-extra:nowcast | www.clevelandfed.org | 30 min | 0.5 h | ok | 2 | 0 | none written down | no |
| macro-extra:releases | see the reader | 6 h | not in the public answer | - | 2 | 0 | none written down | no |
| macro-extra:tsa | www.tsa.gov | 30 min | 0.5 h | ok | 2 | 0 | none written down | no |
| macro-extra:yields | home.treasury.gov | 30 min | 0.5 h | ok | 2 | 0 | none written down | no |
| rates-extra:td-auctioned | www.treasurydirect.gov | 1 h | 0.4 h | ok | 2 | 0 | none written down | no |
| weather-live:metar | aviationweather.gov | 10 min | 0.5 h | ok | 1 | 73 | none | no |
| market-wide:bis-cbpol | stats.bis.org | 12 h | 7 days | late | 1 | 71 | each bank's own page for the main currencies | no |
| market-wide:ofr-fsi | www.financialresearch.gov | 12 h | 11.5 h | ok | 1 | 71 | none written down | no |
| data:small-deal-leads | SEC EDGAR full-text search (public domain), read on the deployed server only; the site's own stored headlines | - | not in the public answer | - | 1 | 70 | none written down | no |
| data:small-deal-prices | the Under $10 wide list, universe_names and closes_daily (the site's own stores) | - | not in the public answer | - | 1 | 70 | none written down | no |
| feed:commod-eia-days | US Energy Information Administration (weekly days of supply) | 6 h | 7 days | paused | 1 | 70 | none written down | no |
| feed:nyfed-swaps | New York Fed | 6 h | 2.5 h | ok | 1 | 70 | none written down | no |
| feed:sweep3-fdic | see the reader | - | not in the public answer | - | 1 | 70 | none written down | no |
| feed:votehub-polls | VoteHub (public poll list) | 6 h | 2.0 h | ok | 1 | 3 | none written down | no |
| data:poll-store | VoteHub's public poll list, from the site's kept read (kv feed:votehub-polls), written by the bets5-verdicts job (no request) | - | not in the public answer | - | 1 | 1 | none written down | no |
| feed:crypto-mood-flows | bitbo.io | 1 h | 1.1 h | ok | 1 | 1 | none written down | no |
| feed:crypto-mood-fng | api.alternative.me | 1 h | 1.1 h | ok | 1 | 1 | none written down | no |
| feed:fed-path | Fed funds futures (CME, via Yahoo Finance) and the New York Fed | 30 min | 0.4 h | ok | 1 | 1 | none written down | no |
| activity-index:dallas-wei | www.dallasfed.org | 12 h | 9.0 h | ok | 1 | 0 | none written down | no |
| activity-index:indeed | raw.githubusercontent.com | 12 h | 9.0 h | ok | 1 | 0 | none written down | no |
| data:company-newsrooms | companies' own websites (robots.txt honoured), read on the deployed server only; sites from the SEC's company record and the companies' own releases | - | not in the public answer | - | 1 | 0 | none written down | no |
| feed:chicagofed | Federal Reserve Bank of Chicago | 12 h | 4.0 h | ok | 1 | 0 | none written down | no |
| feed:deribit-big-trades | Deribit | 15 min | 0.5 h | ok | 1 | 0 | none written down | no |
| feed:deribit-options-summary | Deribit | 30 min | 0.5 h | ok | 1 | 0 | none written down | no |
| feed:econ-calendar | The Census economic indicator calendar | 12 h | 6.5 h | ok | 1 | 0 | none written down | no |
| feed:epoch-models | Epoch AI | 168 h | 3 days | ok | 1 | 0 | none written down | no |
| feed:hf-trending | Hugging Face | 1 h | 1.1 h | ok | 1 | 0 | none written down | no |
| feed:news-moves | Yahoo Finance (15-minute prices) | 30 min | not in the public answer | - | 1 | 0 | none written down | no |
| feed:nhc-two | National Hurricane Center | 3 h | 1.1 h | ok | 1 | 0 | none written down | no |
| feed:noaa-tides | NOAA Tides & Currents | 30 min | 0.5 h | ok | 1 | 0 | none written down | no |
| feed:nws-afd | National Weather Service forecast discussions | 1 h | 0.5 h | ok | 1 | 0 | none written down | no |
| feed:nws-alerts | National Weather Service alerts | 10 min | 0.5 h | ok | 1 | 0 | none written down | no |
| feed:politics-history | Polymarket (price history) | 3 h | 3.0 h | ok | 1 | 0 | none written down | no |
| feed:polymarket-history | Polymarket | 30 min | 0.5 h | ok | 1 | 0 | none written down | no |
| hazards:openfema | www.fema.gov | 6 h | 2.8 h | ok | 1 | 0 | none written down | no |
| hazards:spc-today | www.spc.noaa.gov | 15 min | 0.4 h | ok | 1 | 0 | none written down | no |
| hazards:swpc-kp | services.swpc.noaa.gov | 30 min | 0.4 h | ok | 1 | 0 | none written down | no |
| hazards:usgs-events | earthquake.usgs.gov | 15 min | 0.4 h | ok | 1 | 0 | none written down | no |
| market-wide:ofr-mmf | data.financialresearch.gov | 24 h | 2.8 h | ok | 1 | 0 | none written down | no |
| rates-extra:fiscal-tga | api.fiscaldata.treasury.gov | 3 h | 2.0 h | ok | 1 | 0 | none written down | no |
| rates-extra:nyfed-secured | markets.newyorkfed.org | 2 h | 1.2 h | ok | 1 | 0 | none written down | no |
| weather-live:cf6 | api.weather.gov | 3 h | 0.5 h | ok | 1 | 0 | none written down | no |
| weather-live:cli | api.weather.gov | 1 h | 0.5 h | ok | 1 | 0 | none written down | no |
| weather-live:ncei | www.ncei.noaa.gov | 6 h | 0.5 h | ok | 1 | 0 | none written down | no |
| data:climate-reports | National Weather Service daily climate reports (api.weather.gov); NOAA NCEI daily summaries for gaps (weather switch, 2026-12-14) | - | not in the public answer | - | 0 | 84 | NCEI daily summaries, a day or more later | compared, not switched |
| feed:s4-nbm-nbp | NOAA National Blend of Models, probabilistic bulletin (AWS open data) | 6 h | 1.1 h | ok | 0 | 81 | feed:bp5-nbm and feed:nbm-text, the same NOAA blend; feed:src22-dwd-stations for six airports, off | no |
| feed:s4-apininjas-nfl | API-Ninjas (NFL games) | 12 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-bdl-games | BALLDONTLIE | 6 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-bdl-tier | BALLDONTLIE (tier check) | 168 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-cfbd-ref | CollegeFootballData | 12 h | 10.0 h | ok | 0 | 80 | none written down | no |
| feed:s4-eia-retail | US Energy Information Administration | 12 h | 11 days | paused | 0 | 80 | none written down | no |
| feed:s4-eodhd-eod | EODHD (spot checks, research only) | 12 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-era5-daily | Copernicus Climate Change Service (Climate Pulse, ERA5) | 24 h | 12.3 h | ok | 0 | 80 | none written down | no |
| feed:s4-funding-deribit | www.deribit.com | 6 h | 4.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-funding-hyperliquid | api.hyperliquid.xyz | 6 h | 4.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-funding-kraken | futures.kraken.com | 6 h | 4.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-gistemp | NASA GISS (GISTEMP v4) | 24 h | 10.0 h | ok | 0 | 80 | none written down | no |
| feed:s4-gridiron-players | GridIron Data | 24 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-marketstack-eod | Marketstack, end of day | 12 h | 10.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-massive-minutes | Massive (minute bars, research only) | 12 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-msf-games | MySportsFeeds | 6 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-msf-injuries | MySportsFeeds (injuries) | 12 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-owm-forecast | OpenWeatherMap | 12 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-synoptic-obs | Synoptic Data | 30 min | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-thesportsdb-events | TheSportsDB | 24 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-tomorrow-forecast | Tomorrow.io | 12 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-vc-forecast | Visual Crossing | 12 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-weatherapi-forecast | WeatherAPI.com | 12 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:s4-xweather-forecast | Xweather | 12 h | 0.5 h | ok | 0 | 80 | none written down | no |
| feed:algo8-runs | Open-Meteo (run times of the board's models) | 2 h | 1.1 h | ok | 0 | 75 | none written down | no |
| data:features-daily | computed from the point-in-time series | - | not in the public answer | - | 0 | 74 | none written down | no |
| feed:bp5-nbm | NOAA National Blend of Models, probabilistic station bulletin (AWS open data), board stations | 24 h | 10.0 h | ok | 0 | 73 | feed:s4-nbm-nbp; feed:src22-dwd-stations for six airports, off | no |
| feed:algo6-air | Open-Meteo (GFS rain and wind, board stations) | 6 h | 2.8 h | ok | 0 | 72 | none written down | no |
| data:filing-reactions | computed from sec_filings and closes_daily | - | not in the public answer | - | 0 | 71 | none written down | no |
| data:tiingo-history | Tiingo free plan | - | not in the public answer | - | 0 | 71 | none written down | no |
| data:dividend-marks | the Dividends tab's own table (no request) | - | not in the public answer | - | 0 | 3 | none written down | no |
| data:asset-features | computed from closes_daily, screen_days and marketstack_eod | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:coin-feeds | Coinbase, CoinGecko and others | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:daily-health | the site itself (GitHub Actions at 13:40 UTC; the collector when that has not run for 26 hours) | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:earnings-calendar | Alpha Vantage (25 a day), Yahoo | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:earnings-date-check | the site's own forward record (estimates c5-cal) and stored SEC filings | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:facts | none | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:fails-to-deliver | SEC fails-to-deliver files (public domain), read on the deployed server only | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:feed-monitors | the collector's warm-feeds step | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:futures-positions | US Commodity Futures Trading Commission (public domain) | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:house-votes | clerk.house.gov (Office of the Clerk; sources2 round 2, 2026-12-19) | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:macro-eia-fred | api.stlouisfed.org (FRED API, the owner's key; GASREGW, GASDESW, DCOILWTICO, DCOILBRENTEU, DHHNGSP) | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:petroleum-kept | api.eia.gov (EIA API v2, petroleum/stoc/wstk; read by macro-extra.server.ts) | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:quality-report | Coinbase, Yahoo, the ECB, Alpaca IEX | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:saved-explosive | the collector's saved-copies step | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:saved-under-10 | the collector's saved-copies step | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:senate-votes | www.senate.gov (Senate Legislative Information System; sources2, 2026-12-14) | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:sentiment4-events | this site's stored news items and closes (sentiment4, 2026-12-14) | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:short-interest | FINRA (public) | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:source-watch | the site itself (GitHub Actions: collect.yml every half hour, sources.yml daily; not a collector step, see run.server.ts) | - | not in the public answer | - | 0 | 0 | none written down | no |
| data:station-forecasts | Deutscher Wetterdienst (MOSMIX), CC BY 4.0 | - | not in the public answer | - | 0 | 0 | none written down | no |
| feed:cdc-nwss | CDC wastewater (NWSS) | 12 h | 2.5 h | ok | 0 | 0 | none written down | no |
| feed:coin-dev: | see the reader | 24 h | not in the public answer | - | 0 | 0 | none written down | no |
| feed:commod-petroleum-fred | EIA weekly petroleum, read through FRED | 6 h | not in the public answer | - | 0 | 0 | none written down | no |
| feed:openfda | openFDA | 6 h | 2.5 h | ok | 0 | 0 | none written down | no |
| feed:src22-cftc-history | US Commodity Futures Trading Commission | 12 h | not in the public answer | - | 0 | 0 | none written down | no |
| feed:src22-dwd-stations | Deutscher Wetterdienst (MOSMIX station forecasts) | 6 h | not in the public answer | - | 0 | 0 | none written down | no |
| feed:sweep2-fpi | see the reader | 24 h | not in the public answer | - | 0 | 0 | none written down | no |
| hazards:spc-yesterday | www.spc.noaa.gov | 3 h | 0.4 h | ok | 0 | 0 | none written down | no |
| hazards:swpc-flares | services.swpc.noaa.gov | 30 min | 0.4 h | ok | 0 | 0 | none written down | no |
| nass-qs:herds | quickstats.nass.usda.gov | 24 h | 3.0 h | ok | 0 | 0 | none written down | no |
| nass-qs:prices | quickstats.nass.usda.gov | 24 h | 3.0 h | ok | 0 | 0 | none written down | no |
| nass-qs:stocks | quickstats.nass.usda.gov | 72 h | 6.0 h | ok | 0 | 0 | none written down | no |
| rates-extra:fiscal-debt | api.fiscaldata.treasury.gov | 3 h | 2.0 h | ok | 0 | 0 | none written down | no |
| rates-extra:fiscal-mts | api.fiscaldata.treasury.gov | 12 h | 1.5 h | ok | 0 | 0 | none written down | no |
| rates-extra:nyfed-rrp | markets.newyorkfed.org | 2 h | 0.4 h | ok | 0 | 0 | none written down | no |
| rates-extra:nyfed-soma | markets.newyorkfed.org | 12 h | 1.5 h | ok | 0 | 0 | none written down | no |
| rates-extra:td-upcoming | www.treasurydirect.gov | 2 h | 1.2 h | ok | 0 | 0 | none written down | no |
| signals1-world | see the reader | - | not in the public answer | - | 0 | 0 | none written down | no |
| weather-normals | see the reader | - | not in the public answer | - | 0 | 0 | none written down | no |
| weather-normals-nbm | see the reader | - | not in the public answer | - | 0 | 0 | none written down | no |

## Tabs

| Tab | Inputs | Without a backup | Late or paused |
| --- | --- | --- | --- |
| Today | 92 | 77 | feed:commod-eia-petroleum, feed:sweep2-house-floor, macro-extra:stocks |
| What to buy and bet on | 20 | 13 | - |
| Today's board | 12 | 3 | - |
| Market page | 123 | 106 | feed:commod-eia-petroleum, feed:eia-weekly, feed:sweep2-house-floor, macro-extra:stocks |
| Stock prices | 41 | 30 | feed:sweep2-house-floor |
| Crypto prices | 85 | 69 | feed:sweep-eia930, feed:sweep2-house-floor |
| Futures prices | 72 | 57 | feed:commod-eia-petroleum, feed:sweep-eia930, feed:sweep2-house-floor, macro-extra:stocks |
| Commodities | 43 | 34 | feed:commod-eia-days, feed:commod-eia-petroleum, macro-extra:stocks |
| Currencies | 67 | 52 | feed:commod-eia-petroleum, feed:sweep-eia930, feed:sweep2-house-floor, macro-extra:stocks |
| Strategic materials | 9 | 3 | - |
| Live movers | 33 | 24 | feed:news-board, feed:sweep2-house-floor |
| Buying windows | 11 | 4 | - |
| Screener | 54 | 43 | feed:eia-weekly |
| Under $10 | 72 | 58 | feed:eia-weekly, feed:sweep-eia930, feed:sweep2-house-floor |
| Explosive stocks & assets | 96 | 81 | feed:commod-eia-petroleum, feed:eia-weekly, feed:sweep2-house-floor, macro-extra:stocks |
| Catalysts | 18 | 15 | - |
| Volume spikes | 11 | 3 | - |
| Swing setups | 22 | 15 | - |
| Small-company deals | 12 | 7 | - |
| Undervalued | 12 | 7 | - |
| Dividends | 13 | 4 | - |
| Chart patterns | 14 | 13 | - |
| Top-ranked stocks (monthly) | 7 | 2 | - |
| Model picks score | 21 | 15 | - |
| Options flow & chains | 86 | 76 | feed:commod-eia-petroleum, feed:sweep-eia930, feed:sweep2-house-floor, macro-extra:stocks |
| Politicians' trades | 12 | 7 | - |
| News | 10 | 9 | feed:news-board |
| Crypto developer activity | 9 | 5 | - |
| Kalshi | 51 | 41 | - |
| Polymarket | 52 | 42 | - |
| Kalshi vs Polymarket | 51 | 41 | - |
| Weather bets | 61 | 53 | feed:sweep-eia930, feed:sweep2-house-floor |
| Politics bets | 36 | 32 | feed:sweep-eia930, feed:sweep2-house-floor |
| NFL | 45 | 39 | feed:sweep-eia930, feed:sweep2-house-floor |
| NFL props | 4 | 3 | - |
| Other sports | 3 | 2 | - |
| Economic calendar | 71 | 59 | feed:eia-weekly, feed:sweep-eia930, feed:sweep2-house-floor, macro-extra:claims, macro-extra:eia, macro-extra:stocks |
| Macro tests | 51 | 42 | feed:sweep2-house-floor, macro-extra:claims, macro-extra:eia, macro-extra:stocks, market-wide:bis-cbpol |
| My desk | 1 | 0 | - |
| My holdings | 49 | 37 | feed:eia-weekly |
| Model portfolio | 1 | 1 | - |
| $1K challenge | 2 | 1 | - |
| What passed a test | 5 | 2 | - |
| Tests | 5 | 4 | - |
| Track record | 12 | 5 | - |
| How the model works | 4 | 4 | - |
| Sources | 0 | 0 | - |
| Glossary | 0 | 0 | - |
| Changelog | 0 | 0 | - |

## Open tests

| Test | Inputs reached |
| --- | --- |
| 2026-12-01-cheap-yes-forward | 3 |
| 2026-12-02-outside-forward | 3 |
| 2026-12-02-live-scorecard-tier-test | 3 |
| 2026-12-02-our-pick-rule | none found by the script |
| 2026-12-02-mortgage-treasury-conditional | 2 |
| 2026-12-02-props-sportsbook-line | 5 |
| 2026-12-02-props-model-gate | 4 |
| 2026-12-02-gas-weekly-3day | 2 |
| 2026-12-02-weather-forward-nbm | 2 |
| 2026-12-02-cheap-growth-forward | 21 |
| 2026-12-02-options-unusual-forward | 2 |
| 2026-12-02-exploder-score-forward | 3 |
| 2026-12-05-breakout-rules-forward | 4 |
| 2026-12-05-nfl-game-model-forward | 3 |
| 2026-12-06-explosive-h2-dtc-catalyst-rvol-forward | 1 |
| 2026-12-06-explosive-h3-otm-calls-forward | 1 |
| 2026-12-06-explosive-h4-dealer-delta-forward | none found by the script |
| 2026-12-06-explosive-h5-gap-rvol-5min-forward | 1 |
| 2026-12-06-explosive-h8-crypto-flush-forward | none found by the script |
| 2026-12-06-h10-gap-sightings | 10 |
| 2026-12-06-cross-venue-lead-lag | 6 |
| 2026-12-06-large-trade-imbalance | 4 |
| 2026-12-06-paper-market-making | 4 |
| 2026-12-06-sentiment-agreement-forward | 20 |
| 2026-12-06-nfl-game-anchored-forward | 3 |
| 2026-12-06-explosive-board-forward | 22 |
| 2026-12-07-catalyst-window-forward | 17 |
| 2026-12-07-big-calls-forward | 184 |
| 2026-12-07-props-usage-matchup-forward | 184 |
| 2026-12-07-squeeze-watch-forward | 184 |
| 2026-12-07-crypto-orderflow-forward | 184 |
| 2026-12-07-after-hours-forward | 184 |
| 2026-12-07-drivers-ensemble-forward | 184 |
| 2026-12-07-crypto-drivers-forward | 184 |
| 2026-12-07-catalyst-size-forward | 184 |
| 2026-12-07-squeeze-v2-forward | 184 |
| 2026-12-07-buying-windows-forward | 184 |
| 2026-12-07-explosive-v2-forward | 3 |
| 2026-12-07-cheap-accel-forward | 184 |
| 2026-12-07-headline-tone-v2-forward | 2 |
| 2026-12-07-attention-accel-forward | 2 |
| 2026-12-07-news-press-events-forward | 184 |
| 2026-12-07-unusual-clusters-forward | 184 |
| 2026-12-07-options-ivrank-forward | 2 |
| 2026-12-07-options-unusual-strikes-forward | 1 |
| 2026-12-07-options-skew-forward | 2 |
| 2026-12-07-options-gex-range-forward | 1 |
| 2026-12-07-congress-trades-forward | 2 |
| 2026-12-07-drivers-readings-forward | 184 |
| 2026-12-07-pm-source-vs-mid-forward | 5 |
| 2026-12-07-sec-fundamentals-history | 184 |
| 2026-12-07-sports-exchange-favourites-forward | 184 |
| 2026-12-07-buying-windows-tiers-forward | 5 |
| 2026-12-07-crypto-dev-forward | 184 |
| 2026-12-07-dfs-projection-vs-salary-forward | 184 |
| 2026-12-07-commodity-shock-headlines-forward | 184 |
| 2026-12-07-explosive-direction-commodity-forward | 3 |
| 2026-12-07-nfl-role-news-forward | 184 |
| 2026-12-07-history-signals-forward | none found by the script |
| 2026-12-08-catalyst-size-vs-implied-forward | none found by the script |
| 2026-12-08-survivor-free-rules-history | none found by the script |
| 2026-12-08-kalshi-dear-maker-tapes-forward | 2 |
| 2026-12-08-swing-scores-vs-implied-forward | none found by the script |
| 2026-12-08-coverage-spike-forward | 12 |
| 2026-12-08-swing-setups-forward | 184 |
| 2026-12-08-sig-07-earnings-realized-vs-implied | none found by the script |
| 2026-12-08-sig-10-earnings-announcement-premium | none found by the script |
| 2026-12-08-sig-14-weekly-industry-adj-reversal | none found by the script |
| 2026-12-08-sig-24-dividend-initiations | none found by the script |
| 2026-12-08-sig-01-weather-prob-vs-price | 5 |
| 2026-12-08-sig-05-sportsbook-consensus-vs-exchange | 5 |
| 2026-12-08-sig-06-iv-spread | none found by the script |
| 2026-12-08-sig-08-longshot-by-category-horizon | none found by the script |
| 2026-12-08-sig-11-opportunistic-insider-buys | 10 |
| 2026-12-08-sig-13-weather-intraday-observed | none found by the script |
| 2026-12-08-sig-16-implied-borrow | none found by the script |
| 2026-12-08-sig-18-commodity-basis | none found by the script |
| 2026-12-08-sig-20-fed-futures-vs-kalshi | 5 |
| 2026-12-08-sig-21-stress-conditioned-ranges | none found by the script |
| 2026-12-08-sig-22-cpi-nowcast-vs-kalshi | 5 |
| 2026-12-08-sig-23-crypto-threshold-options-implied | 5 |
| 2026-12-08-squeeze-v3-forward | 184 |
| 2026-12-08-favourite-longshot-bands-forward | 7 |
| 2026-12-08-late-favourite-drift-forward | 7 |
| 2026-12-08-nfl-injury-benefit-forward | 184 |
| 2026-12-08-explosive4-forward | 184 |
| 2026-12-08-explosive4-implied-forward | 2 |
| 2026-12-08-bm-flags-crypto-forward | 5 |
| 2026-12-08-bm-flags-fed-forward | 5 |
| 2026-12-08-bm-flags-econ-forward | 5 |
| 2026-12-08-bm-flags-weather-forward | 5 |
| 2026-12-08-bm-flags-sports-forward | 5 |
| 2026-12-08-sw2-ensemble-forward | 184 |
| 2026-12-08-revgrowth-extras-history | none found by the script |
| 2026-12-08-revgrowth-forward | 184 |
| 2026-12-08-explosive-board-forward-v2 | 22 |
| 2026-12-08-picks-bets-forward | 1 |
| 2026-12-08-picks-movers-forward | 1 |
| 2026-12-08-picks-coins-forward | 1 |
| 2026-12-08-picks-stocks-monthly-forward | 1 |
| 2026-12-08-bet-media-forward | 11 |
| 2026-12-08-s4-weather-observed-in-reference | 25 |
| 2026-12-08-s4-nbm-percentiles | 25 |
| 2026-12-08-s4-extra-forecasts | 33 |
| 2026-12-08-s4-eia-retail-gasoline | 25 |
| 2026-12-08-s4-global-temperature | 25 |
| 2026-12-08-s4-cfb-reference | 25 |
| 2026-12-09-tiingo-rule-sweep-sample | none found by the script |
| 2026-12-09-tiingo-explosive4-bars-survivor-audit | none found by the script |
| 2026-12-09-unlock-tomorrow-forecast | 34 |
| 2026-12-09-bet-media-forward-v2 | 11 |
| 2026-12-12-sw2-ensemble-forward-v2 | 2 |
| 2026-12-12-congress-lean-forward | 184 |
| 2026-12-12-confluence-forward | 184 |
| 2026-12-12-devig-two-way-history | none found by the script |
| 2026-12-12-bet-outside-view-forward | 11 |
| 2026-12-12-bet-outside-view-history | 11 |
| 2026-12-13-bet-media-forward-v3 | 11 |
| 2026-12-12-bestbets-lockin-forward | none found by the script |
| 2026-12-12-bestbets-outside-forward | none found by the script |
| 2026-12-12-bestbets-model-forward | none found by the script |
| 2026-12-12-bestbets-saving-forward | none found by the script |
| 2026-12-12-bestbets-divergence-forward | none found by the script |
| 2026-12-12-shortage-tightness-forward | 184 |
| 2026-12-12-shortage-producers-forward | 184 |
| 2026-12-13-datafound-j1-filing-reaction | 3 |
| 2026-12-13-datafound-j5-halts-descriptive | 2 |
| 2026-12-12-m5-shown-ranges-forward | 184 |
| 2026-12-12-m5-conformal-stocks-forward | 184 |
| 2026-12-12-m5-chance-table-forward | 4 |
| 2026-12-12-m5-btc15-forward | 5 |
| 2026-12-13-m5-drawer-horizons-forward | 184 |
| 2026-12-13-m5-btc15-vs-exchange-forward | 4 |
| 2026-12-13-m5-conformal-assets-forward | 184 |
| 2026-12-13-m5-stage-b-forward | 3 |
| 2026-12-13-m5-vol-forward-pages | 2 |
| 2026-12-13-catalysts4-explode-next-forward | 184 |
| 2026-12-12-sentiment3-media-score-forward | none found by the script |
| 2026-12-12-sentiment3-expert-blend-forward | none found by the script |
| 2026-12-13-sentiment3-disagreement-forward | none found by the script |
| 2026-12-13-sentiment3-analyst-trend-forward | none found by the script |
| 2026-12-13-sentiment3-priced-in-forward | 1 |
| 2026-12-12-explosive-top10-forward | 184 |
| 2026-12-13-under10-setup-forward | 184 |
| 2026-12-13-explosive-fuel-spark-forward | 3 |
| 2026-12-14-bet-media-forward-v4 | none found by the script |
| 2026-12-14-commodity-producer-next-day | none found by the script |
| 2026-12-14-index-yield-range-coverage | none found by the script |
| 2026-12-14-bet-media-forward-v5 | none found by the script |
| 2026-12-14-catalysts5-explosion-precursors-history | none found by the script |
| 2026-12-14-catalysts5-setup-lift-history | 1 |
| 2026-12-14-catalysts5-calendar-forward | 185 |
| 2026-12-14-bet-media-forward-v6 | none found by the script |
| 2026-12-14-m6-commodity-direction-roll-clean-forward | 184 |
| 2026-12-14-cross-venue-match-precision | none found by the script |
| 2026-12-14-sentiment4-bet-leadlag | 5 |
| 2026-12-14-sentiment4-bet-gap | 2 |
| 2026-12-14-sentiment4-mood-calibration | none found by the script |
| 2026-12-14-sentiment4-asset-ic | none found by the script |
| 2026-12-14-sentiment4-event-study | none found by the script |
| 2026-12-14-weather-correction-cli-forward | 8 |
| 2026-12-14-explosive-closes-only | 184 |
| 2026-12-14-filings-a1-lazy-prices-daily | 1 |
| 2026-12-14-filings-a2-lazy-prices-long | 1 |
| 2026-12-14-filings-b1-event-flags | 1 |
| 2026-12-14-filings-b2-guidance | 1 |
| 2026-12-14-filings-c1-fundamental-sorts | 13 |
| 2026-12-14-filings-d1-forward | 1 |
| 2026-12-14-m7-cheap-arms-survivor-free | 13 |
| 2026-12-14-smalldeals-forward | none found by the script |
| 2026-12-14-m8-forward-size-vol-companions | none found by the script |
| 2026-12-12-dividend-safety-cut-forward | none found by the script |
| 2026-12-12-dividend-portfolios-forward | none found by the script |
| 2026-12-14-m9-sw2-ensemble-vol-companion | none found by the script |
| 2026-12-14-m9-catalysts5-vol-companion | none found by the script |
| 2026-12-14-filings-f1-tone | none found by the script |
| 2026-12-14-media5-lean-next-move | 8 |
| 2026-12-14-signals1-indicator-rule-forward | 184 |
| 2026-12-14-bets5-verdict-forward | 4 |
| 2026-12-14-media6-entity-features-forward | none found by the script |
| 2026-12-14-value1-value-score-forward | 184 |
| 2026-12-14-learn1-wl-model-forward | 4 |
| 2026-12-14-learn1-wl-model-history-spy-addendum | none found by the script |
| 2026-12-14-learn1-wl-model-history-spy-addendum-2 | none found by the script |
| 2026-12-19-learn1-wl-promotion-rule | none found by the script |
| 2026-12-19-learn1-wl-challenger-b-survivorship | 2 |
| 2026-12-19-learn1-wl-challenger-value-ranking | none found by the script |
| 2026-12-19-bets6-ladder-forward | 8 |
| 2026-12-20-screener2-wide-indicator-forward | 17 |
| 2026-12-20-learn2-laggard-forward | 9 |
| 2026-12-20-bets8-history-v2-forward | 8 |
| 2026-12-20-bets8-time-decay-forward | 8 |
| 2026-12-20-media7-pdufa-runup-forward | 185 |
| 2026-12-20-screener3-opportunities-forward | 9 |
| 2026-12-20-value1-value-score-forward-december-marks | 4 |
| 2026-12-20-value1-value-score-forward-common-shares-only | none found by the script |
| 2026-12-21-screener4-best-buys-forward | 17 |
| 2026-12-20-nfl2-qb-starter-from-play-by-play | 4 |
| 2026-12-20-lists1-scan-lists-common-shares-only | none found by the script |
| 2026-12-21-accuracy2-nfl-closing-line-value | 4 |
| 2026-12-21-audit1-dividend-marks-impossible-excluded | none found by the script |
| 2026-12-21-signals1-best-buys-formula-challenger | 2 |
| 2026-12-21-signals1-indicator-forward | none found by the script |
| 2026-12-21-signals1-empty-session-not-recorded | 184 |
| 2026-12-21-formulas1-sentiment4-session-close | 184 |
| 2026-12-21-formulas1-cboe-sessions-calendar | none found by the script |
| 2026-12-21-ratings2-wide-unread-session | 16 |
| 2026-12-21-pipeline7-scan-store-by-session | none found by the script |
| 2026-12-21-pipeline7-screener-newest-read | none found by the script |
| 2026-12-21-bets11-nfl-exchange-closing-line | 184 |
| 2026-12-21-ratings2-opportunities-unread-session | none found by the script |
| 2026-12-21-ratings2-scan-stock-label-closes | none found by the script |
| 2026-12-21-pipeline7-split-basis-nearer | none found by the script |
| 2026-12-21-ratings2-undervalued-sell-other-listings | none found by the script |
| 2026-12-21-ratings2-formula-tied-chances | none found by the script |
| 2026-12-21-pipeline8-early-read-second-source | 45 |
| 2026-12-21-pipeline9-previous-session-close | none found by the script |
| 2026-12-21-pipeline9-holes-and-repeats | none found by the script |
| 2026-12-21-pipeline10-dropped-days | 4 |
| 2026-12-21-pipeline11-share-basis | 16 |
| 2026-12-22-pipeline12-same-day-shares | 2 |
| 2026-12-22-ratings4-union-long-store-wins | 23 |
| 2026-12-22-ratings4-buy-challengers-forward | 184 |
| 2026-12-22-ratings4-newest-jump-not-rated | none found by the script |
| 2026-12-22-ratings5-insider-cluster-forward | 7 |
| 2026-12-22-formulas2-one-session-spike-not-a-price | none found by the script |
| 2026-12-22-formulas2-uncertain-copy-and-sub-cent-rows | none found by the script |
| 2026-12-22-formulas2-crowd-gap-clustered | none found by the script |
| 2026-12-22-ratings6-lag-short-forward | 2 |
| 2026-12-22-sentiment5-inputs-fresh-and-matched | 5 |
| 2026-12-22-bets13-kalshi-dear-maker-recorder-rules | none found by the script |
| 2026-12-22-bets13-coverage-spike-grader-readings | none found by the script |
| 2026-12-22-outside1-ladder-forward | 11 |
| 2026-12-22-sentiment6-matching-and-asof | none found by the script |
| 2026-12-22-datacheck2-one-basis-one-payment | none found by the script |
| 2026-12-22-datacheck2-pair-keys-once | none found by the script |
| 2026-12-22-sentiment7-no-lean-and-v3 | none found by the script |
| 2026-12-22-sentiment7-live-record | none found by the script |
| 2026-12-22-sentiment7-event-score-change | 22 |
| 2026-12-22-sentiment7-corpus-pool-widened | none found by the script |
| 2026-12-22-outside3-combination | none found by the script |
| 2026-12-22-outside3-disagreement | 6 |
| 2026-12-23-bets14-stance-first-seen-forward | 5 |
| 2026-12-23-models8-challengers-forward | none found by the script |
| 2026-12-23-models8-wl-chance-shrunk-forward | none found by the script |
| 2026-12-23-weak1-stance-fast-entry-forward | 4 |
| 2026-12-23-sig1-laggard-dollar-volume | 5 |
| 2026-12-23-sig1-insider-cluster-dollar-volume | 6 |
| 2026-12-23-sig1-insider-evidence-known-by-close | 11 |
| 2026-12-23-weak2-stance-maker-entry-history | 4 |
| 2026-12-23-weak2-stance-maker-entry-forward | 4 |
| 2026-12-23-sig2-pack-label-splits | 8 |
| 2026-12-23-sig2-liquid-five-volumes | none found by the script |
| 2026-12-23-sig2-best-tier-a-session | 8 |
| 2026-12-23-audit16-gap-sightings-field-fee | none found by the script |
| 2026-12-24-weak3-weather-sharpened-forward | none found by the script |
| 2026-12-24-weak3-props-stat-recalibrated-forward | none found by the script |
| 2026-12-23-sig3-tier-a-board-sessions | 9 |
| 2026-12-23-sig3-laggard-list-in-force | 14 |
| 2026-12-23-sig3-squeeze-si-known-by-close | 184 |
| 2026-12-24-sig3-family-placebo-gross-one-sided | none found by the script |
| 2026-12-24-weak4-weather-observed-today-forward | 184 |
| 2026-12-24-weak4-props-injury-news-forward | 2 |
| 2026-12-24-weak4-gas-rbob-forward | 184 |
| 2026-12-24-weak4-rain-month-forward | 2 |
| 2026-12-24-sig4-value-list-in-force | 19 |
| 2026-12-24-sig4-month-flags-session | 8 |
| 2026-12-24-sig4-si-change-forward | 184 |
| 2026-12-24-sig5-picks-first-session-deadline | none found by the script |
| 2026-12-24-sig5-si-change-cost-close | 2 |
| 2026-12-24-sig6-monthly-on-time | 1 |
| 2026-12-24-sig6-windows-from-registration | 4 |
| 2026-12-24-audit20-gap-sightings-at-size | 6 |
| 2026-12-24-sig7-one-class-per-company | 15 |
| 2026-12-24-sig7-scan-marketstack-liquidity | none found by the script |
| 2026-12-24-models1-weather-nws-blend-forward | 184 |
| 2026-12-24-e2e1-polymarket-unknown-fee | none found by the script |
| 2026-12-24-weak7-rain-month-normals-forward | 32 |
| 2026-12-24-audit21-gap-books-walked | 2 |
| 2026-12-24-models2-weather-voices-station-shift-forward | 184 |
| 2026-12-25-models2-injury-report-pre-kickoff-read | none found by the script |
| 2026-12-25-e2e3-board-cut-dollars | none found by the script |
| 2026-12-25-models3-props-injury-late-forward | 184 |
| 2026-12-25-models3-weather-voices-ensemble-forward | 184 |
| 2026-12-25-audit22-gap-record-at-100 | 6 |
| 2026-12-25-audit22-gap-fields-at-sets | 6 |
| 2026-12-25-src2-cflmi-unemployment-chance-forward | 6 |
| 2026-12-25-e2e4-sec-ttm-same-twelve-months | 2 |
| 2026-12-25-audit23-gap-reading-by-rule | none found by the script |
| 2026-12-25-audit23-settlement-cross-check | 32 |
| 2026-12-25-src3-kalshi-archive-settle | none found by the script |
| 2026-12-25-models5-props-injury-team-week-forward | 184 |
| 2026-12-25-e2e6-record-write-counts | 15 |
| 2026-12-25-e2e6-futures-rolls-kept-joined | 3 |
| 2026-12-25-src4-sleeper-props-pre-kickoff-forward | 5 |
| 2026-12-25-audit24-bar-volume-gaps | 1 |
| 2026-12-25-audit24-bars-b2-proposal | none found by the script |
| 2026-12-25-e2e7-gap-spells-joined-reading | 16 |
| 2026-12-25-sig13-blank-check-trust-band | 23 |
| 2026-12-25-e2e8-gap-spell-two-missed | none found by the script |
| 2026-12-26-audit26-squeeze-under10-chart-for-session | 184 |
| 2026-12-26-e2e9-futures-tab-kept-rolls-direction | 7 |
| 2026-12-26-e2e9-futures-tab-kept-rolls-roll-clean | 2 |
| 2026-12-26-e2e9-roll-clean-roll-day-raw-step | 16 |
| 2026-12-26-bp2-props-role-forward | 184 |
| 2026-12-26-bp3-props-book-forward | 184 |
| 2026-12-26-bp3-props-count-forward | 58 |
| 2026-12-26-bp3-props-book-v2-forward | 58 |
| 2026-12-26-bp4-weather-settlement-day-forward | 184 |
| 2026-12-26-bp4-btc15-exchange-quote-forward | 184 |
| 2026-12-26-bp5-weather-nbm-centre-forward | 184 |
| 2026-12-27-algo2-learning-rule-forward | 4 |
| 2026-12-27-bp8-props-role-questionable-forward | 184 |
| 2026-12-27-src7-weather-more-stations-nbm-forward | 184 |
| 2026-12-27-algo3-clv-leads-weather-forward | 1 |
| 2026-12-27-algo3-clv-leads-props-forward | 1 |
| 2026-12-26-models9-gtemp-ytd-forward | 184 |
| 2026-12-27-bp9-props-late-news-worth-forward | 1 |
| 2026-12-27-algo4-clv-v2-props-last-price-forward | 4 |
| 2026-12-27-algo4-conformal-weather-coverage-forward | 1 |
| 2026-12-27-models10-gtemp-rule-line-forward | 2 |
| 2026-12-27-buys1-strict-buy-forward | 13 |
| 2026-12-27-buys2-quality-value-buy | none found by the script |
| 2026-12-28-buys7-ten-fastest-forward-60 | 11 |
| 2026-12-28-buys7-ten-fastest-forward-120 | 1 |
| 2026-12-28-buys8-strict-buy-stopped-forward | 11 |
| 2026-12-28-algo5-weather-width-forward | 184 |
| 2026-12-28-algo5-weather-which-model-forward | 3 |
| 2026-12-28-sig19-total-revenue-tag-rule | none found by the script |
| 2026-12-28-algo6-weather-joint-forward | 184 |
| 2026-12-28-algo6-props-shape-forward | 184 |
| 2026-12-28-bp13-weather-after-fees-forward | 184 |
| 2026-12-28-bp13-props-after-fees-forward | 3 |
| 2026-12-28-buys13-steady-buy-forward | 11 |
| 2026-12-28-algo9-weather-morning-forward | 184 |
| 2026-12-28-algo9-weather-morning-after-fees-forward | 6 |
