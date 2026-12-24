# tabs38 audit, round 7 of the tab and table track (2026-12-24)

Owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as well". Base: origin/main with tabs37
(d17e5552) and weak3 (applied from its hand-back until it lands on main). Started from research/tabs37/audit.md's ranked
list and the brief's seven items.

Method. As in rounds 1 to 6: a LOCAL dev build (vite dev on 127.0.0.1, every outbound connection refused by a socket and
fetch guard, the browser refusing every host but 127.0.0.1), one dev server, stopped by its pid at the end. Server
functions answer 500 unless a fixture is named; fixtures are made up and labelled "fixture" (twelve LEANS UP calls for
Today's signals card, an AAPL row on the price board, tabs37's dividends and scorecard fixtures). Each "before" was drawn
with the base version of the one changed file put back for one load. Bet tabs (Weather included) and the economy tab were
not opened locally. Live figures come from the live checks of builds 4fbff2b3 (run 51508659654) and d17e5552 (run
51513720952, tabs37 deployed), downloaded as artifacts; the live site was not opened from this machine. Shots, fixtures
and walk records: patches/tabs38-walk/ (outside the repo); tools: keep/tabs38-walk-tools/. Load average 26 to 57 through
the round (other builders' runs); no local timing is used as evidence.

## Upgrades, by value (12)

| # | What the owner can now do or trust | Before | After | Evidence |
|---|---|---|---|---|
| 1 | An old link to "Do we have an edge?" opens that table on the deployed site | tabs37's fix did not hold in production: run 51513720952 (d17e5552, tabs37 deployed) still reads "moved:record/edge ... the page stayed at ?tab=report" at both widths. Cause: the sub-tab provider's effect (a child) runs before the desk's address effect, sees the address still naming the old page (?tab=record), and opens the page's default, dropping v=edge. A development build runs effects twice, so the local probe passed on the second run | the provider takes the route's first read of the sub-tab (initialView) once, when the address does not yet name this page | local probe (keep/tabs38-walk-tools/url-probe.mjs) of /?tab=record&v=edge: before, the address passed through "?tab=report" (the default written) before the second effect run put v=edge back; after, it goes straight to ?tab=report&v=edge with no step that drops it (url-before.txt, url-after.txt); test |
| 2 | A stock's page on a phone reaches the chart's figures and the verdict sooner | markets:stock@phone 16,447 px; "What people are saying" (two untested scores and their stories) was 2,688 px of it, open (run 51513720952, the first run that names a dominant part's pieces) | on a phone the block starts as one line, "Show what people are saying (experts and media; untested)"; a computer shows it whole | live parts list; source and test (the block reads a server store, so no local fixture of its height); expected about 13,800 px on the next live check |
| 3 | Track record's scorecard names the figure to beat once | "the exchange's price: the exchange's price has been closer" and "the earlier windows' rate: closer than the earlier windows' rate" in every row (key shots track-record-scorecard@phone and @wide, run 51508659654) | the standing alone ("the exchange's price has been closer"); only "too few to tell" keeps the figure's name in front | local, with tabs37's scorecard fixture: the table at 375 px 976 -> 912 px, 122 characters fewer at 1440 (before/after-m8-*.png) |
| 4 | Today on a computer shows twelve LEANS UP calls in half the height | with no starred market, the left column held one line beside twelve calls (key shot today@wide) | the note is one line above and the calls run in two columns across the card; the placeholder takes the same shape, so nothing jumps when the readings land | local, twelve fixture calls, 1440 px: the card 942 -> 613 px; 375 px unchanged at 1,243 px (before/after-sig-*.png) |
| 5 | The quiet note on a phone no longer covers a row | a 190 px pill floating at the right, 3 px above the bottom bar, over the end of a "LEANS UP strong" row (key shot quiet-today@phone, runs 51425063224 and 51508659654) | a full-width strip resting on the bottom bar, in the bar's own colour and border, so it reads as part of the bar; the computer keeps its corner pill | local, 375 px: note 190 -> 375 px wide, bottom 732 -> 735 (the bar's top); 1440 px unchanged (364 px pill, 8 px from the corner) (before/after-quiet-*.png) |
| 6 | The quiet sweep tells a slow page from a page the quiet view breaks | run 51508659654 called markets "blank in the quiet view (157 characters in main)": the price board had not answered after 33 s; the three runs before drew 9,415 to 27,175 characters on the same page | a page under 200 characters is watched again for up to 35 s (past the board's own 30 s deadline); one that draws then reads "slow in the quiet view: 157 characters in main at first, N after S s"; a clean sweep takes no longer | test with the run's own figures; run 51513720952 drew 49 of 49 |
| 7 | Dividends › Everything on a phone is a few screens shorter | dividends/all@phone 12,339 px, its tallest part the method's thirteen notes, 2,772 px (run 51513720952, now that tabs37 counts windowed tables by their box) | on Everything a phone starts them as one line, "Show the method's 13 notes"; the Method sub-tab and a computer show them open | local, tabs37's dividends fixture, 360 px: page 11,249 -> 8,413 px, the method section 106 px; 1440 px unchanged (922 px) |
| 8 | Weather › Ladders on a phone starts with three stations | all seven stations' ladders drawn: 7,458 px of 12,277 px (run 51508659654) | three, then "Show all 7 stations' ladders"; the Stations view lists every station in one line each | source and test (bet tab: not opened locally) |
| 9 | The Weather card is photographed by every live check | no key shot shows the Weather card (brief item 6: weak3 changed it back to our own pick) | a "weather-pick" key shot at both widths, brought to the first station's card by its `data-pick-pair="Weather"` | test; shows from the first live check after deploy |
| 10 | Figures line up in three more tables (table item) | Sentiment's board (Experts, Change, Public and media, Coverage), the edge page's forward table (Settled questions, Log loss) and the request budgets' Used column were left-aligned | right-aligned; Used in mono with even figure widths | table audit: tables of 3+ columns with no right-aligned figure column 17 -> 15; test |
| 11 | Three scrolling tables keep their header in view (table item) | the exploder study's weights and chance checks (24rem boxes) and the central bank rates (20rem) scrolled their header away | sticky headers on the box's own background | table audit: sticky headers 55 -> 58; test |
| 12 | The site's pages stop tripping the browser's eval policy, as weak3 intended (brief item 5) | live check 51524787139 (build a2d77d1b, weak3 deployed): "Policy reports: 49 of 49 pages (eval from index-D6v5nU7i.js ×49)", the same "Evaluating a string as JavaScript violates ... 'unsafe-eval'" line on every quiet page. The script: package.json said `"sideEffects": false`, so the bundler dropped router.tsx's bare `import "@/lib/zod-jitless"` (nothing is used from it), `config({ jitless: true })` never ran, and zod's caught eval probe still fired on every page (the same trap src/lib/outside/env-alias.ts names) | package.json names that one file as having side effects (`"sideEffects": ["./src/lib/zod-jitless.ts"]`); every other module stays free to drop | toy build with the repo's own bundler (rolldown 1.2.13, as vite 8.3.4 uses): under `false` the bare import is dropped and the probe runs; under the new list it is kept and the probe does not run (a test runs both); CI's build passes. Not seen live until the next check after deploy |

## Tables audited

table-audit.py (keep/tabs38-walk-tools) over src/components: 319 tables in 141 files; 30 WideTable, 279 scroll sideways,
58 with a sticky header (55 before), 7 sort, 237 set figures in mono, 28 with a frozen first column (tabs37's). Tables of
3+ columns with no right-aligned figure column: 15 (17 before). The 15 left are text tables (halts, model sources, the
bets strategy table, the board's signal list, the analyst and insider board, NFL's parts table) or tables whose figures
are right-aligned another way (market-extra through its sort header, the squeeze watch's shared class); three are in
sig3's files (explosive-board.tsx twice, explosive-assets.tsx), left alone. Every boxed table (max-height and its own
scroll) now has a sticky header except the price chart's (a chart file, left alone). As-of lines: every changed table
already carried one (sentiment's read line, the edge forward table's "from" date, the budgets' check time, the BIS
rates' "as of the newest daily figure", the study's fitted span).

## Live checks read (brief items 1, 2)

Run 51513720952 (d17e5552, tabs37 deployed, 05:13Z): AMBER, 0 failing, 56 to look at.
- Confirmed: futures/context is off the over-12,000 px list (13,020 px before); dividends/all's tallest part is now the
  method list (2,772 px) instead of three windowed tables at 97,000 to 106,000 px; the Proof row reads "Proof Sources
  Glossary Changelog", whole (key shot site-status@phone); the quiet sweep 49 of 49.
- Not confirmed: "moved:record/edge" is still there at both widths (item 1 above is the fix).
- markets:stock@phone, by its new parts list: section "AAPL Apple" 15,154 px, inside it the open sub-tab 7,075 px
  (whose own parts include What people are saying 2,688 px and What the evidence says 1,876 px), the chart's Catalysts
  part 2,224 px, Key figures 1,530 px, Where prices are heading 1,038 px. markets:fund@phone and markets@phone (SPY):
  12,357 px, the open sub-tab 6,323 px and the chart's Catalysts part 2,140 px. The Catalysts part is in the price chart's
  files (price-chart.tsx and chart-catalysts.tsx), left alone this round; item 2 takes the largest part outside them.
- cheap/price is no longer over the phone budget (it was 13,713 px in run 51425063224); its "Breakout on heavy volume"
  block is in sig3's cheap-breakout.tsx this round, so brief item 3 is left.

## Key shots

Run 51508659654 (before tabs37) and 51513720952 (tabs37), 18 of 18 photographed each:
- Looked wrong, fixed here: the quiet note over a row on quiet-today@phone (item 5); the scorecard's doubled figure name
  at both widths (item 3); Today's empty left column at 1440 (item 4).
- tabs37 shows: the Proof row whole on site-status@phone and track-record-scorecard@phone.
- Looked fine: CCL 1D/5D, the Kalshi bet panel, site status, the screener. The CCL header's "Next earnings: none on the
  calendar ahead (read Dec 18)" chip wraps to two lines inside its round border on a phone: left (cosmetic).
- The Weather card (brief item 6) is not in any key shot; item 9 adds one. weak3 has not deployed, so the card's
  own-pick layout was not seen this round, and it was not changed.

## Quiet sweep

Run 51508659654: 48 of 49, markets "blank" (item 6: a slow price board, not a quiet-view fault: the same page drew
26,075 characters a run earlier and every page in run 51513720952). Run 51513720952: 49 of 49 clean. The "Policy
reports" line (weak3's) is not in either run: weak3 had not deployed. Run 51524787139 (06:28Z, build a2d77d1b, weak3 and
sig3 deployed): 49 of 49 clean, and "Policy reports: 49 of 49 pages (eval from index-D6v5nU7i.js ×49)": weak3's fix did
not take in the bundle. The script is package.json's `"sideEffects": false` (item 12, fixed here). The same run still
shows moved:record/edge at both widths (item 1, not deployed) and the same four phone heights.

## Tests

tabs38 suite: 10 tests (src/lib/tabs38/tabs.test.ts through scripts/tabs38-suite.test.mjs). Before the hand-back, on origin/main c925f2c1 (tabs37 and weak3 merged): every test file that reads or greps a changed
file, every scripts/*.test.mjs, test-list, test-figures and the ledger test (251 files), in batches of 10 with absolute
preload paths: with clock-ahead, 1,630 pass, 0 fail; normally, 1,629 pass and 1 fail, ux1.test.ts's "ten years of daily
closes replay in well under a second" at 5.0 s and 3.2 s with the load average at 64 (a timing test of a function this
round does not touch); alone at load 7 it passes in 477 ms (18 of 18). Before the rebase (the same changes on the
hand-backs of tabs37 and weak3): 1,597 pass normally, 1,630 with clock-ahead, 0 fail. Narrow tsc on the 12 changed
.ts/.tsx files: exit 0 (the tabs38 test loads the scripts' .mjs helpers by a computed path, so checkJs does not take
their untyped parameters into the program; an earlier draft that imported them by name failed narrow tsc with 14 TS7006
errors). CI on builder/tabs38 (items 1 to 11): run 51524259842 passed (safety, four test shards, build, check). Item 12 added after: the tabs38 file (12 tests) and the 69 test files that read package.json, normally and with clock-ahead: 169 pass, 0 fail each way; the full 252-file list on a2d77d1b (sig3 merged) before item 12: 1,631 pass, 0 fail, normally and with clock-ahead. CI on the rebased branch (builder/tabs38-r2, since the first branch is not force-pushed): see the hand-back report.

## Not verified

- Nothing here was seen on the deployed build; items 1, 2, 7 and 8 show in the next live check after deploy (item 1 by
  the "moved:record/edge" lines going away, items 2, 7 and 8 in the phone heights).
- Item 1 was probed on the local development build, whose double effects hide the fault; the address sequence (the
  dropped v=edge step gone) is the local evidence, the live check the proof.
- Items 2, 8 and 9 were changed by source and tests only (the market page's block reads a server store; Weather is a bet
  tab). Item 10's sentiment and edge tables and item 11's three tables were not drawn locally.
- The Weather card's layout (brief item 6): weak3 deployed at a2d77d1b but no key shot shows the card until item 9 deploys.
- Item 12 was not built with vite here (no vite build on this machine): the toy build uses the same bundler, and CI's build passes; the next live check's Policy reports line (expected 0 of 49) is the proof.

## Skipped (low value this round, or another builder's)

- cheap/price's "Breakout on heavy volume" block (brief item 3): sig3 changes cheap-breakout.tsx this round, and the page
  is under the budget now.
- The chart's Catalysts part on a market page (2,224 px on AAPL, 2,140 on SPY): a price chart file.
- setups/revenue settling at 12.9 to 15.3 s: the server reads up to 48 companies' SEC and price data at page load; a
  server change to serve the stored copy first is not a tab change (next round, with the request counts unchanged).
- The words-in-first-render list (nfl/news 26,069, exploder/research, model/data): most are hidden sub-tabs' words, not
  drawn text; no reader waits on them.

## Next round, ranked

1. Read the next live check: "moved:record/edge" gone; markets:stock@phone near 13,800 px; dividends/all@phone and
   weather/ladders@phone under 12,000 px; the new weather-pick key shot (fix the Weather card's layout if it needs it).
2. markets:stock@phone: what is left in the open sub-tab after item 2 (the verdict card, evidence, breakout checklist),
   and the chart's Catalysts part with whoever owns the chart files.
3. After tabs38 deploys: the quiet sweep's "Policy reports" line should read 0 of 49; if not, read the bundle for `jitless`.
4. setups/revenue: serve the stored revenue read first (a server-side change, same requests).
5. The CCL header's earnings chip wrapping inside its round border on a phone.

## Changelog lines

- fix: An old link to Track record's "Do we have an edge?" now opens that table on the live site; last round's fix worked only on a development build. (tabs38-a)
- fix: On a phone, a stock's page starts "What people are saying" closed as one line (its two scores are untested), so the chart, the figures and the verdict come sooner. (tabs38-a)
- fix: Track record's "How good are our predictions?" names the figure each chance has to beat once per row instead of twice. (tabs38-a)
- fix: Today on a computer lists the twelve strongest LEANS UP calls in two columns when no starred market has a reading, half the height it was. (tabs38-a)
- fix: In the quiet view on a phone, the note is a thin strip on the bottom bar instead of a box over the end of a row. (tabs38-a)
- fix: The daily site check says when a page in the quiet view was only slow to draw rather than blank. (tabs38-a)
- fix: On a phone, Dividends' Everything view starts the method notes closed, and Weather's ladders start with three stations, each with a Show all. (tabs38-a)
- fix: Pages no longer trip the browser's eval policy on every load: the setting meant to stop it was being dropped from the built site. (tabs38-a)
- fix: Figures line up on the right in Sentiment's board, the edge page's forward table and the request budgets, and three scrolling tables keep their header in view. (tabs38-a)
