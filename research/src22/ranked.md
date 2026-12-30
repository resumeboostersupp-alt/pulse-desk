# Free sources for rounds 23 to 40

Written by page.mjs from ranked.json. Free sources Pulse Desk does not read (or reads for something else), ranked for source rounds 23 to 40. verdict: 'ready' = terms read and they allow an automated reader and public display; 'read first' = no refusal, but the terms are silent or were not read, so the round that wants it must settle them before its first call; 'owner' = needs an account, a key, accepted terms or a permission; 'none' = no permitted free source was found. A verdict is not a promise that the source answers from the server. Summaries are in our own words.

| Rank | Round | Source | Gives | Feeds | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | 33 | Deutscher Wetterdienst MOSMIX station forecasts | Hourly temperature with an expected miss for 6 of the settlement airports, four runs a day | A second, independent station forecast beside NOAA's blend for the temperature bets | built here, off |
| 2 | 23 | CFTC Traders in Financial Futures, all weeks | Who holds currency, coin and US interest-rate futures by week since 2006, with the publication moment since September 2022 | The map's empty cell for crowded positions in currencies, coins and bonds; coin open interest on US-regulated exchanges | built here, off |
| 3 | 26 | FRED copies of the Federal Reserve's H.4.1 and H.8 series | Fed balance sheet and bank credit, weekly, the same figures | feed:fed-board-h41-h8 reads them today from ready-made packages of the Fed's Data Download Program, which the Fed retires on 2027-03-31 (the pages go on 2027-07-01) | ready |
| 4 | 33 | ECMWF open data (IFS and AIFS) | The European centre's own global forecast, 0.25 degree and since October 2026 0.1 degree, four runs a day | A third forecast for every settlement station, Central Park, Midway and Austin included, which DWD's files do not cover | ready |
| 5 | 26 | Eurostat statistics API | Euro-area and member inflation (first estimate included), unemployment, industrial output, GDP | Euro rate and inflation bets; the economy inputs of the currency tests | ready |
| 6 | 25 | Reserve Bank of Australia statistics tables | Daily AUD fixings against about 20 currencies, cash rate, bond yields, commodity price index | A second official fixing for AUD pairs; long daily history for currency tests | ready |
| 7 | 25 | Sveriges Riksbank rates API | SEK crosses and policy rates, daily | A second official fixing for SEK pairs | read first |
| 8 | 25 | European Central Bank reference rates, full history file | About 30 currencies against the euro, daily since 1999 | The longest free official daily currency history; a check on every stored currency close | ready |
| 9 | 24 | Elexon Insights (Great Britain's power system) | Half-hourly demand, generation by fuel, wind forecasts, system prices | Power and gas drivers; a check of weather against demand outside the US | ready |
| 10 | 24 | US Drought Monitor statistics by crop area | Weekly share of corn, soy, wheat and cotton land in drought since 2000 | Grain and cotton tests of supply shocks | ready |
| 11 | 23 | Coin exchange candles we may keep (Coinbase, Kraken) | Daily and hourly bars for the coins the tests need, years back | Coin tests that have only months of prices | owner |
| 12 | 30 | UK FCA daily net short positions | Since the 2026 change, a daily total short per company; older files by holder | Heavy-short-selling tests outside the US | read first |
| 13 | 29 | GLEIF legal entity records | Legal names, parents and status of companies worldwide | Matching renamed and foreign companies; nothing else asks for it | ready |
| 14 | 33 | Environment and Climate Change Canada open data | Canadian station forecasts and climate reports | Toronto and other Canadian temperature bets, if listed | read first |
| 15 | 26 | Bank of Japan time-series API | Policy rate, money market, prices and Tankan | Yen tests | owner |
| 16 | 25 | Norges Bank, Danmarks Nationalbank, Czech National Bank fixings | Daily official rates for NOK, DKK and CZK | Second fixings for small currencies | read first |
| 17 | 25 | National Bank of Poland API | PLN rates and gold price, daily | PLN pairs | owner |
| 18 | 33 | MET Norway location forecast | A point forecast for any place | A fourth forecast for the stations DWD does not cover | owner |

## Terms, limits, size

| Source | Terms, in our words | Page | Robots | Limits | Needs | History | MB a year | Note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Deutscher Wetterdienst MOSMIX station forecasts | CC BY 4.0, source named, changes stated | https://www.dwd.de/EN/service/legal_notice/legal_notice_node.html | none published | none stated; ours is 6 files every 6 hours | nothing | about two days on the server; ours from the first day kept | 4 | - |
| CFTC Traders in Financial Futures, all weeks | US government data, public domain, acknowledgement asked | https://www.cftc.gov/WebPolicy/index.htm | not a bar found | none stated without a token beyond throttling; ours is 2 requests a day | nothing | since 2006-06-13 | 0.2 | - |
| FRED copies of the Federal Reserve's H.4.1 and H.8 series | The API is used today with the owner's key; its terms page has not been read by a builder (that site is on the stay-off list), so the owner should confirm it | https://www.federalreserve.gov/datadownload/ | api host already read | 120 a minute | nothing new: the key is there | decades, with vintages in ALFRED | 0.1 | Not a new figure but a deadline: do it in round 26, compare at least 300 values before the switch. |
| ECMWF open data (IFS and AIFS) | CC BY 4.0 and the centre's terms of use; redistribution and commercial use allowed with attribution | https://www.ecmwf.int/en/forecasts/datasets/open-data | not checked | 500 to 2,000 connections in all users; also mirrored on public clouds | nothing found; the page does not speak of registration | the last 12 runs only | 6 | Files are GRIB2: a small byte-range reader for one field must be written, no package is allowed. Open-Meteo already serves this model to us, so its worth is the run's own time, not a new model. |
| Eurostat statistics API | Free reuse, commercial too, source named and changes stated; figures for countries outside the EU, EFTA and candidates are excluded | https://ec.europa.eu/eurostat/web/main/help/copyright-notice | not checked | not read | nothing | decades; no vintages, so a study must keep its own readings | 1 | - |
| Reserve Bank of Australia statistics tables | CC BY 4.0 except material marked otherwise; form of words 'Source: Reserve Bank of Australia [year]' | https://www.rba.gov.au/copyright/ | host already read | not stated | nothing | daily since 1983 in files | 0.5 | Terms seen through a search summary of the page, not the page itself: read it before the first new call. The host is already read for the policy rate. |
| Sveriges Riksbank rates API | Free; 'Source: Sveriges Riksbank' on unchanged figures, and not named as source when we processed them | https://www.riksbank.se/en-gb/statistics/interest-rates-and-exchange-rates/retrieving-interest-rates-and-exchange-rates-via-api/faq--the-api-for-interest-rates-and-exchange-rates/ | host already read | a cap per address without a key, number not stated; 200 a minute and 30,000 a week with one | nothing at our pace | since the 1990s | 0.3 | Seen through a search summary; the commercial-use answer in its FAQ was not read. |
| European Central Bank reference rates, full history file | Free use with the ECB named and changes stated | https://www.ecb.europa.eu/services/using-our-site/disclaimer/html/index.en.html | not checked | not stated | nothing | since 1999-01-04 | 0.5 | Set around 14:15 in Frankfurt, so it is not a market close: compare like with like. |
| Elexon Insights (Great Britain's power system) | Worldwide, royalty-free licence that allows copying, publishing and commercial use with 'Contains BMRS data © Elexon Limited copyright and database right [year]' | https://www.elexon.co.uk/bsc/data/balancing-mechanism-reporting-agent/copyright-licence-bmrs-data/ | not checked | not read | nothing found | since about 2016 in the new service | 3 | No tab or open test asks for British power today: only with a named use. |
| US Drought Monitor statistics by crop area | Data and maps may be used by anyone with the credit line | https://droughtmonitor.unl.edu/About/Permission.aspx | host already read | not stated | nothing | since 2000, dated and never revised | 0.1 | The site already reads the national figure; the history by crop is what is new. |
| Coin exchange candles we may keep (Coinbase, Kraken) | Not settled: both exchanges' market-data terms limit redistribution and were not confirmed | - | api hosts already read | known from today's readers | the owner's reading of both terms | since each coin's listing | 10 | - |
| UK FCA daily net short positions | No reuse terms on the page itself | https://www.fca.org.uk/markets/short-selling/ | not checked | one file a day | the site's general terms must be read | a historic file is offered | 3 | - |
| GLEIF legal entity records | CC0 through the access service; no suggestion of endorsement; other ways into the registry are barred | https://www.gleif.org/en/meta/lei-data-terms-of-use | not checked | on a page not read | nothing | current state with dates | 5 | - |
| Environment and Climate Change Canada open data | End-use licence 2.1: use with the credit line; the usage policy keeps curl-style reading for occasional use and asks regular readers to take its message queue | https://eccc-msc.github.io/open-data/licence/readme_en | not checked | regular reading only by message queue | a queue reader we do not have | short on the server | 2 | The usage policy as summarized does not fit a job that polls. Not worth it until a Canadian bet is on the board. |
| Bank of Japan time-series API | The bank's notice asks for a credit line and, by a third party's account, a note to the bank when a service using it opens | https://www.boj.or.jp/en/statistics/outline/notice_2026/not260218a.htm | not checked | not read | the owner would send that note | decades | 0.5 | - |
| Norges Bank, Danmarks Nationalbank, Czech National Bank fixings | None of the pages read states a licence; the Czech bank asks readers not to fetch too often | https://www.norges-bank.no/en/topics/Statistics/open-data/ | norges-bank host already read | not stated | clear terms | decades | 0.3 | - |
| National Bank of Poland API | The page says all rights reserved and gives no permission | https://api.nbp.pl/en.html | not checked | 93 days a request (from its manual) | written permission | since 2002 | 0.1 | - |
| MET Norway location forecast | CC BY 4.0, identifying User-Agent with a contact, under 20 requests a second; its terms ask that a person with authority accept them where code is written by AI | https://api.met.no/doc/TermsOfService | not checked | 20 a second in all | the owner's acceptance | none on the service | 4 | - |

## What we lost

- **Option chains with volume and open interest per contract.** No permitted free source found. Alpaca's free feed is indicative and its open interest is the day before's; Tradier, Massive and MarketData.app each need an account; Deribit covers coins only. The Cboe and OCC readers go on at today's pace by the owner's decision of 2026-12-29.
- **Coin open interest (Binance, Bybit).** Partly replaced. Deribit, Bitfinex, OKX, Hyperliquid and Kraken Futures are read already; the CFTC feed built here adds the US-regulated contracts, weekly, public domain. No free source gives Binance's own figure.
- **Bank of Canada figures.** Policy rate: replaced. The BIS copy (feed:bis-canada) was read on 2026-12-29. Another BIS reader (market-wide:bis-cbpol, all central banks) was 7 days late on 2026-12-30 and needs a look. Statistics Canada carries the same rate under an open licence but refused this Mac, so it is on the stay-off list. The bank's daily exchange rates have no permitted free copy; the ECB's and the Federal Reserve's CAD rates are different fixings.
- **Weekly petroleum.** None. Only the EIA publishes the figures, FRED does not carry them, and the EIA is paused by the owner. It comes back when the EIA pause is lifted, not from another source.
- **Sports scoreboards.** Partly. NFL uses nflverse and hockey the league's own web API. BALLDONTLIE is built and waits for a key. MLB's free API is for individual non-commercial use, TheSportsDB's free key is for testing. openfootball is public domain but late, OpenLigaDB is under a share-alike database licence. No keyless permitted live scoreboard for basketball or baseball was found.

## For the owner

| Source | Page | Gives | Needs |
| --- | --- | --- | --- |
| BALLDONTLIE key | https://www.balldontlie.io | Scoreboards for basketball, football, baseball and hockey; the reader is built | free account and key |
| MET Norway | https://api.met.no/doc/TermsOfService | A forecast for Central Park, Midway and Austin | your acceptance of its terms and a contact address to name |
| Bank of Japan API | https://www.boj.or.jp/en/statistics/outline/notice_2026/not260218a.htm | Yen rates and prices | read its notice; it may ask for a message to the bank |
| National Bank of Poland | https://api.nbp.pl/en.html | PLN fixings and gold | written permission |
| Census Bureau key | https://api.census.gov/data/key_signup.html | Retail sales, housing starts, durable goods as released | free key by email |
| Gas Infrastructure Europe | https://agsi.gie.eu | Daily European gas storage | free account; terms not read, its key page did not answer |
| Coinbase and Kraken market data terms | each exchange's market-data terms | Years of coin bars to keep and test on | your reading of whether we may keep and show them |
| CoinLore | https://www.coinlore.com/terms-of-use | Coin prices and exchange volumes | written consent: its terms bar automated reading while its API page invites it |
| Coin Metrics | https://docs.coinmetrics.io | Nothing new: a reader runs already | a decision, since its terms can no longer be read without signing in |

## Looked at and dropped

- CoinGecko, CoinMarketCap and CoinPaprika free tiers: public redistribution barred.
- CryptoDataDownload: non-commercial, share-alike.
- Statistics Canada: refused this Mac.
- filings.xbrl.org: did not answer; round 27 may read its terms once.
