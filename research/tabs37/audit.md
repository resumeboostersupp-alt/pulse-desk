# tabs37 audit, round 6 of the tab and table track (2026-12-23/24)

Owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as well". Base: origin/main 4fbff2b3 (audit16-a
changelog; the round started on a8d607d6 and moved forward when tabs36 and audit16 landed). Started from research/tabs36/audit.md's
ranked list.

Method. As in rounds 1 to 5: a LOCAL dev build (vite dev on 127.0.0.1, every outbound connection refused by a socket and
fetch guard, the browser blocking every host but 127.0.0.1), one dev server, stopped by its pid at the end. Server
functions answer 500 unless a fixture is named; this round added made-up fixtures (every name labelled "fixture"): the
Dividends view with six stored ex-day estimates already passed and six to come, a 134-market futures price list and a
60-row futures context answer (market names copied from the live check's table text), and five request budgets for the
data status page. "Before" shots of the Dividends calendar were drawn with the base version of dividends-tab.tsx put
back for one load; the "before" of a frozen column is the same table with the class taken off in the page. Bet tabs
and the economy tab were not opened locally. Live figures come from the live checks of builds 87d463a7 (run
51345243274), a8d607d6 (run 51349838008) and b4072d93 (run 51425063224, tabs36 deployed), downloaded as artifacts;
the live site was not opened from this machine. Shots, fixtures and walk records: patches/tabs37-walk/ (outside the
repo); tools: keep/tabs37-walk-tools/. Load average 7 to 166 through the round (other builders' test runs); no local
timing is used as evidence.

## Upgrades, by value

| # | What the owner can now do or trust | Before | After | Evidence |
|---|---|---|---|---|
| 1 | Dividends › Next ex-dates lists only ex-days still ahead (table item) | each payer's estimate is worked out when its payments are read, and a payer is read only every few weeks; the calendar only checked the 60-day end. On 2026-12-23 every one of the 30 rows the live check read was dated 2026-12-14 or 12-15 (run 51345243274): nine-day-old dates led the table as "next", and the real upcoming ones were pushed down | an estimate on or before today (New York) is left out of the calendar, shows "–" in the column with "~date has passed; a new estimate comes with the payer's next read" as its title and in the row's drawer; sorting and the CSV use the same rule (summarise's own rule at read time, now also at display time) | local fixture, 1440 px: 12 rows -> 6, all after today, each with its buy-by day (before/after-div-*.png); tests |
| 2 | Futures › Context on a phone reaches the rest of the page in a few screens (table item) | "Sessions, curves and positioning" drew all 134 markets on a phone: 8,643 px of futures/context's 12,430 px (run 51345243274), 8,999 of 12,786 px after tabs36 (run 51425063224) | the first 12 markets as drawn, then "Show all 134 markets"; a computer draws every row | local fixture (134 markets), 360 px: table 7,367 -> 745 px, page 10,022 -> 3,444 px; 1440 px unchanged (7,918 px, 22,677 characters both) (before/after-fut-*.png) |
| 3 | Six more wide tables keep the row's name in view while the figures scroll on a phone (table item) | the futures sessions table (720 px), the request budgets (40rem), the analyst and insider board (36rem), "Do we have an edge?" (640 px) and its two forward tables (560 px) scrolled their first column away | tabs36's `.first-frozen` on each; the edge table's question column is at most 10rem on a phone so the frozen column does not fill the screen | measured at 360 px after a 300 px sideways scroll: the budgets' provider cell at -300 px before, 0 after; the futures market cell -300 -> 0 (frozen-budgets.json, frozen-futures.json); tables with a frozen first column 21 -> 27 |
| 4 | An old link to "Do we have an edge?" opens it | /?tab=record&v=edge settled on ?tab=report (the Tests page's default part), the live check's "moved:record/edge" finding every run: the page was first drawn on the old page, and the address effect then wrote ?tab=record and ?tab=report without the part | the address's moved part is resolved before the first paint (routes/index.tsx, the same movedView), so the server and the browser draw Tests › Do we have an edge? from the start | local probe at 1440 and 375: final address ?tab=report&v=edge at 2, 6 and 12 s (was ?tab=report); ?tab=record&v=calls unchanged |
| 5 | The phone's page row under Proof no longer reads "Proof Proof" and shows all four pages | the group's short name "Proof" stood before a page also called "Proof", and "Changelog" was cut at the edge (key shots track-record-scorecard@phone and site-status@phone, runs 51345243274 and 51425063224) | the group name is left out when a page in the row has the same name | local walk sources at 375: "Proof Sources Glossary Changelog", all whole (after-proofrow-*.png) |
| 6 | The live check's tallest-parts list no longer names tables that sit inside their own scroll box | dividends/all@phone named three "Ticker" tables at 111,448, 109,011 and 100,596 px on a 12,340 px page (windowed tables in 28rem scroll boxes), hiding what really makes the page tall | a part inside a box that scrolls on its own counts the box's height | scripts/weight-harness.mjs on a made-up page: a 100,026 px table in a 600 px box was first in the list before, is gone after |
| 7 | The live check says what a dominant part is made of | markets:stock@phone: "section AAPLApple 15,194 px" of 16,487 (14,734 of 16,027 after tabs36), with no part named, so a round could not tell which card to fold | a part that is half the page or more carries "(inside: ...)" with its four tallest drawn children, past any one wrapper that is nearly all of it | harness: "section#stock 15,205 px (inside: Signals and tests 5,000, Company and events 4,500, Price chart 3,000, What people are saying 2,600)"; tests |
| 8 | The daily check's own text cannot turn the live check red again | report/health@phone and @wide failed in runs 51345243274 and 51349838008: the health page quotes the live check's earlier "Infinity" finding, which the text rule then caught, run after run | tabs36's quoted-word rule (deployed in b4072d93) covers it; this round pins the exact text the health page showed in a test, so a later change to the rule cannot bring the loop back | run 51425063224: 0 failing, changelog@* and report/health@* clean; test with the run 51349838008 text |
| 9 | Model health on a phone keeps the model's name in view (table item) | the 44rem table led with a one-word state ("ok", "look"), so the model's name scrolled away with the figures, and freezing the first column would have kept the wrong one | the name and its group come first and stay in view (at most 9rem on a phone), the state second; the header stays over the frozen cells when the list scrolls up inside its 32rem box (also on the request budgets) | source and tests (no local model-health fixture drawn) |

Traced, not changed (brief item 3): **the unsafe-eval refusal on every page is zod's eval probe, not seroval.** A local
trace (keep/tabs37-walk-tools/csp-trace.mjs: the site's script policy added as Report-Only to the document, every
`securitypolicyviolation` and every `eval` / `new Function` call recorded with its stack) on today, sources and report:
two reports per page, one `script-src` "eval" and one for Vercel's analytics debug script (dev only). The only
`new Function` call from the site's own code is zod's empty-body probe (`new Function("")`, allowsEval in
zod/v4/core/util.js), reached from `$ZodObjectJIT.init` when src/lib/preview-host-bridge.ts:13 builds its message schema
at module load. With that one call answered by an EvalError without evaluating anything (NOZODPROBE=1), the eval report
is gone from both pages; nothing else calls eval. seroval's eval-based `deserialize` is not used in the browser
(TanStack's client reads server answers with `fromCrossJSON`, which does not evaluate). weak3's branch already turns
zod's probe off (`config({ jitless: true })` in src/lib/zod-jitless.ts, imported first in src/router.tsx), which is the
right call: no change here (router.tsx is weak3's file), and the policy is not weakened. After weak3 deploys, the quiet
sweep's per-page "Evaluating a string as JavaScript violates ... 'unsafe-eval'" line should be gone on all 49 pages.

## Tables audited

table-audit.py (keep/tabs37-walk-tools) over src/components on the branch: 319 tables in 141 files; 30 WideTable, 279
scroll sideways, 55 with a sticky header, 7 sort, 236 set figures in mono. Frozen first column 21 -> 28 (futures
sessions, request budgets, analyst and insider board, the edge table and its two forward tables, model health). Tables of 3+ columns
without a right-aligned figure column: 17, all text tables or tables whose figures are right-aligned another way
(market-extra through its sort header, the squeeze watch's main table through a shared class); 2 are in sig3's
explosive-board.tsx and 1 in explosive-assets.tsx (also sig3's), left alone. Phone layout of the text tables: of the 13
named in tabs36's list, the four wider than a phone (min-width 36rem to 640 px) now freeze their first column (item 3);
the halts, model-sources and board-summary tables have no minimum width and wrap inside the screen; model-health's name
now comes first and is frozen (item 9).
As-of lines: every changed table already carried one (the futures sessions' quote times and "How these are read" fold,
the budgets' check time, the edge table's read line, the dividends view's read day).

## Live checks read (brief item 1)

Run 51425063224 (b4072d93, tabs36 deployed, 2026-12-23 20:12Z): AMBER, 0 failing (runs 51345243274 and 51349838008
before it were RED on report/health, item 8). tabs36's items show on a phone: report/health 14,874 -> 4,723 px;
record/all 13,320 -> 11,844; record/calls 13,017 -> 11,541; econ/releases 10,677 -> 6,512 (item 6, not drawn locally
last round: now seen live); sources/research 13,000 -> 10,515 (the report card, item 7, likewise); buy/all 12,878 ->
10,269. Pages still over the 12,000 px phone budget: markets:stock 16,027 (item 7 above will name its parts),
cheap/price 13,713, futures/context 12,786 (item 2), dividends/all 12,340 (item 6: really its windowed tables' boxes).

## Key shots

Run 51425063224, 18 of 18 photographed, no step missed:
- tabs36's fixes show: the Track record scorecard heading whole under the two tab rows (item 10); the quiet note one
  short right-aligned line (item 8); Today, CCL 1D/5D, site status and the screener fine.
- Looked wrong, fixed here: the phone row "Proof Proof Sources Glossary Changelo" on track-record-scorecard@phone and
  site-status@phone (item 5).
- Looked wrong, left: the quiet note on quiet-today@phone still sits over the right end of a "LEANS UP strong" row for
  a moment of scroll (it is fixed at the bottom; the page-end spacer keeps the last line clear). Next round.
Runs 51345243274 and 51349838008 (before tabs36): the same shots; the scorecard heading half under the bars there.

## Quiet sweep

Run 51425063224: 49 of 49 pages clean at the wide width (no outside host, no socket, the site-only policy and the note on
every page). The per-page unsafe-eval refusal is traced above (zod's probe; weak3's fix pending).

## Tests

tabs37 suite: 7 tests (src/lib/tabs37/tabs.test.ts through scripts/tabs37-suite.test.mjs). Two older tests follow the
changed source: tabs21's route test (the named `view` in routes/index.tsx) and tabs23's buy-by test (the dividends
cell now leaves out a passed estimate before it gives the buy-by day). Before the hand-back, on the base a8d607d6 +
tabs36: every test file that reads a changed file, every scripts/*.test.mjs, test-list, test-figures and the ledger
tests (247 files), in batches of 10: with clock-ahead, 1,621 tests pass. Normally, the same after two fixes: the
tabs23 pin above, and four tests (alarm-drills, health-alert, one cli test) that failed only because the batch's
NODE_OPTIONS named the fetch preload by a relative path, which their child processes (run from a temp folder) could not
find; with the absolute path they pass. After moving onto audit16 (4fbff2b3): the tabs/smoke/ledger/test-list/figures/
fetch-guard set (16 files, 159 tests) passes normally and with clock-ahead. Narrow tsc on the 11 changed .ts/.tsx
files: exit 0.

## Not verified

- Nothing here was seen on the deployed build; items 1 to 7 show in the next live check after deploy (item 4 by the
  "moved:record/edge" line going away, items 6 and 7 in the tallest-parts text).
- Item 1 was drawn with a fixture; the live view's rows are not read from this machine. How many live payers have a
  passed estimate is not counted (the live check reads the first 30 rows only).
- The edge table, the analyst and insider board and model health were changed by source and tests only (no fixture drawn); the budgets
  and futures tables were measured.
- Item 4 was probed on the local dev build (React's development double effects); the live check is the deployed proof.
- Items 6 and 7 ran on a made-up page in the harness, not inside the live check's runner.

## Skipped (low value this round)

- Report-card and econ fixtures (brief item 2): tabs36's items 6 and 7 are now seen live (heights above), which is the
  proof those fixtures were for; the econ tab reads Kalshi on the server and stays closed locally.
- A squeeze-watch fixture for its frozen column: the same `.first-frozen` rule is measured on two other tables here.
- explosive-board.tsx's two tables (brief item 6): sig3 changes that file this round.
- markets:stock (brief item 4): no change without knowing which card is tall; item 7 makes the next live check name it.
- The site map's stale sections (record/all "Do we have an edge? — every test…", swing/all "Tightest Bollinger bands",
  undervalued x2, live/all "Market shut: what's next"): the map is generated from rendered pages and is not edited by
  hand; the integrator's next re-run of scripts/site-map.mjs clears them.

## Next round, ranked

1. markets:stock@phone with the parts item 7 names: fold or cut the tallest card (16,027 px).
2. Confirm in the live check after deploy: no "moved:record/edge", dividends/all off the tallest list's windowed tables,
   futures/context under 12,000 px on a phone, the Proof row whole.
3. cheap/price (13,713 px): the "Breakout on heavy volume" block (8,724 px) now that the page's parts can be named.
4. The quiet note on a phone: leave the bottom 30 px of each row clear (or move the note into the page end only).
5. After weak3 deploys, confirm the quiet sweep's unsafe-eval line is gone on all 49 pages.

## Changelog lines

- fix: Dividends › Next ex-dates now lists only ex-days still ahead; a stored estimate that has already passed shows a dash and says a new estimate comes with the payer's next read, so the table no longer leads with last week's dates. (tabs37-a)
- fix: On a phone, Futures › Context's sessions table starts with 12 markets and a Show all, so the page is a few screens long instead of a dozen. (tabs37-a)
- fix: On a phone, seven more wide tables keep each row's name in view while the figures scroll sideways: the futures sessions, the request budgets, the analyst and insider board, the edge tests and model health, which now puts the model's name first. (tabs37-a)
- fix: An old link to Track record's "Do we have an edge?" opens that table on the Tests page again instead of the page's first part. (tabs37-a)
- fix: On a phone, the Proof pages' row no longer says "Proof" twice and shows all four pages. (tabs37-a)
- fix: The daily site check names what makes a long phone page tall, part by part, and no longer counts tables inside their own scroll box. (tabs37-a)
