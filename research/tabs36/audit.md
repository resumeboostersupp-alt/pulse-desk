# tabs36 audit, round 5 of the tab and table track (2026-12-23)

Owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as well". Base: origin/main eeb557b4 (weak2
merge; the round started on ac78806a, tabs35-a changelog, and moved forward when weak2-a landed). Started from
research/tabs35/audit.md's ranked list.

Method. As in rounds 1 to 4: a LOCAL dev build (vite dev on 127.0.0.1, every outbound connection refused, the browser
blocking every host but 127.0.0.1), walked at 360/375 and 1440 px, one dev server at a time. Server functions answer 500
unless a fixture is named; this round added three made-up fixtures (every item labelled "fixture"): a daily health
check with 3 red, 40 amber and 60 green items, a Track record answer (entry and exit levels, bitcoin), and tabs35's
call-scorecard stub, which together draw Track record locally for the first time. A second worktree on the base commit
drew the "before" shots of the same fixtures. Bet tabs were not opened locally. Live figures come from the live checks
of build ac78806a (run 51334381440, tabs35 deployed) and eeb557b4 (run 51338110528, weak2 deployed), downloaded as
artifacts; the live site was not opened from this machine. Shots and walk records: patches/tabs36-walk/ (outside the
repo). Load average 10 to 85 through the round; no local timing is used as evidence.

## Upgrades, by value

| # | What the owner can now do or trust | Before | After | Evidence |
|---|---|---|---|---|
| 1 | The daily live check stops going red over its own changelog | run 51338110528 (eeb557b4) RED: changelog@phone and @wide, the "Infinity" text rule matched weak2's changelog line (`starts with "Infinity" (it used to read…`); every later run would fail and e-mail the owner | a word in quotation marks is spared; real leaks ("Infinity%", "$Infinity", "(Infinity)", "gain Infinity") still match | scripts/smoke-lib.test.mjs (two new cases); also delivered alone as patches/tabs36-smoke-infinity.mbox |
| 2 | Figures line up for comparison in 27 more tables (table item) | 43 tables of 3+ columns with no right-aligned figure column (audit run on ac78806a, now also counting a table-level rule and the HEAD constant) | 16, of which 13 are text tables (reasons, verdicts, sources), 2 are in explosive-board.tsx (sig2's file) and 1 is market-extra (already right-aligned through its sort header). Changed: breakout, Track record's "last price before close", explosive research, explosive v2 (2) and v3 (3), data sizes, model portfolio (2), My day, news sources, NFL injury (2), picks history (2), report card, Senate trades' amount, spikes (2), squeeze research (3), strategic money, Today's price, and the squeeze watch's main 13-column table | table-audit.py before/after; tabs36 tests pin every header; text columns (growth leg, proposed, injury, export controls, trend, figures from) checked to stay left |
| 3 | On a phone, wide research tables keep the row's name in view while the figures scroll (table item) | the period/arm/group name scrolled away with the figures (picks history 52rem, model portfolio 36rem, report card 640 px, squeeze research 720 to 860 px, explosive research and v2, spikes) | a `.first-frozen` rule (styles.css) pins the first cell of each row; 11 tables, plus the squeeze watch's 1,240 px main table (the stock's name) | before/after-frozen-harness-360.png: the first cell sits at -298 px after a 300 px scroll before, at 0 after (the same CSS rule, a sample table); tests count the class per file |
| 4 | Site health on a phone shows the reds and the first ambers, then the rest of the page | report/health 14,550 px on a phone, 11,052 of it the red-and-amber list (run 51334381440) | reds first, 8 items (10 when reds pass 8; every item when reds pass 10), then "Show all N red and amber items"; the grouped "Every item" fold is unchanged; a computer draws every item | local fixture, 360 px: page 6,427 -> 2,835 px, the daily-check panel 4,636 -> 1,044 px; 1440 px unchanged (9,753 characters both) (before/after-health-*.png) |
| 5 | Track record on a phone reaches the records table sooner | "How good are our predictions?" 2,496 px of 13,021 on record/all (run 51334381440); locally 3,161 px of a 7,202 px page | the first 4 chances, then "Show all 11 chances and ranges"; the lead line above already gives how many beat, lost and are too few | local fixture, 375 px: section 3,161 -> 1,685 px, page 7,202 -> 4,041 px (before/after-record-*.png) |
| 6 | Economic releases on a phone start with the next five | econ/releases 12,098 px on a phone, 11,082 of it the release cards (run 51334381440) | the next 5 releases in time order, then "Show all N releases"; a search shows every match | source + tests (the econ tab reads Kalshi on the server; not opened locally) |
| 7 | The rating report card on a phone starts with 6 ratings | the card was 3,174 px of sources/research's 13,000 px (run 51334381440) | first 6 ratings, then "Show all N ratings"; the Bets card (one group) keeps every row | source + tests (no local report-card fixture) |
| 8 | The quiet view's note no longer covers a line of the page on a phone | a two-line note the width of the screen (364 px) over the line above the bottom bar (key shot quiet-today@phone, runs 51329525211 and 51334381440) | "Quiet view, no live streams. End" on one line (190 x 23 px, right-aligned, 3 px above the bar), the full sentence as its title and on wider screens; a spacer at the page end so the last line scrolls clear | local walk ?quiet=1 at 375: note box 364 x 27 -> 190 x 23; after-quiet-*.png |
| 9 | A key shot whose step misses still shows what the page drew | a missed click, open or scroll threw past the photo, so the record showed nothing (weak2's W1 item; both kalshi-bet-panel records of run 51283696475) | every step (load, click, open, scroll) runs through runStep: a miss is written in the record and in the summary's note column ("missed open …: …"), and the photo is taken | scripts/key-shots-lib.test.mjs: a failing step is recorded, the photo step still runs, and no step in shoot() is awaited bare |
| 10 | Track record's key shot shows the section heading whole | the photo started under the phone's two tab rows (158 px of pinned bars; the heading "How good are our predictions?" half hidden, run 51334381440) | the offset is the lowest bottom edge of whatever is pinned and stuck at the top, plus 8 px, measured on the page | local probe on sources/status at 375 and 1440: the target heading drawn whole under the bars (after-scrollto-*.png); test |

Read, not changed (item 1 of the brief): **What to buy's server read is not slow.** The first live check with tabs35's
Server-Timing (run 51334381440) recorded 16 reads of loadTopPicks on buy/* and today/*: every one served the kept
picture (`kv;desc="kept"`, 11.0 to 30.9 ms; `db;dur=0.0`; no `build` step), 95 to 350 ms end to end. Keeping the
picture warm from the collector would save nothing, so it was not built.

## Tables audited

table-audit.py (keep/tabs36-walk-tools; this round it also counts a right-align rule on the table tag, the HEAD
constant of the screen history tables and a frozen first column) over src/components: 319 tables in 141 files. 30
WideTable, 279 scroll sideways, 55 with a sticky header (54 before; the squeeze watch's stock column), 7 sort, 236 set
figures in mono. Tables of 3+ columns without a right-aligned figure column: 43 -> 16 (13 text tables, 2 in sig2's
explosive-board.tsx, 1 market-extra already aligned). Tables with a frozen first column: 9 -> 21. Phone layout: the
WideTable card rule forces text-left on a phone (styles.css), so right-aligning a WideTable's figures changes only the
wide view. As-of lines: every changed table already carried one (its section's "read"/"as of" line or its results
file's run date); none added.

## Key shots

Run 51334381440 (ac78806a, tabs35 deployed), all 18 photographed, no step missed:
- tabs35's upgrades show: the Kalshi bet panel at both widths (item 12, missing in run 51283696475); Today's signal rows
  inside the phone screen (item 6); the scorecard cards with labels whole ("Miss score, ours vs that figure") and the
  section photographed from near its heading (items 7, 13); the phone bar's fifth label "Record", "Sources",
  "Screener", "Market" (item 2).
- Looked wrong, fixed: the scorecard heading half under the phone's two tab rows (item 10); the quiet note over a line
  (item 8).
- Fine: CCL 1D/5D (chart, previous-close line), site status, screener at both widths.
Run 51338110528 (eeb557b4): the same 18 shots; the run itself was red over the changelog text (item 1).

## Quiet sweep (weak2, run 51338110528)

49 of 49 pages clean at the wide width: no outside host, no socket, the site-only policy and the note on every page.
No page blank: the smallest text was desk 819 characters, then holdings 1,353, catalysts 1,767. Nothing to fix. Every
page (49 of 49) logs one browser-side refusal, "Evaluating a string as JavaScript violates … 'unsafe-eval'"; it never
leaves the browser. Its likely source is seroval's eval-based deserialize, which TanStack's SSR hydration imports
(router-core ssr/client.js); not traced to the call (next round).

## Bundle sizes

desk.tsx, like-for-like rolldown build of the module and its static imports (measure.mjs): base eeb557b4 1,062,702
bytes, branch 1,063,121 bytes (+419, +0.04%: the phone-list imports in health-dot, models8 and the report card); lazy
chunks 10,745,894 -> 10,748,403. No vite build was run (integrator's).

## Tests

tabs36 suite: 7 tests (src/lib/tabs36/tabs.test.ts through scripts/tabs36-suite.test.mjs); key-shots-lib.test.mjs +1;
smoke-lib.test.mjs +2 cases; tabs35's key-shot test follows the measured offset. Before the hand-back: 98 test files
that read a changed file plus test-list, test-figures and the ledger tests, 813 tests, pass normally and with
clock-ahead; after the last edits the 25 files that read the files changed since (224 tests) and the 13 files that read
smoke-lib (117 tests) pass both ways. Narrow tsc on every changed .ts/.tsx file: exit 0.

## Not verified

- Nothing here was seen on the deployed build; items 2 to 10 show in the next live check and key shots after deploy.
- Items 6 (econ) and 7 (report card) were not drawn locally: the econ tab's server read goes to Kalshi, and there is no
  report-card fixture. Checked by source and tests only.
- The squeeze watch's main table (item 2/3) needs a squeeze answer to draw; checked by source and tests.
- Item 3's frozen column was drawn on a sample table with the same CSS rule, not on the site's own research tables
  (they sit in closed folds behind server reads in the local build).
- Bet-tab tables (NFL injury) were right-aligned by source only.
- The quiet note was measured locally; the live font may still differ by a few pixels.

## Skipped (low value this round)

- Keeping What to buy's picture warm: the read is 11 to 31 ms from the kept picture (above).
- cheap/price (13,733 px): its flagged-stock cards already start at 5 on a phone; each is about 560 px and cutting to 3
  saves little against what the owner would lose.
- futures/context: the change table already starts at 10 markets on a phone (tabs26).
- Sorting more tables: the tables changed are short research tables (under 12 rows).

## Next round, ranked

1. After deploy: confirm the live check is green again on changelog@*, and read items 2 to 10 in the key shots and the
   tallest-part lists (report/health, record/all, econ/releases, sources/research on a phone).
2. A report-card fixture and an econ fixture for the local walk, so items 6 and 7 are drawn locally.
3. Trace the `unsafe-eval` refusal on all 49 quiet pages to its call; if it is seroval's deserialize, ask whether the
   framework's non-eval path can be used.
4. markets:stock (16,487 px on a phone, the AAPL page 15,194 px): the longest phone page left.
5. The 13 text tables: widths and wrapping of long reason columns on a phone (pm-edge, model-sources, halts).
6. A local squeeze-watch fixture to draw the main table's frozen name column.

## Changelog lines

- fix: The daily site check no longer fails over its own changelog, which quotes the word "Infinity"; a broken figure such as "Infinity%" is still caught. (tabs36-a)
- fix: Figures line up on the right in 27 more tables (the squeeze watch, picks history, the model portfolio, the report card, the explosive research and the spikes tables among them), so they can be compared down a column. (tabs36-a)
- fix: On a phone, wide research tables and the squeeze watch keep each row's name in view while the figures scroll sideways. (tabs36-a)
- fix: On a phone, the site health panel starts with its red items and the first ambers, with a Show all, so the rest of the page is a few screens down instead of a dozen. (tabs36-a)
- fix: On a phone, Track record's prediction table starts with 4 rows, Economic releases with the next 5 and the rating report card with 6, each with a Show all. (tabs36-a)
- fix: The quiet view's note is one short line on a phone and no longer covers a line of the page. (tabs36-a)
- fix: The daily key-page photos are taken even when a click on the page misses (the miss is written beside the photo), and a tall section is photographed with its heading clear of the top bars. (tabs36-a)
