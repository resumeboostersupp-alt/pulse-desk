# sources2, phase 1: more free sources (2026-12-14)

Owner, verbatim: "continue looking for more free sources to add as well". Brief: `briefs/sources2-brief.md`.
Handed back early, before any build. No key entered, no account made, no terms accepted.

## Plain words first

- The site already reads about 200 hosts (`src/lib/connections.ts` lists 185 connections). Most of the brief's wish
  list is already read: ECB, Eurostat, ONS, StatCan, BoE, SNB, Riksbank, Norges Bank, RBA, BIS, OECD, FiscalData,
  TreasuryDirect, EIA, NASS/AMS, CFTC COT, FINRA short volume and short interest, Reg SHO lists, Nasdaq Trader halts,
  USGS, Pink Sheet, FAO, JODI, DefiLlama, mempool.space, Deribit/OKX/Bitfinex/Hyperliquid, the agency press feeds
  (FDA, FTC, DOJ, NASA, Fed, ECB, White House, CDC, BoE), and the NWS climate reports.
- What is genuinely new, keyless and allowed this round is small: **CFTC press releases** (the regulator of the
  bet venues themselves; the 2026-12-04 item is "CFTC Approves Final Rule Concerning Event Contracts") and **Senate
  roll-call votes** (the official record that settles confirmation and bill questions). Both are US government work,
  robots allow them, and one sample each answered cleanly.
- Four hosts refused this machine on their first request (robots.txt): Baker Hughes rig count, the Australian Bureau
  of Statistics Data API, the FAA, and (by robots rule, not 403) Fox News's feed host. Recorded below; none asked again.
- Honesty note: nothing here is shown to beat a market. These are references and headlines; any use in a model waits
  for a registered test.

## Method and what was contacted

Read first: RELAUNCH-COMMON.md, models5 rules, `src/lib/ingest/refused-hosts.ts`, `~/.config/pulse-desk/refused-hosts.txt`,
the refusals recorded in CONTINUE.md and earlier briefs (usda.gov all hosts, www.imf.org and its sub-sites,
bankofcanada.ca, rbnz.govt.nz, polygon-bor-rpc.publicnode.com, tennis-data, Futuur, RealClearPolling, Bluesky,
GlobeNewswire's site, state.gov/nih.gov/commerce.gov, stateline.org, dowjones feeds), `research/sources4-*`,
`research/free-data-sources-2026-12.md`, `BET_NEWS_NOT_ADDED` in `src/lib/bet-media/sources.ts`, and
`src/lib/data-status/registry.ts`. Terms first came from web-search summaries (second-hand, marked so).

Requests from this machine (User-Agent `PulseDesk-sources-check/1.0 (+site URL)`, no personal data), one robots.txt per
host, then at most one sample where robots allowed:

| Host | robots.txt | Sample | Result |
|---|---|---|---|
| www.cftc.gov (already read by the COT reader) | 200, `User-agent: *` Allow /; Content-Signal search=yes, ai-train=no | `/RSS/RSSGP/rssgp.xml` 200 rss+xml, 10 items, newest 2026-12-07 | **usable** |
| www.senate.gov | none (302 to a not-found page: no rules) | `/legislative/LIS/roll_call_lists/vote_menu_119_2.xml` 200 text/xml, 306 votes, newest 11-Dec | **usable** |
| clerk.house.gov | 404 (no rules) | `/evs/2026/index.asp` 404 (wrong path guessed; the one sample spent) | format not confirmed; not built |
| ec.europa.eu (already read: Eurostat) | allows `/eurostat/cache/` | `calendar_EN.ics` 404 (the published address moved) | not found; not asked again |
| www.abs.gov.au | 200, allows | not asked (the data host refused) | terms page only |
| **data.api.abs.gov.au** | **403 "Request blocked" (CloudFront)** | - | **REFUSED, recorded** |
| **rigcount.bakerhughes.com** | **403 Access Denied (Akamai)** | - | **REFUSED, recorded** |
| **www.faa.gov** | **403 Access Denied (Akamai)** | - | **REFUSED, recorded** |
| moxie.foxnews.com (Fox feed host) | `User-agent: *` **Disallow: /** | - | robots forbid; not added |
| www.foxnews.com | allows ordinary agents; disallows named AI crawlers | - | feeds live on moxie: not added |

## Ranked candidates

Rank = benefit / effort. "Key?" no = keyless. Terms quotes marked (2nd) are from search summaries, not read on the
provider's page this round.

| # | Source | Adds (tab / feature, coverage) | Terms (quote, link) | Limits | Key? | robots | Sample | Verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | **CFTC press releases RSS** `https://www.cftc.gov/RSS/RSSGP/rssgp.xml` | Bet media: the regulator of Kalshi and of event contracts; matches prediction-market, crypto-regulation, CFTC-chair and swap-rule questions; News tab agency feed | US government work (17 U.S.C. 105), public domain; robots "search=yes" (headline + link is search use) | ~1 item a day; read every few hours | No | Allow | 200, 10 items | **Build now (sources2-a)**: one entry in `BET_NEWS_SOURCES`, feeding the existing pipeline |
| 2 | **Senate roll-call votes** `https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_<congress>_<session>.xml` | Bets (Politics): confirmation and bill questions ("Will X be confirmed", "Will the Senate pass ...") get the official vote, tally and date as an outside reference; nominations (PN numbers) and bills (H.R./S.) | US government work, public domain; senate.gov states no reuse limit; robots has no rules | One file per session (~190 KB); twice a day is plenty | No | none | 200, 306 votes | **Build now (sources2-b)**: reader + small store + registry row + source entry + outside-view wiring |
| 3 | **Route off a refused host: NWS climate history** via `api.weather.gov` CLI (already read) and NCEI daily summaries (already read) in place of `mesonet.agron.iastate.edu` year files | Weather bets: the year/month climate history the weather desk reads ~259 times a day from a refused host (backend plan D7) | Both NOAA, public domain | existing reader caps | No | existing | existing | **Build if time (sources2-c)**, switched OFF behind a flag so the owner decides D7; no new host |
| 4 | House roll-call votes `https://clerk.house.gov/evs/<year>/roll<NNN>.xml` | Same as 2 for House bills | US government work | per vote file | No | 404 (no rules) | wrong path 404 | Next round: confirm one file address first |
| 5 | Indeed Hiring Lab Job Postings Index (GitHub `hiring-lab/job_postings_tracker`, raw.githubusercontent.com, host already read) | Macro: daily postings index vs Feb-2020, context for payrolls/unemployment bets | (2nd) repo: "available under the Creative Commons Attribution 4.0 International License"; FRED's page says "Pre-approval required" (conflict) | daily CSV | No | GitHub allows raw | not asked | **Already read** (`src/lib/outside/activity-feeds.ts`, fixture indeed-postings-us.csv): not a candidate; found after the list was drafted |
| 6 | openfootball football.json (GitHub, CC0) | Bets (soccer): fixture lists for leagues football-data.co.uk does not carry | (2nd) "Creative Commons Zero v1.0 Universal" | static JSON per season | No | GitHub | not asked | Low: football-data.co.uk already covers the main leagues |
| 7 | OpenLigaDB `api.openligadb.de` (Bundesliga live results) | Bets (soccer, Germany) | (2nd) ODbL (share-alike on derived databases) | unpublished, fair use | No | not asked | not asked | Owner decision: share-alike licence |
| 8 | Bank of Japan time-series API (launched 2026-02-18) | Macro: BoJ series for BoJ-decision bets | (2nd) needs the requested credit and **notifying the BoJ Research and Statistics Department on release** | - | No (2nd) | not asked | not asked | Owner step (the notice is a contact the owner makes) |
| 9 | FINRA OTC Equity Daily List `otce.finra.org/otce/dailyList` | Stocks: splits, dividends, symbol and name changes for OTC names | terms unread; FINRA's API host is already read | daily | No | not asked | not asked | Next round: check whether api.finra.org carries it (no new host) |
| 10 | Banco Central do Brasil SGS `api.bcb.gov.br` | Macro: Selic, IPCA | (2nd) other BCB APIs are ODbL; SGS licence not found; 10-year window per query | 20 latest values per call | No | not asked | not asked | Low bet value; owner decision on ODbL |
| 11 | Eurostat release calendar (.ics) | Macro calendar: euro-area release times | Eurostat reuse with source acknowledged | twice daily | No | allows | **404** | Not found at the published address |
| 12 | Australian Bureau of Statistics Data API | Macro: Australian CPI, jobs | (2nd) ABS copyright/attribution notice | - | No | **403** | - | **Refused this machine**; www.abs.gov.au not used to go around it |
| 13 | Baker Hughes rig count | Commodities: weekly rig counts | (2nd) FAQ: "Baker Hughes grants the public permission to use the information ... provided that BH and this website are cited" | weekly | No | **403** | - | **Refused this machine** |
| 14 | FAA newsroom | Bet media: launches, airline questions | US government work | - | No | **403** | - | **Refused this machine** |
| 15 | Fox News RSS | Bet media: politics | (2nd) "free headlines for personal, non-commercial use"; feed host robots `Disallow: /` | - | No | **Disallow /** | - | Not added (robots) |
| 16 | Business Wire RSS | Bet media: company news | (2nd) terms bar using the site "to store, aggregate, reproduce, or distribute information" | - | No | not asked | - | Not added (terms) |
| 17 | Cointelegraph RSS | Bet media: crypto | (2nd) "Quoting ... is permitted when it reflects fair use and includes clear attribution"; nothing on feed reuse | - | No | not asked | - | Not added: terms unclear |
| 18 | Upbit public quotation API | Crypto: Korea premium | (2nd) docs footer forbids use, copying or distribution beyond the Upbit terms and Open API terms | - | No | not asked | - | Not added (terms) |
| 19 | Redfin Data Center | Macro/housing | (2nd) "welcome to use this data ... cite the source", but the Terms of Use forbid automated querying without written permission | - | No | not asked | - | Not added (terms) |
| 20 | Nasdaq Daily List (corporate actions) | Stocks | (2nd) "Daily List (Monthly Subscription)"; CUSIP licence | - | Paid | - | - | Not added (paid) |
| 21 | blockchain.com charts API | Crypto: hash rate | API Terms of Service unread | - | No | not asked | - | Not added: mempool.space already gives hash rate and fees |
| 22 | LME, ICE Report Center, Kitco, Westmetall | Commodities | licensed or terms forbid redistribution (known) | - | - | not asked | - | Not added |

Area summary against the brief:
- (1) bets: rows 2, 4, 6, 7 (Senate votes first); weather models beyond what we read: already NBM, NBP, GFS/ECMWF via
  Open-Meteo, CPC, NHC; central bank calendars: FOMC already read, Eurostat calendar not found.
- (2) stocks: nothing new keyless and allowed beyond what is read (corporate actions: Alpaca key already held; Nasdaq
  Daily List paid; FINRA OTC Daily List next round; ETF holdings still an owner step; insider/13F alternatives to SEC:
  none lawful).
- (3) macro: ABS refused; BoJ owner step; BCB low value; Indeed postings already read (row 5); Philly Fed SPF stays skipped
  ("All rights reserved", xlsx only).
- (4) commodities: Baker Hughes refused; exchange settlement pages licensed. Nothing to build.
- (5) crypto: Upbit terms forbid; nothing new beyond mempool/DefiLlama/venues read. Kraken not contacted.
- (6) news: CFTC press (build); Fox robots, Business Wire terms, Cointelegraph unclear, FAA refused.

## Build plan (phase 2)

- sources2-a: CFTC press feed into bet media (source entry with terms, tests with the stored sample as fixture,
  FEED rule if a feed key is added), plus the round's not-added rows and refusals in code.
- sources2-b: Senate roll-call votes: reader (`ingest/reader.ts` framework, polite UA), small kv store (latest session
  file parsed to <=400 rows, ~60 KB), data-status registry row, source list entry, fixture tests, and matching to
  Politics bets that name a nominee or a bill, shown as an outside reference with its date.
- sources2-c (if time): weather climate history off the refused host, behind a switch, owner decision D7.

## Refusals to record

- data.api.abs.gov.au: 403 to robots.txt, 2026-12-14 (builder machine).
- rigcount.bakerhughes.com: 403 to robots.txt, 2026-12-14 (builder machine).
- www.faa.gov: 403 to robots.txt, 2026-12-14 (builder machine).
- moxie.foxnews.com: robots `Disallow: /` (not a refusal; a robots no).
