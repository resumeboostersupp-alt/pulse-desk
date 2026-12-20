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

## 3. New free sources

None built this round, by design ("Value first"). The candidates that would fill a real gap are already read sources
used in a new place (FRED for EIA's petroleum series, Gold-API for spot metals). Skipped, one line each:
- OECD SDMX (down 11 days: CLI, unemployment, CPI by country): context only, used in no score; a backup (DBnomics,
  IMF) adds a host for a panel that changes no decision.
- EIA weekly retail gasoline and diesel, grid demand (EIA refused 12-18): FRED carries GASREGW and GASDESW, but the
  sources4 reader stores them with release times for a registered test; switching its source mid-test is a register
  question, left for the owner/learn builders.
- Macro tab "Oil and fuel in storage" (api.eia.gov, refused 12-18): could read the same FRED copy as stage B1; left
  for a follow-up so this round stays small.
- FINRA TRACE, BEA: still need a free account (owner steps, sources2).

## 4. Source-redundancy map: each tab's key figure, its primary and its backup

"Dark" = the tab shows a dash when the primary fails. State as read 2026-12-20.

| Tab | Key figure | Primary | Backup | State |
|---|---|---|---|---|
| Today, Markets, Holdings | prices | Yahoo spark and stream (board, 15 s) | Alpaca IEX (live monitor), Marketstack intraday/latest (every-listing rows), Coinbase/Kraken for coins | covered |
| Today | signals, buying windows | nightly scan (Yahoo daily) | Marketstack EOD (second close source in the price check) | covered |
| Live strip | spot gold | Pyth Pro stream | **Gold-API spot (B2, new)** | was dark 6 days; lit |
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
| Macro | oil in storage | api.eia.gov (refused 12-18) | FRED copy possible (follow-up) | dark |
| Bets | lists, prices | Kalshi, Polymarket APIs | none (each venue is its own source) | single source by nature |

## Findings for other owners

- EIA refused the deployed server from 2026-12-18 14:28 UTC on api.eia.gov (eia-weekly, s4-eia-retail, eia930) and
  has refused the www.eia.gov history pages since the petroleum block was built; www.eia.gov's days-of-supply pages
  and ir.eia.gov's gas storage still answer. Not on the refused list; no builder asked EIA.
- feed:bls-dates-fred sat late from 2026-12-15 with 80 failures: FRED answered with no BLS date still to come (most
  likely the next year's schedule is not in its copy yet), which the reader counted as a failure (stage A2).
- feed:commod-shock-news: last written 4 days ago against a 2-day limit (its collector step's own schedule).
