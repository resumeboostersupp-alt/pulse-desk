# e2e1: data and formulas end to end, round 1 of 20 (2026-12-24)

Owner, 2026-12-24: "upgrade our data and formulas 20 times from end to end and implement any upgrades and fixes focusing
on the weaknesses each time." This round mapped every pipeline the site has (research/e2e1/pipelines.md, 24 of them).
It then traced the four that carry the most shown numbers from the source to the page: prices, the Kalshi list, the
Polymarket list and the nightly stock scan. It also traced the parts of the directory, the Fed H.10 check and the daily
health check that those four feed.

How it was checked:
- The code was read hop by hop, with three read-only tracing passes, one each for prices, bet lists and the scan.
- The stored shapes in the repo were replayed on PGlite: the test files' Kalshi and Polymarket answers, the formulas2
  SITM rows, and seeded price_points, kv and screen_days rows.
- No live route was read. The plain curl of `/api/version` and `/api/health?detail=1` at 17:30Z, inside the database
  window, was refused by this session's permission check, so no figure here was compared against the deployed site. See
  "Not verified".
- No outside host was asked. Every test ran with scripts/no-real-fetch.mjs loaded.
- No model, pass bar, verdict or scored entry was changed, and nothing was re-scored.

One register entry was added in its own commit, before the code: 2026-12-24-e2e1-polymarket-unknown-fee (upgrade 1). It
has a test-ledger row, and its expected answer was written first.

What the owner can now trust:
- A Polymarket question whose fee is unknown is no longer treated as free.
- An opened Kalshi question shows the same day move as its list row.
- The stake calculator charges the fee the board charges.
- Bet volumes read one way.
- The Fed noon-rate and BTC cross-checks finally compare something.
- The Live tiles show the day's move after the close.
- The Screener's RSI is the RSI the test scored.
- A missing company size sorts last.
- A wide-scan pause ends at New York's midnight.

## Hops traced, and where values broke

### 1. Prices (Yahoo, Coinbase, Kraken to price_points, the boards, Live and the market page)

Hops:
- lanes.ts "prices";
- ledger.server.ts collectPrices: ingest/door.ts PRICE_POINT, then price_points with `on conflict do nothing` on
  (symbol, at);
- market.functions.ts scoredBoardQuotes, then sparkMap, quoteOf or coinbaseBars;
- the page board through quoteWide, coinbaseDay, krakenDay and futuresPriors;
- the Live path through live-monitor.functions.ts readSpark, stream-client.ts, live-bridge.ts stateOfQuote, live-hub.ts
  mergePrice and changeOf;
- the figures in desk-figures.ts and tab-extras.ts;
- the pages: live-top.tsx and desk.tsx.

Where values broke:
- **Live stream base (fixed, upgrade 7).** live-bridge.ts took a base from every Yahoo tick. After the close and
  overnight, Yahoo measures its change from the session's own close. For a settled future it measures from the same
  session's last trade. desk.tsx already kept the poll's previous close for both cases (its own comment: AAPL read -0.08%
  on Stocks and +1.04% on Live). The Live list path did not.
- **The Fed H.10 noon check (fixed, upgrade 5).** It asked price_points for "EURUSD", but the collector stores
  "EURUSD=X". The figure never had a site value.
- **The BTC agreement monitor (fixed, upgrade 6).** It asked for "BTC-USD@coinbase", but BTC is stored as "BTC-USD". The
  check never ran.
- **Coinbase-only coins (TON) (patch, upgrade 11).** They were stamped at the daily candle's start, 00:00 UTC. With the
  (symbol, at) key, only the first read after midnight was stored, and it was stamped up to 24 hours before it was read.
  The fix is in market.functions.ts, which is weak7's file, so it is a separate patch.
- **Not fixed: one coin, three change bases.** The board uses since-00:00-UTC for Yahoo and Kraken coins and 24 hours for
  Coinbase-only coins. The Live tiles and stream use 24 hours. The board header says so, but BTC on the Today strip and BTC
  on a Live tile differ. This is a design choice that needs an owner answer (question 2).
- **Not fixed: a failed change can show as 0.00%.** desk.tsx opens a market with `change ?? 0` (lines about 1751 and
  3319) until the live print arrives. models1 is changing desk.tsx this round, so this goes to next round.
- **Not fixed: futures on the Live poll.** live-monitor.functions.ts uses chartPreviousClose, not futuresPriors. Upgrade
  7 covers the stream, but the poll alone still reads Yahoo's base for a future. Next round.
- **Checked and correct:**
  - changeOf guards a zero or missing base;
  - the bp conversions in yield-change.ts;
  - the door rejects a 1970 or future asOf;
  - holdings split adjustment;
  - America/New_York sessions and half days;
  - sorting drops price 0 and non-finite changes.

### 2 and 3. Kalshi and Polymarket lists (exchanges to bets, the board, the gaps list and the opened question)

Hops:
- ledger.server.ts runBets, then bets.server.ts refreshBets, kalshiBets and polymarketBets, through the bets-guard.ts
  pacer;
- the parse in bets.ts: fromKalshi, fromPolymarket, quoteOf, polymarketFeeRate and applySeriesFees;
- cleanBets, then the bets upsert (seen_at);
- the figures in bets-board.ts (dollarsDay, spreadAfterFees, crossGap) and bets-strategy.ts (legFee, pairBest);
- the routes and server functions: bet-detail.server.ts and bets-board.server.ts BOARD_SQL;
- the pages: bets.tsx, bet-card.ts, bet-board.tsx, bet-gaps.tsx, bet-detail.tsx and bet-mismatch.tsx.

Where values broke:
- **Polymarket fee (fixed, upgrade 1, registered first).** A market with fees on and no readable rate was stored as fee 0,
  a free market. Every reader charges an unknown (null) rate at the 5% ceiling.
- **Kalshi day move (fixed, upgrade 2).** The opened question measured it from a price that can be a last trade inside
  the quote. The list measures mid against mid (dataaudit3 B2).
- **Stake calculator (fixed, upgrade 3).** It charged Kalshi 0.07 whatever the series (0 or 0.035 are stored), and an
  unknown Polymarket fee nothing. Its break-even used the unrounded fee while "If wrong" used the rounded one.
- **Volume words (fixed, upgrade 4).** One row read 999,600 as "1000K" and 1,450 as "1K", beside the 24-hour figure's
  "1.4K".
- **Chance words (fixed, upgrade 4).** bet-mismatch showed 0.9996 as "100.0%" while the lists show "over 99.9%".
- **Not fixed: the board's 20,000-row cut.**
  - BOARD_SQL and MOVER_SQL order by `volume_day`, which is contracts on Kalshi and dollars on Polymarket. Past 20,000
    rows, a $300-a-day Polymarket market can fall off while a $4-a-day Kalshi one stays.
  - The right fix orders by dollars a day, the board's own dollarsDay. That needs an additive expression index to keep
    the plan off a full sort (bets-board.server.test.ts asserts the index plan).
  - Whether the cut bites live needs a row count in the window (`capped` in the board's answer). Next round, with a
    migration.
- **Not fixed (suspected):**
  - fromKalshi has no fallback to the older integer-cent fields;
  - the far close date reads the UTC day (closesText);
  - cleanBet keeps the sizes of a crossed book;
  - the live Polymarket quote drops the outcomePrices fallback.
  - None is confirmed on stored answers, because the repo stores no exchange replies outside the tests. Corpus-first:
    they wait for a stored corpus.
- **Checked and correct:**
  - every price is held as 0 to 1 from the `*_dollars` strings;
  - quoteOf is applied the same way on every path;
  - the gaps SQL guards (two-sided, at most 10c wide, read within 2 h of each other);
  - kalshiOrderFee rounds up an order;
  - the as-of stamps.

### 4. Nightly stock scan (Yahoo spark to screen_days, closes_daily and the Screener)

Hops:
- lanes.ts "scan" and "scan wide";
- ledger.server.ts recentBars (v7 spark, 2y, closes only);
- pipeline10 fillDropped, then datacheck2 onStoreBasis;
- screens.ts sessionMetrics;
- screen_days, then the screen-board, spikes and screen-all history (screen-all.server.ts computeHistory);
- screener-every.server.ts;
- the pages: screener-table.tsx, screen-all.tsx and live-now.tsx.

Where values broke:
- **RSI (fixed, upgrade 8).**
  - The Screener's RSI was the simple average of the last 14 changes. The Signal card (indicators.ts rsi) and the register
    test the "RSI under 30" preset cites (2026-12-06-indicator-direction-baselines) use Wilder's.
  - On a run of 60 gains then 14 small losses, the Screener read 0 and Wilder's reads 73.3. The preset would have listed
    that stock as oversold.
- **Size sort (fixed, upgrade 9).** A company with no size came in as cap 0 and sorted as the smallest of all, not last.
- **Wide-scan pause day (fixed, upgrade 10).** The pause was keyed to the UTC date in a variable named nyDay. A refusal at
  17:00 New York un-paused at 19:00 the same evening. A refusal after 19:00 EST kept the next session's whole after-close
  pass paused.
- **Not fixed: rows outside the scan.** These every-stock rows count z and the 3-month flags in stored bars
  (screener-every.ts metricsAt), not NYSE sessions as the scan has since pipeline7. A gap anywhere in the window shifts the
  figure. Next round, with a stored pack corpus.
- **Not fixed: two volume formulas.** The "Volume x usual" column mixes the spikes figure (20 bars, zeros counted) and the
  pack figure (15 or more of 20, zeros dropped). Next round: pick one and register nothing, because the column is display
  only.
- **Not fixed: the spikes step.** It drops a whole bar when any field is null, then windows by index. Suspected impact on
  shown numbers; needs stored chart answers.
- **Not fixed (nit): three 52-week windows.** They are 252 rows, 364 days and 366 days. They agree on full series.
- **Checked and correct:**
  - session dates from UTC stamps;
  - nulls skipped, never read as 0;
  - the partial current day excluded;
  - one share basis per series;
  - holidays and half days;
  - the z, relVol and range guards.

## Upgrades, with before and after

All tests are in src/lib/e2e1/e2e1.test.ts, run by scripts/e2e1-suite.test.mjs. Each one failed on refs/remotes/origin/main
(1f2e6b6e): 10 of 10 failed there, and 10 of 10 pass on this branch.

1. **Data: a Polymarket listing that charges fees but gives no readable rate is an unknown fee, not a free one**
   (src/lib/bets.ts polymarketFeeRate; register 2026-12-24-e2e1-polymarket-unknown-fee).
   - Before: `{feesEnabled: true, feeSchedule: null}` stored fee_rate 0.
   - After: it stores null, which legFee and takerFeeOne charge at 0.05. At a price of 50c, that is 1.25c a share
     instead of 0. The fee-off, zero-rate, listed-rate and other-exponent cases are unchanged.
2. **Formulas: the opened Kalshi question's day move is the list's, mid against mid** (bets.ts kalshiDayMove, used by
   fromKalshi and bet-detail.server.ts).
   - Before: with bid 30c, ask 60c, last trade 45c, and yesterday's quote 40c/42c, the list showed no move and the opened
     question showed +4 points.
   - After: both show no move.
3. **Formulas: the stake calculator charges the board's fee** (bet-format.ts stakeFeeRate; bet-detail.server.ts carries
   the stored Kalshi series rate; bet-detail.tsx).
   - Before: a fee-free Kalshi series at 50c with $100 showed about $3.50 in fees and a break-even of 54 in 100.
   - After: $0 and 50.
   - An unknown Polymarket fee now charges the 5% ceiling and says so, where it used to charge nothing.
   - The break-even uses the order's own rounded fee a share.
4. **Data: one count and chance wording on the bet pages** (bet-card.ts short, now the one formatter; bets.tsx;
   bet-mismatch.tsx uses chancePct).
   - Before: 999,600 read "1000K" (short and bets.tsx both), and 1,450 read "1K" beside "1.4K". 0.9996 read "100.0%".
   - After: "1.0M", "1.5K" and "over 99.9%".
5. **Data: the Fed H.10 noon-rate check compares the site's stored price** (pipeline8/figures.ts STORED_FX, pairOfStored
   and FX_READ_SYMBOLS; figures.server.ts).
   - Before: the seeded EURUSD=X row at noon gave no "EURUSD (Fed H.10 noon rate)" figure at all. Only the week-change
     figure was produced.
   - After: the figure is there, with 1.0785 as the site's value, and USDJPY reads from JPY=X. All 7 board pairs are
     covered, and the test checks each against market.functions.ts FX.
6. **Data: the BTC agreement monitor runs** (feed-monitors.server.ts reads BTC-USD; feed-monitors.ts names the source).
   - Before: with BTC-USD at $90,000 and Kraken's mark at $95,000, there was no agree:btc finding.
   - After: there is an amber finding, "the site's stored price (Yahoo) $90000 vs Kraken perpetual mark $95000".
7. **Formulas: Live tiles and lists read the day's move after the close and for futures** (live-bridge.ts stateOfQuote).
   - Before: an AAPL tick after the close at +0.1% (Yahoo's change from the 16:00 close) replaced the poll's previous
     close, and the tile read +0.10% on a +1.1% day.
   - After: +1.10%. ES=F keeps the settlement before its session, so it reads +1.01% where it read about 0.
   - Regular hours and coins are unchanged.
8. **Formulas: the Screener's RSI is Wilder's** (screen-all.ts wilderRsiOf and RSI_TAIL = 100; screen-all.server.ts reads
   the newest 100 closes; HISTORY_RULE 3 rebuilds the kept copy).
   - Before: on 60 gains then 14 small losses, computeHistory stored RSI 0.
   - After: it stores 73.29, the same as indicators.ts rsi.
   - The formulas2 SITM case (15 closes) still reads 57.61, because Wilder's seed is the simple average.
   - The hover text now says Wilder's.
9. **Data: a company with no size sorts last** (daily-tabs.ts sortScreen).
   - Before: NOCAP (cap 0) sorted first, ascending, as the smallest company.
   - After: it sorts last both ways.
10. **Data: a wide-scan refusal pauses New York's day** (symbol-master.ts wideScanPauseDay; symbol-master.server.ts).
    - Before: a refusal at 20:30 New York on 12-22 (01:30Z on 12-23) paused "2026-12-23", the next session's whole
      after-close pass.
    - After: it pauses "2026-12-22".
    - This asks Yahoo no more often than before: a pause now lasts at least to New York's midnight.
11. **Data: Coinbase-fed coins are stored at the minute read, inside their candle's day** (separate patch for weak7's
    file: ~/.config/pulse-desk/patches/e2e1-coinbase-stamp.patch, market.functions.ts coinbaseBars).
    - Before: TON-USD@coinbase got one price_points row a day, stamped 00:00 UTC whenever it was read, and later reads
      that day were dropped by the (symbol, at) key.
    - After: each run's read is kept at its own minute. A candle from days ago keeps its own day, so a stale feed still
      looks stale (audit L2).
    - `git apply --check` passes on origin/builder/weak7 and on main. It is not covered by a test, because coinbaseBars
      is not exported. Apply after weak7.

Parts:
- data: 1, 4, 5, 6, 9, 10, 11;
- formulas: 2, 3, 7, 8;
- edges: the register entry, the suite, and the failing-first runs.

## Dry-run routes (read-only; for the integrator after the deploy, inside the database window)

- `/api/health?detail=1` should print:
  - `feedMonitors` (kv feed-monitors) with an `agree:btc` finding, green or amber, whose text begins "BTC: the site's
    stored price (Yahoo)". Before the deploy, there is no agree:btc finding.
- `/api/collect?only=audit1` (the page-check family, or whichever route runs pipeline7/pages.server.ts checkPages) should
  print:
  - `tab-fx` with "<pair> (Fed H.10 noon rate)" subjects for the H.10 rows that have a stored price within 45 minutes of
    noon New York (up to 7);
  - `compared` larger than before by that number. A large `apart` there would be a real disagreement, Yahoo against the
    Fed's noon rate, at the 0.6% tolerance.
- The Screener (`?tab=screener`, Screen everything):
  - the RSI column reads Wilder's;
  - the first build after the deploy rebuilds the history copy (rule 3), so the RSI under 30 preset's count changes on
    that build;
  - no stock reads RSI 0 unless its last 100 closes all fell.
- An opened Kalshi question: the day move matches its list row. On a fee-free or half-rate series, the stake box's fee
  line reads "This Kalshi series charges no taker fee." or "this Kalshi series' fee".
- The next bet list refresh: `select count(*) from bets where venue = 'polymarket' and fee_rate is null` rises by the
  listings with fees on and no readable rate. The register entry expects under 1% of Polymarket rows.
- The Live tab after 16:00 New York: SPY's tile matches the Stocks board's "vs prior close".

## Owner questions

1. The bets board keeps its 20,000 most-traded rows by raw `volume_day`, which mixes Kalshi contracts and Polymarket
   dollars. May the next round add an additive index on dollars a day and order by it?
2. One coin shows two different day changes: since 00:00 UTC on the price boards, and 24 hours on the Live tiles. Should
   both use 24 hours, or should both use since 00:00 UTC?

## Not verified

- **No live read.** The plain curl of the site's own `/api/version` and `/api/health?detail=1` was refused by this
  session's permission check at 17:30Z. That means:
  - no shown number was recomputed against the deployed site;
  - the stake, RSI and Live changes were not seen on a page;
  - the count of Polymarket listings with fees on and no readable rate is not known (the register entry's expected
    answer is written first).
- The board's 20,000-row cut: whether it bites today (`capped`).
- The Coinbase stamp patch is untested beyond `git apply --check`.
- The suspected bet parse items (old cent fields, the UTC close date, crossed-book sizes) wait for a stored corpus.

## Skipped (low value)

- The three 52-week windows: they agree on full series, so the difference only shows on gappy series.
- The detail chart's own `pct` (0.996 shown as "100%"): it is chart text, and this round leaves the chart files alone.

## Ranked next-round list

1. Prices: the Live poll's futures base (futuresPriors in live-monitor.functions.ts), and `change ?? 0` in desk.tsx once
   models1 is merged.
2. Bets: order the board's cut by dollars a day, with an additive index (owner question 1).
3. Scan: every-stock rows count z and the 3-month flags in sessions (sessionMetrics), with a stored pack corpus.
4. Scan: one "Volume x usual" formula, plus the spikes step's null-bar window.
5. Prices: one coin change basis (owner question 2).
6. Bets: store a corpus of Kalshi and Polymarket answers, then test the suspected parse items against it.
7. Trace pipelines 5 to 9 (directory, Under $10 and explosive lists, SEC figures, buying windows, options) end to end.
8. Re-trace 1 to 4 after weak7, models1 and audit20 merge, with a live read in the window.

## Changelog lines

- fix: A Polymarket question that charges a fee but lists no readable rate is now costed at Polymarket's highest rate instead of as free, so no after-fees figure is overstated.
- fix: An opened Kalshi question now shows the same day move as its row in the list, measured between two real quotes.
- fix: The stake box on an opened question now charges the fee the board charges, including Kalshi's fee-free and half-rate series.
- fix: Bet volumes read the same way everywhere, so a row no longer shows 1000K or 1K beside 1.4K, and a near-certain chance reads over 99.9% on every page.
- data: The nightly check of the Fed's noon currency rates now compares them with the site's own stored prices; before, it never found one.
- data: The daily check that the site's Bitcoin price agrees with Kraken's now runs; it was looking for a price stored under another name.
- fix: The Live page's tiles now show the day's move after the close and for futures, matching the Stocks and Futures boards.
- fix: The Screener's RSI is now the same RSI as the market page's signal card and the test behind the RSI under 30 preset.
- fix: On the Screener, a company with no listed size now sorts last instead of as the smallest company.
- data: A refused wide scan now pauses until midnight New York time, so it no longer stops the next day's scan.
