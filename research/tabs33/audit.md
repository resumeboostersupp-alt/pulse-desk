# tabs33 audit, round 2 of 5 of the tab track (2026-12-23)

Owner 2026-12-22: "Upgrade every tab as well"; 2026-12-23: "do that at least 5 times and make sure you get meaningful
upgrades each time". Base: origin/main 15612001 (tabs32 + audit12). Started from research/tabs32/audit.md's ranked list.

Method. As in round 1: a LOCAL dev build (vite dev on 127.0.0.1, every outbound connection refused by a loader guard;
the browser blocked every host but 127.0.0.1), walked at 1440 and 360 px (headers also at 1024 and 1280). Server functions
answer 500 unless a fixture is named: the price board (made-up quotes labelled "fixture"), the Signal card (round 1's
made-up CCL answer) and the header's health answer (round 1's copy of the live /api/health?chip=1, read 2026-12-23 04:00
UTC, outside the repo). A second dev server on the base commit drew the "before" shots of the same fixtures. Bet tabs
(kalshi, polymarket, bets, weather, politics, nfl, props, sports) were not opened locally (RELAUNCH-COMMON). Live figures
come from the stored live check of build fdadcb34 (run 51247411556, 2026-12-23 04:42 UTC, 522 loads; its GitHub
artifact). Screenshots: patches/tabs33-walk/ (outside the repo), `before-*`, `after-*`.

## Upgrades (before → after)

| # | Tab | What the owner can now do or trust | Before | After |
|---|---|---|---|---|
| 1 | Today | Read the day's sentence right under the heading; no empty band | "Signals today" stood above the heading; with the board failed or without a sentence the lead held 44 px (110 px on a phone) of nothing | Heading, lead, then Signals today; the lead's place is held only while the board is read. Failed-board Today: 1,619 → 1,509 px (1440), 2,680 → 2,366 px (360) |
| 2 | Today | Tell a failed price read from a missing price, and ask again in one tap | Five tiles of bare dashes and "not on the board" | A failed board is one line ("The price board did not load at 11:59 PM (why)…") with **Try again**, which asks the board alone; a market missing from a board that answered says "No price on the board just now" in one line. Checked: two refused reads, then Try again drew the strip (120 px) |
| 3 | Stock, crypto, futures and currency prices; the market list | Ask for the price list again without reloading every feed | "The price list could not be read just now: reloading the page, or the refresh button…", and "Download 0 (CSV)" | The same failed-board line with Try again at the top of the four price pages and in the market list; the CSV button is held out of sight while the list failed |
| 4 | Every page (header) | Read the market chip and the breadcrumb at any desktop width | At 1440 px the breadcrumb drew past its box, the search box covered the market chip ("d · Opens today…") and shrank to "S" | The breadcrumb is clipped with an ellipsis (full name on hover), the search box keeps the word "Search" from 1280 px and is the search icon alone at 1024–1279 px; nothing overlaps at 1024, 1280 or 1440 |
| 5 | Tests › Health (Site status) | Scan what to fix on a phone | 3,176 px at 360 (live answer of 04:00 UTC) | Each group shows two rows and two lines of what fixes them, with "Show N more and what fixes them"; an owner decision's reason is two lines with "Read the whole decision": **2,396 px** (−25%); 1440 unchanged (1,474) |
| 6 | Glossary | Find a word on a phone without 16,000 px of scrolling | 15,938 px at 360 | Three words a group until "Show all N words in …"; a search, a jump link or a link to a word (#term-…) opens its group: **7,189 px** (−55%); 1440 unchanged (8,024) |
| 7 | Every market page (Signal card) | See the readings without three lines of sources under them | Three-line source paragraph | One line ("Sources: 296 daily closes through … · board … UTC") that opens; "These are rule readings … not orders" stays open. Card 660 → 653 px (1440), 656 → 616 px (360) |
| 8 | Every page (speed) | Open any page with less code to fetch first | Sixteen parts drawn on one tab each were in every page's first load | Under $10 lists, Commodities, Strategic, Live movers, Options activity, the Screener's three tables, Economy's calendar and published figures, every coin, NFL usage, Spikes, Sports, NFL props and the weather record are fetched when their tab opens, each in a place-holding Suspense. desk.tsx first chunk, like-for-like local bundle: **2,183,241 → 1,341,043 bytes (−39%)**; the shipped first chunk (CI build log) **6,352 → 5,570 kB, gzip 1,815 → 1,584 kB (−12%)** |
| 9 | Data status (the live check) | Trust "things to look at": the 215 "missing-section" findings were not missing sections | 215 of the run's 266 soft findings | The check opens the parts held behind "Show …" on Everything (sub-tab buttons and folded cards) after every measure, then reads the headings again; site-map headings that were one week's data (19 NFL matchups, 7 weather stations) are no longer wanted. Local, no data: today/all 16 → 0, cheap/all 4 → 0, swing/all 6 → 1, exploder/all 11 → 3. What an opened part logs is a soft "held-part" finding, never a hard one |
| 10 | Buying windows (tab and Today's card) | Not read "No windows are stored yet." when the read failed | "No windows are stored yet." | "The buying windows could not be read just now; reloading the page asks again." |
| 11 | Swing setups (the ranking's record) | Not read "No list written yet." when the read failed | "No list written yet." | "The ranking's record could not be read just now…" |
| 12 | Stock, crypto, futures and currency prices (glance tiles) | Compare moves with one number format | "Biggest rise EEE +5.00%", "Biggest fall FFF −6.0%" | Both two decimals, as the list and the lead |

## Part 4: speed and bundle

| Measure | base (15612001) | this round |
|---|---|---|
| desk.tsx first chunk, like-for-like local rolldown bundle (packages external, .server stubbed) | 2,183,241 bytes | 1,341,043 bytes |
| Shipped `routes-*.js` chunk (every page's first load), CI build logs: main 15612001 run 51255659159 against builder/tabs33 on the same base, run 51258652553 | 6,352.35 kB (gzip 1,815.17 kB) | **5,570.15 kB (gzip 1,584.00 kB): −782 kB, −12%** |
| The parts moved out, as their own chunks in the same log (raw kB) | in the first chunk | commodities 135.3, cheap-stocks 80.5, live-monitor 61.2, strategic 49.1, screen-all 42.9, macro-extra 30.2, options-activity 21.1, econ-calendar 17.5, screener-every 16.9, crypto-board 13.4, … |

The shipped chunk is about three times the like-for-like one: the CI build bundles the packages too. The round-1 audit's
"6.62 MB → 2.18 MB" was the like-for-like measure; the shipped `routes` chunk on main after it is still 6.35 MB. Next
round should read what fills it from a build's module list (the integrator's build), not from the like-for-like bundle.

Live (6.1 s in tabs31's check) settled at 3.8 s in the 04:42 run; its last change was the BTC/ETH lines going from "–" to
a price at 3.3 s (the live map's coin stream). markets:coin settled at 4.8–4.9 s ("Loading 1-minute bars…", the price
chart's read; chart files left alone). Not changed this round: seeding the live map's coins from the price board is in
use-live-prices.ts (realtime plumbing), ranked first below.

## Brief items not done, and why

- 2 (server-side caching of the asset context and BTC pulse): the live check no longer shows them as the slow part
  (Live 3.8 s, its tail is the coin stream; coin pages wait on the chart's 1-minute bars). Ranked for next round.
- 3, beyond Glossary and Site status: markets:stock (16,475 px) is the page section itself; "What people are saying"
  (2,688 px) already starts each list at two rows on a phone. Cheap and Screener need their data to measure, which this
  Mac cannot read; the bet tabs (polymarket 16,235, kalshi) cannot be opened here.
- Deliberately skipped as low value: the five quote tiles' 50-day placeholder line; the bottom bar's cut fifth label
  ("Stock pr…"); restyling the Glossary on a computer.

## Data faults for the audit track (not changed here)

1. Every page load asks grok.com (live check 04:42: outsideRequests grok.com 522 of 522 loads). Find which script asks it
   and whether it should.
2. The site map (src/lib/site-map.ts, generated 2026-12-14) holds that week's NFL matchups and weather stations as
   sections, so the command palette offers "MIN at NE" and "Chicago Midway, daily high". Re-run scripts/site-map.mjs
   against a preview with data; usableHeading could leave matchups out.
3. Completeness (same run): crypto/sentiment 33.8% of cells empty, board/scoreboard and report/scoreboard 13.9%,
   fx/context 13.6%.
4. buy/record settles last of every page (5.4 s, "Reading the ranked bets, the best prices and the lists…").
5. Round 1's list still stands (insider-trades gate, BGSC coin reads, macro-extra lateness, dividend profiles, Kalshi
   grading backlog).

## Tests

New: src/lib/tabs33/tabs.test.ts (10), run by scripts/tabs33-suite.test.mjs; scripts/smoke-lib.test.mjs (+3:
datedHeading/wantedSections, missingAfterHeld, held-part judging and where smoke.mjs opens the parts). Changed:
src/lib/tabs25.test.ts (the CSV button's class also hides it while a list failed), src/lib/tabs32/tabs.test.ts (the
failed price list's shorter words). 74 test files that read the changed files (with test-list, test-figures, uiux3,
tabs32 and tabs33 suites): 590/590 pass, normally and under scripts/clock-ahead.mjs; ux1's "ten years … in well under a
second" failed once under load (3.8 s) and passes alone. Narrow tsc over every changed .ts/.tsx: exit 0.

## Changelog lines (for the integrator)

- feature: Today opens with its heading and the day's sentence, then Signals today, with no empty band under the heading when prices are missing. (tabs33-a)
- fix: When the price board cannot be read, Today, the four price lists and the market list say so in one line with a Try again button that asks for the prices alone; a market missing from the board says "No price on the board just now" instead of rows of dashes. (tabs33-a)
- fix: The header's breadcrumb no longer runs under the search box and the search box no longer covers the market chip at 1024 to 1440 px. (tabs33-a)
- fix: On a phone, Tests › Health's site status shows two items and two lines of what fixes them per group, with the rest a tap away (about a quarter shorter). (tabs33-a)
- fix: On a phone, the Glossary shows three words a group until opened; search, jump links and links to a word open the group (the page is about half as long). (tabs33-a)
- fix: The Signal card's sources are one line that opens; the line that these are readings, not orders, stays. (tabs33-a)
- fix: Sixteen parts drawn on one tab each (Under $10 lists, Commodities, Strategic, Live movers, Options, the Screener's tables, Economy's calendar and figures, every coin, NFL usage, Spikes, Sports, props, the weather record) load when their tab opens, so every other page's first load is lighter. (tabs33-a)
- fix: The live check opens the parts held behind "Show …" on Everything before it judges which sections are missing, and no longer expects one week's NFL games or weather stations, so its "things to look at" count is real. (tabs33-a)
- fix: Buying windows (and Today's card) and the swing ranking's record say when their read failed, instead of "No windows are stored yet." or "No list written yet.". (tabs33-a)
- fix: The price pages' "Biggest fall" tile gives its move with two decimals, as the rest of the page. (tabs33-a)

## Not verified

- Nothing ran on the deployed server. The live check after deploy measures each page's first content and settle, the
  lazily loaded parts' layout shift, and the new missing-section count.
- The bet tabs' lazy parts (NFL usage, Sports, NFL props, the weather record) were not drawn locally (refused hosts);
  they are checked by tsc, the source tests and the live check after deploy.
- Data-dependent headings on Everything (exploder/all's three left locally) need the live check to say whether they
  are real.
- The like-for-like bundle is not the site's build; the shipped chunk sizes are read from the CI build logs (same base).

## Next round (ranked)

1. Live: seed the live map's coins (and the pulse strip) from the price board so the BTC/ETH lines are not "–" for 3 s;
   then the coin pages' 1-minute bars (with the chart's owner).
2. The shipped `routes` chunk is 6.35 MB (1.8 MB gzip): list its biggest modules from a build and move results files
   and tab-only libraries out of it (the like-for-like measure misses packages).
3. Other reads that say "nothing" when they failed (grep `useStoredRead` users without `failed`, "Not worked out yet",
   "No … yet" empty states): one pass with a shared failed line.
4. Phone heights with data: cheap/price 13,710, screener/unusual 13,310, sources/status 13,722, board/all 13,377 — top N
   rows with "Show all" on the long tables.
5. Re-generate the site map with data, and drop matchup and station headings in usableHeading.
6. buy/record's 5.4 s settle.
7. The bottom bar's fifth label is cut on a phone ("Stock pr…").
