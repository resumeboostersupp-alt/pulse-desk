# Audit: markets tabs, 2026-12-05

Scope: Today, Live, Stocks / Futures / Crypto / Currencies (`PriceBook`), the single-asset page (`markets`), What works, Strongest tenth (`plays`), Holdings, $1K challenge, Portfolio, Picks, Volume spikes, Under $10, Before a sharp rise, Options, Screener and Patterns (`setups`). Each was traced from `src/components/desk.tsx` into its components, its server functions and the `runCollector` steps in `src/lib/ledger.server.ts`.

How it was done:
- This was a read-only audit. Where a file is being edited now (cheap-growth.*, bets.server.ts, macro-extra.*, sec-facts.ts), the HEAD version was judged. Half-written untracked files were not reviewed.
- `npx tsc --noEmit` passes. No tests or network calls were run.
- Line numbers match the working tree. For the modified cheap-growth files they are HEAD lines.
- Three critical items (C1, C4, C5) and the single-asset and board items (M1-M5, L1-L4) were re-read line by line for this report. The other items come from per-tab traces (plays/portfolio group, spikes/cheap/exploder/options group, screener/setups/live/collector group), each checked at the cited lines by the tracer.
- Not covered in depth: what happens inside `ActionBoard` and `TodayReadings` on the Today tab. Portfolio and plays problems below flow into them.

## 1. Bugs, ranked

### Critical (wrong number shown or data lost)

| # | Where | Scenario | Fix |
|---|---|---|---|
| C1 | `src/lib/ledger.server.ts:724` (`day = now.asOf > meta.day ? now.asOf : meta.day`), early return at :762; `src/lib/portfolio.functions.ts:27` (1 h cache), :43 (today's bar dropped until 21:15 UTC) | Challenge (funds mode). The after-close scan stores day D. `portfolioNow()` is still cached from earlier in the day with `asOf` = D-1. The account is marked as day D using D-1 prices and D-1's `dayMove`. Every later run that day returns "challenge up to date" at :762, so the wrong mark is never corrected. The benchmark gap and the chart drift without limit. | Mark only when `now.asOf === meta.day`, or label the mark `now.asOf`. Store the benchmark as an index level built from closes, not as a sum of one-day moves. |
| C2 | `src/lib/challenge.ts:158-168` (`mark`), fed from `ledger.server.ts:725/735` | Challenge. The collector misses Tuesday. Wednesday's mark moves the account by two real days but moves the benchmark by Wednesday's move only. Each missed session adds permanent error. | Compound the benchmark over every session between the last mark and this one (the `ret1` loop at :745-748 already does this for splits). |
| C3 | `src/lib/portfolio.functions.ts:35-39` (positions valued at `adjclose`, which equals the raw close at the last bar), :55 (`dayMove` from adjusted closes) | Challenge and Portfolio. On an ex-dividend day the account falls by the dividend and is never paid it, while the benchmark includes it. The nine funds yield about 2-3%, so the account trails its own benchmark by about that much a year for no real reason. | Credit distributions to cash (adjusted/raw ratio on ex-dates), or build the benchmark from raw closes too. |
| C4 | `src/lib/ledger.server.ts:941-950` (`screenBoard`, `lead(close, 5)`) | Screener "since this scan began". Stored closes are raw and fetched day by day, so a 2:1 split inside the 5-day window grades as about -50% and drags `avg` and `up` down. `lead` counts rows, not sessions, so a symbol missing a day is graded over 6 or more sessions. | Compound `ret1` over the next 5 stored sessions (as `runChallenge` does) and require 5 consecutive sessions. |
| C5 | `src/components/desk.tsx:5002` and :5034; `src/lib/signals.ts:165-167` | Patterns. "These coins are pullbacks, but Bitcoin is under its 50-day. Not buys." shows for every crypto pullback. `coinsBlocked` never checks `marketUp`, and `analyze` gives the pullback pattern whether the market is up or down. When BTC is above its 50-day the sentence is false. | Split `coinsBlocked` on `marketUp === false`, or drop the Bitcoin clause. |
| C6 | `src/lib/cheap-forward.ts:56-60, 69-93`; `src/lib/cheap-forward.server.ts:310-312` | Under $10 forward test. Grading needs 20 later closes. A stock delisted or halted after it is flagged becomes `noPrice` after 120 days and leaves both the flag rates and the base rates. Under-$10 names are the ones that die, so "fell 30%" is understated (survivorship). | Grade on the last close when a series ends early, and count a vanished stock as a drop, as `exploder-forward`'s `gradeMember` "s"/"n" statuses do. |

### High (crash, blank, or stale shown as fresh)

| # | Where | Scenario | Fix |
|---|---|---|---|
| H1 | `src/lib/ledger.server.ts:266, 277, 290` (`collectScreen`) | `recentBars` swallows every batch error. If Yahoo fails entirely, the step writes "scan stored 0 of 2488", the 20 h guard counts that as done, and the session is never backfilled (only the last bar is stored). The Screener, Spikes, the challenge and grading all skip the day without a warning. | Count a scan as done only above a floor (for example 80% of the universe). Upsert every missing day in the fetched 6-month window. |
| H2 | `src/lib/ledger.server.ts:200` (`afterClose` at 21:00 UTC), :273-289 (forced scan), `on conflict do nothing` | In winter 21:00 UTC is exactly 16:00 ET, before the closing auction settles. A forced `/api/collect?scan=now` during the session stores partial bars. In both cases the real close can never replace them, and the forced run also marks the day "scanned". | Gate on New York time (about 16:20 ET) with a holiday calendar. Use `on conflict (symbol, day) do update`. Refuse a forced scan while the market is open. |
| H3 | `src/lib/ledger.server.ts:835-895`, :1020 | `runCollector` runs about 40 steps in series with no deadline (`runBets` has one). On an after-close run the scan and `gradePlays` each fetch the full universe, and spikes adds up to 160 lookups. If the host kills the function, only the `started` row remains, `trackRecord` filters it out, and the grade steps, which run last, are always the ones skipped. (Timing is a risk, not observed.) | Pass a deadline as `runBets` does and skip steps once their share is spent. Write the run row in `finally`. |
| H4 | `src/lib/exploder-forward.server.ts:225`; `src/components/exploder-forward.tsx:38-48` | Before a sharp rise. The weekly forward test returns early whenever `cheapUniverse.builtAt` ≠ 2026-12-02. Rebuilding the cheap universe therefore stops the test for good. The note goes only to `collector_runs`, and the page keeps saying "Being tested forward" with old counts. | Freeze the list in its own data file, or write a `stopped` note to the stage kv and show it. |
| H5 | `src/components/desk.tsx:230` (fetched once in `refresh`), :2556, :2486 | Screener. It never refetches. A page left open overnight shows yesterday's lists as "{n} today", and "Before the open" stays at "not run yet today" all morning. | Refetch when the tab opens or every 5-10 minutes. Show a badge when `board.day` is behind the last NY session. Change "today" to "on {day}". |
| H6 | `src/components/desk.tsx:217` (`setSpyBars(null)` on failure), :4906 | Patterns. If the SPY series fetch fails, `BuyStatus` shows "Checking whether the S&P is above its 50-day." forever and hides the stock pullback list. `scanSetups` already fetched SPY itself. | Return the market state from `scanSetups`, or show an error next to the list. |
| H7 | `src/lib/market.functions.ts:348-378` (`scanSetups`), `src/components/desk.tsx:315` | Patterns. Every page load, for every visitor and whatever tab is open, makes about 90 uncached 10-year Yahoo chart requests in serial batches of 8. That risks a Yahoo block on the IP the collector shares. | Compute once per session in the collector and store it in kv, or memoise by session day. |
| H8 | `src/lib/cheap-forward.server.ts:344-345`, `src/lib/cheap-forward.ts:215` | Under $10. `loadCheapRecord` reads every stored row, including about 1,000 member pairs and 1,000 returns per base row, then runs a 1,000-draw bootstrap per arm on every view. That grows to megabytes per load within months. | Select `outcome - 'rets'` and the member count in SQL, and cache the tally in kv when grading. |

### Medium

| # | Where | Scenario | Fix |
|---|---|---|---|
| M1 | `src/components/desk.tsx:980-985` vs :576 and :592 | Single-asset page. The big price and % in the header are `series.price`, fetched once when the page opens. The board tape keeps streaming, and the status card under it is computed from `livePrice`. On a live stock the two disagree more and more, and "I hold this" (:968) records the stale series price. | Show `livePrice` and the board's `change` in the header, falling back to the series. |
| M2 | `src/components/desk.tsx:330` (deep link), :808, :853, :863-867 (`openMarket(... price: 0, change: 0)`), :980 | Single-asset page opened from a deep link or from Plays, Works, Spikes, Challenge or Holdings for a symbol not on the board. While the series loads, or permanently if it fails, the header reads "0.00 0.00%". | Render "—" when the price is ≤ 0. |
| M3 | `src/components/desk.tsx:835-836` (Screener), :1369 (Today "Unusual days") | Both pass the stored scan `close`/`ret1` as `price`/`change`. The header shows the previous session's close as the current price until the series loads, or for good if it fails. | Use the board quote when present, otherwise `price: 0` together with M2. |
| M4 | `src/components/desk.tsx:418-431`; `src/lib/market.functions.ts:312-338` | Board polling. Every open page calls `listBoard` every 15 s whatever the tab and whether or not the browser tab is hidden. That is about 13 Yahoo spark calls per poll, plus one `quoteOf` per symbol spark missed, with no server cache. One idle tab alone makes about 50 Yahoo calls a minute. | Cache `listBoard` server-side for about 10 s, and pause polling when `document.hidden` or on non-price tabs. |
| M5 | `src/components/desk.tsx:1274` | Today "Biggest moves on the board". On weekends and overnight it ranks Friday's equity moves next to live crypto moves. `QuoteRow` shows no age, so a 3-day-old move reads as today's. | Exclude quotes whose `asOf` is before the current session, or print the age on each row. |
| M6 | `src/lib/portfolio.functions.ts:51, 57` | Portfolio, Works and holding cards after the month's last session falls before the calendar month-end (e.g. Fri 2027-01-29): on Jan 30-31 the trend still reads December, and "next check 2027-01-29" is already past. | Count the month as finished once `days[end] >= monthEndCheck(days[end])`. Add holidays (2027-05-31 is Memorial Day). |
| M7 | `src/lib/ledger.server.ts:390, 400-427` | Plays grading. `from` is the UTC date the list was written (often the 1st or later), so the first session's return is missed. The end is whatever `max(screen_days)` is when grading runs, so a late grade covers 6+ weeks. | Grade from the `asOf` month-end close to the next month-end close. |
| M8 | `src/lib/challenge.functions.ts:25-36`; `src/components/challenge.tsx:97, 116-118` | Challenge "Worth now". It is repriced from live `portfolioNow()` but labelled "at the {last history day} close" and divided by that older day's benchmark. | Show `history.at(-1).value`, or stamp `now.asOf` and compare to a benchmark for the same date. |
| M9 | `src/lib/portfolio.functions.ts:32-44` | Portfolio, Challenge, Holdings. Nine Yahoo requests run one after another with 15 s timeouts (up to about 135 s cold). A timeout throws, so `loadPortfolio` rejects instead of returning `null`, and failures are not cached. | `Promise.all` plus try/catch returning `null`, and cache failures briefly. |
| M10 | `src/lib/holdings.ts:129` (`.slice(0, 40)`) vs `src/components/desk.tsx:377-380` | Holdings. A 41st holding is accepted, shown, then silently dropped on reload. | Cap in `addHolding` with a message, or raise the limit in both places. |
| M11 | `src/components/holdings.tsx:61, 124, 191` | Holdings "Now". It falls back to the last daily close with no date, never refreshes, and never retries a failed series. "Since you bought" is computed from it. | Show the bar or quote date, and refetch on an interval. |
| M12 | `src/components/works.tsx:114` vs :149; :276 vs :106/:128 | Works copy. It says "Room above the line" uses the last month-end line, but the code uses `fund.exit`. It says the pullback column "has been removed", but it still renders. | Reword, or change the column. |
| M13 | `src/components/challenge.tsx:175, 273, 388` | Challenge copy describes the stock rule while the funds rule is running: years-to-goal at the stock backtest's 34.9%/yr, the "Stock" column header, benchmark labelled "every stock". | Read the rate and labels from the active rule. |
| M14 | `src/components/spikes.tsx:53, 133` | Spikes. Base rates measured on 391 large stocks (2016-2026) are printed on every card, including small caps from the 2,488-name scan. | Label them "among large stocks", or hide them below the study's size floor. |
| M15 | `src/lib/ledger.server.ts:654, 680, 683-685` | Spikes. The day is stored as done once any lookup succeeds. Lookups that time out are swallowed, so those names never appear and nothing retries. | Store `checked`/`moved` and retry while `checked < moved`, up to a bounded number of tries. |
| M16 | `src/components/spikes.tsx:93, 114`; `src/components/desk.tsx:2532` | Spikes and Screener. Any DB or fetch error renders "No database is attached". | Render the returned `unavailable` message. |
| M17 | `src/components/cheap-stocks.tsx:183`; `src/lib/cheap-forward.ts:238` | Under $10 copy. "{written} written down over {sessions} sessions, on {stocks} different stocks" takes `stocks` from graded flags only, while the other two counts include all flags. | Compute `stocks` from all written flags. |
| M18 | `src/components/cheap-stocks.tsx:265, 383` | Under $10. "Lists from the {day} close" has no age check. After a Yahoo refusal (the notice shows for 24 h only) a list days old reads as current. | Compare with the last expected session and show "N sessions old". |
| M19 | `src/lib/exploder-forward.server.ts:116-125, 476` | Before a sharp rise grading. One empty or 404 Yahoo reply goes straight to `gradeMember(null)`, which records status "n", collapse, `ret60 = -1`, with no retry. A blip on a live ticker is recorded as -100%. | Retry `NoData` with the `noPriceAttempts` counter before marking "n". |
| M20 | `src/lib/options-activity.ts:302-309, 320` | Options implied move. Any Thursday from the 14th to the 20th counts as a monthly expiry. SPY, QQQ and IWM have daily expiries, so on 2026-12-15 the "monthly" is Dec 17, not Dec 18. On expiry day `e >= today` prices a 0DTE straddle. | Count a Thursday only when that week's third Friday is a holiday, and require at least 2 days to expiry. |
| M21 | `src/lib/options-activity.server.ts:135` | Options chain reads use 13:30-21:00 UTC with no DST or holiday logic. In winter, 13:30-14:30 UTC is pre-open, so those reads spend the hourly allowance storing zero-volume chains. | Use the shared NYSE session check (`isSession`/`NYSE_HOLIDAYS` already in exploder-forward.ts). |
| M22 | `src/lib/options-activity.server.ts:574-611` | Options loader. It reads every flag row unbounded, re-reads base `rets`, and runs 200 placebo draws on every view, even after a verdict. When kv is stale it rebuilds the board (about 1.4 MB) per request and never writes it back. | Store the verdict and the rebuilt board in kv, and limit the query. |
| M23 | `src/components/desk.tsx:830-831`; `src/components/live-monitor.tsx` | Live. Leaving the tab unmounts it. Coming back reopens up to 6 Yahoo sockets and the Coinbase socket and re-polls about 1,300 symbols. Switching tabs on a phone can trip Yahoo's 30-minute cool-off. | Lift `useLivePrices` into `Desk`, or keep the page mounted and hidden. |
| M24 | `src/lib/ledger.server.ts:941-950`; `src/components/desk.tsx:230` | Screener. `screenBoard` runs an unbounded window query over all of `screen_days` (about 2,500 rows a session, forever) on every page open for every visitor. | Compute the tallies after the scan and read them from kv. |
| M25 | `src/lib/ledger.server.ts:636-639` | `runIfDue` checks, then inserts. Two nudges can both pass and run the collector twice. The kv writes (`challenge`, `spikes`, `plays`) are last-writer-wins. | Use `insert ... where not exists (...) returning id`, or an advisory lock. |
| M26 | `src/lib/ledger.server.ts:590, 608` | `gradeEntries` fetches `range=1mo`. For a backlogged entry older than about 3 weeks, the sessions just after `detail.day` are missing, so it grades the wrong 5 days. | Require `bars[0].day <= detail.day`, or fetch 3 months. |
| M27 | `src/components/desk.tsx:5064` | Patterns. During the session the last Yahoo daily bar is partial, but the copy says "a close above the 50-day". There is no bar date on rows. | Show the bar date and an intraday flag, or drop the partial bar. |
| M28 | `src/components/desk.tsx:4999-5000`; `src/lib/signals.ts:160-188` | Patterns. `analyze` never returns `stance: "enter"`, so `entries`/`coins` are always empty. The "{n} passed" block can never show, and the heading always says "No crypto passes". | Remove the blocks, or base them on `pattern`. |
| M29 | `src/components/desk.tsx:2562` vs :2572 (Screener copy) | Screener. The history line comes from 60 current mega-caps (`scripts/backtest-screens.mjs:13`), a survivor-biased sample about a quarter of which are ETFs. The live line covers 2,488 stocks. They are shown as if comparable. | Say "60 of today's largest markets", or re-run the backtest on the live universe. |

### Low

| # | Where | Scenario | Fix |
|---|---|---|---|
| L1 | `src/components/desk.tsx:1751-1754` (`sessionDate`) | The tab's "as of" stamp uses the first quote of that kind with an `asOf`, alphabetically, not the latest. A halted name at the top of the list sets the stamp. | Use the max `asOf` of the kind. |
| L2 | `src/lib/market.functions.ts:248` | TON (Coinbase candles) gets `asOf = now` rounded to the minute. The board shows a fresh "Last print" even when the candle data is stale. | Use the candle's own time, or mark it "daily candle". |
| L3 | `src/lib/market.functions.ts:384` vs :182-190 | Currencies. The chart reads `${id}=X` (e.g. `USDJPY=X`) while the board reads `c.yahoo` (`JPY=X`). The two sources can differ. | Look up the FX entry and use its `yahoo`. |
| L4 | `src/components/desk.tsx:1950-1953` | Crypto "Vs prior close" is the change since 00:00 UTC, which is not a prior close, and nothing says so. | Label crypto "Since 00:00 UTC". |
| L5 | `src/components/desk.tsx:408` | `Desk` re-renders every second (`now`), so Screener and Setups filters and sorts and the Live `rows` memo (`live-monitor.tsx:151-162`) re-run every tick. That costs battery on phones, and sorted Live rows move between pages. | Pass `now` only to the components that print ages, and freeze sort order while viewing. |
| L6 | `src/components/desk.tsx:379` | `addHolding` stamps `since` with the UTC date, so a US-evening add is dated tomorrow. `parseHoldings` (`holdings.ts:126`) doesn't validate `since`, so "NaN days" is possible. | Use the local or NY date, and validate it. |
| L7 | `src/lib/buy-window.ts:37`; `desk.tsx:2774` | When a month ends on a weekend, the buy window says "Last day" on Sunday and "2 days left" on the real last session. | Use the last weekday, as `monthEndCheck` does. |
| L8 | `src/lib/ledger.server.ts:349` | "On the list over a year" can never show: `months` maxes at 12 with a 2-year range. | Widen the range, or drop the label. |
| L9 | `src/lib/cheap-growth.ts` (HEAD `cheap-growth.tsx:121`); `cheap-growth.server.ts:705` | `signed(price / NaN - 1)` can render "NaN%". The growth table's "Live" tooltip ignores the `live` flag. | Guard with `Number.isFinite`, and pass `live`. |
| L10 | `src/components/cheap-stocks.tsx:21` | The price time has no date, so Friday's 3:59 PM print reads as today's on Monday morning. | Add the date when it isn't today. |
| L11 | `src/components/spikes.tsx:31-35, 92` | Closing headlines while they load is undone when the reply lands. The effect has no alive guard. | Use a request token or an alive ref. |
| L12 | `src/components/spikes.tsx:110` | Hard-coded "about 2,400". The universe is 2,488. | Use `universe.markets.length`. |
| L13 | `src/lib/options-activity.server.ts:518` | `hit = r > mean` is stored for put rows too, where the hypothesis is "lower after". Nothing reads it yet. | Use `arm === "put" ? r < mean : r > mean`. |
| L14 | `src/lib/options-activity.server.ts:400` | The public `probeCboeOptions` GET can record a Cboe refusal "for good", which stops collector reads until the key is cleared by hand. | Make it owner-only, or don't persist a refusal from the probe. |
| L15 | `src/components/exploder-*`; `desk.tsx` static import | The ~200 KB `exploder-results.ts` plus ~18 KB of exits data ship in the desk bundle for every visitor. | `React.lazy` the tab. |
| L16 | `src/lib/ledger.server.ts:203, 215-228, 608` | Crypto entry levels are anchored on the running UTC bar. A low reached before the estimate was written can count as a fill (look-ahead). | Drop the running UTC bar for coins. |
| L17 | `src/lib/ledger.server.ts:211`; `trackRecord` :966 | `slot like 'day|%'` can't use the unique index. `price_points` (about 40k rows a day, no retention) gets a full aggregate on every page load. | Add a pattern index or a kv marker, and add retention or pre-computed stats. |
| L18 | `src/components/desk.tsx:153, 875, 4989` | `growth`/`loadGrowth` is never fetched; the prop is dead. | Remove it. |
| L19 | `src/components/picks.tsx:400` | `worstFall ?? 0` shows "0%" when the value is unknown. | Show "—". |

## 2. Data quality

- **No session calendar anywhere in the collector.** `afterClose` (ledger.server.ts:200, copied at cheap-forward.server.ts:77) and options `marketHours` (options-activity.server.ts:135) use fixed UTC hours, which shift with DST. None has holidays or half days (Nov 27 and Dec 24 close at 13:00 ET). On a half day the 21:00 UTC scan is fine, but options reads run 3-4 hours after the close. `live-hub.ts` already has `newYorkClock`; one shared NYSE helper should replace all three.
- **Raw, unadjusted closes in `screen_days`.** Anything built with `lead`/`lag` over `close` (C4) is split-blind. `ret1` is per day and safe. `runChallenge` already compounds `ret1`; the Screener should too.
- **Bad prints.** `yahooBars` (market.functions.ts:262-271) bounds high and low by the close but has no jump check. A one-bar 10× print goes straight into the single-asset chart, signals (RSI/ATR) and Patterns. A cheap check: drop a bar whose close is more than 5× or less than 0.2× both neighbours. `coinbaseBars` rejects `c <= 0`, but `yahooBars` accepts `c <= 0` (it only checks `Number.isFinite`).
- **Zero or missing prices.** `listBoard` drops a symbol entirely when spark and `quoteOf` both fail. `takeBoard(rows, true)` keeps the old row with its old `asOf`, which is correct, but the Today "movers" list doesn't show the age (M5).
- **Symbol mapping.** The coin aliases (`UNI7083-USD`, `APT21794-USD`, `SUI20947-USD`) and Coinbase-only TON are handled at market.functions.ts:157-159. FX uses two different mappings (L3). Live's `BOARD_EQUITY`/`BOARD_FX` lists are hand copies of the market.functions.ts lists (live-monitor.functions.ts:63-66). They match today but will drift; export the originals.
- **Survivorship.** Under $10 forward test (C6); Spikes base rates (M14); Screener history line (M29).
- **Figures without a read-time stamp:**
  - Single-asset header price (M1)
  - Today movers and watchlist rows (`QuoteRow`)
  - Holdings "Now" (M11)
  - Patterns rows (M27)
  - Under $10 price time without a date (L10)
  - Options chain age per row
  - Screener as-of time (only `board.day` is shown, with no scan time)
  - Challenge "Worth now" date mismatch (M8)

## 3. Upgrades by tab (S/M/L effort)

**Today**
- S: Put the age on every `QuoteRow` ("Fri close", "live 4s"), and hide pre-session equity moves from "Biggest moves" outside market hours.
- S: Split "Biggest moves" into stocks / crypto / macro (FX, futures) so a 0.4% FX move doesn't crowd out stocks.
- M: A one-line market strip at the top: SPY, QQQ, BTC, 10y (ZN=F), DXY proxy, each with % and its 50-day state. All of it is on the board or in `spyBars`/`btcBars`.
- S: "Unusual days" shows the scan date and links straight to the Screener row, not the single-asset page with a stale price (M3).

**Live**
- M: Keep the feed connected across tab switches (fixes M23).
- S: Pin watchlist names (localStorage `pulse-desk-watch`) to the top.
- S: Pre-market / after-hours / overnight badge from `PriceState.session`.
- S: A "freeze order" toggle while sorted by change or age, and a sticky header at 375 px.
- S: Top gainers and losers strip per group.

**Stocks / Futures / Crypto / Currencies (`PriceBook`)**
- S: Sortable columns (change, symbol, age); currently alphabetical only.
- S: On phones, show the Status/age column (hidden below `sm`) as a small suffix under the price.
- S: Show the tab's as-of as the latest print (L1), and label crypto change "since 00:00 UTC" (L4).
- M: A 5-day and 20-day change column for stocks from `screen_days` (already stored); 1-day-only rows hide trend.
- M: Sector groups for Stocks (the universe has `sec`) with group average change.

**Single asset (`markets`)**
- S: Header uses the live board price and change (M1), with "—" instead of 0.00 (M2).
- S: Distance to the 20/50/200-day and ATR as numbers in the header row (`Signal` already has `smaFast`, `smaSlow`, `atr`).
- S: 52-week high/low and % from each, from the loaded bars.
- M: Overlay SPY (or BTC for coins) relative-strength line on the chart, using `spyBars`/`btcBars` already in memory.
- S: Keep the series when the same symbol is reopened, instead of clearing it and refetching.

**What works**
- S: Trading sessions left until the month-end check.
- S: Sort funds by distance to flipping (price vs `exit`).
- M: Each fund's last switch date and direction.
- S: Warn when `asOf` is more than one session old.

**Strongest tenth (`plays`)**
- M: "Since ranked": price now vs the ranking month-end close, from `screen_days`.
- S: Filters for new this month, last month's move, and sector chips.
- S: Copy the visible symbols to the clipboard.
- S: Collapse the six badges to one line at 375 px.

**Holdings**
- S: A quantity field, giving $ P&L, total value and weights.
- S: An as-of stamp and today's % from the board.
- M: Return since bought vs SPY over the same dates (bars already loaded).
- S: Export/import of the stored list, and enforce the 40 cap visibly (M10).

**$1K challenge**
- S: Peak date and current drawdown, next to the benchmark's drawdown.
- S: Weight % per holding, and headers that match the active rule (M13).
- M: Chart with a date axis (points are spaced by index today).
- M: Monthly returns table, account vs benchmark.

**Portfolio**
- S: A "room to check level" % column, as Works has.
- M: "If the month ended today" preview of each fund in or out.
- S: Weight change vs last month.
- S: Sticky fund column on mobile (12 columns).

**Picks**
- S: Latest close vs entry and distance to stop per card, from `screen_days`.
- S: A "stops checked through {date}" stamp.
- M: A compact 20-row table view on mobile instead of tall cards.
- S: Sector mix of the buy list.

**Volume spikes**
- S: The stock's own 20-day average volume and dollar volume next to "N× usual".
- M: Sort and filter (up/down, closed near high vs faded, size band) with a sticky symbol column at 375 px.
- M: A "day 2" line from the next stored `screen_days` row once it exists.
- S: Link to the same stock's Options row when it was unusual that day.

**Under $10**
- S: List age badge ("2 sessions old") and rank change since yesterday.
- S: Collapse the 9-column growth table (`min-w-[56rem]`) into cards at 375 px.
- M: Each flag's running return toward +30% / -30%, with days left out of 20.
- M: Mark flags that also had unusual option volume (`options-board` kv).

**Before a sharp rise**
- S: This week's picks first and open by default, with live price and change since the list close.
- M: Per graded week, a picks-minus-base sparkline (explode rate, median return).
- M: Mark picks also on Under $10 or Spikes that week.
- L: Lazy-load the study (L15) so phones load only the short answer.

**Options**
- S: A sticky symbol column and a 4-column mobile layout (symbol, contracts, × usual, call share).
- S: Chain age next to "read …", greyed out when read before today's open.
- M: Implied vs realised move (straddle vs 20-day realised volatility from the scan), with an earnings flag.
- M: A 5-day history per unusual stock from stored `options-day` rows.

**Screener**
- S: A stale-scan banner and full stamp: "close of {day}, scanned {HH:MM ET}, {n}/{universe}".
- S: Join `kv.spikes` volume ratios to flagged rows, plus sort chips (z, 1d, 5d, size, volume).
- S: Flag counts by sector.
- S: At 375 px, render "2.7× usual · 5d · 20d" as chips so it doesn't wrap.

**Patterns (`setups`)**
- S: RSI, ATR and distance from the 20/50-day on each row (already in `Signal`).
- S: Bar date and a closed/intraday flag per row (M27).
- M: Compute once per session in the collector (fixes H7), with "new since yesterday" markers.
- S: Filters for stocks / ETFs / coins and by sector.
