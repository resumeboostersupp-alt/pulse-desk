# pipeline5 audit (2026-12-21)

Branch `builder/pipeline5`, cut from main 3b3698d7 (tabs20 merged, so `src/lib/learn/price-screen.ts` is on main).
No migration, no new outside host, no new key, no register entry (no new signal or test of an edge; the live-price
screen is a data rule, like tabs20's). `research/register.json`, `src/lib/test-ledger.ts`, `package.json` and
`src/lib/changelog.ts` are untouched (the first two are changed by accuracy2 and learn6): the changelog lines are at the
end of this file. New tests run through `scripts/pipeline5-suite.test.mjs` (the pipeline4 suite pattern).

| patch | commit | what the owner can now trust |
|---|---|---|
| a | `pipeline5 a: ...` | A stock page never shows a stale or impossible Marketstack "real-time price"; the nightly cross-check also covers coins, currencies, futures and dividends |
| b | `pipeline5 b: ...` | The symbol file, every-US-listing file and world listings are two weeks fresher (the first scheduled rebuilds, diffed) |
| c | `pipeline5 c: ...` | No placeholder or unit-step close from Marketstack's history reaches the closes table graders and charts read |

## Evidence read first

- Reconcile, three runs: 2026-12-20 21:20Z and 21:31Z (workflow_dispatch, runs 50681492063 and 50682586940) and one
  run made here at 2026-12-21 01:06Z inside the write window (cron secret, `GET /api/collect?only=reconcile`). The
  last: close 5,246 compared / 0 apart; day change 5,236 / 0; close vs Marketstack 469 / 0; index day change 4 / 1.
- The one kind still apart is **^HSI +0.61% on the board vs +0.23% in the overnight backdrop**. pipeline4 fixed the
  backdrop's base at its source (the one-session previous close), and tabs19 showed the board is right. The backdrop in
  the store is still Friday's: after-hours only reads on weekdays. Nothing more to fix; the first weekday read (Monday
  2026-12-21 after the Asia close) replaces it. **Integrator:** read `?only=reconcile&read=1` after the 06:33Z run on
  Tuesday 2026-12-22; ^HSI should be within 0.3 points.
- `/api/health` (detail, cron secret) `stuck` block, 01:07Z: one item only, world-holidays (Mumbai, list ends
  2026-12-31). NSE still publishes 2026 only (lists1 read it on 12-20); the weekly job merges 2027 when NSE publishes.
  Correctly red; nothing to fix here. All 35 tabs in `tabFreshness` are within their cadence.
- The daily data-quality report (kv `data-quality`, 00:01Z): BTC, ETH, SOL against Coinbase within 0.04%; EUR/USD,
  GBP, JPY, CHF ECB rates inside Yahoo's day range; five stocks against Alpaca within 0.09%. These were checked once a
  day but never in the nightly cross-check, its issues or Data status's reconcile block.

## a1. The live-price screen (tabs20's side finding)

AAPL's phone page read "Marketstack real-time price $21,770.00 ... 226 days ago". Cause: `marketstackLive`
(marketstack.server.ts) showed whatever `/v2/stockprice` answered and only marked it "older than the intraday bar".
The same endpoint answered a seven-month-old trade on the 2026-12-12 probe.

- `src/lib/ms-live-screen.ts` `screenRealtime`: left out when the trade has no time, is over 4 days old (a Friday trade
  read on a holiday Monday night stays in), or sits more than 25% from the bar read beside it (or the page's price).
- Wired at ingest in `marketstackLive`: a left-out answer is never shown, never stands in as the line's price when no
  bar came, and goes to `ingest_quarantine` (dataset `ms-live`, reason `guard live-price: <why>`), so Data status counts
  it by guard. The payload carries `realtimeLeftOut` with the reason; the page adds no words.
- A copy kept in kv `ms-live:<SYM>` (ten minutes) is screened again on read (`screenKept`).
- Failing first: the new ingest test against the old marketstack.server.ts returned
  `{ price: 21770, at: '2026-05-06...', behind: true }` as the shown real-time price; with the screen, `realtime` is
  null and the bar (337.98) still shows.

## a2. The nightly cross-check, widened (item 1)

`src/lib/reconcile/wider.ts` (pure) and `reconcile.server.ts` `wider()` (store reads only, no outside request):

| kind | copies compared | tolerance |
|---|---|---|
| coin-close-second-source | Yahoo's daily close against Coinbase's candle (kv data-quality) | 0.5% |
| fx-second-source | the ECB reference rate against Yahoo's day range (nearest end; the ECB fixes at 14:15 CET) | 0.5% outside the range |
| futures-second-source | the Commodities/Futures tabs' last daily close (kv feed:commod-prices) against Marketstack's stored price for the same New York session (marketstack_asof) | 3% (Marketstack does not name its contract month: Brent and coffee read 2.5% apart on 12-18) |
| dividend-amount | the Dividends tab's last payment against Marketstack's stored dividend on the same ex-day | 1% |

- A data-quality report older than three days is not compared (a note says so).
- Aluminium is left out of the futures kind (Marketstack's is not the COMEX contract; commodities4); the Commodities
  overview's own line still names it.
- `commodity-second.ts` now exports `secondPairsOf`/`secondPairs` (the same-session pairing), which both the overview's
  line and the reconcile use; the line's output is unchanged (commodities4 tests pass).
- New kinds appear on Data status and in reconcile issues with no other change (both read the kinds generically).
- Expected first run (from the stored copies read above): coins 3 compared / 0 apart, currencies 4 / 0; futures about 9
  / 0 (the 2.5% gaps are inside 3%); dividends: not readable from here (no route returns marketstack_dividends rows).
  **Integrator:** after deploy, in a write window, run the reconcile once and read the four new kinds.

## b. Repo-file rebuilds committed (item 3)

`repo-files.yml` run 50695084779 (2026-12-20 23:31Z, all four jobs green). Each artifact diffed against main:

| file | before | after | committed |
|---|---|---|---|
| listed-directory-data.ts | 13,270 listings (built 12-06) | 13,274 (built 12-20) | yes |
| every-stock-data.ts | 1,056 | 1,056 (one ETF reclassified) | yes |
| world-listings-data.ts | 10 exchanges: 80/95/80/97/100/76/40/100/100/50 | same counts, ranks refreshed | yes |
| world-holidays-data.ts | | same days (NS block moved, comment) | no: nothing changed |
| more-coins-data.ts | 33 Coinbase products | 21 (-36%) | **no: shrinks more than 2%** |
| venue-coins-data.ts | 71 | 42 (-41%) | **no: shrinks more than 2%** |

Both coin builds keep only coins with a 24-hour dollar volume over a bar (more-coins: $250,000, MIN_USD_VOLUME) and
drop coins already on the board; the run read on a Sunday (18:31 New York time). I did not check which rule dropped
each coin. The kept lists stay. **Owner/integrator:** either rebuild the coin lists on a weekday, or let the build keep a
coin already on the list unless it is delisted (a builder change, not made here).
Tests over these files (symbols, listed-directory, every-stock, world-exchanges, symbol-master, screener3, guards,
lists1-scan-lists, freshness, feeds3/4, stream tests): pass, normally and under clock-ahead.

## c. Guards on the ingest paths (item 2)

pipeline4's own call-site list is now all wired or explained: universe-wide price step (lists1), the universe lists'
security kind (lists1), Undervalued's short share (tabs20), short-interest (no share count to guard; lists1). Ingest
paths that write prices, and their guard now:

| path | writes | guard |
|---|---|---|
| company-fundamentals.server.ts | SEC share counts | share-count, share-step (pipeline4) |
| dividends.server.ts | dividends view | special-as-regular, yield (pipeline4) |
| universe-wide.server.ts | universe_names closes | price-step (lists1) |
| marketstack.server.ts storeEod | marketstack_eod | the door's EOD_BAR shape (pipeline3) |
| marketstack.server.ts stepFill | closes_daily (graders, charts) | door shape + **tabs20's price screen (new)** |
| marketstack.server.ts marketstackLive | the stock page's live line | **live-price screen (new)** |
| catalysts5 export, Screener merge | export bodies, Screener packs | tabs20's price screen |
| closes-daily.server.ts, ledger.server.ts | closes_daily, ledger | the door's DAILY_CLOSE / PRICE_POINT shapes |
| day-listing.server.ts noteDayQuotes | kv day-quotes | none; no bad row on record (5,246 closes agree store to store), so no guard was written for it |

- `src/lib/fill-screen.ts` `screenFill`: the registered screen (same constants, version 1) on the listing's whole stored
  history before the fill writes. Tested on tabs20's real rows (AKTS $0.0001 closes; TOVX 6.06 to 85,098.81 on no
  volume): left out with `guard price-screen: <kind>`; a normal series passes untouched.
- Rows the fill already wrote are not rewritten. **Integrator** (read only):
  `select count(*) from closes_daily where source = 'marketstack-eod' and close <= 0.001;`

## Checks (real exit codes)

| check | result |
|---|---|
| pipeline5, reconcile, marketstack, marketstack-live, ms-realtime, ms-explorer, commodities, commodities4, price-screen, test-list, reconcile-issues, pipeline5 suite | 0 failures, normally and under scripts/clock-ahead.mjs |
| Tests over the committed repo files (listed above) | 0 failures, both runs |
| CI | see the hand-back |

## Skipped or deferred (one line each)

- Item 4, amber read times on every tab: the server-side tab freshness already reads 35 of 35 tabs within cadence and
  shows on Data status; a per-figure audit needs the deployed pages (no browser from this Mac, Live check not
  dispatched), and touching many tab components overlaps accuracy2's market files. Deferred.
- Item 5, agreement lines on each tab: the second sources now run nightly in the cross-check (coins, currencies,
  futures, dividends, stocks), with issues when apart; a line on every tab adds words without a decision while they
  agree. Commodities (commodities4) and stock pages (the Marketstack line) keep theirs.
- An index-level comparison against Marketstack's index series: Marketstack names indexes by its own ids, and a
  wrong mapping would open false issues; not built.
- A guard for kv day-quotes: no real bad row to build it from.

## Changelog lines (for src/lib/changelog.ts, one release)

- fix: A stock page no longer shows Marketstack's "real-time price" when that trade is more than four days old, has no time, or is far from the price beside it (AAPL showed $21,770.00 from 226 days ago), so every live price on the page is a live price.
- data: The nightly cross-check now also compares coin closes with Coinbase, currency rates with the ECB, futures closes with Marketstack and each stock's last dividend with Marketstack, and opens an issue when any is apart.
- data: Closes filled from Marketstack's stored history are screened first, so a placeholder or wrong-unit price can no longer reach a chart or a graded record.
- data: The exchanges' symbol file, the list of every US listing and the world listings are rebuilt from the 2026-12-20 scheduled run.
