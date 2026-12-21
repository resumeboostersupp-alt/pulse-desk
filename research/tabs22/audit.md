# tabs22 audit

Every tab, next round (owner: "Please continue upgrading everything"). Base: refs/remotes/origin/main 82489b4f (tabs21 and
pipeline6 merged). Data read only from the live check's stored artifacts (run 50713420589 on c78f9d2a, before tabs21; run
50717983861 on 5181bd77, after tabs21, the baseline the integrator named) and the repository. Nothing was asked of any
outside host from this Mac and the site was not opened in a browser. learn7's and bets10's files were not edited
(`git diff --stat` against both before each commit). The integrator's added item (learn7's desk.tsx wording) is item 6.

## Value ranking (done in this order)

1. Items 1 and 2: market pages and Options settle late (every visitor of the busiest pages; a decision waits on them).
2. Item 5: Best buys rows say when the company next reports (changes a buy decision: gap risk before a report).
3. Item 4: the main figure of the busiest tabs says how fresh it is, amber when late (trust in a figure).
4. Item 6: learn7's wording on desk.tsx (honest labels on five figures).
5. Item 3: layout shift (one cause fixed; the rest named).

## Items 1 and 2: why the market pages and Options settled at 7-10 s, and the fix

Run 50713420589's request timings (`siteReqs`, named by production id with scripts/smoke-lib.mjs `serverFnNames`):

- **markets:stock** (wide 8.8 s, phone 9.8 s): the page's own ~60 reads were all back by 2.9 s (wide). Then four cards
  asked again at 7.3 s (wide) and 8.8 s (phone): loadSentiment3 (Saying block), loadBreakoutChecklistFor, loadAttentionView,
  loadAssetContextView. All four are keyed on the market's name. The name changed then from "Apple" to "AAPL": the
  address's own entry for the market (addressMarketUpdate: name = the symbol, no price) waits at an idle priority and
  lands only when the page goes quiet; React re-applies the price list's update under it, and that update kept any open
  market (`cur ?? pick`), so the bare entry won and the name flipped. The settle line was the Breakout checklist's
  "Reading the daily bars…" at 7.4 s / 8.8 s.
- **Why the page goes quiet only at 6-7 s**: the desk's start-up feeds for other tabs (screener, nfl, economy, politics,
  macro, context, plays, weather, props, setups; three lanes from about 2.7 s) each re-render the whole desk when they
  answer, about one every 200 ms. React's retries of a part that has drawn its "Loading…" placeholder (a lazy part) run at
  a lower priority that never expires in React 19.3 (computeExpirationTime returns -1 for retry lanes), so each new answer
  threw the half-done retry away.
- **Options** (all 9.6 s phone, chains 7.9 s phone, 7.6-8.2 s in tabs21's run): the same queue. The Options cards'
  own reads (loadOptionsExplorer, loadOptions, loadSentimentTodayView, loadSentimentDashboardView, loadOptionsLeanBadgeSet,
  the sweeps, loadOptionChain) started at 5.7-6.2 s, each about 0.6 s after the last queued feed (scanSetups) answered.
  They are not shared reads in a queue of their own: they waited for the queue to end.

Fixes:

1. `firstMarketUpdate` (selected-market.ts): the address's bare entry for the same market (same id and kind, no price)
   gives way to the price list's row. Re-applied, the update now returns the same row object the page already drew: no
   change, no second read.
2. `BreakoutChecklist` (breakout.tsx) reads once per market (id and kind); the name is only the row's label on the server
   (`readMarket`), passed from a ref. The heading still shows the current name.
3. The feeds for other tabs are held (feed-hold.ts, desk.tsx refresh()): they start at the same time as before; their
   answers land together in one render when the queue ends, when another tab opens (that tab's feeds are not held), on
   a retry, or after 12 s at the latest. A lane moves on when its read answers, not when the held answer is drawn.
4. One price-target read per stock page (shared-read.ts): the chart's range band and the Price target card asked the
   same question at once; the second ask is handed the first's promise (60 s; a failed read is forgotten).

What the server-call count looked like: markets:stock wide made 126 requests in the run, but about 50 of them are the
check's own Back/Forward click test after the settle (13.0 s on); the load itself made about 76, of which 4 were the
name-flip re-reads and 2 the doubled price target. The time was the chain, not the count, so the round removed the chain
rather than merging 60 independent reads into one route (a page-wide batch route is a larger change, and the reads already
run in parallel and were back by 2.9 s).

After tabs21 (run 50717983861, the baseline): markets:stock 5.0 s wide / 5.5 s phone (the name flip did not happen in
that run: it depends on when React's idle update lands, so it comes and goes), coin 5.8 s wide, currency 5.3 s, fund 7.2 s
wide / 8.0 s phone (its last read is loadConformalAssets, 3.5 to 7.4 s, one slow server call: not changed here), index 5.2 s;
options/all 6.3 s phone / 6.2 s wide (the last change is the BTC options (Deribit) card at 5.6 s, its read started at 4.7 s
inside the feed queue). In that run the queue for other tabs still ran from 2.9 s to 6.8 s on Options.

Expected after the merge (not measured: the live check runs on main's deployed site, and builder branches are not
deployed): markets:stock and the other market pages settle when their own reads land (about 3-4 s in this run's timings),
Options' cards ask for their data at about 2 s instead of 6 s. The proof is the integrator's live check after the merge
(`/?tab=markets&s=AAPL&k=equity` and `options/*`: `dataMs`, and no loadBreakoutChecklistFor, loadSentiment3,
loadAttentionView or loadAssetContextView after 4 s in `siteReqs`).

## Item 5: Best buys, the next earnings date on each row

`bestPage` (screener-best.server.ts) reads the shown rows' stored earnings dates in one query (`readNextEarnings`,
next-earnings.server.ts: `value->'earnings'` and `earningsAt` of kv `catalysts:<SYMBOL>` for up to 140 symbols), inside
the same server call as the list. Each row gains one line: "Earnings Wed Mar 10 after close, in 9 days", "(expected)" when
the date is not confirmed, "Earnings: none on the calendar ahead (read Feb 28)", or "Earnings: not read for this
company". Amber when the date was read more than 3 days ago (the catalysts step's far cadence). No new source; no call,
order or rank changes.

## Item 4: as-of chips on the main figures

New: `SessionAsOf` (ui/session-as-of.tsx, lib/session-fresh.ts) for figures built from a session's close: "as of the
Dec 18 close", amber "late: Dec 17 close, 1 session behind" once a newer session is due (6 hours after its close), red
three or more behind. A clock cadence would call Friday's close late all weekend; this does not. Placed on: Best buys,
Undervalued, Dividends, Heavy-volume days, Signals today. `ReadAt` (server stamps already in the answers): a stock's
Upcoming catalysts ("Company dates as of 5 hours ago", every 3 days, the catalysts step's cadence) and Short interest
(the report's first-seen time, every 16 days: FINRA publishes twice a month). Already carrying one before this round:
the market page's price (QuoteAge), Live (stream ages), Under $10 (AgeBadge, sessions behind). Ten in all.

## Item 6: learn7's desk.tsx wording (research/learn7/audit.md, item 1)

Applied as written: Bitcoin card badge "Range scored; direction untested" (muted) and "(untested: record
2026-12-12-m5-btc15-forward running)" beside its direction chance; Coins / Futures / Currencies / Commodities and "Coins,
futures and currencies" "ranked for a big move (the test did not pass)" (titles and their loading names); the laggards
title in learn6's wording; Today's "Next games" badge "Described only"; the NFL players heading "by a described-only
projection"; "Top picks" (tone act) to "Likeliest names (described only)" (tone none). page-views.ts hints follow.
site-map.ts is generated from the rendered pages (scripts/site-map.mjs) and was left for its next regeneration.

## Item 3: layout shift

Baseline: run 50717983861 (after tabs21), 90 of 522 loads above 0.1. The worst, with the element that moved:

| Load | Shift | Element that moved, and why | This round |
|---|---|---|---|
| equity/directory@wide | 0.52 | the directory card and its filter grid at 1.2 s: the "Every US-listed stock" section grew 158 to 2,556 px above them | named, not fixed (the directory's own loading line and filters need a redesign of its header) |
| commodities/shortages@wide, @phone | 0.45, 0.34 | section#companies "Who has moved with each commodity" at 1.9 s / 1.4 s: Potential shortages grew 1,058 to 7,478 px (phone 2,153 to 15,106) above it from a one-box "Reading stocks, curves…" line | fixed: the loading box holds a screen |
| nfl/players@phone | 0.42 | div "NFL · 2026 week 15" at 1.5 s: "Reading this week's matchups…" (20 px) grew to 29,175 px | not edited here: bets10 holds the matchups header's place in desk.tsx this round |
| report/health@wide | 0.41 | section "Is the data current?" at 1.0 s: "Reading the daily health check…" (38 px) became 3,467 px above it | fixed: the panel's loading line holds a screen |
| board/all@phone | 0.40 | div "Alerts · Today's events" at 1.2 s: the board's cards grew 366 to 9,293 px above it | fixed: the signals hold a screen while the board is read |
| sources/research@wide | 0.46 | section#learn5 (learn's report-card files) | not edited |
| portfolio/all@wide, futures/context@wide | 0.40, 0.39 | the portfolio section 424 to 3,066 px; the futures sessions table above "Sessions, curves and positioning" | named for the next round |

The shared pattern is the one the integrator expected: a one-line loading text that becomes a long list above other
content. The three fixed here use the hold tabs21 used (`min-h-[100dvh]` while loading). Their numbers after the merge
are the integrator's to read.

## Tests

src/lib/tabs22.test.ts (run from scripts/tabs22-suite.test.mjs): the market update on React's re-apply; the checklist's
keys; the feed hold (holding, release, the timer, failures) and its wiring in desk.tsx; shared reads; the next earnings
words and the one-query read against PGLite, with the Best buys wiring; session freshness (including a weekend); each
chip's wiring; learn7's wording; the board's hold. Touched tests pass normally and under scripts/clock-ahead.mjs.

## Skipped as low value

- A page-wide batch route for the market page's ~60 reads: they run in parallel and were back by 2.9 s; the settle was
  the chain, removed here.
- Sharing the company-fundamentals and stock-facts doubled reads: their arguments differ (price, list form); a merged read
  saves one call each and changes nothing a visitor waits for.
- equity/directory, portfolio/all and futures/context shifts: each needs its header or table reworked, not a hold.

## Changelog lines (src/lib/changelog.ts, 2026-12-21)

- fix: Market pages and Options draw their own figures first: the start-up reads for other tabs no longer hold them back, and a stock page no longer reads its breakout checklist, people-saying, attention and context cards a second time when the company's name arrives, so you see the page you opened without waiting for the others.
- feature: Screener › Best buys: each row says when the company next reports ("Earnings Wed Mar 10 after close, in 9 days"), from the earnings dates the site already stores, so you can see a buy that sits just before a report.
- feature: Best buys, Undervalued, Dividends, Heavy-volume days, Signals today, a stock's upcoming catalysts and Short interest say how fresh their main figure is, and turn amber when a newer close or read is due and missing, so you can tell a late list from today's.
- fix: Labels now say what their record is: the Bitcoin card's direction chance is untested, the big-move rankings for coins, futures, currencies and commodities did not pass their test, and the NFL picks are described only.
- fix: Today's board, the daily health check and Potential shortages hold their place while they load, so what sits under them no longer jumps off the screen.
