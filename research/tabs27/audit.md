# tabs27 audit (2026-12-21)

Every tab, next round. Base 2de56293 (tabs26 plus pipeline8). Evidence: the stored reports of the live checks after tabs25
(18 of 522 loads over 0.1 layout shift) and tabs26 (run 50788296573, 9 of 522), and the timing route's Kalshi read of 10:03
UTC. The site was not loaded in a browser: every expected result below is a prediction until the next live check.

## 1. Live: 1,250 prices were asked for again and again

live/now took 7.0 s wide and 4.9 s on a phone, live/monitor 4.9 s. It is not noise and not the server: every server
function on those pages answered in about 250 ms or less, so the timing route was not extended for them and their loaders are
unchanged. The browser asked for prices in rounds of 200 symbols, but each round was spread over nearly every fixed group of
the whole sorted list, so each of seven rounds asked for the whole list again: 165 or more price requests a load (the check
stops counting at 200). The wanted symbols are now cut in the page's own order, 20 at a time: 63 requests for 1,250 symbols
(counted in fast-lane.test.ts), the ones on screen first.

No release caused the step from 2.6 to 7.0 s. The requests were the same after tabs23 (166 seen), tabs24 (162), tabs25 (165)
and tabs26 (166). What differs is the hour: the tabs24 check ran at about 08:00 UTC, before US pre-market opens, and its page
went quiet at 2.1 s; the two later ones ran at 10:30 and 11:00 UTC, with the pre-market tables on the page. The last thing
to land on them, at 6.3 s, was two tiles going from "no price yet" to a price. The check holds the coin streams silent, and
the page waited five seconds before asking for the coins another way; that timing and the figure (45,136.25, -2.86%) fit
the Bitcoin and Ether tiles, though the report does not name them. It now waits 1.5 s. A visitor whose coin stream works
was not waiting for that.

## 2. The market board's work (Kalshi, Polymarket, Bets)

Measured in production before: 1.97 s, 0.44 s of it in the database, on 20,000 rows. No quote is kept longer than before.
The work per first read is less: the shortened-city patterns were rebuilt for every row (now once), each close was parsed
about ten times a visit (now once), each lead list of six sorted every open market (now one pass), and the ladder record's
view was worked out on every page read though no page shows it (now only when its job asks).

On this Mac, 20,000 made-up rows, 11 runs, twice: reading the rows 160 to 45 ms, building the first board 132 to 93 ms, and
the whole answer is byte for byte the same. The share saved in production is not measured; read ?timing=kalshi again after
the deploy. The questions pass (about 1.05 s of SQL) was not changed, but a page of questions used to start the board read
only after it; the two now run side by side.

## 2b. The pages that read slower after tabs26

None traces to tabs26's kept copies or break-evens: in each, the same server call was as slow before tabs26.

| page | the call | tabs23 | tabs24 | tabs25 | tabs26 | |
|---|---|---|---|---|---|---|
| screener/screen wide | the every-instrument list (loadScreenAll) | 3.1 s | 3.1 s | 0.6 s | 2.8 s | rebuilt while a visitor waits when nobody had come for 20 minutes. A copy of the same session under two hours old now shows at once with its build time, and is rebuilt after the answer |
| kalshi/markets phone | the question list (loadQuestions) | 0.25 s | 4.2 s | 2.6 s | 4.4 s | section 2 |
| kalshi/markets wide | same | 4.6 s | 4.9 s | 3.7 s | 3.8 s | same |
| kalshi/opportunities phone | same | 4.2 s | no such call seen | no such call seen | 3.6 s | same |
| markets:fund wide | about 107 calls, slowest 1.8 s | 2.3 s | 2.6 s | 1.7 s | 1.8 s | total 7.3, 8.0, 4.3, 5.9 s: inside its usual spread; not changed |

## 3. Layout shift

| page | before | cause, and what changed |
|---|---|---|
| markets, markets:fund, phone | 0.161, 0.137 (tabs24), Signal card moves 26 px | the closed Marketstack facts row grew from 20 to 46 px; it is now drawn at full height from the first paint |
| markets:stock phone | 0.177 | the same row, the price-check line landing late (20 px), the live-price line running to three lines (up to 52 px); each is now one fixed line that says why when it has no figure |
| crypto/coins wide | 0.154 | the loading line had no height; it holds a screen |
| econ/calendar wide | 0.136 (0.001 after tabs25) | tabs26 did not change this list's place. The schedules' waiting line was 44 px and the list 585; it holds 36rem. It was missed before, most likely because the list arrived with the page |
| econ/money wide | 0.149 | the overnight-rates block grew from 41 to 668 px; it holds 40rem |
| setups/revenue wide | 0.241 | the answer was 38 px shorter than the box held for it, and everything below moved up; it now stands in that box. The filings list holds a screen |
| setups/status, setups/all wide | 0.120, 0.115 | the S&P check's line (20 px) replaced a 704 px box; it holds that height |
| dividends/method phone | 0.169 | the figures above the text (392 px) land later; their place is kept |
| dividends/all wide | 0.118 | not fixed: the whole page moves 24 px at 1.5 s, and the report does not say what above it shrank |

## 4. Phone lists that start with their first rows

Each says how many it holds and opens in one tap: Under $10 price flags (5), buying windows (5, each with its evidence folded),
bets lead lists (2) and main list (5), Congress members and late filers (10; a search shows all), Model tests (8; a link to one
test opens the list), Screener best and opportunities (8), NFL games and players (4 games). At every width, NFL games still to
play now come before finished ones. Not changed: polymarket/markets' 7,507 px "Across the two exchanges" list, which is inside a
closed fold and so not on screen; markets:stock's page height (19,876 px).

## 5. Tab by tab: built, and next

- **Undervalued.** Built: "Since last list", each stock's places moved since the previous session's list, and whether it has just
  passed or left the buy rule. The list only ever kept one session, so the previous one starts to be kept from the first
  build after this ships; until the next session's list the column is a dash that says so. Next: nothing outstanding.
- **Currencies.** Built: the yen's and the New Zealand dollar's policy rate and rate gaps, from the BIS table the collector
  already keeps for Macro (no new request). The BIS updates it weekly: a figure dated before the bank's last announcement
  is shown with its date and gives no gap, so the yen's can read that way for some days after a Bank of Japan meeting.
- **Economy.** Question answered: AAA has refused the site's reads (403) since 2026-12-05 and the refusal is accepted, so its
  gas prices cannot be kept. Next: drop it from the Next list.
- **Bets, Kalshi, Polymarket.** Section 2. Next: the questions pass.
- **Live.** Section 1. **Stocks, funds, crypto.** Section 3. Next: join the small calls among about 70 a page.
- **Futures, Commodities.** Next: days to roll and last trading day; needs each exchange's expiry rule (only gold's and silver's
  is in the code).
- **Dividends.** Next: the yield against the payer's own five years (no such history is stored).
- **Today.** Next: what changed since the last look. Not started.
- **Breakout.** Next: check the growth cells after an evening's passes.
- **Options, News, Weather, Props, Swing, Sources, Macro.** No change this round.

## Skipped as low value

- Proof, one line per passed test above its table: "What holds up", directly above it, already gives each test one line.

## Tests

src/lib/tabs27.test.ts (run by scripts/tabs27-suite.test.mjs); additions in fast-lane, value/view.server and tab-extras tests.
Updated: the tabs25 test pinned four markets in a lead list; it is two now.

## Changelog lines (for the integrator)

- fix: Live prices fill in from the top of the list you are looking at, because the page asks for each price once instead of several times.
- feature: Undervalued shows how far each stock has moved on the list since the previous session and whether it has just passed or left the buy rule, so you can spot what is new. The first comparison appears with the next session's list.
- feature: Currencies now has policy rates for the yen and the New Zealand dollar, so you can compare their rate gaps too; a rate older than the bank's last announcement is marked and gives no gap.
- fix: Economy, Swing setups and Dividends should hold their place while their figures load.
- fix: The Signal card on a market page should stay still while the lines above it load.
- fix: On a phone, Bets, Buying windows, Under $10, NFL, Congress, Model and Screener lists start with their first rows and a button that says how many there are; NFL games still to play come first.
- fix: The Screener's every-instrument list opens at once from the last copy, with the time it was built, instead of being rebuilt while you wait.
- fix: The Kalshi and Polymarket boards take less work to build, with the same prices and the same read times.
