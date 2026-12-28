# src21, part B: the hosts bp15 found with no recorded check (read 2026-12-28, 15:23Z to 16:00Z)

One plain read of each host's robots.txt and one of its publisher's terms page. A 403 or a bot check ended the reading for that publisher. **Nothing was stopped here.** "Requests" are the site's own in the day to 2026-12-28 11:00Z (`research/bp15/audit.md`).

What a robots file says about crawlers is not always what a publisher says about its documented API. Where the two differ, both are given and the owner decides.

## Says no, or limits us

| Host | Requests | robots.txt | Terms | Reading |
|---|---|---|---|---|
| gamma-api, clob, data-api.polymarket.com (xtracker is the same publisher) | 12,929 (+18) | none (404, 404, 410) | bar "data mining tools, robots, crawlers" to extract data from the site or any interface. A separate clause covers data "through an API": barred for professional trading firms and for market data distributors | **unclear, and the largest**: the API is public and documented, but the terms name both extraction tools and distributors |
| api.kucoin.com | 412 | none (404) | bar building collections or databases from its content without written permission | **no**, as written |
| data-api.binance.vision | 129 | not asked | not asked: Binance's own site is on our refused list | **treat as no**: the same publisher under another name |
| www.freddiemac.com (mortgage rates) | 36 | open but for admin paths | bar "any automated means (including bots, scrapers, spiders, crawlers, scripts...)" and showing content without consent, its RSS feeds aside | **no**. FRED carries the same weekly rate |
| www.treasurydirect.gov | 36 | "User-agent: * / Disallow: /" | the address tried answered 404 | **no** by robots.txt. fiscaldata.treasury.gov is already read |
| www.netflix.com (Top 10) | 7 | "User-agent: * / Disallow: /" | bar robots, scrapers and data gathering | **no** |
| rss.marketingtools.apple.com | 7 | no rules | Apple's site terms bar any "robot" or automatic device; whether they cover this public feed service is not stated there | **limit** |
| openrouter.ai | 8 | open but for account pages | bar software that scrapes or copies information on the site or services | **limit**: we use its documented model list |
| api.coingecko.com | 7 | disallows /api/v3, the path we use | the terms page answered 403 | **robots says no**; the API itself is offered to programs with a key |
| api.open.fec.gov | 76 | disallows /v1/*, the path we use | the developer page holds no terms in its text | **robots says no**; a documented government API with the owner's key |
| clinicaltrials.gov | 8 | disallows /api/ | the terms page needs a browser to draw | **robots says no**; a documented government API |
| api.jolpi.ca (Formula 1) | 7 | allows /docs/ only | its terms: free for non-commercial use, CC BY-NC-SA 4.0 | terms yes while the site is non-commercial, robots no |
| mba.tuck.dartmouth.edu (factor returns) | 5 | the data path is open | may be used "to produce summary statistics, charts, and figures"; no redistribution of the data | **yes for our charts and tests, no for passing on the series** |
| platform.claude.com | 4 | disallows /api/ only | bar automated access to the services except with an API key or explicit permission | **limit**: we read a public documentation page |
| www.okx.com | 1,104 | bars parts of its private paths; /api/ with a query is allowed | "may not use the OKX Platform or the Services for any commercial purpose" unless authorised | yes only while the site is non-commercial |
| moneypuck.com | 1 | content signals only | its data page: free for non-commercial use with credit; other scraping is blocked | yes for the listed files, with credit |
| football-data.co.uk | 18 | open to all but AI crawlers | the disclaimer covers liability only | yes by robots; no licence stated |

## Refused the check: nothing more may be asked of these from this machine

| Host | Requests | What happened |
|---|---|---|
| www.fema.gov | 10 | robots.txt answered 403 |
| oui.doleta.gov | 4 | robots.txt answered 403; its department's site refused a builder before |
| services9.arcgis.com | 7 | robots.txt answered 403 ("Invalid URL": likely no such file, but a 403 is a 403) |
| api.congress.gov | 6 | robots.txt answered 403 because no key was sent; the terms page on www.congress.gov showed a bot check. The API is read with the owner's key |
| www.coinbase.com (terms for api.exchange.coinbase.com) | 2,975 | the market data terms page showed a bot check; the API host's robots.txt answered 401 |
| help.smarkets.com (terms for api.smarkets.com) | 506 | bot check; no robots.txt on the API |
| www.gate.com (terms for api.gateio.ws) | 400 | 403; no robots.txt on the API |
| votehub.com (terms for polling.votehub.com) | 92 | bot check; no robots.txt on the API |
| tennisabstract.com | 4 | robots.txt is open for the pages we read; an about page then showed a bot check |
| x.ai (terms for docs.grok.com) | 5 | bot check; docs.grok.com's robots.txt allows every path |
| www.oecd.org (terms for sdmx.oecd.org) | 3 | bot check; no robots.txt on the API |
| www.coingecko.com | | bot check (see above) |

These refusals were to a builder's machine reading a terms page. They are recorded as such: they do not show that the deployed site's reads are refused.

## Allowed

| Host | Requests | On what |
|---|---|---|
| api.manifold.markets | 3,435 | its API page permits bots, tools and integrations; no commercial training of models on the data |
| www150.statcan.gc.ca | 6 | Statistics Canada Open Licence: use, publish and distribute, with the source named |
| www.ons.gov.uk | 4 | Open Government Licence |
| ec.europa.eu | 7 | Commission content under CC BY 4.0; robots.txt bars other paths |
| api.govinfo.gov | 10 | robots.txt open; public domain |
| store.steampowered.com | 7 | robots.txt open for our path; Steam's API terms allow showing its data with Steam named |
| api.npmjs.org | 0 | npm's terms allow reading public registry data through the public APIs |
| aviationweather.gov | 54 | documented government API; asks for a named reader and at most 100 requests a minute |
| api.github.com, github.com | 20 | documented API within its limits; public files at fixed addresses |
| ll.thespacedevs.com | 6 | "open to everyone, for free", 15 requests an hour without a key |

## Open by robots.txt, terms not found at the one address tried

www.predictit.org (230), www.clevelandfed.org (187), api-pub.bitfinex.com (410; its API terms page draws its text in a browser), www.tsa.gov (63), www.rottentomatoes.com (1; the terms read name no automated reading), www.jodidata.org (2), crates.io (1), kworb.net (1).

## No robots.txt and no terms read

api.hyperliquid.xyz (150; terms drawn in a browser), pyth.dourolabs.app and pyth-lazer-0.dourolabs.app (84; the documentation names a paid plan and no terms), clubelo.com (15; both reads were redirects), ultrasound.money (4), api.crypto.com (0; redirect), api.resend.com (0; our own mail service).

## Also seen

data-api.polymarket.com answers old addresses with "Data API v1 has been retired" and points to /v2/. The site already reads /v2/ everywhere.
