# tabs44: tabs and tables, round 13 of 40

Owner, 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as well". Value first (2026-12-19): a control a
thumb can hit on the first try, a page that does not move under the reader, and a table whose columns carry figures
rather than dashes. No page gained words without losing more elsewhere (the two table items remove a column each).

Method. Live check 51689189383 (build 7464dc05, the first with tabs43 deployed) was read first, then 51699393148
(build 458e0c57, uiux8 deployed too) to confirm: report.md, report.json
(each phone load's small-tap examples, the layout-shift trace, every table's cells) and the key shots. Each tap fix was
measured with the real stylesheet at 375 px touch, each control's own markup injected into a local page as on main and
as changed (keep/tabs44-walk-tools/tap-inject44.mjs; shot: patches/tabs44-walk/taps-before-after.png). Local dev server
with every outside host refused (guard.mjs), one server, stopped by its pid. Each table item was measured from the live
check's own table cells. No bet tab was opened locally.

## First live check after tabs43 (brief item 1)

- Layout shift: model, model/all, model/cards, equity/directory and report/health are all under 0.1 wide now (none is
  listed; tabs43's holds held). One load over 0.1 site-wide: commodities/lanes@wide 0.11 (upgrade 9).
- Phone taps under 44 px: 1,235 (tabs43's count) -> 636 of 18,975 (3.4%). Events, crypto/coins, cryptodev, picks,
  sports and Today are out of the top ten. Congress is still listed with 18 (now its member names and its report/chart
  links: upgrade 4). Exploder/board still lists "MEI" 27x24 (see Not verified).

## Upgrades (13), before and after

| # | What the owner gets | Before | After | Where |
|---|---|---|---|---|
| 1 | Commodities (overview, all) on a phone: every market's name opens it with one tap | "WTI crude oil" 77x20, "Natural gas (Henry Hub)" 141x20 (26 small on each load) | 77x44, 141x44 (cell-tap) | commodities-round2.tsx |
| 2 | Stocks, Crypto, Futures and Currencies, every list's lead on a phone: the biggest rises and falls are full-size taps | "EXOD +16.67%" 96x20 (6 small on each of eight loads); the lead held 10rem | 97x44 each (a half-character gap keeps the symbol and its move apart once the button is a flex box); the lead's phone hold 13rem, the measured height with six movers (160 -> 208 px), so the list under it does not move | desk.tsx |
| 3 | NFL standings and games on a phone: each team opens with one tap | standings "KC" 17x32 (14 small), games "GB" 19x20 (8 small) | 44x44 | nfl-standings.tsx, nfl-desk.tsx, nfl-game.tsx |
| 4 | Congress on a phone: a member's name, a trade's report and its chart are full-size taps | "Dwight Evans (D, PA)" 134x28, "report" 36x32, "chart" 31x32 | 134x44, 44x44, 44x44 | congress-trades.tsx |
| 5 | Model portfolio (all, rules) on a phone: each fund opens with one tap | "SPY" 24x20 (9 small) | 44x44 | desk.tsx |
| 6 | Screener's phone rows: "More" opens a row's figures with one tap | 28x32 (15 small on screener/unusual) | 44x44 | screener-table.tsx |
| 7 | Shortages on a phone: each market's name and its "Companies tied to…" line are full-size taps | "Cotton No. 2" 93x24, the companies line 311x37 | 93x44, 325x44 | shortages.tsx |
| 8 | One rule for a link that is a row's title (brief item 6): every bet question on the bet lists, records, picks, the strategy record and the outside ledger | 266x37 (two lines), 325x19 (one line), the card title 289x21 (bets/all 16, polymarket/record 18, kalshi/record 12, politics/record 12, econ/record 12 small) | at least 44 tall, full width (301x44, 325x44, 325x44); one CSS rule (main .row-title, phone only), the card title's arrow kept beside its words | styles.css, bet-value.tsx, bet-wrong.tsx, bet-picks.tsx, bets-strategy.tsx, outside-ledger.tsx |
| 9 | Commodities › Lanes on a computer: the Marketstack block is no longer pushed off the screen when the PortWatch transits arrive (brief item 3) | "Reading…" held 41 px, the cards landed 1,405 px (0.11, the site's only load over 0.1) | the block holds 60rem, 80rem from 1280 px (under the landed height at one, two and three columns) | global-macro.tsx |
| 10 | Model › Tests, Sources, Paper record on a phone: the page no longer jumps when each section's figures arrive | each section held 130 px and landed 1,127 to 4,702 px (0.068 each) | each loading section holds 40rem on a phone | model-page.tsx |
| 11 | Portfolio (all, stock) on a phone: the comparison line and the "How this works" fold stay put when the answer line arrives | the answer line landed 253 px tall above them (0.079 each, the top two phone loads) | its place is held (15rem) on a phone while the portfolio reads; wide unchanged | model-portfolio.tsx |
| 12 | Tests › Scoreboard (TABLE): no column of 224 dashes for one figure | "Hit rate" was "–" on 224 of 225 rows (board/scoreboard and report/scoreboard 12.4% empty cells, board/all 12.2%) | a hit rate held by under a tenth of the tests sits under its graded count ("219 · 39% hit") and the column goes; the header says how many have one. Measured from the live cells: 224 empty of 1,800 -> 0 of 1,575 (12.4% -> 0%) | board.tsx, table-columns.ts (sparseColumn) |
| 13 | Explosive › Short squeeze watch (TABLE, uiux8's "empty Squeeze column"): the two short shares are one column | "Short % of shares" a dash on 55 of 63 rows, "Short-sale volume" on 33 (10.7% empty) | one column, a dash only when neither is read ("no share count" when only the flow is): measured from the live cells 88 empty of 819 -> 33 of 756 (10.7% -> 4.4%); the table is 1 column narrower | squeeze-watch.tsx |

## Tables changed

- Scoreboard (Tests, Today's board): the sparse hit rate folded into the Graded cell; a column under a tenth full goes (the
  rule is sparseColumn in table-columns.ts, beside allBlank, for the next tables).
- Short squeeze watch (Explosive, Under $10's squeeze list): one short-shares column instead of two mostly-empty ones.
- Commodities table: market names are full-size taps (its first column on a phone).

## Brief items

1. Read: above.
2. desk.tsx movers (upgrade 2: equity/all's "EXOD" and the same lead on crypto, futures and currencies), commodities'
   "WTI crude oil" and "Gold" (upgrade 1: they are the commodities table's names, commodities-round2.tsx), NFL standings
   (upgrade 3).
3. commodities/lanes: upgrade 9. macro/activity 0.096 is not in this run's list (under 0.07 now); not touched.
4. screener/every on a phone: not done (see next round); e2e2 is merging screener-every.ts this round.
5. markets in the quiet view: the only unclean page in 51689189383 (157 characters at first, 9,359 after 5 s); clean in
   51699393148 (49 of 49). Nothing changed here; watch it next round.
6. The shared rule for question links: upgrade 8.

## Key shots and quiet sweep

Read: today, screener, kalshi-bet-panel, site-status at both widths, the quiet markets shot. Nothing broken: Today's lead
and LEANS UP list read whole on a phone; the screener's count line is plain; the bet panel's NO BET reason, the three
numbered facts and "Money on the table" read whole on a phone. Seen, for a later round: the bet panel's "Do we have an
edge?" and "all 2 views" links are small on a phone. Quiet sweep: 48 of 49 clean in 51689189383 (markets, as above), 49 of 49 in
51699393148. Policy reports 0 of 49 in both. 51699393148 also lists live/news@wide 0.08 and macro/activity@wide 0.075
(down from 0.096); neither over 0.1. The chart shots (CCL 1D/5D) are the chart owner's; not touched.

## Tests

tabs44 suite: 7 tests (src/lib/tabs44/tabs.test.ts via scripts/tabs44-suite.test.mjs; the child env drops
NODE_TEST_CONTEXT), with negative controls (a column blank on every row is not sparse, a tenth-full column stays; no
old Congress padding; no row title left with "block"). tabs36's squeeze-table test follows the merged column (6 right-
aligned columns, not 7). Related files (scripts/related-tests.mjs plus every scripts/*.test.mjs, test-list,
test-figures and the ledger tests), 508 files in batches of 10 with no-real-fetch preloaded: normally 3,771 pass / 2 fail
(tabs25's suite read the lead's old 10rem hold, fixed to 13rem; ux1's "ten years replay in well under a second" took 9.8 s
under load), under the clock-ahead preload 3,773 pass / 1 fail (chart-catalysts.server timed out at 36 s under load). Run
alone after the fix (ux1, chart-catalysts.server, the tabs25, tabs36 and tabs44 suites): 33 pass / 0 fail each way: the
two timing failures are load, not this branch. Narrow typecheck on the 21 changed files: exit 0. No changelog.ts, register, test-ledger or package.json change;
no workflow or smoke-script change; no migration; no chart file.

## Not verified

- Every tap size is the control's markup with the real stylesheet, not the page drawn with data; the live check after
  deploy is the proof.
- Exploder/board's "MEI" 27x24: its ticker already carries cell-tap and its markup measures 44x44 locally; the 24 px
  control on the live page is another one (not found in explosive-board.tsx). Next round, from a live trace.
- The PortWatch hold (60rem / 80rem) is set from the live trace's landed height at 1440 (1,405 px); at two columns and
  on a phone it lands taller (cards stack), so it is under the landed height, not measured there.
- The lead's 13rem phone hold equals six movers' measured height; very long symbols could wrap a fourth line.
- The model sections' 40rem and the portfolio's 15rem are from the live trace's heights; not re-measured with data.
- The row-title rule draws a one-line title a little taller on a phone (19 -> 44 px, less the 0.25rem margins).

## Skipped as low value

- events/themes model names (239x17, 44 small): dense research rows; 44 px rows would double the list for links rarely tapped (as tabs43).
- markets:stock "4 catalysts on…" 22x329: chart markers, the chart owner's files.
- crypto/all and crypto/prices 0.07 wide (a 50 px move under the view bar): under 0.1; its source block is not yet found.

## Next round, ranked

1. Read the first live check after this round: commodities/lanes under 0.1; portfolio and model/forward, sources and
   tests under 0.05 on a phone; board/scoreboard and exploder/squeeze off the empty-cells list; commodities, NFL,
   Congress, the bet lists and records out of the small-tap top ten.
2. Exploder/board's 24 px ticker control (find it from the live page's markup) and the bet panel's small "Do we have an
   edge?" and "all 2 views" links.
3. screener/every@phone's breakout watchlist from the stored list on the first paint (after e2e2 merges); the quiet
   view's markets page if it is unclean again.
4. crypto/all 0.075 and crypto/prices 0.071 wide, live/news 0.08, macro/activity 0.075, dividends/method 0.07.
5. Tables: equity/sentiment's "Change" column (31 of 100 dashes), swing/bands' "Band broke" (43 of 50), futures/context's
   "Next vs front contract" (83 of 134): each a candidate for sparseColumn or a fold.
6. Phone pages over 12,000 px: nfl/news ("This week's role news" 8,409 px).

## Changelog lines

- fix: On a phone, the names on the Commodities table, the biggest rises and falls on the Stocks, Crypto, Futures and Currencies lists, the NFL teams, Congress members and their report and chart links, the model portfolio's funds, the screener's More and the Shortages names are full-size taps. (tabs44-a)
- fix: On a phone, every bet question on the bet lists and the records is a full-size tap, under one shared rule. (tabs44-a)
- fix: Commodities lanes, on a computer: the shipping chokepoint cards no longer push the block below off the screen when they arrive. (tabs44-a)
- fix: On a phone, the Model page's tests, sources and paper record sections and the model portfolio's answer line hold their place while they load, so the page no longer jumps. (tabs44-a)
- feature: Scoreboard: a hit rate that only a few tests have yet is shown under its graded count instead of a column of dashes. (tabs44-a)
- feature: Short squeeze watch: the short share of shares and the short-sale volume share one column, so a row shows a dash only when neither is read. (tabs44-a)
