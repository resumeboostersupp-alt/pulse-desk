# bp15: T-Rank is no longer read; every other source listed; a college basketball reader, off

## 1. The stop (patch bp15-s)

`barttorvik.com/robots.txt` disallows `/*.json` for every program, and no terms of the site's own say otherwise
(bp14, section 1). The live site asked for exactly such a file. It now cannot:

| Place | Before | Now |
|---|---|---|
| `src/lib/ingest/refused-hosts.ts` | not listed | listed and gated: the server's one request path answers 403 itself, for the host and its subdomains |
| `src/lib/outside/college-hoops.ts` | read the season file once an hour per server | the request code is deleted; only the game and school-name matching stays |
| `src/lib/outside/readers.ts`, `src/lib/outside-prefilter.ts` | listed the reader | removed, so the page no longer counts it among the sources it asks |
| `src/lib/connections.ts` | probed the file | listed as "no longer asked", with the reason; never probed |
| `src/lib/jobs/lanes.ts` | listed the host as reachable | removed |
| `src/lib/sources.ts` | listed T-Rank as a source in use | removed |

A full search of the source finds the host named in three files only: the refused list, the connection list and
`src/lib/outside/stopped.ts`. A test keeps it that way.

**Stored figures.** A question's outside readings are kept for an hour, and an older set is shown when the sources do not
answer. `stopped.ts` drops any T-Rank reading from a stored set before it is shown.

**What the page says.** On a question about who wins one men's college game: "T-Rank, a college basketball rating, is no
longer read here: its publisher asks programs not to read the file its win chances came from."

No forecast, record or call used T-Rank: it was context only, so nothing else changes.

## 2. Every other outside host, and whether anyone checked its rules (patch bp15-b)

Made by `research/bp15/hosts.mjs` from the source, with no request to any outside host. The use column is this site's own
request tally for the 24 hours to 2026-12-28 11:00Z.

| | Hosts | Asked in that day |
|---|---|---|
| The code can ask | 244 | |
| Gated off (T-Rank included) | 13 | |
| **Open** | **231** | **192** |
| with a check on record for that host | 121 | 93 |
| with a check on record for another address of the same publisher only | 39 | 32 |
| **where the repo's own note says no, and code still asks** | **14** | **14** |
| **with no check on record** | **57** | **53** |

**Read first: the 14 where our own notes say no.** This is a stronger finding than a missing note. Three have a robots.txt
that disallows every path, as T-Rank's did for its file:

- `query1.finance.yahoo.com`, about 104,000 requests a day and the site's main price source. Its robots.txt was read on
  2026-12-14 (`research/options2-sources.md`). Stopping it would stop most stock prices, so it is an owner decision.
- `search.cnbc.com` (89 a day). Three readers use it: the News board, the media box and the earnings feed.
- `apps.bea.gov` (219 a day): release dates and the keyed API.

The other eleven are limits in terms, or refusals to a builder, and need a reading rather than a stop: marked in the table.
No reader was stopped: that is the owner's decision.

### Where the code's own note contradicted the record

Each note now says what the repo already recorded. Only words changed: every reader still runs as before. Lines are as in
this patch.

| Note in the code | It said | The record | Now |
|---|---|---|---|
| `src/lib/news-pipeline.ts:109`, CNBC earnings | robots.txt allows the feed path | `research/betsmedia-sources.md:46`: robots.txt disallows every path but for Googlebot | corrected |
| `src/lib/news-pipeline.ts:107`, Nasdaq.com by ticker | robots.txt allows it, nothing on terms | `research/free-data-sources-2026-12.md:276`: nasdaq.com terms bar automated capture | terms added |
| `src/lib/news-pipeline.ts:90`, Federal Register | robots.txt allows it, a public API | `research/free-data-sources-2026-12.md:272`: showed a bot check; use GovInfo instead | record added |
| `src/lib/govinfo.server.ts:13` | federalregister.gov is never asked | the news pipeline line above asks it | corrected |
| `src/lib/model-features.ts:53`, Yahoo prices | "Unchanged; already the price source" | `research/options2-sources.md:15`: robots.txt disallows every path | corrected |
| `src/lib/sources.ts:144` and `:156`, `src/components/free-sweep-2.tsx:331`, `src/lib/sentiment-gauges.server.ts:234`, DefiLlama | free and open, no terms page read | `research/free-data-sources-2026-12.md:237`: terms forbid republishing without permission | corrected |
| `src/lib/sources.ts:150`, `src/components/free-sweep-2.tsx:148`, `src/lib/sentiment-gauges.ts:58`, `src/lib/sentiment-gauges.server.ts:233`, Michigan survey | no terms page found, or free with attribution | `research/free-data-sources-2026-12.md:251`: other reuse needs written consent | corrected |
| `src/lib/nfl-role-news.server.ts:5`, `src/lib/sources.ts:78`, CBS Sports | robots.txt allows it | `research/betsmedia3-coverage.md:115`: forbids automated readers | terms added |
| `src/lib/bet-media/sources.ts:111`, CBS Sports | "Not asked" | the NFL role-news reader asks it | corrected |
| `src/lib/bet-media/sources.ts:110`, Billboard | "Not asked" | `src/lib/outside/charts.ts:150` asks it | corrected |

**Found, not changed: the record is not clear enough.**

- `src/lib/macro-markets.ts:549` says the Bank of Canada's site refused a read with a 403 on 2026-12-06, and
  `research/media5-sources.md` marks the host as stopped. `src/lib/outside/central-banks.ts:199` still reads its data service
  on the same host, 82 requests in the day. The two concern different paths.
- `src/lib/outside/box-office.ts:1` calls Box Office Mojo's pages "public HTML tables" and says nothing of its terms, which
  `research/free-data-sources-2026-12.md:275` records as forbidding robots. A silence, not a contradiction.

**Then the 57 with none.** Most used: Polymarket (three addresses, about 12,900 requests a day together), Manifold,
Coinbase, OKX, Smarkets, KuCoin, Bitfinex, Gate.io.

**How to read it**

- "Yes" means a note or source comment names the host beside a word such as robots, terms, licence or public domain. It was
  found by a word search and corrected by hand where a match was plainly about something else. It means somebody looked; it
  does **not** mean the answer was yes, or that the note covers the path now read. A few such matches may still be weak.
- "None" means no such note was found. It does not mean the publisher objects.
- Many "yes" rows carry a condition: Open-Meteo, TMDB, CoinPaprika, Steam, Cboe and Alpha Vantage allow personal or
  non-commercial use only. All turn on one open owner question: is the site non-commercial?
- **Company sites are a class, not rows.** The small-company newsroom job reads sites named in filings: 493 further hosts,
  1,330 requests in the day. In an earlier copy of the tally that names the caller, all 530 such hosts were asked by that
  job alone. It reads each site's robots.txt before anything else and obeys it. Its list also holds
  addresses that are not company sites (an e-signature service, a video-call service, a proxy-voting service), picked up
  from the text of releases. Worth a filter; not changed here.
- The site's own page and links that only point a reader somewhere are left out.

| Host | Requests, 24 h | Terms or robots check on record | Where |
|---|---|---|---|
| query1.finance.yahoo.com | 104233 | **says no**: robots.txt disallows every path | `research/options2-sources.md` |
| www.sec.gov | 24311 | yes, for another address of the publisher | `research/datafound-plan.md` |
| api.elections.kalshi.com | 7408 | yes, for another address of the publisher | `research/src3/candidates.md` |
| gamma-api.polymarket.com | 5086 | **none** |  |
| clob.polymarket.com | 4324 | **none** |  |
| data-api.polymarket.com | 3519 | **none** |  |
| api.manifold.markets | 3435 | **none** |  |
| api.exchange.coinbase.com | 2975 | **none** |  |
| api.weather.gov | 1779 | yes | `research/src2/candidates.md` |
| www.deribit.com | 1242 | yes | `src/lib/outside/crypto-sweep2.ts` |
| www.okx.com | 1104 | **none** |  |
| data.sec.gov | 999 | yes | `src/lib/model-features.ts` |
| feeds.finance.yahoo.com | 709 | yes, for another address of the publisher | `research/betsmedia-sources.md` |
| feeds.bbci.co.uk | 562 | **says no**: terms: business use needs permission, no computer analysis | `src/lib/bet-media/sources.ts` |
| api.kraken.com | 522 | yes, for another address of the publisher | `research/media1/audit.md` |
| api.smarkets.com | 506 | **none** |  |
| api.tidesandcurrents.noaa.gov | 487 | yes | `src/lib/outside/tides.ts` |
| data.alpaca.markets | 423 | yes | `src/lib/bet-media/sources.ts` |
| api.kucoin.com | 412 | **none** |  |
| api-pub.bitfinex.com | 410 | **none** |  |
| api.gateio.ws | 400 | **none** |  |
| www.bitstamp.net | 386 | yes | `src/lib/venue-coins.ts` |
| api.open-meteo.com | 334 | yes | `src/lib/sources4/catalog.ts` |
| finance.yahoo.com | 300 | yes | `src/lib/sentiment-gauges.ts` |
| www.bing.com | 294 | yes | `src/lib/bet-media/sources.ts` |
| api.bls.gov | 278 | yes | `src/lib/sources.ts` |
| api.stlouisfed.org | 274 | yes | `src/lib/model-features.ts` |
| www.predictit.org | 230 | **none** |  |
| api.gold-api.com | 226 | yes | `src/lib/sources4/catalog.ts` |
| www.bovada.lv | 224 | yes, for another address of the publisher | `src/lib/outside/bookmaker-lines.ts` |
| apps.bea.gov | 219 | **says no**: robots.txt disallows every path | `research/betsmedia-sources.md` |
| www.clevelandfed.org | 187 | **none** |  |
| markets.newyorkfed.org | 186 | yes | `research/free-data-sources-2026-12.md` |
| data-api.ecb.europa.eu | 158 | yes, for another address of the publisher | `src/lib/news-pipeline.ts` |
| api.marketstack.com | 153 | yes, for another address of the publisher | `research/marketstack-terms.md` |
| api.hyperliquid.xyz | 150 | **none** |  |
| mempool.space | 135 | yes | `src/components/bitcoin-network.tsx` |
| home.treasury.gov | 133 | yes | `src/lib/outside/commodity-supply.ts` |
| data-api.binance.vision | 129 | **none** |  |
| noaa-nbm-grib2-pds.s3.amazonaws.com | 122 | yes | `research/bp5/audit.md` |
| www.bankofengland.co.uk | 114 | yes | `src/lib/bet-media/sources.ts` |
| publicreporting.cftc.gov | 98 | yes, for another address of the publisher | `research/sources2-candidates.md` |
| polling.votehub.com | 92 | **none** |  |
| search.cnbc.com | 89 | **says no**: robots.txt disallows every path but for Googlebot | `research/betsmedia-sources.md` |
| api.llama.fi | 88 | **says no**: terms forbid republishing without permission | `research/free-data-sources-2026-12.md` |
| www.bankofcanada.ca | 82 | **says no**: terms page answered 403 to a builder; host marked refused there | `research/media5-sources.md` |
| www.newyorkfed.org | 80 | yes | `src/lib/sentiment-gauges.ts` |
| pyth.dourolabs.app | 80 | **none** |  |
| previous-runs-api.open-meteo.com | 79 | yes, for another address of the publisher | `research/sources4-verdicts.md` |
| www.atlantafed.org | 79 | yes | `src/lib/outside/atlanta-mpt.ts` |
| api.open.fec.gov | 76 | **none** |  |
| futures.kraken.com | 73 | yes | `src/lib/outside/crypto-sweep.ts` |
| bitbo.io | 71 | yes | `research/sentiment5/audit.md` |
| stats.bis.org | 71 | yes | `src/lib/outside/market-wide.ts` |
| services.swpc.noaa.gov | 65 | yes, for another address of the publisher | `research/bp5/audit.md` |
| www.tsa.gov | 63 | **none** |  |
| www.spc.noaa.gov | 60 | yes, for another address of the publisher | `research/bp5/audit.md` |
| hn.algolia.com | 58 | yes | `src/lib/bet-media/sources.ts` |
| www.federalreserve.gov | 57 | yes | `research/betsmedia-sources.md` |
| aviationweather.gov | 54 | **none** |  |
| earthquake.usgs.gov | 52 | yes, for another address of the publisher | `src/lib/sources.ts` |
| api.coinpaprika.com | 52 | yes | `src/lib/outside/crypto-sweep.ts` |
| api-web.nhle.com | 51 | yes | `src/components/sports-slate.tsx` |
| www.dailyfantasyfuel.com | 51 | yes | `src/lib/dfs.server.ts` |
| www.prnewswire.com | 48 | yes | `src/lib/news-pipeline.ts` |
| gnews.io | 45 | yes | `research/betsmedia2-paid-news-apis.md` |
| efts.sec.gov | 44 | yes | `research/sentiment6/audit.md` |
| api.fiscaldata.treasury.gov | 43 | yes | `src/lib/outside/macro-sweep.ts` |
| www.nasdaq.com | 43 | **says no**: terms bar automated capture (robots.txt allows the feed) | `research/free-data-sources-2026-12.md` |
| mastodon.social | 42 | yes | `src/lib/sentiment-gauges.ts` |
| www.fda.gov | 42 | yes | `src/lib/news-pipeline.ts` |
| www.benzinga.com | 42 | yes | `src/lib/news-pipeline.ts` |
| www.cbssports.com | 42 | **says no**: publisher's terms forbid automated gathering (its robots.txt allows the file read) | `src/lib/bet-media/sources.ts` |
| www.newswire.ca | 42 | yes | `src/lib/news-pipeline.ts` |
| www.nasdaqtrader.com | 37 | **says no**: showing its content needs written consent | `research/free-data-sources-2026-12.md` |
| data.rcc-acis.org | 37 | yes | `research/e2e12/audit.md` |
| www.freddiemac.com | 36 | **none** |  |
| www.coindesk.com | 36 | yes | `src/lib/news-pipeline.ts` |
| www.treasurydirect.gov | 36 | **none** |  |
| api.alternative.me | 35 | yes | `research/sentiment5/audit.md` |
| api.usaspending.gov | 33 | yes | `src/lib/sources.ts` |
| decrypt.co | 33 | yes | `src/lib/news-pipeline.ts` |
| cdn.cboe.com | 31 | yes, for another address of the publisher | `research/free-data-sources-2026-12.md` |
| huggingface.co | 31 | yes | `research/free-data-sources-2026-12.md` |
| marketdata.theocc.com | 31 | yes, for another address of the publisher | `research/free-data-sources-2026-12.md` |
| api.finra.org | 27 | yes | `research/free-data-sources-2026-12.md` |
| www.justice.gov | 27 | yes | `src/lib/news-pipeline.ts` |
| api.sleeper.app | 25 | yes | `research/src1/candidates.md` |
| docs.house.gov | 25 | yes | `src/components/free-sweep-2.tsx` |
| www.nhc.noaa.gov | 23 | yes, for another address of the publisher | `research/bp5/audit.md` |
| github.com | 20 | **none** |  |
| api.tomorrow.io | 18 | yes, for another address of the publisher | `research/sources4-verdicts.md` |
| football-data.co.uk | 18 | **none** |  |
| www.cpc.ncep.noaa.gov | 18 | yes | `src/lib/outside/cpc-outlooks.ts` |
| xtracker.polymarket.com | 18 | **none** |  |
| www.census.gov | 16 | yes | `src/lib/bet-media/sources.ts` |
| raw.githubusercontent.com | 15 | yes | `research/sources2-candidates.md` |
| www.rba.gov.au | 15 | yes | `research/media5-sources.md` |
| api.fda.gov | 15 | yes | `research/free-data-sources-2026-12.md` |
| clubelo.com | 15 | **none** |  |
| data.cdc.gov | 13 | yes | `src/lib/outside/nhsn-resp.ts` |
| api.data.chicagofed.org | 13 | yes | `src/lib/src1/catalog.ts` |
| ensemble-api.open-meteo.com | 13 | yes, for another address of the publisher | `research/sources4-verdicts.md` |
| www.ncei.noaa.gov | 12 | yes | `research/e2e12/audit.md` |
| www.ecb.europa.eu | 12 | yes | `src/lib/news-pipeline.ts` |
| www.nasa.gov | 12 | yes | `src/lib/news-pipeline.ts` |
| www.tftc.io | 12 | yes | `research/sentiment5/audit.md` |
| www.war.gov | 12 | yes | `src/lib/news-pipeline.ts` |
| cdn.finra.org | 11 | yes, for another address of the publisher | `research/free-data-sources-2026-12.md` |
| www.dratings.com | 11 | yes, for another address of the publisher | `src/lib/outside/basketball-model.ts` |
| api.the-odds-api.com | 10 | yes, for another address of the publisher | `src/lib/outside/the-odds-api.ts` |
| api.collegefootballdata.com | 10 | yes | `src/lib/sources4/catalog.ts` |
| stablecoins.llama.fi | 10 | **says no**: terms forbid republishing without permission | `research/free-data-sources-2026-12.md` |
| api.govinfo.gov | 10 | **none** |  |
| www.fema.gov | 10 | **none** |  |
| www.snb.ch | 10 | yes | `research/media6-sources.md` |
| api.riksbank.se | 9 | yes, for another address of the publisher | `research/media6-sources.md` |
| data.norges-bank.no | 9 | yes, for another address of the publisher | `research/media6-sources.md` |
| data.snb.ch | 9 | yes, for another address of the publisher | `research/media6-sources.md` |
| quickstats.nass.usda.gov | 9 | yes, for another address of the publisher | `research/shortages-design.md` |
| ftp.cpc.ncep.noaa.gov | 9 | yes | `src/lib/sources.ts` |
| api.themoviedb.org | 8 | yes | `src/lib/sources4/catalog.ts` |
| sports.yahoo.com | 8 | yes | `research/betsmedia-sources.md` |
| www.speaker.gov | 8 | yes | `src/lib/bet-media/sources.ts` |
| clinicaltrials.gov | 8 | **none** |  |
| datasets-server.huggingface.co | 8 | yes, for another address of the publisher | `research/free-data-sources-2026-12.md` |
| fdo.rocketlaunch.live | 8 | yes | `research/src1/candidates.md` |
| openrouter.ai | 8 | **none** |  |
| www.consumerfinance.gov | 8 | yes | `research/media6-sources.md` |
| www.gov.uk | 8 | yes | `research/media7-sources.md` |
| api.coingecko.com | 7 | **none** |  |
| api.worldbank.org | 7 | yes | `src/lib/model-features.ts` |
| mpr.datamart.ams.usda.gov | 7 | yes, for another address of the publisher | `research/shortages-design.md` |
| www.whitehouse.gov | 7 | yes | `research/betsmedia-sources.md` |
| api.jolpi.ca | 7 | **none** |  |
| api.steampowered.com | 7 | yes | `research/free-data-sources-2026-12.md` |
| ec.europa.eu | 7 | **none** |  |
| rss.marketingtools.apple.com | 7 | **none** |  |
| services9.arcgis.com | 7 | **none** |  |
| store.steampowered.com | 7 | **none** |  |
| www.netflix.com | 7 | **none** |  |
| clerk.house.gov | 6 | yes | `research/sources2-candidates.md` |
| api.congress.gov | 6 | **none** |  |
| api.openfigi.com | 6 | yes | `research/free-data-sources-2026-12.md` |
| ll.thespacedevs.com | 6 | **none** |  |
| www.bis.org | 6 | yes | `research/media5-sources.md` |
| www.boj.or.jp | 6 | yes | `research/media6-sources.md` |
| www150.statcan.gc.ca | 6 | **none** |  |
| paper-api.alpaca.markets | 6 | yes, for another address of the publisher | `research/buys8/audit.md` |
| esmis.nal.usda.gov | 5 | yes, for another address of the publisher | `research/shortages-design.md` |
| www.cftc.gov | 5 | yes | `research/sources2-candidates.md` |
| www.sca.isr.umich.edu | 5 | **says no**: reuse needs written consent; four-week embargo on the public site | `research/free-data-sources-2026-12.md` |
| api.fdic.gov | 5 | yes, for another address of the publisher | `research/media6-sources.md` |
| docs.grok.com | 5 | **none** |  |
| mba.tuck.dartmouth.edu | 5 | **none** |  |
| www.nohrsc.noaa.gov | 5 | yes | `src/lib/outside/weather-sweep2.ts` |
| globalvoices.org | 4 | yes | `src/lib/bet-media/sources.ts` |
| oui.doleta.gov | 4 | **none** |  |
| pyth-lazer-0.dourolabs.app | 4 | **none** |  |
| theconversation.com | 4 | yes | `src/lib/bet-media/sources.ts` |
| tools.cdc.gov | 4 | yes | `src/lib/bet-media/sources.ts` |
| www.propublica.org | 4 | yes | `src/lib/bet-media/sources.ts` |
| ir.eia.gov | 4 | yes | `research/eia-wpsr/audit.md` |
| platform.claude.com | 4 | **none** |  |
| tennisabstract.com | 4 | **none** |  |
| ultrasound.money | 4 | **none** |  |
| usda.library.cornell.edu | 4 | yes, for another address of the publisher | `src/lib/sources.ts` |
| www.ema.europa.eu | 4 | yes | `src/lib/news-pipeline.ts` |
| www.federalregister.gov | 4 | **says no**: showed a bot check to a builder; marked not to be used | `research/free-data-sources-2026-12.md` |
| www.ons.gov.uk | 4 | **none** |  |
| www.theblock.co | 4 | yes | `src/lib/news-pipeline.ts` |
| www.cboe.com | 4 | yes, for another address of the publisher | `research/free-data-sources-2026-12.md` |
| data.financialresearch.gov | 3 | yes | `src/lib/outside/market-wide.ts` |
| www.financialresearch.gov | 3 | yes | `src/lib/sources.ts` |
| www.pewresearch.org | 3 | yes | `research/media1/audit.md` |
| sdmx.oecd.org | 3 | **none** |  |
| usdmdataservices.unl.edu | 3 | yes | `src/lib/outside/weather-sweep.ts` |
| www.boxofficemojo.com | 3 | **says no**: terms forbid robots and screen scraping | `research/free-data-sources-2026-12.md` |
| www.senate.gov | 3 | yes | `src/lib/outside/senate-votes.ts` |
| community-api.coinmetrics.io | 2 | yes | `research/sources2.md` |
| www.dallasfed.org | 2 | yes, for another address of the publisher | `research/free-data-sources-2026-12.md` |
| www.jodidata.org | 2 | **none** |  |
| crates.io | 1 | **none** |  |
| data.giss.nasa.gov | 1 | yes | `src/lib/sources.ts` |
| sites.ecmwf.int | 1 | yes | `src/lib/sources4/catalog.ts` |
| www.alphavantage.co | 1 | yes | `src/lib/model-features.ts` |
| www.voanews.com | 1 | yes | `src/lib/bet-media/sources.ts` |
| disclosures-clerk.house.gov | 1 | yes | `src/lib/congress-trades.ts` |
| kworb.net | 1 | **none** |  |
| moneypuck.com | 1 | **none** |  |
| www.billboard.com | 1 | **says no**: terms: no tools that aggregate or analyse | `src/lib/bet-media/sources.ts` |
| www.rottentomatoes.com | 1 | **none** |  |
| news.google.com | 0 | yes | `src/lib/bet-media/sources.ts` |
| api.balldontlie.io | 0 | yes, for another address of the publisher | `research/sources4-verdicts.md` |
| api.nytimes.com | 0 | yes | `src/lib/bet-media/sources.ts` |
| api.synopticdata.com | 0 | yes | `src/lib/sources.ts` |
| content.guardianapis.com | 0 | yes | `src/lib/bet-media/sources.ts` |
| thedocs.worldbank.org | 0 | yes | `src/lib/outside/world-prices.ts` |
| www.fao.org | 0 | yes | `src/lib/outside/world-prices.ts` |
| www.worldbank.org | 0 | yes | `research/sources4-verdicts.md` |
| api.api-ninjas.com | 0 | yes | `src/lib/sources4/catalog.ts` |
| api.etherscan.io | 0 | yes | `src/lib/connections.ts` |
| api.github.com | 0 | **none** |  |
| api.gridirondata.com | 0 | yes | `src/lib/sources4/catalog.ts` |
| api.massive.com | 0 | yes, for another address of the publisher | `research/sources4-verdicts.md` |
| api.mysportsfeeds.com | 0 | yes, for another address of the publisher | `research/sources4-verdicts.md` |
| api.npmjs.org | 0 | **none** |  |
| api.openaq.org | 0 | yes, for another address of the publisher | `research/sources5/audit.md` |
| api.openweathermap.org | 0 | yes | `src/lib/sources4/catalog.ts` |
| api.tiingo.com | 0 | yes | `src/lib/connections.ts` |
| api.weatherapi.com | 0 | yes | `src/lib/sources4/catalog.ts` |
| data.api.xweather.com | 0 | yes, for another address of the publisher | `research/sources4-verdicts.md` |
| eodhd.com | 0 | yes | `research/sources4-verdicts.md` |
| epoch.ai | 0 | yes | `research/free-data-sources-2026-12.md` |
| firms.modaps.eosdis.nasa.gov | 0 | yes, for another address of the publisher | `src/lib/news-pipeline.ts` |
| ourworldindata.org | 0 | yes | `src/lib/model-features.ts` |
| weather.visualcrossing.com | 0 | yes | `src/lib/sources4/catalog.ts` |
| www.courtlistener.com | 0 | yes | `src/lib/sources5/catalog.ts` |
| www.globenewswire.com | 0 | yes | `src/lib/news-pipeline.ts` |
| www.nyse.com | 0 | yes | `src/lib/squeeze-evidence.server.ts` |
| www.thesportsdb.com | 0 | yes | `src/lib/sources4/catalog.ts` |
| api.collegebasketballdata.com | 0 | yes | `research/bp14/audit.md` |
| api.crypto.com | 0 | **none** |  |
| api.resend.com | 0 | **none** |  |
| apimedia.tiingo.com | 0 | yes, for another address of the publisher | `research/api-options-2026-12-02.md` |
| efdsearch.senate.gov | 0 | yes | `src/lib/senate-trades.ts` |
| emersoncollegepolling.com | 0 | yes | `research/media1/audit.md` |
| finnhub.io | 0 | yes | `research/media1/audit.md` |
| news.ballotpedia.org | 0 | yes | `research/media1/audit.md` |
| www.ftc.gov | 0 | yes | `src/lib/connections.ts` |
| www.imf.org | 0 | yes | `src/lib/global-macro.server.ts` |

## 3. College basketball from CollegeBasketballData.com: built, switched off (patch bp15-b)

**No call has been made to that host and no key was used.** `CBB_ON` in `src/lib/bp15/cbb.ts` is false, and nothing on the
site calls the reader. No register entry was made (see below).

| Part | What it does |
|---|---|
| Reader, `src/lib/bp15/cbb.server.ts` | Asks for games ahead with each side's Elo before the game. Off with the switch. A refusal pauses it for a day |
| Owner's dry route | bp14's three checks, one call each, at most once a UTC day. Answers with counts and field names, never a rating |
| Budget guard | The free pool is 1,000 calls a month, shared with football. Football can use at most 780; basketball is capped at 124, so both fit. Basketball also stops once 450 calls are used by anyone, and whenever a count cannot be read |
| Names, `src/lib/bp15/names.ts` | A labelled test: at least 300 names, none matched to the wrong school, 98% found |
| Chance (draft) | Elo gap on the usual 400-point scale, 65 points for home, none on a neutral floor. Betting lines are never asked for |

**Names so far:** 1,143 labels over 365 schools: 1,142 right, 0 wrong, 1 not found ("Queens University Royals"). The list of
schools was written by hand for this round, and the matcher was corrected against that same list, so this is not an
unseen test. The source's own list is the real one; the dry route reports the names it cannot match.

The test found a real fault in the matcher: with a list that writes "State" in full, "Kansas St." was read as Kansas. Fixed,
along with "Texas Wesleyan" being read as Texas.

### The register entry: a draft, not registered

It cannot be complete yet. Open until the checks answer: whether the key is accepted, the real field names, whether the Elo
before a game is filled in ahead of time and stays fixed, how the source spells its schools, and whether 65 points for home
suits its scale. A gate with an unknown input is not a frozen gate.

- **Claim:** forward, the Elo chance scores better than the exchange's price on men's college game winners.
- **Unit:** one Kalshi game, first stored chance at least 30 minutes before the source's tip-off time, with a quote read
  within 30 minutes of it, both sides present and 10 cents apart or less.
- **Chance:** `eloChance` in `cbb.ts`, frozen on entry. No price and no betting line enters it.
- **Primary:** mean difference in Brier score, price less ours, clustered by game day; at least 300 games and 20 days.
- **Second:** our flags at the asking price after fees, by the frozen flag rule. Reported beside: a plain chance from home
  court alone.
- **Expected, written first:** DID NOT PASS. Elo knows results only, and the price knows injuries and line-ups.
- **Until the look:** counts only. Shown nowhere, never a BUY.
- **Look date and sequential plan:** to be set on the day it is entered, from the games then left before April.

## After-deploy checks (bp15-s)

1. The connection list (`src/lib/connections.ts`, id `barttorvik`) shows "not probed" and a note starting "Not asked:
   barttorvik.com is on the refused list".
2. Open a men's college game question on the bets page once games resume: no T-Rank reading, and the sentence above is there.
3. In the request tally, `barttorvik.com` gets no request after the deploy hour. A stopped attempt would be listed there as
   stopped here; none is expected, because no code asks.

## After-deploy checks (bp15-b)

1. In the database window, `/api/jobs?mode=bp15-cbb-dry` (the usual job secret): `asked` is 0, `switchedOn` is false and
   `budget.ok` is true. This asks the source nothing.
2. **The owner's step, not a builder's:** the same address with `&go=1`, on two different UTC days. Day one: `key.answered`,
   `ratings.answered` and `games.answered` are true, `games.withBothRatings` is close to `games.ahead`, and
   `names.unmatched` is short. Day two: `games.sinceLast.changed` says whether the Elo before a game stays fixed; expect some
   change for a team that played in between. Each run costs 3 calls of the shared pool.
3. The connection list shows `cbbd` as "Not asked: this reader is built but switched off (bp15)."
4. The sources page: the DefiLlama and Michigan lines give the terms on record, and the news source list gives CNBC's robots
   rule. Every one of those readers still runs.
5. Request tally: `api.collegebasketballdata.com` gets 0 requests until step 2.

## Not verified

- The look of the sentence on the live page.
- That nothing outside the robots file permits the read, for example an agreement we hold no note of.
- Everything about CollegeBasketballData's answers: field names, tier, the key, the spelling of its schools.
- The recorded checks in section 2 were not re-read at their source, and no host was contacted.

## Next rounds

1. The next source round: the 14 rows marked "says no", then the 57 with none, most used first.
2. After the owner's two dry runs: correct the field names, score the names on the source's own list, settle the home
   points, then register and switch on as a shadow. The season ends in early April, so each week costs about 220 games.
3. A filter for addresses in the newsroom job that are not company sites.

## Owner questions

1. Yahoo's price address: keep, replace or ask permission? CNBC and BEA: stop, or re-read their robots files first?
2. Is the site non-commercial? Several sources turn on it.
3. Run the two dry reads for college basketball?

## Changelog lines

- data: College basketball questions no longer show T-Rank's win chance, because its publisher asks programs not to read that file. The page says so where the figure used to be.
- fix: The notes on where our data comes from now state the known limits for CNBC, DefiLlama, the Michigan survey and others. Some had said a source was free to use when our own checks said otherwise.
