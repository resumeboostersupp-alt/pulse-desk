# tabs42 audit, round 11 of the tab and table track (2026-12-24)

Owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as well". Base: origin/main with tabs41
(c1dd4d90). Started from research/tabs41/audit.md's ranked list and the brief's six items, ranked by value: a page
that does not jump while it loads (a jump moves the row a reader was about to tap), a control a thumb can use, and a
table a phone can read without scrolling sideways.

Method. As in rounds 1 to 10: a LOCAL dev build (vite dev on 127.0.0.1, every outbound connection refused by a socket
and fetch guard, the browser refusing every host but 127.0.0.1; server functions answer 500 unless a fixture is
named). One dev server, stopped by its pid at the end. The only fixture is the listed directory's first page built
from the built-in copy that ships with the site (fix-directory.json). Each "before" was drawn with the base version of
the one changed file put back for one load, or (the tap probe) with the same markup without this round's class. Bet
tabs were not opened locally (Politics' Big money: source and test only). Live figures come from live-check artifacts
downloaded with gh (51589205865 on 79d2dee3, 51594364121 on bbb320db, 51519890122 on c925f2c1); the live site was not
opened from this machine. Shots and walk records: patches/tabs42-walk/ (outside the repo); tools:
keep/tabs42-walk-tools/ (cell-tap-probe.mjs: the real stylesheet at 375 px touch with the real markup of each
ticker cell, as on main and as now; cls-probe.mjs: the layout-shift sum and a capped card's heights over time).

## Upgrades, by value

| # | What the owner can now do or trust | Before | After | Evidence |
|---|---|---|---|---|
| 1 | A long card no longer jumps 245 px while it loads (equity/directory, and every capped card on a screen under 1,173 px tall) | the hold and the "tall" test used 880 px, but the stylesheet cuts a capped card at min(880 px, 75% of the screen): on a 900 px screen the card was held at 920 px, then cut to 675 px (live trace: `h 920→675 div.desk-body.desk-capped`, equity/directory@wide 0.42 and 0.38) | the hold and the test read the cap the card will really get (`capOf(innerHeight)`, set before first paint): held at 715 px, cut to 675 px (40 px) | desk-grid.tsx; the test checks the component's 880 and 75% against `.desk-capped`'s own `min(880px, 75vh)`. Not seen live yet |
| 2 | Equity › Every listed name: the search box and table stay put when the directory arrives | the counts line and the wider-scan line were drawn only once the directory came, two to eight lines (live: `dy 88` under "Wider nightly scan…", 0.353 of the 0.382, run 51594364121) | both lines hold their height from the first paint ("Reading the directory…"; 80 px phone, 32 px wide; 48 and 16 for the second) | listed-directory-body.tsx |
| 3 | Model › Scorecard and Model › Everything: the model list is readable at once and the page does not jump (0.134 and 0.116 wide, both runs) | a one-line "Loading the register…" held a screen, then the register's table replaced it | the table (a fixed list of models) is drawn from the first paint; only its three register cells read "reading…" | model-scorecard.tsx; tabs24's test follows the change |
| 4 | Politics › Big money and Congress: the House floor list is not pushed off the screen on a phone (0.144) | the card's code-loading placeholder was 128 px; the card arrived 1,367 px tall | the door holds the card's own height while its code loads (85rem phone, 40rem wide: its trade tape holds 72rem and 34rem while it reads, plus title and intro) | tabs35-doors.tsx (door gains a `hold`; the other 21 doors keep 128 px). Bet tab: source and test only |
| 5 | Under $10 › More readings on a phone: the trials card stays put (0.083) | the Reg SHO threshold list grew 60 → 594 px when it arrived | held at 36rem (576 px) on a phone while it reads | free-sweep.tsx |
| 6 | Tickers that share a cell with a name, a chip or the page/screener links are full-size taps on a phone (brief item 2) | ux2's 44 px rule leaves out any class holding "underline", which caught every `hover:underline` ticker button; tabs40's rule covers a link alone in its cell only. Live: catalysts "DX" 17x20, exploder/board "MEI" 27x24, cheap/wide "USAR" 36x20 and "page" 29x24, exploder/top "BBCP" 40x20, swing/bands "PAYO" 31x17, drivers "IMMR" 38x20 | a `cell-tap` class (44 px, inline-flex, -6 px margins so a row grows 9 to 12 px) on: catalysts (three lists), catalyst-explode (two), explosive-board (stocks and assets), the breakout radar and the Screener's breakout watchlist, squeeze watch, drivers (two), the under-$10 wide list, StockLinks (page/screener, on every list that shows them) and TickerLink (every ticker link) | probe at 375 px touch: 24 of 24 controls under 44 px → 0 of 24 (board 23x20 → 44x44, catalysts 17x20 → 44x44, wide 35x20 → 44x44, page 27x24 → 44x44); rows 77 → 86, 37 → 49, 37 → 46 px. Shots cell-tap-before/after.png |
| 7 | Under $10 › With good news and Equity › Sentiment: each name is a full-size tap (brief item 3) | the wrapped name buttons were 100x40 to 42 (live: "QTRX Quanterix Corporation" 100x42; 54 and 35 small) | min-h-11 below the small width | probe: 100x40 → 100x44, 97x20 → 97x44 |
| 8 | Challenge › How long: the more aggressive versions read on a phone (brief item 6; table item) | a seven-column table: at 375 px "Losing years", "Against the list" and the verdict were off the screen | a card per version: verdict at the top, $1,000 became and the yearly rate, worst fall and losing years, the gap against the list in each half with its standard errors | shots before-/after-tab_challenge_v_long-375-el.png |
| 9 | Challenge › How long: the backtest year by year reads on a phone (brief item 6; table item) | a four-column table under three long labels, values to $2,208,298 | a card per version: yearly rate, worst fall, when it passed a million, then the 26 year ends two across | shot after-years-…-el.png (three cards, 1,114 px; three across overlapped "$1,001,110", so two) |
| 10 | A stock's Key figures card is two figures across on a phone (brief item 4's page; table item) | seven company figures one per row below 420 px | two across from the phone up (four rows instead of seven) | ticker-header.tsx |

Brief items with a finding and no change:
- Item 4: "Key figures" is not drawn twice. desk.tsx's figures block is a section labelled "Key figures" that holds the
  ticker's own Key figures card (ticker-header.tsx's StatGrid); the live check's tallest-parts list names both because
  one sits inside the other. Its height was the one-column card (upgrade 10).
- Item 5: setups/revenue on the first live check after 00:00 ET (51519890122, 05:55Z, build c925f2c1) settled in
  2.42 s on a phone and 2.31 s wide ("Loading the latest filed revenue…" until 0.90 and 0.76 s), under the 4.0 s line.
  Whether the server's own cache was cold at that load is not visible from the artifact.
- Item 1: tabs41 (with its smoke.mjs) merged at c1dd4d90 during this round; see "Live checks" for what was read.

## Tables changed

Four tables, and the cells of eleven more:
- Phone cards (the table unchanged from the small width up): challenge.tsx (the more aggressive versions; the
  backtest year by year).
- Phone grid: ticker-header.tsx (Key figures: two across).
- Drawn at once: model-scorecard.tsx (the scorecard's rows before the register arrives).
- Ticker cells made full-size taps on a phone: catalysts-tab (list, calendar, symbol button), catalyst-explode (two),
  explosive-board, breakout (radar and watchlist), squeeze-watch, drivers-panel (two), under10-wide, and every table using StockLinks
  or TickerLink (bb-squeeze, swing, swing2, top-picks, deals, and the rest).

## Live checks

Run 51589205865 (13:08Z, build 79d2dee3) and run 51594364121 (13:39Z, build bbb320db, audit19): both before tabs41
deployed, so the tap totals are still doubled (3,797 of 39,414) and model/tests@phone 508. Layout shift over 0.1:
equity/directory@wide 0.423 then 0.382 (upgrades 1 and 2), politics/money@phone 0.144 (upgrade 4), model/scorecard
0.134 and model/all 0.116 wide (upgrade 3). Tap leaders after the scoreboards and checkbox loads: exploder/breakout,
exploder/board, cheap/squeeze, cheap/wide, catalysts, cheap/news (upgrades 6 and 7).
Quiet sweep: 48 of 49 clean in both runs (49 of 49 in 51585457665); Policy reports 0 of 49. The one: markets in the
quiet view "157 characters in main at first, 9,374 after 4 s" (twice). The shot after 4 s is complete (SPY: price,
Marketstack facts and the signal reading). No client change touched the markets tab between the clean run's build
(38fa9845) and 79d2dee3 (weak6 changed scripts and server files only), so this is a slow first read on new builds,
not a drawing fault; it stays on the list.
Key shots read for layout (51594364121): weather-pick@phone (the Crowd pick box still stretched: tabs41's fix was not
deployed in that build), track-record-scorecard@phone (eight chances, cards readable), screener@phone (Best buys
first), today, kalshi-bet-panel: nothing new wrong.

Run 51605821445 (14:50Z, build c1dd4d90: tabs41 deployed, the first live check with its smoke.mjs; brief item 1):
- tabs41 confirmed on the deployed build: phone controls 39,414 -> 18,564 (counted once), 2,291 under 44 px;
  model/tests@phone 508 -> 0 of 48; board/scoreboard 216 -> 0 of 39, report/scoreboard 213 -> 0 of 38, board/all 217 ->
  0 of 45; markets:stock@phone 13,643 -> 12,759 px; the weather-pick@phone key shot's Crowd pick box now ends at its
  own text (about 60 px shorter than Our pick); quiet sweep back to 49 of 49 (the markets "157 characters" was a slow
  first read on the two earlier builds, not a drawing fault); Policy reports 0 of 49; 0 failing.
- The scoreboards' empty share fell only from 13.9% to 12.4%: spreading the spanned cell added cells (1,553 -> 1,736)
  but the 216 empty ones are real "–" (a test with no hit rate or bar yet), so there is nothing false left to fix there.
- The tap leaders are now exactly this round's upgrades 6 and 7: exploder/breakout 141, exploder/board 137,
  cheap/squeeze 61, cheap/wide 60, catalysts 57, cheap/news 53 (the checkbox part went with tabs41). Layout shift over
  0.1: equity/directory@wide 0.366, model/scorecard 0.135, model/all 0.115 (upgrades 1 to 3); politics/money@phone 0
  this run (0.144 in 51589205865: it depends on which part arrives first; upgrade 4 holds it either way).
- The run before it (51602712569, same build) was RED on one load: markets:coin@phone, React error 418 (the server's
  and the browser's first HTML differed). It did not repeat in 51605821445 or at wide; no code in the coin page reads
  the pointer or touch at render time, and a coin page draws a live price, so it reads as a text race on a live
  figure. It is on the list below.

## Tests

tabs42 suite: 8 tests (src/lib/tabs42/tabs.test.ts through scripts/tabs42-suite.test.mjs, child env without
NODE_TEST_CONTEXT). The cap test reads the component's 880 px and 75% against the stylesheet's `.desk-capped`, so the
two cannot drift apart again; the cell-tap test carries a positive control (ux2's rule still leaves "underline"
classes out, which is why the class is needed). tabs12's and tabs24's tests follow the changed hold and scorecard.
scripts/related-tests.mjs listed 461 files on the base with tabs41 cherry-picked (435 after the rebase onto c1dd4d90,
all within the 461 but listed-directory.test.ts and symbol-master.test.ts, run on their own: 28 pass, 0 fail each way).
461 files in batches of 10, absolute preload paths: normally 3,365 pass, 7 fail; with clock-ahead 3,372 pass, 0 fail.
The seven: tabs36's and tabs40's tests (each counted twice, directly and through their suite) still grepped the ticker
classes without cell-tap; both follow the change (17 pass, 0 fail each way after). audit18's and audit19's suites
(timed out at 871 s each while the machine's load average was over 50) and ownerdec1's host-lease test: 4 pass, 0
fail when run alone, so a timing failure under load, not this branch. Narrow tsc: 27 files exit 0 (before the
rebase), then the 20 changed .ts/.tsx files on c1dd4d90 exit 0.

## Not verified

- Every layout-shift change on the deployed build (upgrades 1 to 5) until a live check runs it. Locally the
  directory's capped card did not reproduce the 920 → 675 step (on this machine the fixture arrived before the first
  measurement); the arithmetic and the source test stand in for it.
- Politics' Big money hold on a rendered page (a bet tab, not opened locally).
- The Key figures grid on a rendered stock page (it needs the SEC figures read).

## Skipped as low value

- Model › Cards (0.095 wide): each card grows when its tests' "said" lines arrive; the height depends on which tests
  say what, so a fixed hold would be a guess.
- Crypto › All (0.076 wide): the price table grows by 46 rows as the board fills; a hold would need the board's size.
- Portfolio (0.079 phone): model-portfolio.tsx is sig6's file this round.
- Words in the first render (options 24,448, nfl/news 23,724, exploder/research 21,896): almost all of it sits inside
  closed folds; drawing fold bodies only when opened is a site-wide change with its own risks (find-in-page, the site
  search's anchors), not a one-round item.
- record/events' empty-looking tables: two tables with blank headers are not counted by completeness (148 cells, 18
  empty are the "–" of the page-by-page check), so there is nothing false to fix.

## Next round, ranked

1. Read the first live check after this round deploys: exploder/breakout, exploder/board, cheap/squeeze, cheap/wide,
   catalysts and cheap/news near 0 small (2,291 of 18,564 now); equity/directory, model/scorecard and model/all under
   0.1 wide.
2. markets:coin@phone's React error 418 (run 51602712569, once): if it repeats, find the text that differs between
   the server's HTML and the first client render on a coin page (a live price or a "seconds ago" drawn during SSR).
3. Tickers in cells still outside cell-tap: congress ("AMD" 32x20), crypto/coins and cryptodev ("BTC" 29x18),
   buy/stocks ("NUAI" 40x24), events/all ("CAG" 36x28), equity/all's movers
   ("GPRO +56.12%" 102x20).
4. sports/nhl and sports/all: "Kalshi market" links 82x32 (36 and 30 small).
5. Model › Cards (0.095): hold each card's test lines by count.
6. markets:stock@phone height after upgrade 10 (12,759 px in 51605821445, budget 12,000; the chart and Catalysts block are the chart owner's).

## Changelog lines

- fix: Long cards no longer jump while they load on screens under about 1,170 px tall: a card now waits at the height it will be cut to, not 245 px taller. (tabs42-a)
- fix: Equity, every listed name: the search box and the list stay put when the directory arrives. (tabs42-a)
- fix: Model scorecard: the list of models is drawn at once, and only the verdict cells wait for the register, so the page no longer jumps. (tabs42-a)
- fix: Politics, Big money: on a phone the House floor list is no longer pushed off the screen while the trade tape loads. (tabs42-a)
- fix: Under $10, more readings: on a phone the trials card stays put while the delivery-failure list loads. (tabs42-a)
- fix: On a phone, a ticker that shares its cell with a name, chips or the page and screener links is a full-size tap (catalysts, the explosive board, breakout rules and the breakout watchlist, squeeze watch, what's pushing these stocks, all stocks under $10, and every ticker link). (tabs42-a)
- fix: On a phone, the names on the sentiment boards are full-size taps. (tabs42-a)
- feature: On a phone, the $1,000 challenge's more aggressive versions and its backtest year by year show as cards with every figure in view. (tabs42-a)
- feature: On a phone, a stock's Key figures show two across, so the card is about half as tall. (tabs42-a)
