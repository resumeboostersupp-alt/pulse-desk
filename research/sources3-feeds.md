# sources3: fresher feeds, the backups for dark sources, and the source-redundancy map (2026-12-20)

Owner, 2026-12-20: "continue upgrading our data and data feeds"; "We need real time data and to effectively collect
and analyze data". Brief: `briefs/sources3-brief.md` with RELAUNCH-COMMON ("Value first", "No red CI runs").
No key entered, no account made, no terms accepted; no keyed request and no refused host asked from the builders'
machine. Live figures below are from the deployed site's own store (`/api/health`, `/api/feeds`, 2026-12-20 ~04:00Z, a
Sunday, so no market-hours measurement was possible).

## Plain words first

- **The store can never be fresher than the database window.** The database is awake only in the first ten minutes
  of each half hour (`tick-window.ts`), so every stored figure is written at most twice an hour. Pages that need
  faster prices already read them live (the price board every 15 s, the streams). Making stored figures fresher than
  about 30 minutes would need a wider window: a database cost decision for the owner, not a feed change.
- **Within that floor, the slowest feeds were the weekly and daily reports**: a feed re-read every 6 or 12 hours took a
  median 2.6 to 5.9 hours (worst 5.6 to 11.9) to pick up a report its publisher posts at a set time. They are now read
  on every collector run in the hours after each posting: about 7 minutes after it (stage A1).
- **Two dark blocks are lit again from allowed backups**: the Commodities weekly petroleum block (EIA's page has never
  answered the deployed server; now EIA's same series through FRED, stage B1) and spot gold and silver (Pyth Pro has
  refused the key since 12-14; now Gold-API, stage B2).
- **Marketstack**: everything on the Professional plan that can change a decision is already used (marketstack2
  inventory, msx1). With the owner's "Keep as is" allocation there is no new use worth its units (below).
- **New sources**: none built. The site reads about 230 hosts and sources2 (12-14, 12-19) surveyed the rest; the gaps
  found here (EIA, Pyth, OECD) are filled from sources already read, or have no free allowed replacement.

## 1. Freshness: source to store, before and after (stage A1, `read-clock.ts`)

Simulated on the collector's own beat (the Watch at :07 and :37), eight weeks from 2027-01-04, every read phase
pooled, page views left out (they can only make a read sooner): `node --experimental-strip-types scripts/read-clock-lag.ts`.
"After" assumes the publisher posts on time; a late posting is re-read on every run inside the window.

| Feed (tab) | Posted (ET) | Before: median / worst | After |
|---|---|---|---|
| commod-eia-petroleum, commod-eia-days, eia-weekly (Commodities, Explosive) | Wed 10:30 | 2.6 h / 5.6 h | 7 min |
| commod-eia-gas (Commodities) | Thu 10:30 | 2.6 h / 5.6 h | 7 min |
| commod-cftc, macro-cftc-tff, sweep-cftc-mm, sweep2-tff (Commodities, Futures, Explosive) | Fri 15:30 | 5.6 h / 11.6 h | 7 min |
| macro-tsy-curve, commod-real-yields (Macro, Futures, Commodities) | weekdays, late afternoon | 2.6 h / 5.6 h | 7 min after posting (window 16:00 to 20:00) |
| rates-extra:nyfed-secured, SOFR (Macro) | weekdays 8:00 | 37 min / 97 min | 7 min |
| rates-extra:nyfed-rrp (Macro) | weekdays ~13:15 | 52 min / 112 min | 22 min |
| sweep-h10 (Currencies) | Mon 16:15 | 5.9 h / 11.9 h | 22 min |
| commod-curve, macro-fin-curve (Commodities, Futures): stored copy's age while CME trades | continuous | 58 min / 118 min | 13 min / 88 min (the 88 is the Sunday reopen) |
| commod-prices (Commodities): page views while CME trades | continuous | re-read after 30 min | after 10 min |

Measured check after deploy: `/api/feeds` lastRead of each feed just after its next posting (e.g. Thursday 10:37 ET for
commod-eia-gas, Friday 15:37 ET for commod-cftc). The freshness judgement is unchanged: each feed is still held to its
own cadence, so nothing new is called late; a refused host's day-long pause still comes first.

Not changed, and why:
- **The bet lists and the price board copy** (amber at 51 min against 30 on 12-20): bound to the collector's beat and
  the database window; the lists' lateness is the collector's skipped steps, which jobs1 owns (its tail call and early
  due margin). Note for jobs1: its 6a early margin makes a warmed key due a few minutes early in `dueJobs`, but the
  feed's own loader (`loadFeed`) still finds a 29-minute-old copy fresh against a 30-minute refresh and does not read;
  the read clocks here use a 20-minute in-window refresh so every run reads.
- **Streaming**: no free allowed source streams anything the site lacks. Coinbase and Yahoo already stream; Kraken's
  socket is the coin backup; Pyth Pro (the one paid stream) refuses the key.

## 2. Marketstack: what the plan includes that the site does not yet use

From `research/marketstack2-inventory.md` and msx1: EOD, intraday/latest (every half hour for the starred, BUY and
Today's board stocks), intraday bars, splits, dividends, tickers, exchanges, currencies, time zones, index levels, bond
yields, commodities and their history are all read. Left unused, each for a reason that still holds:
- splits and dividends are stored but hidden: they disagree with Yahoo on 18.2% and 5.4% of rows (bar 5%);
- commodities are read once a day; reading them every half hour as a live backup to Yahoo would cost about 26,000
  units a month, against the owner's "Keep as is" allocation (12-20): not done;
- EDGAR and company ratings are Business-plan only (a money decision, not proposed again).
Nothing was added: no unused endpoint changes a figure or a decision within the allocation.

## 3. New free sources (owner 2026-12-20: "look for more sources to add"; "free sources ... that don't require api keys")

### What was added this round, per source

| Source | Key? | Adds | Tab | Cadence | Freshness before | After |
|---|---|---|---|---|---|---|
| Gold-API spot gold and silver (api.gold-api.com) as a backup for Pyth Pro | **no key** | spot gold tile, futures basis line | Live strip, gold and silver futures pages | every 5 min while Pyth sends nothing | dark 6 days (Pyth refuses since 12-14) | 5 min |
| EIA weekly gas storage, ir.eia.gov copy, reused for Explosive | **no key** (already read) | NG working-gas reading | Explosive (NG) | weekly, read in the hour after Thu 10:30 ET (A1) | dark since 12-18 | ~7 min after posting |
| EIA series through FRED (api.stlouisfed.org) as a backup for api.eia.gov | owner's **existing** FRED key, no new key | weekly petroleum block; Energy prices; Oil and fuel in storage | Commodities, Macro | 6 h / 3 h / 6 h, only while EIA's copy is missing or not fresh | petroleum never shown; Macro cards dark since 12-18 | within hours of FRED posting (FRED may lag EIA by some hours) |

The FRED rows use the key the site already holds for its Macro series; they add no key, account or terms. If the
owner's "no API keys" is meant to cover keys already held, the integrator can drop stages B1 and C1 and keep the rest.

Checks per source: refused list read (none of these hosts is on it; fred.stlouisfed.org is, and is not asked:
the API host is the listed route); terms: Gold-API states no key and permits use (already a site source), EIA and
FRED data are public domain with FRED's notice shown; door checks are the readers' bounds (parseFredWeekly rejects a
series outside its plausible range, parseGold drops a non-positive price, gasStorageRead drops an unknown week
format); Data status rows petroleum-fred and macro-eia-fred (Gold-API keeps no store: in memory five minutes, and the
collector's existing s4-gold-api row covers the host); backup entries in the map below and on the Sources page.
No `fresh:*` item was added: these stores are written only when a page is opened (on view), so a tab-freshness item
would turn red whenever nobody opens the tab. They are judged on Data status by age instead (240 h for weekly).

### Keyless candidates checked, not built

| Candidate | Key? | Would fill | Why not built |
|---|---|---|---|
| DBnomics (api.db.nomics.world), mirror of OECD | no key | Macro OECD panel (dark 11 days) | aggregated data under ODbL (share-alike; "Data distributed by DBnomics is subject to the same license ... as its original source provider"); ODbL is an owner decision (as for OpenLigaDB and BCB in sources2); panel is context only |
| EIA's own gasoline and diesel files on www.eia.gov (`petroleum/gasdiesel/xls/`) | no key | Macro gasoline line and s4-eia-retail without the FRED key | www.eia.gov's history pages refuse the deployed server; cannot be door-checked from the builders' machine for the server's view; try once from the deployed server first (integrator) |
| CAISO OASIS grid load | no key | EIA-930 grid demand (dark) | one region only, not the Lower 48; context card; low value |
| openfootball, OpenLigaDB, BCB SGS | no key | bets soccer, Brazil macro | low value or ODbL (sources2 rows 6, 7, 10) |
| Futures curves, option chains, analyst targets | - | Commodities curves backup, Explosive options and targets | no keyless lawful source: CME, Cboe and Nasdaq refused; Barchart and exchange pages licensed |

Already read, so not candidates: Manifold, PredictIt, Bitstamp, Gemini, Coinbase, Kraken, FINRA short interest and
short volume, Treasury Direct, USDA AMS, NY Fed, CFTC, Senate and House votes, Indeed postings, mempool.space.

### Needs a key (owner list, not built)

| Source | Would fill | Cost |
|---|---|---|
| Pyth Pro (key refused since 12-14) | the real-time spot stream | the owner's plan; ask Pyth why the key is refused |
| ERCOT public API | Texas grid load | free subscription key (account) |
| FINRA TRACE, BEA | bond trades, BEA tables | free account (sources2) |
| EIA API (key held) | already held; EIA refuses the deployed server, which no new key fixes | none |

### Earlier notes

None built this round, by design ("Value first"). The candidates that would fill a real gap are already read sources
used in a new place (FRED for EIA's petroleum series, Gold-API for spot metals). Skipped, one line each:
- OECD SDMX (down 11 days: CLI, unemployment, CPI by country): context only, used in no score; a backup (DBnomics,
  IMF) adds a host for a panel that changes no decision.
- EIA weekly retail gasoline and diesel, grid demand (EIA refused 12-18): FRED carries GASREGW and GASDESW, but the
  sources4 reader stores them with release times for a registered test; switching its source mid-test is a register
  question, left for the owner/learn builders.
- FINRA TRACE, BEA: still need a free account (owner steps, sources2).

## 4. Source-redundancy map: each tab's key figure, its primary and its backup

"Dark" = the tab shows a dash when the primary fails. State as read 2026-12-20.

| Tab | Key figure | Primary | Backup | State |
|---|---|---|---|---|
| Today, Markets, Holdings | prices | Yahoo spark and stream (board, 15 s) | Alpaca IEX (live monitor), Marketstack intraday/latest (every-listing rows), Coinbase/Kraken for coins | covered |
| Today | signals, buying windows | nightly scan (Yahoo daily) | Marketstack EOD (second close source in the price check) | covered |
| Live strip | spot gold | Pyth Pro stream | **Gold-API spot (B2, new)** | was dark 6 days; lit |
| Explosive (NG) | gas storage | api.eia.gov series | **ir.eia.gov weekly report copy (C2)** | dark since 12-18; lit |
| Commodities | futures prices | Yahoo front months | Marketstack commodities (daily, stored), Gold-API spot metals | covered (daily backup) |
| Commodities | futures curves | Yahoo listed months | none free (cmegroup.com refused) | single source |
| Commodities | weekly petroleum | EIA history pages (www.eia.gov) | **FRED copy of the EIA series (B1, new)**; Cushing none | was dark since built; lit (Cushing blank) |
| Commodities | gas storage | EIA (ir.eia.gov, answering) | none known on FRED | single source |
| Commodities | positioning | CFTC (the publisher) | none needed (official, open) | single source |
| Under $10, Explosive | daily rows, signals | nightly scan (Yahoo) | Marketstack EOD | covered |
| Under $10, Explosive | short volume, Reg SHO | FINRA CDN, Nasdaq Trader | none | single source each |
| Explosive | options flow, earnings beat, analyst targets | api.nasdaq.com (refused 12-08) | none free and lawful | dark (owner decision, sources2) |
| Small deals | filings | SEC EDGAR (deployed collector, Actions runner) | none (the publisher) | single source |
| Crypto | prices | Coinbase | Kraken socket, Pyth (refused) | covered |
| Crypto | derivatives | Deribit | OKX, Bitfinex, Hyperliquid, Kraken Futures | covered |
| Crypto | on-chain | mempool.space | Coin Metrics Community | covered |
| Futures | rate futures, curves | Yahoo | Treasury par curve (daily) for the yield side | partial |
| Macro | FRED series | FRED API (owner key) | the macro snapshot (weekday copy) | covered |
| Macro | OECD panel | OECD SDMX (down 11 days) | none built (context only) | dark, low value |
| Macro | oil in storage, energy prices | api.eia.gov (refused 12-18) | **FRED copy of the EIA series (C1)** | dark since 12-18; lit |
| Bets | lists, prices | Kalshi, Polymarket APIs | none (each venue is its own source) | single source by nature |

## Findings for other owners

- EIA refused the deployed server from 2026-12-18 14:28 UTC on api.eia.gov (eia-weekly, s4-eia-retail, eia930) and
  has refused the www.eia.gov history pages since the petroleum block was built; www.eia.gov's days-of-supply pages
  and ir.eia.gov's gas storage still answer. Not on the refused list; no builder asked EIA.
- feed:bls-dates-fred sat late from 2026-12-15 with 80 failures: FRED answered with no BLS date still to come (most
  likely the next year's schedule is not in its copy yet), which the reader counted as a failure (stage A2).
- feed:commod-shock-news: last written 4 days ago against a 2-day limit (its collector step's own schedule).
