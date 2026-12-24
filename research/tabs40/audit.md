# tabs40 audit, round 9 of the tab and table track (2026-12-24)

Owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as well". Base: origin/main with tabs39
(40808991). Started from research/tabs39/audit.md's ranked list and the brief's six items, ranked by value: a control
that can be used on a phone, a figure read sooner, a finding that is real rather than noise.

Method. As in rounds 1 to 8: a LOCAL dev build (vite dev on 127.0.0.1, every outbound connection refused by a socket and
fetch guard, the browser refusing every host but 127.0.0.1; server functions answer 500 unless a fixture is named),
one dev server, stopped by its pid at the end. Fixtures are made up and labelled (forty unusual prints and thirty big
calls on symbols FXA..FXH, forty dividend rows "DVAA".., all "fixture"). Each "before" was drawn with the base version of
the one changed file put back for one load. Bet tabs were not opened locally (props-book is a bet tab: source and test
only). Live figures come from live-check artifacts downloaded with gh; the live site was not opened from this machine.
Shots and walk records: patches/tabs40-walk/ (outside the repo); tools: keep/tabs40-walk-tools/ (walk.mjs gained
TAPSEL, the live check's own under-44-px rule inside one element, and FULL; new tap-probe.mjs, tables-probe.mjs,
parts-h.mjs; probe-sticky.mjs gained OPENALL).

## Upgrades, by value

| # | What the owner can now do or trust | Before | After | Evidence |
|---|---|---|---|---|
| 1 | On a phone, every ticker that stands alone in a table cell (the swing record's 400 picks, the track tables, every `.dt` table) is a full 44 px tap | ux2 C's rule lifts a link alone in a cell, but excludes any class containing "underline"; TickerLink's class carries "no-underline" (and SiteLink's base "underline"), so every ticker stayed 17 to 20 px tall: swing/record@phone had 1,349 of 2,748 controls under 44 px ("CCC" 27x17, live check 51549368103) | a second rule for `a[href][class*="no-underline"]:only-child` in a cell: inline-flex, 44 x 44 px, a negative block margin so the row grows only 12 px | tap-probe.mjs (the site's own stylesheet, TickerLink's real class, 375 px touch): 8 of 8 links under 44 px -> 0 of 8 ("27x17" -> "44x44"), rows 37 -> 49 px (before/after-taps-375.png). The before reproduces the live example exactly (27x17) |
| 2 | Dividends on a phone: each row's ticker opens its history with a full tap | the ticker button was underlined text, 31x20 to 38x20 (dividends/all@phone 175 under 44 px, live) | the button is 44 x 44 px below the small width, its margin keeps the row height | local, 40 fixture rows at 375 px: 120 of 179 controls under 44 px -> 0 of 179; page height 7,592 -> 7,592 px (before/after-div-walk.json; the first-screen photos do not reach the table) |
| 3 | Options › Unusual options on a phone reads as a list of trades: stock, contract, money paid, which side (a guess), when | a 13-column table scrolled both ways inside its box (options/unusual@phone 154 of 418 controls under 44 px, live; "QQQ" 33x20) | a card per print, the first ten with "Show all N prints"; the stock name is a 44 px button that filters to that stock; the side is coloured words, not a pill; Detailed adds days left, volume against open interest and the rank score; the table is unchanged from the small width up | local, 40 fixture prints + 30 fixture big calls, 375 px, whole options page: controls under 44 px 42 of 100 -> 1 of 44; content height 8,295 -> 2,784 px (before/after-opt-*-375.png); 1440 px unchanged (after-opt-*-1440.png) |
| 4 | Options › Big and unusual calls on a phone: each contract with its premium, volume against open interest and its own average, why flagged | a 12-column table scrolled both ways | a card per contract, the first ten with "Show all N contracts"; flags in one line of words ("Volume 3x open interest · 5x its own average · Whale") | same walk as 3 (the figures above cover both tables) |
| 5 | Exploder › research: "The sharpest past rises" keeps its column names in view (table item) | 30 two-line rows, 1,618 px at 1440: scrolled 1,200 px, the header was 1,200 px above the screen | its own box (70% of the screen), sticky header | probe-sticky.mjs, folds opened: header offset -1,200 -> 0 px (walk record only: the probe's two viewport photos came out pixel-identical, so they were not kept) |
| 6 | Exploder › research: the catalyst study's events table keeps its header in view (table item) | 18 rows, 967 px, header scrolled away | its own box, sticky header; the box's top padding moved outside so the header sits flush | probe: offset 12 px with the padding inside, 0 px after (after-catalyst-1440.png) |
| 7 | Props: the exchange-and-sportsbook pairs and the newest frozen quotes keep their header in view (table item; props/all ran 313 rows in the live check) | page-long tables | each in its own box with a sticky header | source and test (bet tab: not opened locally) |
| 8 | The command palette and the live check stop naming four sections that moved (brief item 3) | the site map (read from rendered pages 2026-12-14) listed record's edge table (moved to Proof › Tests by tabs11), swing's "Tightest Bollinger bands" (now titled "Bollinger bands") and Undervalued's two folds as headings: four "missing-section" lines every live check | scripts/site-map-moved.mjs lists each move with the code that draws it now; `site-map.mjs --moved-only` applies it to the stored map (no browser), and a full run applies it too; the map's header says when | test: each moved heading is drawn where the map now puts it (pm-edge.tsx, bb-squeeze.tsx, undervalued-tab.tsx), the stored map is a fixed point of the list, and none of the four is wanted where it is not drawn. Why not a re-read: curl of the live pages returns the 45 kB app shell with no headings (the pages draw in the browser), and a local build with every source refused drops the data sections |
| 9 | The Live tab is not reported missing a section for half the day | "Market shut: what's next" is one of four titles the Live lead takes with the clock (live-now.tsx); the map was read while the market was shut, so live/all@wide was reported missing it (run 51561026746, 10:14Z) | dropped from the map (site-map-moved.mjs, `drop`) | test |
| 10 | Sources says "1 free one not used yet" | "249 sources in use, 1 free ones not used yet" (key shot site-status@phone, run 51561026746) | singular for one | test |
| 11 | Today on a phone: "What changed" starts each kind with its three largest changes ("Show all 6 changes of this kind" under them) | up to 6 changes per kind (12 starred) in eight kinds, each two or three lines on a phone: the list was 2,660 px of today/all@phone's 12,208 px, which put Today over the phone budget after tabs39 gave each call a second line (live check 51565764111) | PhoneList first 3 per kind; the rows stay in the page (hidden by the shared phone class), a computer is unchanged | local, 54 fixture changes in eight kinds at 375 px: the card 4,268 -> 2,776 px, Today 6,594 -> 5,102 px (before/after-wc-today-375*.png) |
| 12 | Every tabs39 claim the live check can see is confirmed on the deployed build (brief item 1) | run 51561026746 (db41c4c0, before tabs39): Today's calls cut at "Reading: Buy signal · Rul…"; the CCL chip in two lines | run 51565764111 (40808991, tabs39 deployed): today@phone shows "Rule not tested yet · judged by 2027-06-30" whole on every call; ccl-1d@phone "Next earnings: none ahead (read Dec 18)" in one line; weather-pick@phone photographs Miami's crowd and our pick; weather-pick@wide: Chicago Midway's decided day is one short card, no empty box beside Miami; markets:stock@phone's "Where prices are heading" 1,038 -> 858 px and the page 13,823 -> 13,643 px | live-check artifacts in patches/tabs40-walk/live-51561026746 and live-51565764111 |

## Tables changed

Six tables, three kinds of change:
- Phone layout (cards): options-unusual.tsx (Unusual options, up to 150 prints), options-big.tsx (Big and unusual calls,
  up to 150). Brief item 4: cards were chosen over a frozen Stock column because the phone needs five facts per print,
  not thirteen columns; the desktop table is unchanged.
- Sticky header in its own box: exploder-study.tsx (sharpest past rises), catalyst-study.tsx (events), props-book.tsx
  (pairs; newest frozen quotes).
- Tap targets in every `.dt` and hand-made table whose ticker cell holds only a TickerLink (styles.css), and the
  dividends table's ticker button.

table-audit.py (keep/tabs40-walk-tools) on the result: 319 tables in 141 files; sticky 72 -> 76, boxed 29 -> 33 (base
40808991 had 72 and 29 on tabs39's corrected count); the 13 tables with no right-aligned header are text tables (tabs39's
reading holds), so no figure column is left-aligned. As-of lines: each changed table already carries its read time
(options' read time and "Alpaca indicative", the props results file date; the exploder study is a frozen research file).
screener/history (300 rows in the live check) was already boxed with a sticky header (screen-history-body.tsx); the
RowsTable of exploder/research is 5 rows locally, so it was left alone.

A measurement finding, not changed here: board/scoreboard, report/scoreboard and board/all report 13.6 to 13.9% empty
cells, the second-highest share on the site. Read from the report's own cells, 181 of 215 rows draw "no count read onto
this board" in one cell spanning Written and Graded (colSpan 2); the completeness reader in scripts/smoke.mjs does not
expand a colspan, so each such row reads one column short and its last cell (Status) reads blank. The real empties are
far fewer. scripts/smoke.mjs is changed by weak5 this round, so the fix is listed for next round.

## Live checks read

Run 51561026746 (10:14Z, build db41c4c0, before tabs39 was deployed): AMBER, 0 failing, 59 to look at.
- Quiet sweep: 49 of 49 clean at wide. Policy reports: 0 of 49 pages (tabs38's fix holds).
- Key shots, 20 of 20 photographed. Today@phone: each LEANS UP line still cut at "Reading: Buy signal · Rul…" (tabs39's
  fix was not deployed yet). Site status@phone: "1 free ones not used yet" (upgrade 10). Track record scorecard@phone:
  the two cards read cleanly (figure named once, as tabs38 left it). Kalshi bet panel@phone: NO BET with its reason,
  the four numbered facts in two columns, "Money on the table" lines readable. Screener@phone: fine.
- missing-section: the four from tabs39's list plus live/all's clock title (upgrades 8 and 9).
- Tap targets: 5,906 of 40,124 phone controls under 44 px in the previous run (51549368103); the largest four loads were
  swing/record (1,349, tickers), model/tests (503, 5x5 chart dots), the scoreboards (211 each, test ids under each name)
  and dividends/all (175, tickers): upgrades 1 and 2 take the first and the fourth.

Run 51565764111 (10:43Z, build 40808991, tabs39 deployed): AMBER, 0 failing, 62 to look at.
- Brief item 1: confirmed (upgrade 12). setups/revenue settled at 1.8 s (phone) and 1.76 s (wide), the same as the run
  before (1.74 s, 1.66 s): neither was the first visit of the day (the store was already read at 04:31 ET), so the
  stored-copy-first timing on a cold day is still not seen live.
- Quiet sweep: 48 of 49 clean; markets@wide "slow in the quiet view: 157 characters in main at first, 9,364 after 4 s"
  (slow, not blank: the market list waits for the board's first read). Policy reports: 0 of 49.
- Phone heights over 12,000 px: 2 (markets:stock 13,643; today/all 12,208, upgrade 11).
- Tap targets: 5,939 of 40,176 phone controls under 44 px; swing/record@phone 1,349 and dividends/all@phone 175 (the
  same as before; upgrades 1 and 2 are not deployed yet).
- missing-section: the same five (upgrades 8 and 9 are not deployed yet).
- Key shots read for layout: today@phone (two-line calls, readable), ccl-1d@phone (chip, chart, spans), weather-pick at
  both widths (the phone's Crowd pick card stretches to its neighbour's height inside the pair, about 80 px of space
  under its text: cosmetic, left), site-status, track-record-scorecard, kalshi-bet-panel, screener: fine.

## Tests

tabs40 suite: 8 tests (src/lib/tabs40/tabs.test.ts through scripts/tabs40-suite.test.mjs), each with its positive
control where it measures (TickerLink's class is checked to carry "no-underline" and the older rule's substring test is
shown to match it; applyMoved on a small map, then applied twice to show it is a fixed point). tabs39's test follows the
options boxes' new `hidden ... sm:block`.
Rebased on 40808991: every test file that reads or greps a changed file (styles.css, the six components, site-map,
site-link, sources, smoke-lib), every scripts/*.test.mjs, test-list, test-figures, the ledger test, tabs39 and tabs40:
224 files, 1,372 pass, 0 fail normally and 1,372 pass, 0 fail with clock-ahead (absolute preload paths, batches of 10).
After the third commit (what-changed.tsx): the 12 files that read what-changed or phone-list: 116 pass, 0 fail each
way. After the second commit: tabs40, tabs34 (datedHeading and the site map), tabs39, the tabs40 suite and fetch-guard: 28
pass, 0 fail each way. Narrow tsc on the 11 changed .ts/.tsx files (and the .mjs they import): exit 0 after each commit.
Rebased on 89cb935d (weak5 merged; no shared file) with all three code commits: the same reader set plus the
what-changed and phone-list readers and every scripts/*.test.mjs (weak5's included): 231 files, 1,436 pass, 0 fail
normally and 1,436 pass, 0 fail with clock-ahead. CI: builder/tabs40 run 51567380171 passed (first two commits on
40808991); builder/tabs40-r2 (all commits on 89cb935d) run 51571352457 (see the hand-back).
scripts/fetch-guard.test.mjs is in every run.

## Not verified

- Upgrade 1 was measured on an injected table with the real stylesheet and TickerLink's real class, not on the swing
  record page itself (its rows need the store); the next live check's tap table shows the real count on swing/record.
- Upgrades 7 and 9's effect, and 8 on the deployed site (that report/all now finds the edge heading after its folds
  open, and swing/all finds "Bollinger bands"), show in the next live check's missing-section lines.
- The options cards were drawn with fixtures; the real prints carry longer names (cut at 20 characters as in the table).
- Rows with a lone ticker grow about 12 px on a phone wherever upgrade 1 applies; tables already in a box (the swing
  record's 50% box) keep their height, page-length ones grow.

## Skipped (low value this round, or another builder's)

- markets:stock@phone (13,823 px; brief item 2): the open sub-tab (4,431 px) holds the full market card, the evidence
  block (1,876 px), risk strip, catalyst ids, small deals, the folded "What people are saying" and the breakout
  checklist. Locally, with every read failing, the sub-tab is 904 px (only the market card draws), so no fold could be
  measured honestly; the Catalysts part is a closed fold in chart-catalysts.tsx (price chart files), so its 2,224 px
  is the chart's own block. No .patch is handed for it.
- model/tests@phone's 503 small controls are the scoreboard chart's 5x5 dot links; each test is also in the list under
  the chart with a full-size row. Not enlarged.
- The scoreboards' test-id links (183x18, 211 each): a secondary line under each test's name; making them 44 px would
  add about 26 px to each of 215 rows.
- Checkbox filters (exploder/breakout "INPUT 13x13"): each sits in a label already 36 px or taller that takes the tap.

## Next round, ranked

1. Read the next live check after tabs40 deploys: swing/record@phone's tap count (1,349 expected to fall to near 0)
   and dividends/all's (175); missing-section lines 5 -> 0; today/all@phone back under 12,000 px; setups/revenue's
   settle time on a cold first visit of the day (the first run after the 00:00 ET store turnover).
2. scripts/smoke.mjs's completeness reader: expand colSpan cells, so the scoreboards' 13.9% empty share reads true
   (free once weak5 is merged).
3. markets:stock@phone: fold the evidence block's "Shown beside, not counted" and its long footer on a phone, measured
   with an evidence fixture (loadEvidence) rather than guessed; the Catalysts block with the price chart's owner.
4. Phone cards for the next wide tables a phone scrolls sideways: props pairs (8 columns), challenge trades, exploder
   forward record (8 columns).
5. The scoreboards' test-id line on a phone: a single "Open its test" row control instead of a 18 px link.

## Changelog lines

- fix: On a phone, every stock ticker in a table opens its page with a full-size tap; most were 17 to 20 pixels tall, so the swing record's 400 picks were hard to tap. (tabs40-a)
- fix: On a phone, the Dividends list's tickers are full-size taps that open each payer's history. (tabs40-a)
- feature: On a phone, Unusual options and Big and unusual calls show each trade as a short card (stock, contract, money paid, side, when), ten at a time, instead of a 13-column table scrolled sideways. (tabs40-a)
- fix: Exploder research's sharpest past rises, the catalyst study's events and the props pairs and frozen quotes scroll in their own box with their column names kept in view. (tabs40-a)
- fix: Search no longer offers four page sections that moved or were renamed (the edge table now under Proof, Bollinger bands on Swing), nor the Live tab's clock title. (tabs40-a)
- fix: Sources says "1 free one not used yet" instead of "1 free ones". (tabs40-a)
- fix: On a phone, Today's What changed shows the three largest changes of each kind first, with the rest one tap away, so the page is shorter. (tabs40-a)
