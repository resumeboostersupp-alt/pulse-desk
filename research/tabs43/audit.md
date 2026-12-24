# tabs43: tabs and tables, round 12 of 30

Owner, 2026-12-23: "Upgrade every tab"; "10 more rounds of table upgrades as well". Value first (2026-12-19): a page that
does not jump under the reader's thumb, and a control a thumb can hit, are what this round buys; no page gained words
without losing more elsewhere.

Method. Live checks 51640437766 (build d60e0984, tabs42 deployed) and 51649636461 (build ff4d5773) were read first:
report.md, report.json (every load's tap examples, layout-shift trace, tables) and the key shots. Each layout-shift
fix was then reproduced on a local dev server with every outside host refused (keep/tabs43-walk-tools/guard.mjs), with
fixtures where the page needs data, and measured before and after with the same probe (cls-probe.mjs: the CLS sum of one
load, no input). "Before" is the same load with the changed files put back to main's copy (swap-measure.sh). The tap
fixes were measured with the real stylesheet at 375 px touch and each control's own markup, as on main and as changed
(tap-inject.mjs). Shots: patches/tabs43-walk/. One dev server, stopped by its pid.

## Upgrades (12, and row 3: the combined effect of 1, 2 and 4 on Model › Everything), before and after

| # | What the owner gets | Before | After | Where |
|---|---|---|---|---|
| 1 | Model (Scorecard, the tab's first view) on a computer: the page no longer drops 434 px when the register arrives | the register lead's place was held on a phone only; wide it held 0 px and landed 418 px tall (live 0.135, both runs) | the place is held at 26rem wide too. Local, register answered after its real read: 0.149 -> 0.002 | model-page.tsx |
| 2 | Model scorecard table: the columns stay put when the verdicts arrive (TABLE) | auto column widths re-shared when three cells' words arrived: each "each test" fold went 40 -> 20 px, rows 1,694 -> 1,826 px; "reading…" was bare text | fixed column widths (34/24/22/11/9 %), the "reading…" mark has the verdict pill's box, "each test" never wraps, and the forward cell says at once what needs no verdict ("none kept yet…", or the in-entry records filling in) | model-scorecard.tsx, model-scorecard.ts (forwardHeld) |
| 3 | Model › Everything on a computer | 0.116 live; local 0.128 | 0.001 (upgrades 1, 2, 4 together) | as 1, 2, 4 |
| 4 | Model › Cards: the cards below no longer jump when the test results land (brief item 5) | each test line held one line (20 px) and landed 60 to 340 px (median 120); the trust pill swapped from small text (live 0.095) | each test line holds min-h-24 (96 px) while the register is read, and "loading the register" sits in the same pill box. Local 0.090 -> 0.014 | picks-models.tsx |
| 5 | Equity › Every listed name: the OTC directory under it is not drawn in view and then pushed out of the card | the code-loading placeholder held 208 px and the section 214 px, then 50 rows landed (2,556 px); the two header lines held 32 and 16 px and are 40 and 40 wide (live 0.327 and 0.323 after tabs42) | the placeholder and the section hold 60rem (past the 880 px card cap) until the first page, a failed read lets go; both header lines hold 40 px wide. Local, wide-scan line in the fixture: 0.370 -> 0.028 | listed-directory.tsx, listed-directory-body.tsx |
| 6 | Tests & sources › Health on a computer: the daily check is not pushed off the screen | "Reading the site's health check…" held 160 px; the panel lands about 1,140 px with the usual reds (live 0.205 in 51649636461) | holds 36rem (about half, so an all-green answer leaves no tall gap). Local with a stored /api/health answer: 0.352 -> 0.001 | site-status.tsx |
| 7 | Events (all, stream, readers, by company) on a phone: each ticker chip and each headline is a full-size tap (the leader: 81 of 149 small) | chips "CSR" 34x28; one-line headlines 93x18, two-line 42 tall | chips 44x44; a headline is a block at least 44 tall (one line 325x44) | news-stream.tsx, news-board.tsx, news-by-ticker.tsx |
| 8 | Crypto › Every coin and Crypto developers on a phone: each coin opens with a full-size tap (35 and 44 small) | "BTC" 25x17, "ZEC" 27x18 | 44x44 (cell-tap) | crypto-board.tsx, crypto-dev.tsx |
| 9 | Congress on a phone: every ticker is a full-size tap (35 small) | "AMD" 31x20, a trade's ticker 34x28 | 44x44 on all seven ticker buttons | congress-trades.tsx |
| 10 | Today on a phone: the links under "What changed", "Each one, its backtest…" and "The range's live record" are full-size taps (20 to 26 small on every Today view) | 39x18, 238x28, 122x18 | 44x44, 238x44, 122x44 | what-changed.tsx, holds-up.tsx, my-day.tsx |
| 11 | Picks, sports, What to buy and the Marketstack explorer on a phone: the remaining narrow or short taps (40, 30, 12 and 50 small) | picks "LITE" 32x44 (too narrow), "Kalshi market" 81x32, the buy lists' record badge "Not tested yet: 10 written…" 288x26, msx "000001" 47x20 | 44x44, 81x44, 288x44, 47x44 | picks.tsx, sports-slate.tsx, top-picks.tsx, ms-explorer.tsx |
| 12 | Sentiment boards (TABLE): the table lists only names with something to show; the rest are one line | crypto/sentiment: 28 rows, 16 of them "none · – · no coverage · 0 (0) · none" (33.8% empty cells, the site's emptiest table); 2,584 px tall on a phone | 12 rows plus "No reading at all for 16 more (…): ADA-USD, ALGO-USD, …" (each name still opens its page; a search keeps every match in the table; the count line says how many are named below). Phone: 2,584 -> 1,660 px | sentiment-board.tsx |
| 13 | A market opened from a row that had a price but no day's change no longer shows "0.00%" (brief item 6, e2e1's finding; models1 merged first) | the directory's wider list, the quote rows and the setups list passed `change ?? 0` (setups always 0) | they pass Number.NaN ("not read"); the header's change is taken only when finite, and TickerPrice already draws a dash for it | desk.tsx |

## Tables changed

- Model scorecard (upgrade 2): fixed column widths, a pill-sized reading mark, one-line folds, a forward cell drawn at once.
- Sentiment boards, every list (upgrade 12): rows with no reading at all folded into one named line under the table.
- Equity › every listed name (upgrade 5): the table's place held until its first page.

## Brief items

1. Newest live checks after tabs42 (51640437766, 51649636461): the six tap leaders tabs42 fixed are out of the top ten
   (exploder/board 137 -> 30 small; breakout, cheap/squeeze, cheap/wide, catalysts, cheap/news no longer listed); phone
   controls under 44 px 2,291 (tabs42's count) -> 1,263 -> 1,235 of about 18,680. Layout shift: tabs42's equity/directory,
   model/scorecard and model/all fixes did not hold live (0.327, 0.135, 0.116): this round found why (upgrades 1 to 5).
2. markets:coin@phone React error 418: not in either run (0 page errors in 522 loads each). Nothing changed.
3. Tickers outside cell-tap: congress, crypto coins, cryptodev done (upgrades 8, 9); events/all done (7). Left:
   buy/stocks' small taps were its record badges (upgrade 11); equity/all's movers ("EXOD +16.33%" 97x20) and commodities'
   movers are drawn in desk.tsx's movers grid (next round).
4. Sports "Kalshi market" links: 44 tall (upgrade 11).
5. Model › Cards: upgrade 4.
6. desk.tsx `change ?? 0`: upgrade 13.

## Key shots and quiet sweep

Read: ccl-1d/5d, today, kalshi-bet-panel, site-status, track-record-scorecard, screener, weather-pick (both widths),
and the quiet today/ccl/markets shots, in both runs. Nothing broken: the bet panel's NO BET reason and "Money on the
table" read whole on a phone; the scorecard's miss scores and bars are legible; the weather ladders draw. The CCL chart
shots are the chart owner's (not touched). Quiet sweep: 48 of 49 clean in 51640437766; the one is `markets` ("157
characters in main at first, 9,366 after 4 s": the stock page's signal and Marketstack blocks read "reading…" in the
first seconds). Policy reports 0 of 49.

## Tests

tabs43 suite: 9 tests (src/lib/tabs43/tabs.test.ts via scripts/tabs43-suite.test.mjs; the child env drops
NODE_TEST_CONTEXT), with positive and negative controls (both kinds of forward row; no congress ticker without the class;
the many `price: 0, change: 0` openers left as they are). tabs42's test follows the changed scorecard and directory lines.
tabs26's check follows the wide hold (it read the phone-only class).
Related files (scripts/related-tests.mjs plus every scripts/*.test.mjs, test-list, test-figures and the ledger tests),
372 files in batches of 10 with no-real-fetch preloaded: normally 2,463 pass / 1 fail (tabs26, the class above; after
the fix 11 pass, 0 fail each way); under the clock-ahead preload 2,564 pass / 0 fail. After the rebase onto dfd25842
(models1, e2e1): the 32 files new to the related set (top-picks.tsx, desk.tsx's importers) plus the tabs26, tabs42,
tabs43 and e2e1 suites, fetch-guard, test-list, test-figures and the ledger tests: 295 pass / 0 fail each way.
Narrow typecheck on the 25 changed files: exit 0. No changelog.ts, register, test-ledger or package.json change; no
workflow or smoke-script change; no migration; no chart file.

## Not verified

- Every measure is local, with fixtures or local reads; the live check after deploy is the proof.
- The directory hold assumes the card is capped (min(880 px, 75vh)); it is on every width today.
- The site-status hold (36rem) is half the panel's size with today's reds; an all-green day lands under it (a gap
  that closes, not a jump of the daily check), not measured.
- Model cards: a test whose result is much longer than 96 px still grows its card (the rest of the shift, 0.014 local).
- The desk.tsx dash is checked in source and by TickerPrice's existing finite test; not clicked through.
- Phone layout shift of the changed pages: the model page at 375 px read 0 with the register; the directory's phone
  load did not finish its code within the probe's wait on the loaded machine, so it is not measured (only sm: classes
  and the 60rem hold changed; the card is capped at 75% of the screen on a phone too).

## Skipped as low value

- screener/every@phone 0.107: the breakout watchlist above grows 380 -> 1,742 px; holding a phone screen and a half
  of empty space is worse than the jump. Better: draw its rows at once from the stored list (next round).
- events/themes long model names (239x17): the AI-attention list's names are links inside dense rows; 44 px rows would
  double the list's height for links rarely tapped.
- bets/events and polymarket/kalshi question links (268x37): three px short; left to a shared rule next round.

## Next round, ranked

1. Read the first live check after this round deploys: model, model/all, model/cards, equity/directory and report/health
   under 0.1 wide; events, crypto/coins, cryptodev, congress, picks, sports and Today out of the small-tap top ten.
2. desk.tsx's movers grid (equity/all "EXOD +16.33%" 97x20, commodities "WTI crude oil" 78x20, "Gold" 29x20) and
   nfl/standings' team buttons ("BUF" 26x32): cell-tap.
3. commodities/lanes 0.11 wide (IMF PortWatch transits 41 -> 1,405 px, the "Reading prices…" screen hold swapped at
   1.3 s) and macro/activity 0.096.
4. screener/every@phone 0.107: the breakout watchlist's rows from the stored list on the first paint.
5. The quiet view's markets page: 157 characters at first.
6. The question links on the bets lists (37 px): one rule for a link that is a row's title.

## Changelog lines

- fix: Model, on a computer: the page no longer drops by a screen's third when the register of tests arrives; its place is held from the start. (tabs43-a)
- fix: Model scorecard: the columns keep their widths when the verdicts arrive, and models with no live record say so at once. (tabs43-a)
- fix: Model cards: the cards below no longer jump when each test's result arrives. (tabs43-a)
- fix: Equity, every listed name: the list of every stock under it no longer appears and is then pushed out of the card when the directory arrives. (tabs43-a)
- fix: Site status, on a computer: the daily health check is no longer pushed off the screen when the status panel arrives. (tabs43-a)
- fix: On a phone, the ticker chips and the headlines on the Events pages are full-size taps. (tabs43-a)
- fix: On a phone, every coin on Crypto, every coin on Crypto developers, every ticker on Congress, the picks' tickers, the record badges on What to buy, the sports market links and the links on Today are full-size taps. (tabs43-a)
- feature: Sentiment boards: names with no reading at all are listed in one line under the table, so the table shows only names with something to read (coins: 12 rows instead of 28). (tabs43-a)
- fix: A market opened from a list that had its price but not its day's change no longer shows 0.00% for the change; it shows a dash until the live price arrives. (tabs43-a)
