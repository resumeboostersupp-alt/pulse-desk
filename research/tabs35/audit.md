# tabs35 audit, round 4 of the tab and table track (2026-12-23)

Owner 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as well". Base: origin/main b9a3caed (sig1-a
changelog; the round started on f05bc72c, weak1-a changelog, and was rebased). Started from research/tabs34/audit.md's
ranked list.

Method. As in rounds 1 to 3: a LOCAL dev build (vite dev on 127.0.0.1, every outbound connection refused; the browser
blocked every host but 127.0.0.1 and counted what it blocked), walked at 1440 and 360/375 px. Server functions answer
500 unless a fixture is named: the price board (made-up quotes labelled "fixture"), the same board with no daily-bar
figures for the change table, and for this round a Signals today view of five made-up rows (names end "(fixture)"). A
second dev server on the base commit drew the "before" shots of the same fixtures. Bet tabs were not opened locally.
Live figures come from the live check of build 0da31b80 (run 51273407891) and the weak1 key shots of build f05bc72c (run
51283696475), downloaded as artifacts; the live site was not opened from this machine. Screenshots and walk records:
patches/tabs35-walk/ (outside the repo), `before-*`, `after-*`, `quiet/`.

The machine ran at a load average of 70 to 220 through the round (other builders' tests); page timings from the local
walk are not comparable with earlier rounds and are not used as evidence.

## Upgrades, by value

| # | What the owner can now do or trust | Before | After | Evidence |
|---|---|---|---|---|
| 1 | Track record says when its read failed, with Try again, instead of "Loading the record…" forever | record task had no failed branch: the page stayed on "Loading the record…" (walk, server read refused, 360 px) | "The track record did not load at … Try again" (the shared failed-read line) | before/after-pages-record-360.png; tabs35 test "Track record failed line" |
| 2 | The phone bar's fifth button names the page whole | "Explosiv…", "Swing s…", "Track re…" (key shot track-record@phone shows "Track re…"; ccl-5d@phone "Market …") | "Explosive", "Swing", "Record", "Market" (a short name per page, full name for screen readers) | before-bar-record-360.png, after-pages-*-360.png; bar-label test: every page's bar word fits 10 characters |
| 3 | Every page's first load is lighter: desk's stored results load when drawn | desk.tsx module graph 1,191,091 bytes | 1,070,769 bytes (-10.1%): macro results 79.6 kB, entry results 20.5 kB, the sweep cards 50.1 kB, weather pick tables 18.3 kB, politics groups 15.5 kB moved behind their tabs | measure.mjs like-for-like rolldown build of src/components/desk.tsx (base vs branch); Macro and Data checks draw the same after loading (after-pages-macro-360.png) |
| 4 | The change table (Currencies/Futures context) says once why a row has no figures | a dash in each of 5 or 6 cells, the reason only in a hover note | one cell across the empty columns with the reason in words ("the newest daily bar is over 2% from the live price, so no change is worked out from the bars") | before/after-fx-tab_fx_v_context-1440/360(-el).png; extra-rows tests (cell count stays 6) |
| 5 | On a phone the change table keeps the market's name in view while scrolling sideways | the name scrolled away with the figures | the market column is frozen (sticky, own background) | before/after-fxscroll-*.png (scrolled 330 px) |
| 6 | Today's signal lists stay inside the phone screen | the starred and "LEANS UP calls" rows ran past the card's right edge, names and "Reading: …" lines cut by the screen (key shot today@phone, build f05bc72c) | each column may shrink: names wrap, the one-line reading is cut with an ellipsis inside the card | before/after-today-today-360-el.png (fixture rows); tabs35 test |
| 7 | Phone cards show a long column name whole | every card label was one line cut short ("Against the figure it h…", "Miss score, ours vs t…" on Track record's scorecard, key shot track-record-scorecard@phone) | a name past 22 characters wraps to 2 or 3 lines and the figure sits below it | cardlabel-before-after-375.png (the scorecard's two names set on a Strategic card, old rule vs new); card-label tests |
| 8 | Figures line up for comparison in 40 more tables | 84 tables of 3+ columns had no right-aligned figure column | 45; desk's 17 research tables, What passed (6), bets (3), bet gaps (3), bets strategy (2), challenge (2), macro markets (2), model portfolio (1), Polymarket edge (3): figure columns right-aligned, text columns (verdicts, names) left | table-audit.py before/after; tabs35 test counts right-aligned headers per file |
| 9 | Board alerts on a phone start with 8 events and a Show all | the alerts list was 9,519 px of a 13,376 px board/all phone page (live check run 51273407891) | first 8 events, then "Show all N events" | board.tsx PhoneList; test |
| 10 | The Screener on a phone opens with 15 cards instead of 50 | screener/unusual phone page 13,310 px, its list 5,584 px | 15 cards, then the existing Show more | screener-columns PHONE_FIRST; test |
| 11 | What to buy's server read is timed, so the next round knows whether the kept picture or a rebuild is slow | no timing | `Server-Timing: db;dur=…, kv;desc="kept";dur=…[, build;dur=…]` on loadTopPicks; the live check records each site request's Server-Timing | readTopPicksTimed test with a fake sql (kept picture, 5 ms); smoke.mjs source check. Live figures arrive with the next live check after deploy |
| 12 | The Kalshi bet panel key shot will be taken | both widths missing: the click on a row with a panel timed out on the Opportunities view, which has none (run 51283696475) | the shot opens /?tab=kalshi&v=events (the Events view's RowList rows open the panel), with 20 s for the click | key-shots-lib.mjs, key-shots.mjs; test |
| 13 | Track record's scorecard key shot starts at its heading | the photo was of table rows in the middle of the section (scrollIntoViewIfNeeded centres a tall section) | a key shot with scrollTo puts the section's top under the header | key-shots.mjs; test. Shows in the next key-shot run |

Items 3's chunks: the sweep cards are Free sweep (9 cards) and Sweep 2 (13 cards), now each behind a small door
(components/tabs35-doors.tsx) that shows a placeholder of the card's height while it loads.

## Tables audited

table-audit.py over src/components (base f05bc72c): 319 tables in 141 files. 30 use WideTable (phone cards), 279 scroll
sideways, 53 have a sticky header (54 after: the change table's first column), 7 sort, 236 set figures in mono. 84
tables of 3 or more columns had no right-aligned figure column; 45 after this round. Measured on the page: the change
table (empty-cell share 13.6% on fx/context and 10.1% on futures/context in the live check, now one reason cell per
row), Today's signal lists, the Track record scorecard's phone cards, the Strategic phone cards, the What passed
research tables, board alerts and the Screener on a phone. As-of lines: every table touched already had one
(SessionAsOf or its section's "as of" line) except the desk research tables, whose stored results carry their run date
in the section text; not changed.

## Key shots (weak1, live check run 51283696475, build f05bc72c)

- CCL 1D wide: chart, previous-close line and the day's figures fine. CCL 5D phone: fine; the bottom bar's fifth label
  read "Market …" (fixed, item 2).
- Today phone: the lead sentence reads well; Signals today rows ran past the right edge (fixed, item 6). Today wide:
  fine.
- Site status wide and phone: fine.
- Track record scorecard wide: fine (verdict first, counts after). Phone: card labels cut after a few words (fixed,
  item 7); the photo starts mid-section (fixed, item 13).
- Screener phone and wide: fine.
- Kalshi bet panel: missing at both widths, the selector missed (fixed, item 12).
- Quiet today and quiet CCL 1D: no outside host and no socket; the quiet note shows. On the phone the quiet note sits
  over the last line above the bottom bar (next round).

## Quiet view (?quiet=1), local, every non-bet tab

Walked 40 tabs at 1440 px with ?quiet=1, every outbound connection refused and only the price-board and Signals today
fixtures answering (every other server read failed, as with no live stream and no database). Every tab drew its page:
no outside host was asked for, no tab was blank. Text drawn (characters): today 3,537; buy 356; board 515; markets
5,216; equity 1,881; crypto 1,856; futures 1,093; commodities 530; fx 1,686; strategic 5,864; live 1,345; windows
3,177; screener 892; cheap 452; exploder 1,642; catalysts 408; spikes 448; swing 548; deals 504; undervalued 1,110;
dividends 430; setups 1,008; plays 1,689; picks 9,350; options 1,383; congress 2,385; events 886; cryptodev 391; econ
1,203; macro 1,031; desk 819; holdings 1,300; portfolio 1,230; challenge 841; works 8,172; report 544; record 330; model
947; sources 1,402 (a first try showed the dev server's "failed to fetch module" under load; the retry drew); glossary
18,614. Every failed read said so in words (the walk counts "did not load / could not / unavailable" lines); none showed
"NaN" or "undefined". Shots: patches/tabs35-walk/quiet/. Bet tabs (kalshi, polymarket, politics, sports, weather, bets,
best bets) were not opened, by rule.

## Bundle sizes

desk.tsx, like-for-like rolldown build of the module and everything it imports statically: base 1,191,091 bytes,
branch 1,070,769 bytes (-120,322, -10.1%); lazy chunks 710 to 718. No vite build was run (integrator's).

## Tests

tabs35 suite: 10 tests (src/lib/tabs35/tabs.test.ts through scripts/tabs35-suite.test.mjs), fetch replaced with one
that throws. Before the last push: every test that reads a changed file, test-list, test-figures and the test-ledger
tests, 105 files, normally (908 of 909 pass; the one failure is ux1's "ten years of daily closes replay in well under a
second", 5.2 s at load average ~90, a timing test on code this round does not touch) and with clock-ahead (910 of 910).
The card-label change's own set (14 files, 195 tests) passed both ways. Narrow tsc on every changed .ts/.tsx file.

## Not verified

- Nothing here was seen on the deployed build: items 1 to 13 show in the next live check and key shots after deploy.
- Server-Timing figures for What to buy: the header and the live check's recording are tested locally only.
- Bet-tab tables (bets, bet gaps, bets strategy, Polymarket edge, macro markets' bet rows) were right-aligned by source
  only; they were not drawn locally (bet tabs are not opened on a local server).
- Item 7 was drawn with the scorecard's two names set on a Strategic card; the scorecard itself needs a Track record
  answer, which no local fixture gives.
- Local page timings: the machine was too loaded to time anything.

## Skipped (low value this round)

- Sorting on more tables: the tables without sort are short research tables (under 12 rows), where sorting adds little.
- Plain-words "unavailable" in picks, plays, screener, signal strip, top picks and value server functions: audit15 owns
  server error text and is adding a shared helper; duplicating it would conflict.
- Sticky headers on short tables: only tables over 25 rows get one (WideTable's rule), unchanged.

## Next round, ranked

1. Read the Server-Timing figures for loadTopPicks from the first live check after deploy; if the rebuild path is the
   slow one, keep the picture warm from the collector.
2. The quiet note covers the last line above the phone bottom bar (key shot quiet-today@phone): lift it above the bar.
3. The 45 tables still without a right-aligned figure column (explosive-v3 3, the squeeze and options research tables,
   the holdings extras).
4. Long phone pages still over 12,000 px in the live check: cheap/price 13,733, report/health 14,227,
   sources/status 13,984, record/all 12,759.
5. A Track record fixture for the local walk, so the scorecard's phone cards are drawn locally.
6. Hand audit15 the six server functions still returning raw "unavailable" text (listed above).

## Changelog lines

- fix: Track record says when its read failed, with a Try again button, instead of "Loading the record…" forever. (tabs35-a)
- fix: On a phone, the bottom bar's fifth button names the open page whole ("Explosive", "Swing", "Record") instead of cutting it. (tabs35-a)
- fix: Every page's first load is about a tenth lighter: the stored research results, the sweep cards, the politics groups and the weather pick tables load only when their tab opens. (tabs35-a)
- fix: The Currencies and Futures change table says once, in words, why a row has no figures, instead of a dash in every cell, and keeps the market's name in view when scrolled sideways on a phone. (tabs35-a)
- fix: On a phone, Today's signal lists stay inside the screen: long names wrap and the reading line is cut inside the card. (tabs35-a)
- fix: On a phone, a table card shows a long column name whole instead of cutting it after a few words (Track record's scorecard among others). (tabs35-a)
- fix: Figures line up on the right in 40 more tables (the research tables, What passed, the bet tables, the $1K test and the model portfolio), so they can be compared down a column. (tabs35-a)
- fix: On a phone, Board alerts start with 8 events and the Screener with 15 cards, each with a Show all, so the pages are thousands of pixels shorter. (tabs35-a)
- feature: What to buy's server read reports how long it took, and the daily live check records it, so a slow read can be traced to its step. (tabs35-a)
- fix: The daily key shots photograph the Kalshi bet panel (the shot opened a view without one) and Track record's scorecard from its heading. (tabs35-a)
