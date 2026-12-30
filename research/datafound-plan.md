# Data foundation: map, defects and staged upgrade plan (datafound, phase 1)

Builder: datafound. Base: origin/main at 7d12a25. Written 2026-12-12 about 23:30 UTC (Saturday; last US session 2026-12-11).
Owner: "Let's also continue upgrading our data and how we use it. This is the foundation."

## How this was made

- Read-only. No source file changed; no typecheck, build or test run; no keyed request; no refused host contacted; no env value read.
- Code read at 7d12a25 (migrations, `src/lib/store/`, `src/lib/ingest/`, `src/lib/outside/`, `src/lib/sources4/catalog.ts`, the collector, the lanes, the health chain, the workflows).
- Live figures from the site's public status routes, read once each at 22:42 UTC: `/api/health?detail=1` (200), `/api/feeds` (200), `/api/sources` (503: 5 alarms), `/api/version` (build 7d12a25).
- Not read: the database itself (no read tooling without a secret on this machine). Row counts below are what the status routes print; where a store prints none the cell says "not printed". The database size figure is from the stored daily check of 2026-12-08 and is therefore five days old (itself defect D2).
- Marked **(inferred)** where a statement was concluded rather than read in one place.

## The five things that matter most

1. **Nothing watches the watchers.** GitHub Actions runs no job (billing). The Mac stopgap replaces only the half-hourly nudge and the Marketstack run. The daily health check (last wrote Dec 8), the source watch (Dec 9), the database check, both saved-copy jobs (Dec 8), the macro snapshot (Dec 8), the health watcher with its fallback call, the failure email and CI are all stopped, and `/api/health` says "ok" because none of those ages is one of its nine checks.
2. **The five lane calls the Mac makes every half hour do nothing.** Jobs mode is "lanes off" (`src/lib/jobs/run-lane.server.ts:30`; live: "Lanes are off: the single collector runs every step"). Only `/api/tick` does work. If the Mac sleeps, the site is collected twice a day by Vercel cron, and that route does not run the exchanges.
3. **There is a point-in-time store and a feature store already, and no model or page reads the features.** `features_daily` has 15 features of the models4 family (sector, country, coin, funding, currency, CFTC), 5 days deep, read only by the health route. It holds no per-stock feature. Meanwhile ATR is written 6 times, relative volume 8 times, realised volatility 7 times, RSI-14 3 times with two definitions, the 52-week high 5 times with three windows.
4. **There is no security master.** Eight universe lists that cannot be reconciled, four separate ticker-to-CIK caches, no stored FIGI (the reader is built and unused), no ISIN, ticker changes recorded only when the name is unchanged, and dot/dash symbol conversion written inline in about 20 files with one real conflict (`AAC.U` becomes `AAC-UN` on one path and `AAC-U` on another).
5. **No declared system of record for a daily close, and live cards read restated fundamentals.** Three split bases are mixed (raw `screen_days`, `closes_daily` times a factor, Yahoo dividend-adjusted closes in the backtests); the adjusted view `screen_days_adj` is read by nothing; swing2 ranks on one basis, is graded on another and was tested on a third. Only two of five SEC paths keep "first filed" values.

---

## 1. The data map

Cadence "achieved" is as of 22:42 UTC on 12-12. "Reqs" is outside requests. Coverage is against 12,921 US listings in the master (5,253 common stocks and ADRs with a stored session quote), 39,000 Marketstack directory tickers read so far, about 111 coins, about 134 futures rows, 4,366 bet events.

### 1a. Prices and listings

| Dataset | Source | Store | Rows / depth | Cadence wanted → achieved | Coverage | Cost | Who uses it |
|---|---|---|---|---|---|---|---|
| Live quotes | Yahoo (primary, no fallback), Coinbase, Pyth, Alpaca IEX (check only) | `price_points` | from 2026-11-27; ~53k rows on Dec 8 | 30 min → 12 min old | board rows (~1,560) | Yahoo 31,231 a day in all (about half of all outside requests) | board, monitors, health. Not a model input |
| Nightly scan | Yahoo spark | `screen_days` (+ stored ret1/5/20, z, flags) | from 2026-11-04 (about 27 sessions); 400-day read window | each session → through 12-11 | 2,469 of 2,488 ($1B list) | ~125 spark requests a night | screen-all (only source), swing, swing2 grading, sentiment, evidence flags, catalyst size, premarket, after hours, what changed (about 25 readers) |
| Long closes | Yahoo spark 2y; gaps filled from Marketstack | `closes_daily` (raw + `adj_factor`, source column) | 720,753 rows; 2,390 stocks with 252+ sessions | each session → 12-11 | 2,469 stocks | inside the scan | swing and swing2 ranking (through `loadUnion`), growth card, evidence grading, swing grader |
| Split and basis changes | jump detection + Yahoo events | `price_adjustments`; view `screen_days_adj` | from 12-08; 26 splits passed, 15 announced | daily → 12-12 12:17 | scan list | none extra | swing grader, Marketstack cross-check. **The view is read by nothing** |
| Session listing | Nasdaq Trader files + scans | kv `feed:listed-directory`, `day-quotes`, file fallback 13,270 rows | one session kept | daily → 12-11 | 5,253 of 13,292 priced | 0 extra; ≤15 spark, ≤80 Alpaca | wide scan, Under $10 wide list, movers, directory page |
| Listing changes | daily diff of the above | `listing_events` | from 2026-12-08 | daily | all listings | none | chart markers only. No price store or universe joins across a ticker change |
| Marketstack end of day | Marketstack (paid, Professional) | `marketstack_eod` | 2,578 US listings with a price; 37 foreign | 1,030 daily + rest every ~17 sessions → on plan | 2,578 of 12,921 (20%) | 3,485 of 100,000 used; site stop 80,000; 3,333 a day | **Own collector, one cross-check, the `closes_daily` fill (switched off). No page, no model, no test** |
| Marketstack 15-year history | same | `marketstack_bars` (one packed row a ticker), `_splits`, `_dividends`, `_misc` | 35 tickers stored; 12,946 to go, about 3 months | 5,333 a month | 35 of 12,921 (0.3%) | 32,000 a month cap | **Unused.** The accuracy check that would allow display waits for 200 tickers |
| Marketstack directory | same | `marketstack_tickers`, `_queue`, `_exchanges` | 39,000 tickers, 0 exchanges | 40 pages a day | 4,755 of 12,921 master listings found in it | 800 a month cap | own lanes only |
| Tiingo research history | Tiingo (free; internal use only) | `tiingo_frame` (22,391; 15,382 no longer trading), `tiingo_bars` | 396 tickers stored; target 2,400 | 400 new tickers a month (spent for December) | 17% of target | 88 of 800 a day | **Nothing yet**: two registered tests wait for 2,400 (about 5 more months free; $30 a month finishes in days: open owner decision) |
| Point-in-time series | Yahoo adjusted closes (11 sector funds, 20 country funds, SPY, 9 currency pairs, 40 coins), Deribit, BIS, OFR, CFTC, FRED vintages, sources4 | `series`, `observations` | 349 series, 31,179 rows; live writes from 12-08, backfills to 1880 | daily | not per stock | small | chart markers (funding, rate changes, COT extremes) and its own feature pass. `series` is never read; `facts` is never written or read |
| Feature store v0 | computed from the above | `features_daily` (job version `models4-1`) | 15 features; 5 days (12-08 to 12-12) | daily | 1 to 20 entities each; no stock | none | **Health route only** |
| Static universe files | scripts | `universe-data.ts` (2,488, built 11-29), `cheap-universe-data.ts` (3,899, 12-02), `every-stock-data.ts` (1,056), `exploder-forward-list.ts` (3,899 frozen), `world-listings-data.ts` (818) | built by hand | never refreshed by a job | n/a | n/a | 49, 33 and fewer modules: nearly every stock model |

### 1b. Company figures and per-stock events

| Dataset | Source | Store | Depth | Achieved | Coverage | Who uses it |
|---|---|---|---|---|---|---|
| SEC company facts (live cards) | SEC (deployed reader) | kv `sec-fundamentals:`, `sec-facts:`, `cheap-growth-figs:`, `growth-any-figs:` (1,093 keys) | overwritten, latest (restated) values | daily asks; 55 of 56 checked companies show a quarter older than their last report | 751 of 2,127 under-$10 names with quarters | growth cards, price flags, evidence, picks |
| SEC history (point-in-time) | SEC | kv `sec-history:<company>` (183 keys, growing) | first-filed values + 5y closes | steps run | 183 companies | history test, chart markers |
| Revenue-growth research set | SEC bulk statements | `revgrowth_store` (purged once scored), results file | 175,088 company-quarters, 10,567 filers, 2012 to 2026 | scored 12-09 | CIK keyed, **no ticker link** | its own test (did not pass). The set itself is reusable and unused |
| Insider Form 4 | SEC | kv `sec-form4:<SYM>` | newest 12 filings | daily | on view | display only. In no model |
| Analysts, targets, option chains, earnings history | api.nasdaq.com | `estimates` kinds | stopped 12-08 | **held by the refusal** (5 steps) | 25 to 45 names when it worked | analyst card, screen, drivers, earnings-beat grading (stopped) |
| Earnings dates | Alpha Vantage (25 a day), Yahoo, Finnhub (idle while Nasdaq is gated) | kv `catalysts-calendar`, `catalysts-next` | next date only; no dated history | through 2027-01-25 | 255 to 327 of 3,959 | explosive4, squeeze, catalyst size, implied move |
| Short interest | FINRA | kv `short-interest:<date>` | 6 reports (about 3 months) | twice a month | $1B list only (about 2,500) | squeeze, explosive4, swing2, screen, drivers, sentiment |
| Daily short volume, threshold list, off-exchange weekly | FINRA, exchanges | kv feeds | 20 sessions / latest | daily | scan list | squeeze, explosive4 / display |
| Options daily volume | OCC | `estimates` kind `options-day` | backfill paused at about 258 of 481 days | daily (host is on the refused list, still read: open decision) | per stock | options lean, implied move |
| Option chains | Cboe, Alpaca | kv `options-chains` etc | 2 to 20 days | ≤60 stocks | 60 | explosive4, catalyst size, implied move |
| Congress trades | House disclosures | `congress_filings`, `congress_trades`, 3.1 MB history file | 22,337 rows 2022 to 2026 | newest disclosure Dec 10 | 292 stocks live | Politicians tab, evidence, what changed |
| News | 30+ feeds | `news_items` (180 days), `bet_news` (90 days) | ~101 stories a day | 20 to 30 min | large names mostly | news stream, coverage spikes, sentiment, chart markers |
| Halts | exchange feeds | kv `halts-feed`, estimates kind `halt` | kept | live | all | Halts card. **No history study, in no model** |
| Dividends and splits | Yahoo events, Marketstack | catalysts, `marketstack_dividends/_splits` | full in Marketstack | daily | 35 tickers deep | dividends builder (running) |

### 1c. Bets, macro, commodities, crypto, weather, sports

| Dataset | Store | Depth / rows | Achieved | Who uses it |
|---|---|---|---|---|
| Kalshi and Polymarket lists | `bets` (160 MB on Dec 8; 144,267 listed) | 10,742 + 17,564 live | 5 min old | every bets page; grading (4,442 graded) |
| Bet marks, results, fields, value snaps, late entries | `bet_marks`, `bet_results`, `bet_fields`, `bet_snaps` (30 h), `bet_late` | daily marks | each run | value board, edge tests, top picks |
| Cross-venue gaps | `gap_log`, `gap_checks`, `arb_sightings`, `arb_checks` | 39 checks a day | 9 min | Opportunities; H10 reads 2027-03-06 |
| Bet trades | `bet_trades` (400 days) | ~29,582 rows on Dec 8 | each run | **Unused** (its one reader has no caller) |
| Outside views | `outside_marks`, `outside_observations`, `crowd_markets` (3 days), `bet_outside`, `bet_refs` | 48 same-question + 27 proxy of 4,366 events | each run | bet cards, edge tests |
| Bet media | `bet_media`, `bet_media_marks`, `bet_media_log` | 520 of 4,366 covered (Culture 1 of 272, Economy 19 of 652, Politics 22 of 562) | each run | bet cards; the daily review log is unlabelled and unused |
| Macro and rates | 146 warmed feeds in kv, FRED vintages in `observations`, committed `macro-snapshot.ts` | overwritten copies; vintages for 14 series | 146 of 146 on time; **snapshot file from Dec 8** | Economy, Macro, backdrop. About 40 macro feeds are context only, never tested |
| Commodities | kv `feed:commod-*`, CFTC series in `observations` | curve: newest only (past shapes cannot be rebuilt) | on time | Commodities, shortages (running), strategic |
| Crypto structure | kv feeds; Deribit and Bitfinex open-interest day series | 20 to 365 days | on time | crypto pages, explosive board |
| Weather | NWS, models, climatology feeds | forecasts 24 h for restricted sources | on time | Weather tab, weather forward tests |
| Sports | nflverse, odds (61 of 500 a month), DFS tables | season files | on time | NFL, props, DFS |
| sources4 copies (25 `feed:s4-*`) | kv | overwritten | read on schedule | **Stored and unused**: health and the Sources page table only |
| Forward-test ledger | `estimates` | 27,479 rows on Dec 8; 22,517 graded | each run | every badge on the site: the most valuable table |
| Operations | `collector_runs`, `job_runs`, `host_state`, `api_tally`, `api_quota*`, `feed_latency`, `price_checks` | 7 days to all | each run | health pages only |

### 1d. Stored and unused (what we hold that nothing reads)

`facts` (dead table), `series`, `features_daily`, all `marketstack_*` beyond one cross-check, `tiingo_*` (waiting), `revgrowth_store` contents after scoring, `bet_trades`, `bet_media_log`, `outside_seen`, the 25 sources4 copies, the view `screen_days_adj`, the OpenFIGI reader, the Finnhub earnings reader (idle while Nasdaq is gated).

---

## 2. Foundation defects, ranked

Rank is by harm to trust in the numbers times how silently it fails.

| # | Defect | Evidence | Why it matters |
|---|---|---|---|
| D1 | **One runner, and the runner's five lane calls are no-ops** | `run-lane.server.ts:30` default lanes off; live health says so; `collect-local.sh` calls five lanes that return at once. Only `/api/tick` (no secret) collects. Vercel cron (12:15, 21:45 UTC) calls `/api/collect`, which does not run the exchanges | When the Mac sleeps: prices, bets and every forward record stop within 50 minutes; forward tests get holes that cannot be refilled |
| D2 | **Silent staleness of every once-a-day verdict** | Daily check last wrote Dec 8, source watch Dec 9, database report Dec 8, saved copies Dec 8, macro snapshot Dec 8. `/api/health` `ok` rests on nine checks (`src/lib/health.ts`), none of them these. A stale red in the header stays "N to fix" with the age only in a tooltip (`health-dot.tsx:62-69`). `feed-monitors`, `closes-daily-stats`, the tab smoke checks and about a dozen board blobs (`explosive-board`, `buying-windows`, `catalysts-calendar`, `macro-readings`...) have no age rule at all | The site reports green while its own checks are dead. The only alert channel was GitHub's failure email |
| D3 | **Three freshness judges with different limits; whole classes never judged** | A warmed feed is late after 2× cadence, yet the daily check allows the same key 24 to 960 hours (`source-watch.ts:401`, 150 keys); a key missing from the table gets 7 days; the four per-coin key families (`feed:coin-tape:`, `coin-history:`, `coin-daily:`, `coin-network:`) never match the test's pattern and fall to 7 days; 131 on-view feeds are judged on failures, never age; section stores (`hazards:`, `weather-live:`, `rates-extra:`, `market-wide:`, `nass-qs:`) are outside the daily check | "146 of 146 on time" describes under half of what is kept |
| D4 | **No system of record for a daily close; bases mixed** | `loadUnion` joins raw `screen_days` with `closes_daily × adj_factor` by rule of thumb (`closes-daily.server.ts:137-162`); swing2 ranks on the union, grades on raw `screen_days`, was tested on Yahoo dividend-adjusted closes; screen-all computes RSI, year-high distance and 63-day change on raw rows across 380 days; `screen_days` is "adjusted as of the night it was read, never rewritten"; `screen_days_adj` unused; 48 files call Yahoo chart endpoints directly | W1 (HPAI +1995%) is this defect on a page. Every graded record that crosses a split is exposed. Open owner decision "graded records read unadjusted closes" (math3 decision 4) is the same thing |
| D5 | **Point-in-time gaps in fundamentals** | `sec-facts.ts:158-190` keeps the latest filed value per period (restated); `feed-math.ts:29` pairs a restated value with the first filing date; only `sec-history.ts` (first filed) and the revgrowth set (per filing) are safe; no accession number kept on the live path | A history test built on the live card store would read figures nobody had on the day |
| D6 | **Survivorship** | The scan, short interest and every stock model run on a file built 2026-11-29 (2,488 names) or 12-02 (3,899): today's listings. Marketstack is not a source for companies that are gone: of twenty asked on 2026-12-30, 15 answered 422, 2 were empty, 1 was full (`research/rise/round2.md`). Only Tiingo's frame holds failed companies (15,382), at 396 of 2,400 stored | Every stock history test so far is on survivors. Stated on some pages, not all |
| D7 | **No security master** | 8 universe lists (section 1a) with no reconciliation; 4 ticker-to-CIK caches (`sec-tickers` 30 days, `sec-ciks` weekly, `revenue-lag`, a hard-coded list) ; revgrowth set CIK-only; `openfigi.ts` built, called by nothing; ticker change paired only on identical name, exchange and kind (`listing-history.ts:86`), history from 12-08; kind (stock, ADR, warrant, right) guessed from suffix and name; 16 inline dot-to-dash and 11 dash-to-dot conversions; `pageSymbol` vs `yahooSymbol` conflict on units and warrants | M21 (BIP short interest under the wrong name), M23 (a warrant and a contingent right in "every common stock"), M16 (four universe counts on four pages), the QVCG share ratio, 1,082 of 2,127 rows with no sector |
| D8 | **The feature store's "known at" is the compute time** | `store/collect.server.ts:190`: every row gets `knownAt = now`; the migration says "newest known-at of the inputs"; so the look-ahead check (`pit.server.ts:88`) can never fire | The one guard meant to prove no look-ahead proves nothing |
| D9 | **One fact, several stores** | Share count: cover-page count vs balance-sheet count vs one class of a multi-class filer, no upper bound (`cheap-context.ts:253-300`). Earnings date: three calendars. Bitcoin fund flows: three sources, three figures (M6). Revenue: Nasdaq copy vs SEC (M14). Runway computed twice in one card. Universe count: 2,488 / 2,479 / 2,469 / 2,463. Budgets: `QUOTA_RULES` (22 providers, enforced) vs `KEYED_SOURCES` (17, shown) | Pages disagree with themselves; nobody can say which figure is the record |
| D10 | **Time zones** | UTC date used as the US market day in store code: `ledger.server.ts:128,498`, `top-picks.server.ts:480` (estimate slots), `screen-all.server.ts:137`, `catalysts.server.ts:241`, `strategic.server.ts:69`, 49 sites in all; SQL `current_date` in `outside-ledger.server.ts:51-120`, `bets.server.ts:370`; zoneless stored stamps (`bets.server.ts:693`, the cause of W3); 11 private copies of "New York day" beside the real one in `nyse-calendar.ts` | From about 7 PM New York a record can be filed under tomorrow; W3 showed a time five hours wrong |
| D11 | **Retention and size are unmeasured** | Only 4 tables have a rule (`retention.ts`); `prunePlan` deletes nothing; several writers delete on their own (news 180 d, bet ticks 400 d, crowd 3 d) while the file says data is kept; kv families growing with no rule: `congress-seats:`, `explosive-day:`, `exam-read:`, `holding-context:`, `family-fail:` (per visitor hash) and more; size was 265.7 MB on Dec 8, before Marketstack and Tiingo bars; the site cannot see the plan's cap; the growth check kept its state in the Actions cache | The 15-year history for 12,946 tickers is packed bytes per ticker: its final size is unknown and nothing is measuring it now **(inferred risk)** |
| D12 | **Paid data bought and not used** | Marketstack: $49.99 a month, 2,578 listings priced, read by no page or test; `fill` step off; accuracy check not started | Paying for a second price source while Yahoo stays a single point of failure for every stock, fund, future and currency quote |
| D13 | **Keys and readers out of step** (names only) | Readers built, no key on the host: `GUARDIAN_API_KEY`, `NYT_API_KEY`, `BALLDONTLIE_API_KEY`, `SYNOPTIC_TOKEN`, `OPENWEATHERMAP_API_KEY`, `WEATHERAPI_KEY`, `VISUALCROSSING_API_KEY`, `XWEATHER_CLIENT_ID`/`_SECRET`, `MASSIVE_API_KEY`, `EODHD_API_KEY`, `API_NINJAS_KEY`, `GRIDIRON_API_KEY`, `MYSPORTSFEEDS_API_KEY`, `THESPORTSDB_KEY`. Key present, data shown nowhere: `TIINGO_API_TOKEN` (licence), `TOMORROW_API_KEY` (24 h), Alpaca news (terms unread), `NASDAQ_DATA` (no reader yet: nasdaqlink queued). Key present, reader idle: `FINNHUB_API_KEY` (asked only for names with a Nasdaq date). Wrong name: `api-quotas.ts:44` looks for `ALPACA_KEY`, the readers use `ALPACA_KEY_ID`. Dead readers kept: Metaculus, ESPN, Binance, Wikipedia polls (gated hosts). The catalog says BALLDONTLIE and Synoptic keys are saved; the host says not found | Coverage the owner believes exists does not |
| D14 | **Refusal bookkeeping** | The gate's own made-up 403 is stamped as a new refusal (W9); CoinDesk's reader stopped itself 40 hours ago and waits 7 days though the host answers; OECD silent 4 days; three refused hosts are still read (Cboe, OCC, Iowa mesonet: open owner decision); `www.nasdaq.com` RSS is read while `api.nasdaq.com` is gated (open) | Dates on the page are wrong; paused readers do not come back |
| D15 | **Snapshot jobs need a git push** | Under $10, Explosive and macro copies are refreshed by committing a file from a workflow; `/api/snapshot` is not a machine route, so the family lock would shut a scheduler out | The fallback copies age whenever Actions is down; a store in the database would not |

---

## 3. Unused value: what we hold and the joins not yet made

Ranked by expected value over effort. Every one is a new registered test before any reading is shown as more than "untested".

| # | Join | Inputs already held | Status today | First test |
|---|---|---|---|---|
| J1 | **Filing day × price reaction** (drift after results, by surprise in revenue growth and margin against the company's own past) | revgrowth set: 175,088 company-quarters with acceptance times, failed filers included; long closes; Marketstack and Tiingo bars as they fill | Not joined anywhere. Blocked only by the missing CIK-to-ticker link (D7) | 1, 5, 20 and 60-session return after the acceptance time by surprise fifth; survivors-only stated until the Tiingo sample is in |
| J2 | **Insider buying × short interest × days to cover** | Form 4 (display only), FINRA short interest (6 reports), daily short volume | Shown side by side, never combined | Open-market buys by officers in names in the top short-interest fifth; needs Form 4 history kept, not 12 newest (a store change) |
| J3 | **Marketstack as the second price source** | 2,578 listings priced, splits and dividends | Unused | Not a test: the cross-check and the fallback for D4 and D12; turn `fill` on after the accuracy check |
| J4 | **Options × dated events beyond earnings** | implied move, chains for 60 names, FDA advisory dates (sector level), halts, news event chips (lawsuit 62, launch 24, M&A 13, FDA 11) | Joined for earnings only (explosive4, catalyst size) | Does the implied move before a tagged event cover the realised move? Small N: descriptive first |
| J5 | **Halts × what followed** | halts kept in `estimates` since late November | No study | Return and range after resumption by halt code; descriptive |
| J6 | **Fund flows × coin price** | three flow sources, coin closes | Shown beside price, weight is null | Next-day and 5-day return by flow fifth; first choose the record source (M6) |
| J7 | **COT positioning × commodity price** | CFTC series in `observations` with honest release times | Joined only in an offline script (sig-19) and one feature | The shortages builder owns commodity scoring: hand it the feature rather than build another |
| J8 | **Listing events × everything** | `listing_events`, listing flags (deficient, delinquent, bankrupt) | Chart markers only; flags keep no history | A deficiency flag is a known reverse-split and dilution tell: feed the dilution builder |
| J9 | **Cross-venue bet trades** | `bet_trades`, 29,582+ rows | Unused | Belongs to betstrades (queued) |
| J10 | **Coverage, said vs happened, per data source** | `estimates` 22,517 graded | By model only | Which input family's absence predicts a miss: ops value, cheap |

Also unused and cheap: the 14 FRED vintage series (first print against revised) for the macro surprise cards; `bet_media_log` (240 pairs awaiting labels); `price_checks` (kept only when a page is open).

---

## 4. Gaps the builders reported, with the cheapest lawful fix

"Lawful" here means: an issued key the owner already holds, a public file from the body that owns the data, or a host that has not refused us and whose terms a builder has read. Nothing below routes around a refusal.

| Gap | Reported by | Cheapest lawful fix | Cost | Decision |
|---|---|---|---|---|
| **Analyst consensus** (none since the Nasdaq refusal on Dec 8) | insights, sentiment3, screener3, dataaudit M11/M12 | (a) Free, already possible: consensus is not replaceable for free, but the "beat" half is: the company's own record from SEC first-filed figures against its own trend (the revgrowth set). (b) Alpha Vantage `EARNINGS` and `OVERVIEW` on the existing key: 25 a day, 20 already spent on the calendar, so about 5 names a day; display terms unread. (c) Finnhub recommendation trends on the existing key: the code header says its terms forbid redistribution: owner reads terms. (d) Paid: Finnhub or FMP estimates tier, or Benzinga ratings (price not public) | (a) 0; (b) 0 but thin; (d) roughly $30 to $100 a month, to be quoted | Owner: (b) terms, or pay, or accept "not read" in words |
| **Independent news for small stocks** | sentiment3, media3 | Alpaca news API on the existing key (per ticker, with history): reader exists, shown nowhere because its display terms are unread. SEC 8-K item codes and press-release exhibits through the deployed reader (public domain) give dated events for every filer | 0 | Owner: read Alpaca's news terms. 8-K items: build (catalysts4 or media3) |
| **Independent news for bets** | betsmedia3, owner screenshot | Add the two missing keys (`GUARDIAN_API_KEY`, `NYT_API_KEY`: free developer keys, readers built). Government feeds already on. Trade press off on terms | 0; paid option Event Registry $90 a month | Owner: add two keys; decide paid |
| **Social and public attention** (reddit, StockTwits, X, Google Trends, Wikipedia views all refused or need an agreement) | sentiment3 | Do not replace. Lawful proxies already held: coverage acceleration, FINRA off-exchange share for retail-heavy names, options call share, Mastodon tag counts, Hacker News. Say "public attention: story counts only" on the page | 0 | None: stays refused |
| **Halts** (shown, never studied; "disabled with reason" on chart chips) | charts2, insights | Data exists (Nasdaq Trader halt feed, kept in `estimates`). Fix is a proper dated table with halt code and resume time, back-read from the same public feed's history files, then J5 | 0 | Build (stage C) |
| **FDA calendar** (advisory committees at sector level only; no decision dates) | catalysts4, charts2 | No free lawful list of decision dates exists. Cheapest: ClinicalTrials.gov primary completion dates (reader exists, free sweep) + openFDA approvals as outcomes + 8-K mentions of a goal date parsed from filings (public). Label as "from the company's own filing" | 0 | Build under catalysts4; this plan only supplies the 8-K event store |
| **Borrow fee, fails to deliver** | sentiment3, squeeze | Fails to deliver: SEC publishes twice-monthly files (public domain; sec.gov is refused from this machine only, the deployed reader may read it). Borrow fee: no free lawful source; Interactive Brokers' public file needs an account's terms | 0 for fails; borrow fee paid | Build fails reader (stage C); borrow fee stays "not available" |
| **Intraday bars** | charts, swing, explosive forward | Marketstack Professional includes IEX intraday for US names (already paid; its real-time endpoint answered stale in the probe, intraday not yet probed). Alpaca IEX bars on the existing key (200 a minute) are the cheaper path for a short list | 0 extra | Probe on the deployed server (integrator); then a 5-minute store for about 200 watched names |
| **Survivor-free history** | advantage map, explode research | Tiingo is filling: 396 of 2,400 at the free pace | $30 for one month finishes it | Owner (already open) |
| **Futures curve history** | shortages | Past curve shapes cannot be rebuilt free. Start keeping the daily curve now (dated rows instead of an overwritten copy) | 0 | Build (stage B snapshots) |
| **Earnings-date history** | catalyst size, earnings-beat grading stopped | The calendar keeps the next date only. Keep each dated reading (snapshot); for the past, 8-K item 2.02 acceptance times are the true dates | 0 | Build (stage B, C) |

---

## 5. The upgrade plan, ranked and staged

### What other builders own (not rebuilt here)

| Builder | Owns | Boundary with datafound |
|---|---|---|
| dataaudit (running, patch B) | display fixes incl. M1 "a verdict older than 36 hours says so" in `sources.tsx`, `row-status.ts` | datafound-a supplies the one age registry and the health block; it does not edit dataaudit's rows. If both touch `sources.tsx`, datafound rebases onto it |
| dbapi2 (queued) | database health block, indexes, integrity check, per-host budget "used / allowed", route timings | datafound-a adds only the dataset registry and the unified budgets list as data; dbapi2 keeps the database internals. Retention stays "list, delete nothing" |
| tiingoresearch, historylab (queued) | studies on the Tiingo and Marketstack histories | datafound gives them the security master, the adjusted-close reader and the feature table; runs no study of theirs |
| nasdaqlink (queued) | the Data Link key reader | none |
| dilution (queued) | share-count record and offering risk | datafound-b gives it a bounded, split-aware share-count series and listing flags with history |
| media3, sentiment3, betsmedia3 | news sources, outlets, stance | datafound-c's 8-K event store is offered to them; no news reader built here |
| screener3 | the screener table | reads the feature table instead of SQL RSI on raw rows |
| models5, catalysts4, shortages | models | consumers of the feature table; datafound changes no model's numbers. Moving a model onto the shared table is that model owner's registered change |
| plainread | wording kit | the Data status page uses its `src/lib/plain/` kit if on main at delivery, else plain strings |

### Stage A: know when data is wrong or late (`datafound-a.patch`)

Benefit: ends silent staleness (D2, D3), gives the owner one page that says in plain words what is fresh, what is late and what is missing. Cost: about 1 migration (additive), no new outside request. Risk: low; a new red on the header where the site said green. Owner of the work: datafound.

1. **One dataset registry** (`src/lib/data-status/registry.ts`): every stored dataset in section 1 as a row: id, plain name, store, how to read its newest time (a small SQL or kv probe), the age it may reach (market-calendar aware: "one session", not "24 hours"), its coverage denominator, who uses it, the source and licence line. A test fails when a migration adds a table or a `feed:` family that has no registry row (same idea as the existing `feed-max-age` test, widened to tables, kv blobs and the per-coin template keys).
2. **Checks per dataset**: freshness (age against the rule), coverage (how many of the denominator have a row for the newest period), validity (a few fixed rules each: no negative price, no future-dated row, no day-on-day jump over a bound without a stored split, share ratio bounded, no duplicate key). Run as one collector step with a small time budget; results in a new table `data_status` (dataset, checked_at, state, age, coverage, findings) so the history of each dataset's health is itself kept.
3. **Dead-man checks inside `/api/health`**: the age of the daily check, the source watch, the feed monitors, the quality report, the saved copies, the macro snapshot, the Marketstack run and the data-status step itself become checks. Proposed: they turn the header amber at once and count toward 503 only after the owner agrees (decision A1), because a 503 today would be permanent until Actions is fixed.
4. **Header alarm**: the existing dot and feed chip read one combined state; a stale verdict is shown as stale first ("daily check has not run since Dec 8"), never as its old colour.
5. **Data status page** (a view inside the existing Sources tab, not a new tab: nav2 owns the tab list): one row per dataset in novice words: what it is, "fresh / late / stopped / waiting for a key / refused", newest date, how much of the market it covers, what on the site depends on it, and what to do (nothing; owner step; wait). Folds for the detail. Includes the **request budgets on one page** (both quota systems and Marketstack units as one list; fixes the `ALPACA_KEY` name) and the stored-and-unused list.
6. **Scheduling stopgaps that need no new account** (D1): (a) the data-status step and the daily check become collector steps with their own "once a day" due rule, so they run under any trigger, not only a workflow; (b) the source watch likewise (`?quiet=1` logic) ; (c) the saved copies move into kv written by the collector, with the committed file as the last fallback (D15); (d) `collect-local.sh` is not edited by this patch (it is outside the repo): the report gives the integrator the two-line change (drop the five dead lane calls or switch lanes on; add the health check and fallback call).

Not in A: changing any feed's cadence, any deletion, any new host.

### Stage B: one identity, one close, one feature table (`datafound-b.patch`)

Benefit: fixes D4, D7, D8 at the root, removes the cause of W1, W2, M16, M21, M23; gives models5, sentiment3, catalysts4, shortages and the evidence block one table to read. Cost: 1 to 2 additive migrations; no new host (OpenFIGI is optional and keyless: decision B2). Risk: medium: a shared table that is wrong is wrong everywhere, so it ships beside the old paths with a comparison report, and no model is moved by this patch.

1. **Security master with history** (`securities`, `security_ids`, `security_events`): one row per security with a site id that never changes; dated identifier rows (ticker, exchange, kind, CIK, Marketstack symbol, Tiingo ticker; FIGI column left empty until B2); built from the listing master, the SEC ticker file (one cache instead of four), Marketstack's and Tiingo's directories and `listing_events`. One module for symbol spellings per vendor (`symbols.ts`: `toYahoo`, `toSec`, `toAlpaca`, `toMarketstack`, `toPage`) with the 27 inline conversions left in place but tested against it (owners migrate later). Ticker changes paired on CIK as well as name. Universe lists become views of the master ("$1B list as of 11-29" is a dated membership, so the four counts on four pages become one count with a date).
2. **Adjusted close, one reader** (`closeSeries(security, from, to, basis)`): raw from the record store, factors from `price_adjustments` and Marketstack splits and dividends, three named bases (raw, split-adjusted, total-return) and the store each day came from. System of record proposed: `closes_daily` raw + factors (decision B1). Ships with a nightly comparison against `screen_days` and Marketstack that lists disagreements; consumers are not moved here.
3. **Point-in-time snapshots**: a generic `snapshots` table (dataset, key, known_at, body hash, body) with a write helper that stores a new row only when the content changed; switched on for the stores that today overwrite what a test will later need: earnings calendar, short interest per report, analyst and target readings when they return, share counts, the futures curve, listing flags, fund flows, the universe membership. Fixes the `features_daily` known-at to "newest known-at of the inputs" and makes the look-ahead check real (D8). SEC live path: keep `filed` and accession per value alongside the restated one (additive kv shape; no reader changes).
4. **Feature store v1** (`asset_features_daily`: security, day, feature, value, basis, input store, known_at, version): one module `src/lib/features/` with ONE definition each of returns (1, 5, 20, 63, 252), 12-1 momentum, SMA 20/50/200, RSI-14 (Wilder; the plain-mean variant kept as a separately named feature because two live models use it), ATR-14 (both named variants), realised volatility 20/60, relative volume 20/50, dollar volume 20, gap, distance from the 252-session high (closes; highs as a second named feature), Bollinger width. Written nightly for the scan universe from the one close reader. A parity test per existing implementation (the 6 ATRs, 8 relative volumes...) states for each whether it equals a named feature or differs and by how much, on fixtures. That table of differences is the deliverable that lets each model owner switch with a registered, reviewed change instead of a silent one.

### Stage C: fill the history and make the joins (`datafound-c.patch`)

Benefit: turns stored-and-unused data into tested readings. Cost: SEC requests through the deployed reader within its existing pace; Marketstack units inside the existing caps; register entries before any outcome. Risk: research risk only (most joins will not pass; each says so). Owner: datafound for the stores and J1/J5; the named builder for the rest.

1. **Backfills**: CIK-to-security links for the 10,567 revgrowth filers; 8-K item events (2.02 results, 3.02 unregistered sales, 5.02 officer changes, 1.01 agreements) with acceptance times from the SEC index files (deployed reader); Form 4 history kept per filing instead of the 12 newest; SEC fails-to-deliver files; halt history with codes; short-interest reports kept past six where FINRA's files still serve them; `screen_days` rewritten never: the adjusted reader covers old rows.
2. **Joins, each registered first**: J1 filing day × price reaction (this builder); J5 halts (this builder, descriptive); J2 insider × short interest (this builder builds the joined store; squeeze owner decides its use); J6 fund flows after the record source is chosen; J7, J8, J9 handed to shortages, dilution, betstrades as stores.
3. **Marketstack put to use**: accuracy check as soon as 200 histories are stored; `fill` on; second-source fallback for the scan when Yahoo fails a session (decision C1).
4. **Retention and size**: a measured size-per-store list on the Data status page, projected size of the two bar stores, and a proposed rule per unruled store. Deletes nothing (owner decision per rule; dbapi2 holds the same line).

### Later, or owner steps

- **Scheduling that does not depend on one runner** (D1). Options, cheapest first: (1) fix GitHub billing or make the repo public (owner has said yes; only the owning account can do it); (2) Vercel cron on the Hobby plan allows daily jobs only: the two existing entries could become more daily entries at different hours (each calling the full tick path incl. bets), which still is not half-hourly; (3) Vercel Pro ($20 a month) allows per-minute cron: the cleanest single fix; (4) a second free external scheduler needs a new account: owner decision. Whatever is chosen, stage A's dead-man checks make the next outage visible within the hour instead of after five days.
- Lanes: either switch them on (the shadow week never ran: "0 windows") or delete the five calls. Integrator and owner.

### Order and why

A first: everything after it is only trustworthy if a failure shows. B second: identity and the close are inputs to every model the other ten builders are changing today; the longer the wait, the more private copies get written. C last: it needs B's links.

---

## Owner decisions this plan raises

| # | Decision | Default if no answer |
|---|---|---|
| A1 | May a dead once-a-day job turn `/api/health` to 503 (and the header red), or amber only? | Amber only |
| A2 | GitHub: fix billing or change visibility from the owning account (already said yes; needs the owner's own sign-in) | Stopgap stays |
| A3 | Vercel Pro ($20 a month) for real cron, so collection no longer depends on the Mac | Not bought |
| B1 | System of record for a daily close: `closes_daily` raw + stored factors, Marketstack as the cross-check and fallback | Proposed as stated |
| B2 | OpenFIGI (keyless, public, 25 requests a minute without a key) to add FIGI to the master; a new host | Left out |
| C1 | Marketstack as the scan's fallback when Yahoo fails (shown with its source named) | Cross-check only |
| C2 | Marketstack: keep paying while it is unused until stage C, or pause (already open from insights) | Keep |
| C3 | Tiingo $30 for one month to finish the survivor-free sample (already open) | Free pace |
| G1 | Alpaca news display terms; Alpha Vantage display terms; add `GUARDIAN_API_KEY` and `NYT_API_KEY` (free) | Not shown / not added |
| G2 | Analyst consensus: pay for a source, or show "not read" in words | "Not read" |
| R1 | Refused hosts still read (Cboe, OCC, Iowa mesonet) and `www.nasdaq.com` RSS (already open from feeds5 and sentiment3) | Unchanged |

## Not verified in this phase

- No row count was read from the database; counts are the status routes' own. Tables that print none ("not printed" above) are unmeasured.
- Database size today is unknown (last measured Dec 8).
- "Stored and unused" was established by searching the code for readers at 7d12a25; a reader added by a running builder's unmerged patch would not be seen.
- The size of the packed bar stores at completion is an estimate not attempted here.
- The QVCG share-count cause is inferred from the pairing code, not traced on the filing.
- Whether Vercel's plan is Hobby is inferred from the 300-second limit and two daily crons.
