# tabs32 audit, round 1 of 5 of the tab track (2026-12-23)

Owner 2026-12-22: "Upgrade every tab as well. Audit everything", with a photo of CCL's market page: the header read
"Live · 101 streaming", "3 feeds late", "Health: 13 red", "2 to fix", and the Signal card's readings were paragraphs.
Base: origin/main 75d4d675 (charts3). Owner 2026-12-23: "do that at least 5 times and make sure you get meaningful
upgrades each time".

Method. Every tab except the bet tabs was walked at 1440 and 360 px on a LOCAL dev build (vite dev on 127.0.0.1, every
outbound connection refused by a loader guard; the browser blocked every host but 127.0.0.1). The local build has no
database, so each tab shows its failed-read state: that is what the walk audits. The header and the Signal card were
drawn with fixtures: the header from the live `/api/health?chip=1` answer read at 04:00 UTC (inside the database window,
copy outside the repo), the daily check and the Signal card from made-up answers shaped like the photo (labelled so).
Load times and phone heights of the live site come from the last stored live check (tabs31-after, build 5163138,
2026-12-22 17:44 UTC, 522 loads). Bet tabs (kalshi, polymarket, bets, weather, politics, nfl, props, sports) were not
opened locally (RELAUNCH-COMMON: their server functions ask refused hosts). Screenshots: patches/tabs32-walk/ (outside
the repo), `before-*` and `after-*`.

## The header (brief item 3)

What the photo's chips counted, read from the live answer at 04:00 UTC:

| Chip | Counted | Finding | Change |
|---|---|---|---|
| "Health: 13 red" | every red item of /api/health | Display fault: the Health alert fails only on red items that no acknowledgement in scripts/health-alert-ack.json covers; the chip counted Pyth Pro (acknowledged to 2027-01-02, an owner decision) as one more thing to fix. OECD's acknowledgement expired 2026-12-21, so it rightly counts again | The chip counts what the alert fails on: **12 red**, and the list names "1 waiting on an owner decision" with the reason and expiry |
| "1 check failing" (owner saw "3 feeds late") | feeds and yes/no checks | A failing check hid the late feeds behind it; the 3 late feeds were still there | "1 check failing · 3 late" |
| check text "3 steps failed ... crowd, props-book" | failure notes | Display fault: counted notes, not steps (props-book failed twice in one run's note) | counts steps: "2 steps failed" (health.ts, test) |
| "2 to fix" | the daily check's stored red items | An item waiting on an owner decision ("daily:" acknowledgements, e.g. the Nasdaq calendar refusal) was counted "to fix" | acknowledged daily items listed apart; with the fixture shaped like the photo, "1 to fix" + "1 waits on an owner decision" |
| all three | — | No page said which, since when, or what fixes it; the popovers said "nothing for a reader to do" | **Site status** panel on Tests › Health (#site-status): every red item to fix, grouped by what fixes it; how long, quoted from each item's own words ("for 4 days", "newest row 14 days old", "newest 9:08 PM ET"), never computed; owner-decision items with reason and expiry; expired acknowledgements named; each late or failing feed with what fixes it (a late feed whose source is refusing says so: macro-extra:eia ↔ EIA refusing for 4 days). Each chip's popover links to it |

Not a display bug, real (for audit12 and the owner, below): the 12 red items themselves.

## Per tab (walk at 1440 and 360; live-check figures from tabs31-after)

Live figures: worst first-content ms / worst data-settled ms / tallest phone page px. Local: what the tab says when its
reads fail.

| Tab | Live first / settled / phone px | Local walk: broken, stale, confusing, empty | Change this round |
|---|---|---|---|
| today | 1,976 / 4,497 / 12,304 | failed reads explained ("could not be read just now"); quote tiles show bare "–" | — (next round) |
| buy | 621 / 2,522 / 8,747 | "The picks could not be read just now." ok | — |
| board | 1,583 / 2,756 / 12,973 | a failed read said **"The board has not been worked out yet."** (false) | says the read failed and that reloading asks again |
| markets (stock page) | 1,025 / 4,284 / 17,730 | Signal card readings were paragraphs: 952 px on a computer (photo) | readings lead with label and value, line folded: **952 → 660 px** (1440), opened on a phone 2,279 → 1,942 px |
| markets:coin/index/fund/future | 5,784-5,798 settled | chart and outside reads (tabs31 notes) | the same Signal card change |
| equity, futures, fx | 4,754 / 3,614 / 4,107 settled | a failed price list said **"0 names"** and "Download 0 (CSV)" | says the price list could not be read and how to ask again |
| crypto | 2,915 | failed state explained | — |
| commodities | 2,802 | "The commodity figures could not be read just now." ok | — |
| strategic | 2,042 | ok | — |
| live | 6,111 (slowest tab) | failed states explained | — (quote rounds: tabs31) |
| windows | 3,205 | ok on phone; slow locally | — |
| screener | 1,783 / 4,750 / 13,619 | a failed scan read stayed **"Loading the latest scan…" forever** (no failed-feed note); its own scan was read after the board and other tabs' feeds | reads its scan with the board (TAB_FEEDS); failed read shows the failed-feed line with Try again |
| cheap | 3,341 | failed states explained | — |
| exploder | 4,765 | ok | — |
| catalysts | 1,661 / 3,916 | a failed read left **every panel on "Loading…" forever** | says the read failed |
| spikes, swing, deals, undervalued, dividends, setups | 2.2-3.0 s | failed states explained | — |
| plays | 2,066 | a failed read stayed **"Loading candidates…" forever** | failed-feed line with Try again; the list says it did not load |
| picks, model, works, challenge, holdings, portfolio, changelog | 2.0-3.2 s | ok | code fetched only when the tab opens (part 4) |
| options, congress, events, cryptodev, econ, macro, desk | 1.5-3.2 s | failed states explained (econ/events/macro have the failed-feed line) | — |
| report, record, sources, glossary | 1.5-3.5 s | ok | report › Health gains the Site status panel |
| bet tabs | 2.0-3.6 s | not walked locally (refused hosts) | Kalshi, Polymarket and both-exchanges pages' code is fetched when opened (part 4) |

## Part 4: speed

What every tab's first load carried. A like-for-like local bundle of desk.tsx (rolldown, minified, outside packages
external, .server modules stubbed; NOT the site's build, which strips server-function bodies too) put 6.62 MB in the first
chunk on main. The biggest single module was src/lib/changelog.ts (894 KB), imported only to count the releases dated
today for the sidebar's "new today" mark. Ten pages drawn on one tab each (Kalshi/Polymarket/both-exchanges, NFL, NFL
props, model picks, How the model works, What passed, $1K challenge, My holdings, Model portfolio, Changelog) were in it
too, with the results files only they use.

| Measure | main | this round |
|---|---|---|
| desk.tsx first chunk, like-for-like local bundle | 6,624,058 bytes | 2,183,253 bytes (−67%) |
| dev build, first load of Stocks (module requests / bytes) | 1,289 / 68.3 MB | 1,133 / 59.2 MB |

The changelog is read after the first paint (the mark appears a moment later); each page sits in a Suspense boundary that
holds a screen while its code arrives. The real chunk sizes are in the integrator's build log; the live check after
deploy measures first content and settle per tab.

## Data faults for audit12 (not changed here: collectors and the data check are audit12's)

1. Insider trades are "off" on every stock's Signal card (photo): the feature gate turns the chip off while
   insider-trades has 1 row with a negative price or a share count at or below zero. One bad row darkens the chip site-wide.
2. feed:coin-tape:BGSC (42 failed reads) and feed:coin-history:BGSC (6): a coin whose source no longer answers for it.
3. macro-extra:stocks (5 days) and macro-extra:claims (2 days) late with no refusal behind them; macro-extra:eia is late
   because EIA refuses (sources:eia, eia-retail-fuel, 4 days).
4. datacheck dividends div-profile-stale: 67 of 2,101 payers' profiles over 10 days old, rising (59 at 02:30 UTC).
5. bets:kalshi-grading: 76 closed Kalshi bets wait on the site's grading, oldest 20 days.
6. check:steps: crowd and props-book failed for a new reason in the collector's last run.
7. sources:ecb (14 of 20 checks) and sources:lmarena-dataset (10 of 17) in trouble over the last day.
8. GitHub runs on main in 24 h: CI 1, Live check 4, Watch 3 failures.
9. daily:kind-analyst-insider is red in the stored daily result of 2026-12-22 20:00 UTC; the code that makes a record
   held by a gated host amber (7742d529) landed after it, so the next daily run should read amber. Not a fault if it does.
10. collector-budget.ts runFailureLabel counts standing refusals by note, not step (the same slip as the steps check);
    left: a collector file.

Owner decisions surfaced by the panel: OECD SDMX's acknowledgement expired 2026-12-21 (renew it or decide); Pyth Pro
waits on renew-or-drop until 2027-01-02.

## Tests

New: src/lib/tabs32/site-status.test.ts (5), src/lib/tabs32/tabs.test.ts (4), run by scripts/tabs32-suite.test.mjs;
src/lib/health.test.ts (+1). context.test.ts's source check follows the context line into the reading cell.

## Changelog lines (for the integrator)

- fix: The header's Health chip counts the red items that fail the site's health alert; an item waiting on an owner decision is listed apart with the reason and the day it expires, so "13 red" with one such item now reads "12 red". (tabs32-a)
- feature: Tests › Health starts with "What the header's chips count": every red item, late feed and owner decision behind the header's three chips, how long each has lasted in its own words, and what fixes it, grouped; each chip's list links to it. (tabs32-a)
- fix: The feed chip names late feeds beside a failing check ("1 check failing · 3 late"), and a late feed whose source is refusing the site says so. (tabs32-a)
- fix: The health check counts failed collector steps once each ("2 steps failed: crowd, props-book", not 3). (tabs32-a)
- fix: The daily check chip's "to fix" count leaves out items waiting on an owner decision and names them. (tabs32-a)
- feature: On every market page the Signal card's indicator and context readings lead with their value; each one-line reason opens to its full text and record, so the card is about a third shorter. (tabs32-a)
- fix: When a price list, Today's board, Catalysts, the Screener or Top-ranked stocks cannot be read, the page says so and how to ask again, instead of "0 names", "not worked out yet" or "Loading…" that never ends. (tabs32-a)
- fix: The Screener tab reads its own scan together with the price board instead of after other tabs' feeds. (tabs32-a)
- fix: Every page's first load is lighter: ten pages drawn on one tab each, and the changelog, are fetched when needed (about two-thirds of the main code chunk in a like-for-like local measure). (tabs32-a)

## Not verified

- Nothing ran on the deployed server; the live check after deploy is the measure of part 4 and of the bet tabs' lazy load.
- The local bundle is not the site's build: the 67% is a like-for-like ratio of one entry, not the shipped size.
- The Signal card and daily-check screenshots use made-up answers; the header and Site status use the live answer of
  04:00 UTC.
- Phone layout of the Site status panel is 3,176 px: long, but read only from the chips.

## Next round (ranked)

1. Today: the five quote tiles show bare dashes and "not on the board" when prices are missing, and the Today heading sits
   under the Signals card with an empty band; give the tiles one line and lead with the heading.
2. Live (slowest settle, 6.1 s) and the coin/fund market pages (5.8 s): the asset context's outside readers (tabs31 notes)
   and the BTC pulse's 60 days of Yahoo bars per cold server.
3. Phone heights over 13,000 px: markets:stock 17,730, polymarket 16,235, glossary 15,686, kalshi 14,848, cheap 14,024,
   screener 13,619.
4. More single-tab pages in the first chunk: congress-trades (104 KB source, also used by Today's card), buying-windows,
   crypto-dev, options-unusual, macro-extra/macro-markets, live-now: split their tab-only parts out.
5. The live check's 216 "missing-section" findings (wide "Everything" views): decide whether the site map or the views
   are wrong.
6. Site status on a phone: fold each group after three items.
7. The quote tiles' and price lists' failed state could carry the failed-feed line's Try again button, as Screener now does.
8. The Signal card's source line (three lines under the readings) could fold too, once its test's "stays open" rule is
   revisited.

Skipped as low value this round: renaming chips; restyling the Glossary (long by design, deep-linked); the bet tabs'
layouts (not walkable from this Mac).
