# tabs41 audit, round 10 of the tab and table track (2026-12-24)

Owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as well". Base: origin/main with tabs40.
Started from research/tabs40/audit.md's ranked list and the brief's six items, ranked by value: a table a phone can
read without scrolling sideways, a control a thumb can use, and a live-check figure that is true rather than an
artefact of how it was measured.

Method. As in rounds 1 to 9: a LOCAL dev build (vite dev on 127.0.0.1, every outbound connection refused by a socket
and fetch guard, the browser refusing every host but 127.0.0.1; server functions answer 500 unless a fixture is
named). One dev server, stopped by its pid at the end. Fixtures are made up and labelled (40 scoreboard rows "Fixture
forward test N", 30 graded exploder picks FXA0.., nine fixture funds with 116 pretend trades, one evidence view for
AAPL with "(fixture)" in every reading). Each "before" was drawn with the base version of the one changed file put
back for one load. Bet tabs were not opened locally (props pairs and the weather pick pair: source and test only).
Live figures come from live-check artifacts downloaded with gh; the live site was not opened from this machine.
Shots and walk records: patches/tabs41-walk/ (outside the repo); tools: keep/tabs41-walk-tools/ (walk.mjs gained
SCROLLALL and JSCLICK, and its TAPSEL count now measures a checkbox by its label, as the live check does).

## Upgrades, by value

| # | What the owner can now do or trust | Before | After | Evidence |
|---|---|---|---|---|
| 1 | The live check's tap count is the real one: each control counted once | smoke.mjs counted `taps.total` twice per control, so every "N of M controls under 44 px" had M doubled and the share halved (run 51569763880: "5,896 of 40,138 (14.7%)"; the real total is about 20,069, so about 29%) | one count per control | local smoke on model/tests and exploder/board, phone, base script: totals 1,108 and 470; after: 48 and 235 (the second is exactly half: same page, same controls) |
| 2 | The phone pass is a touch screen, as a phone is | the phone load had a mouse pointer (`pointer: fine`), so Model › Tests drew its 376 chart dots as 5 px links (drawn as plain dots on a touch screen since tabs12): model/tests@phone 506 of 1,108 "under 44 px", the second-largest load on the site | `hasTouch` on the phone context: `pointer: coarse`, `hover: none` (checked in the headless shell) | local smoke, base script: model/tests@phone 506 of 1,108 small (the live figure exactly); after: 0 of 48 |
| 3 | Completeness reads a cell that spans columns as filling them (brief item 2) | a body row was read one cell per column; the scoreboard's "no count read onto this board" spans Written and Graded, so every later cell slid one column left and Status had no cell (board/scoreboard, report/scoreboard 13.9% empty, board/all 13.6%: the second-highest shares on the site) | each cell repeated across its colSpan, as the header row already was | test: a scoreboard-shaped row read one-for-one leaves Status with no cell; spread, every column has its cell and the row reads 0 empty. Live figure: next live check (not verified) |
| 4 | Scoreboard on a phone: every forward test is a card whose name is one full-size link to its test (brief item 5; table item) | a 760 px table scrolled sideways in a 75vh box; each row's test id an 18 px link under the name (board/scoreboard@phone 214 of 486 small, report/scoreboard 211, board/all 215) | card: name as a 44 px link, status pill, written and graded (or "No count read onto this board"), hit rate and baseline when present, what it is judged at and days left, id and registration date; first ten with "Show all N tests"; the table unchanged from the small width up | local, 40 fixture rows at 375 px: controls under 44 px 40 of 41 -> 0 of 12 (before/after-tab_board_v_scoreboard-375-el.png) |
| 5 | Challenge › every pretend trade reads on a phone (brief item 4; table item) | a seven-column table; at 375 px Amount and Cost charged were cut off at the right edge | one line per trade: day, Bought or Sold, symbol, amount; under it shares at price and the cost; newest ten first with "Show all N trades" | local, 116 fixture trades at 375 px: before shows Day..Price only (before-tab_challenge_v_account-375-el.png), after every figure in view (after-...-el.png) |
| 6 | Challenge › what it holds reads on a phone (table item) | an eight-column table scrolled sideways (Worth, Share, Change off screen) | a card per holding: name as a 44 px button (opens it as before), worth and change since bought on the first line, shares, paid, last close and share of the account under it, the live price line, the stock facts | local, nine fixture funds at 375 px (before-hold / after-hold shots); 1,046 -> 1,052 px |
| 7 | Exploder › the forward record's graded weeks read on a phone (brief item 4; table item) | an eight-column 30rem table: at 375 px only #, Stock and Name were in view, the 60-session move and the rose/fell answers off screen | a card per pick: rank, stock, name, the move (coloured), close at the list, rose 50% and fell 40% yes/no, the grading note; first ten with "Show all" | local, one fixture week of 30 picks, folds opened: the week 2,225 -> 1,195 px, the move in view on every card (before/after-tab_exploder_v_research-375-el.png) |
| 8 | Exploder › this week's forward list reads on a phone (table item) | a six-column 26rem table: at 375 px the close and "Since" (each pick's move after the list) were off screen | a card per pick: rank, stock, name, its move since the list (or why not read), the close; the stock facts under it as before; Detailed adds the score | local, 12 fixture picks at 375 px: 987 -> 926 px, the move in view (before/after-list-...-el.png) |
| 9 | A stock's "What the evidence says" is shorter on a phone (brief item 3) | the figures shown beside (never counted) and the four-sentence test footer always open: the block was 1,876 px of markets:stock@phone's 13,643 (live 51569763880) | a phone starts "N figures shown beside, not counted" and "how the count is tested" as one line each; the context label and "Not advice." stay in view; a computer is unchanged | local, fixture view: block 1,590 -> 1,348 px at 375; 1,305 -> 1,305 at 1440 |
| 10 | Checkboxes are full-size taps on a phone | the explosive filters were 13 px boxes in 20 to 36 px labels ("All three parts only", "Only rows with a passed rule", "Most ingredients first") | styles.css (phone or touch block): a label holding a checkbox or radio is 44 px tall, the box 20 px; the live check measures such a box by its label (the label takes the tap) | cbprobe at 375 px: exploder/board 13x13 in 80x20 and 129x36 -> 20x20 in 87x44 and 136x44; exploder/breakout 13x13 in 192x36 and 148x36 -> 20x20 in 199x44 and 155x44; board/all's switch 15x20 in 309x44 -> 20x20 in 309x44 |
| 11 | Weather and Economy: the crowd's pick and ours keep their own heights (brief item 6) | the phone's Crowd pick box stretched to its neighbour's height, about 80 px of empty box under "71% at today's prices" (key shot weather-pick@phone, runs 51565764111 and 51569763880) | `items-start` on both two-box grids | source and test (bet tab: not opened locally); the next key shot shows it |
| 12 | Props: the exchange-and-sportsbook pairs read on a phone (brief item 4; table item) | an eight-column table in its own box (tabs40), scrolled sideways on a phone | a card per pair: player and team, settled or waiting, the number and book line, the exchange's price and spread beside the sportsbook's chance, the game and hours before kickoff; first ten with "Show all" | source and test (bet tab: not opened locally) |

## Tables changed

Seven tables:
- Phone cards (the table unchanged from the small width up): board.tsx (forward-test scoreboard, shown on three
  pages), challenge.tsx (holdings; every pretend trade), exploder-forward.tsx (this week's list; a graded week's picks), props-book.tsx
  (exchange and sportsbook pairs).
- Phone length: evidence-block.tsx (not a table; the block beside the stock's key figures).
Measurement: smoke.mjs's completeness reader now spreads a spanned body cell, so tables with a colSpan cell are read
column for column.

## Live checks read

Run 51569763880 (11:07Z, build 89cb935d, before tabs40): AMBER, 0 failing, 40 to look at. Quiet sweep 49 of 49 clean,
Policy reports 0 of 49. Tap targets "5,896 of 40,138" (the total doubled, upgrade 1); swing/record@phone 1,349,
model/tests@phone 506 (upgrade 2), the three scoreboard loads 211 to 215 (upgrade 4), dividends/all 175. Five
missing-section lines. Phone heights over 12,000 px: markets:stock 13,643, today/all 12,208, kalshi/markets 12,187.
Key shots: weather-pick@phone's Crowd pick box stretched (upgrade 11); site-status@phone still "1 free ones".

Run 51585457665 (12:44Z, build 38fa9845, tabs40 deployed; brief item 1):
- tabs40 confirmed on the deployed build: swing/record@phone 1,349 -> 3 of 2,748 controls under 44 px; dividends/all@phone
  175 -> 3 of 432; options/unusual@phone 154 -> 3 of 140 and options/all 154 -> 3 of 168; missing-section lines 5 -> 0;
  today/all@phone 12,208 -> 11,688 px (under the 12,000 budget); key shot site-status@phone reads "249 sources in use,
  1 free one not used yet". Site-wide: 5,896 -> 3,800 small (the report's "of 39,410" is still doubled).
- setups/revenue settled in 1.89 s (phone) and 2.30 s (wide), read "newest Dec 24, 4:31 AM": again not the first visit
  of the day, so the cold first-visit timing is still not seen live.
- Still over: markets:stock@phone 13,643 px (upgrade 9 takes about 240 px of the evidence block; the rest is the AAPL
  section's chart and Catalysts block, the chart owner's files); kalshi/markets@phone 11,709 px, under the budget this run.
- Quiet sweep: 49 of 49 clean at wide; Policy reports 0 of 49; quiet key shots (today, CCL 1D at both widths) clean.
- Key shots read for layout: today@phone (two-line calls, readable), weather-pick@phone (the Crowd pick box still
  stretched to its neighbour's height: upgrade 11 is not deployed yet), kalshi-bet-panel (NO BET with its reason, four
  facts, exchange table), track-record-scorecard (eight chances, the 2 / 3 / 3 split), screener, ccl-1d: fine.
- Tap leaders now: model/tests 508 (upgrade 2: a measurement artefact), the three scoreboards 213 to 217 (upgrade 4),
  exploder/breakout 143 and exploder/board 139 (two 13 px checkboxes each, upgrade 10; the rest are tickers in cells
  with other content), cheap/squeeze 64 (checkboxes, upgrade 10), cheap/wide, catalysts, cheap/news.

## Tests

tabs41 suite: 9 tests (src/lib/tabs41/tabs.test.ts through scripts/tabs41-suite.test.mjs). The completeness test
carries its positive control (the same scoreboard row read one-for-one and spread); the tap test checks one count per
control, the label rule and the touch phone, and that the page it corrects draws dots as links only for a fine pointer.
ux2.test.ts follows the measured box; tabs39's test follows the trades box's `hidden ... sm:block`.
On 38fa9845 (tabs40 merged), both commits: every test file that reads, greps or imports a changed file (smoke.mjs,
styles.css, the six components, phone-list), every scripts/*.test.mjs, test-list, test-figures, the ledger test, ux2,
tabs39, tabs40 and tabs41: 293 files, 1,899 pass, 0 fail normally and 1,899 pass, 0 fail with clock-ahead (absolute
preload paths, batches of 10). Before the rebase (on 48167bbd) the same list less props-book's tests found the two
test lines that followed the change (ux2, tabs39), fixed in the same commits. Narrow tsc on the 9 changed .ts/.tsx
files: exit 0. Local smoke (base vs new smoke.mjs, model/tests and exploder/board, phone): totals 1,108 and 470 ->
48 and 235; model/tests small 506 -> 0.
After the rebase onto 79d2dee3 (weak6 merged): weak6's scripts/related-tests.mjs lists 338 files for this branch; the
69 not in the list above (one hop through importers: challenge, exploder-forward, explosive, guards and others): 635
pass, 0 fail each way; the always-run set with the tabs41, tabs39, tabs40, ux2, smoke and weak6 tests: 120 pass, 0 fail
each way. CI: builder/tabs41 run 51588526747 (both code commits on 38fa9845) passed: build, four test shards, safety,
check.

## Not verified

- The live check's new figures (tap totals, model/tests@phone, the scoreboards' empty share) until a live check runs
  the new smoke.mjs.
- Props pairs and the weather pick pair on a rendered page (bet tabs are not opened locally).

## Skipped as low value

- crypto/sentiment's 34% empty cells: Change (26 of 28) and Experts (23 of 28) are mostly empty because few names have
  an expert reading five sessions back; the columns already drop when empty everywhere. Hiding a column that has two
  real figures would hide those two.
- kalshi/markets@phone at 12,187 px (run 51569763880; 11,709 in run 51585457665): a bet tab whose height moves with the
  day's markets; it needs a look at the live page's parts, not a guess.

## Next round, ranked

1. Read the first live check that runs this round's smoke.mjs: the tap total no longer doubled (about 19,700 phone
   controls), model/tests@phone near 0, the scoreboards' empty share (13.6 to 13.9% expected to fall to the real
   empties), the scoreboards' and checkbox loads' small counts, weather-pick@phone's two boxes at their own heights.
2. Tickers in cells that hold more than the link (exploder/board "MEI" 27x24, cheap/wide "USAR" 36x20, catalysts "DX"
   17x20): tabs40's rule covers a link alone in its cell; a ticker followed by a chip or a name needs its own rule or
   a phone card.
3. cheap/news@phone: "QTRX Quanterix Corporation" 100x42 buttons, 2 px short of the line; one class.
4. markets:stock@phone still 13,643 px: the AAPL section (4,431 px div, Catalysts 2,224 px) with the price chart's
   owner; Key figures 1,530 px appears twice in the tallest-parts list (check whether it is drawn twice).
5. setups/revenue's cold first visit: watch the first live check after 00:00 ET.
6. Phone cards for the next sideways tables: the challenge's "more aggressive versions" (7 columns) and its backtest
   year by year.

## Changelog lines

- fix: The site's own check of how many buttons are too small on a phone counted each one twice and ran as a mouse; it now counts once, as a touch screen, so its figures are the real ones. (tabs41-a)
- fix: The site's own completeness check reads a cell that spans two columns as filling both, so the forward-test scoreboard no longer looks 14% empty. (tabs41-a)
- feature: On a phone, the forward-test scoreboard shows each test as a card whose name opens its test with a full-size tap, with its counts, what it is judged at and the days left. (tabs41-a)
- feature: On a phone, the $1,000 challenge shows each holding and every pretend trade as a short card, with the amount and cost that used to sit off the screen. (tabs41-a)
- feature: On a phone, the exploder's forward list and its graded weeks show each pick as a card with its move in view. (tabs41-a)
- feature: On a phone, the props page's exchange and sportsbook pairs show each player as a card with both prices side by side. (tabs41-a)
- fix: On a phone, a stock's "What the evidence says" opens the figures shown beside it and how the count is tested only on a tap, so the block is shorter. (tabs41-a)
- fix: On a phone, every checkbox filter is a full-size tap. (tabs41-a)
- fix: Weather and Economy: the crowd's pick box no longer stretches to the height of ours. (tabs41-a)
