# tabs23 audit

Every tab, next round (owner: "Let's continue upgrading every tab"). Base: refs/remotes/origin/main 3f7b18d7 (tabs22
merged). The live check after tabs22 (research-lc/tabs22-after) did not exist while this round ran, so the baseline is the
newest live check on main: run 50717983861 on 5181bd77 (after tabs21). Data was read only from that run's stored
artifacts and the repository; nothing was asked of any outside host from this Mac and the site was not opened in a
browser. bets10's and audit1's files were not edited (`git diff --name-only` against both before each commit): that
puts desk.tsx, package.json, rating-report-card.tsx, bet-board.tsx and the NFL pages out of reach this round.

## Value ranking (done in this order)

1. The fund page's slow range read (every fund, coin and currency page waits on it; 7.2-8.0 s settle).
2. Bets, Kalshi and Polymarket questions on a phone: a layout bug made each question one word a line.
3. Undervalued: when each company next reports (changes a buy decision: gap risk before a report).
4. Dividends: the last session to buy and still be paid the next dividend (changes when to act).
5. Empty cells given their reason (trust in a blank).
6. Layout shift tabs22 named (three of four fixed).
7. Long phone pages folded the way the other long tabs are.

## 1. What tabs22 left

| Item | Before (run 50717983861) | Cause | This round |
|---|---|---|---|
| fund pages 7.2 s wide / 8.0 s phone | last read loadConformalAssets, 3.5-7.4 s | the server read fourteen Yahoo daily charts one after another to draw one market's line | fixed: the page asks for its own market only (`loadConformalAssetFor`, one chart, cached an hour, served from the whole set when that is cached); the whole set (range record) reads three charts at a time (`inBatches`, same host, same client, same requests) and two callers share one build |
| equity/directory wide 0.52 | 0.36 of it: "dy 174 under the likely-laggard card" at 1.19 s | LaggardList's one loading line became ~180 px of symbols above the directory | fixed: the loading line holds 11.5rem. The rest (0.07 x 5 on the directory card itself at the same moment) is the same push |
| portfolio/all wide 0.40 | holdings section 244 -> 1,996 px at 1.06 s | "Loading…" became the holdings table | fixed: the loading line holds a screen |
| futures/context wide 0.39 | "Sessions, curves and positioning" pushed off the screen at 1.89 s | Futures in context's loading line became a 60-row table above it | fixed: both of its loading lines hold a screen |
| sources/research wide 0.46 | Learn5 findings pushed off the screen at 1.10 s | the Report card above it grew 3,034 -> 4,884 px from "Reading the report card…" | not fixed: the card is rating-report-card.tsx, which bets10 edits this round. The laggard hold above fixes its own 137 px of the growth. Next round: the report card's loading line holds a screen |
| site-map.ts | generated | no desk wording changed this round (desk.tsx untouched) | not regenerated |

Expected after the merge (not measured: builder branches are not deployed): fund, coin and currency pages settle when
their own reads land (about 3-4 s in the baseline's timings); the three layout shifts above fall under 0.1. The proof is
the live check dispatched at the end of this round.

## 2. Tab by tab (baseline row, main figure, three most useful next things, the one built)

| Tab | Main view | Empty | Phone px | Words (wide) | Settle wide / phone |
|---|---|---|---|---|---|
| Today | today/now | 0.0% | 11,322 | 3,218 | 2.0 / 2.2 s |
| Screener | screener/opportunities | – | 30,848 | 4,622 | 2.0 / 2.0 s |
| Undervalued | undervalued | 6.6% | 7,396 | 3,556 | 2.0 / 2.2 s |
| Under $10 | cheap/today | 0.0% | 5,696 | 1,767 | 2.9 / 2.0 s |
| Deals | deals/strategic | – | 18,070 | 3,148 | 3.7 / 3.0 s |
| Dividends | dividends/yield | 4.6% | 2,833 | 782 | 3.1 / 4.1 s |
| Crypto | crypto/prices | 0.0% | 3,696 | 10,704 | 2.1 / 2.6 s |
| Commodities | commodities/overview | 3.3% | 5,383 | 981 | 2.7 / 2.6 s |
| Futures | futures/prices | 4.8% | 9,873 | 2,563 | 2.8 / 2.9 s |
| Bets | bets/opportunities | 0.0% | 5,169 | 1,350 | 2.5 / 2.6 s |
| Kalshi | kalshi/opportunities | 0.0% | 4,939 | 1,325 | 4.5 / 2.8 s |
| Polymarket | polymarket/opportunities | – | 4,300 | 1,074 | 2.0 / 2.0 s |
| NFL | nfl/week | – | 2,347 | 600 | 2.8 / 2.7 s |
| Politics | politics/same | 0.0% | 4,974 | 799 | 2.9 / 2.3 s |
| Macro | macro/now | – | 2,351 | 356 | 2.0 / 2.1 s |
| Sources | sources/watch | 0.0% | 3,122 | 1,997 | 2.0 / 1.5 s |

("–" empty: the check found no table cells on that view.)

- **Today** (desk.tsx `Today`: the board, signals and next games). Next: (1) each board row's next report date, like
  Best buys; (2) "what changed since you last looked" on the board; (3) the session's biggest gap risk (reports and
  ex-days today and tomorrow among starred names). Not built: Today is drawn in desk.tsx, which bets10 edits.
- **Screener** (screener-best.tsx, Best buys). Next: (1) on a phone, reach the top of the list sooner (built: the first
  25 BUYs, the recorded top 10 among them, then "Show all"; 30,848 px on a phone before); (2) how many sessions each BUY
  has been on the list (needs the day records read back); (3) the Breakout watchlist's blanks given their reason (built,
  item 3).
- **Undervalued** (undervalued-tab.tsx, the value list). Next: (1) when each company next reports (built: a "Next
  report" column after Price, "Jan 29 · 39d", bold inside a week, amber when the stored date is older than 3 days; one
  read of up to 140 symbols for the page's rows, `loadNextEarnings`); (2) where the price sits in its 52-week range;
  (3) the rank's change since the last session.
- **Under $10** (cheap-stocks.tsx, the flag lists). Next: (1) the next catalyst and an earnings-window chip (already on
  every row); (2) the Prices view on a phone (38,853 px: the flag cards already fold to 25; the rest is the arm blocks,
  the breakout checklist and the sources, and needs a per-section height trace before folding); (3) the flag's run so
  far on the list rows (already in "Flags still running"). Nothing built: the top item already exists.
- **Deals** (small-deals.tsx). Next: (1) reach the deals sooner (built: the "From the news, awaiting the filing"
  headlines above every sub-tab, about 13,000 px on a phone, show 10 then "Show all"; Everything folds the other
  sub-tabs); (2) the price move since each filing on the row; (3) the partner's size beside its name.
- **Dividends** (dividends-tab.tsx, the yield table). Next: (1) the last session to buy and still be paid the next
  dividend (built: under the estimated ex-day, "~buy by Jan 13"; an estimate, like the ex-day; nothing when the payment
  is overdue); (2) the yield against the payer's own 5-year range (high because cheap, or because in trouble); (3) the
  next report date in the row's drawer (dividend decisions come with results).
- **Crypto** (desk.tsx price list). Next: (1) each coin's 5- and 20-day range on the list, now cheap with one chart per
  market; (2) the funding rate beside the price; (3) the distance from the 30-day high. Not built (desk.tsx). The coin
  pages gain the faster range read (item 1).
- **Commodities** (commodities-*.tsx). Next: (1) days to the front contract's last trading day; (2) the curve's shape
  (contango/backwardation) on the overview row; (3) the week's inventory report time. Not built: time.
- **Futures** (desk.tsx price list; futures-extra.tsx context). Next: (1) days to roll on each row; (2) positioning's
  place in its 3-year range on the price list; (3) the session's open/shut state on the price list. Built: Futures in
  context holds its place while loading; Everything folds the other sub-tabs.
- **Bets, Kalshi, Polymarket** (bets.tsx). Next: (1) a readable question on a phone (built: the badge, chance and arrow
  sat beside the question and left it about 80 px, one word a line, about 1,300 px a question; bets/questions 38,819 px
  on a phone against 4,239 wide; on a phone they now wrap under the question); (2) the fee-adjusted break-even beside
  each chance; (3) the time left before the question closes, coloured inside a day.
- **NFL**. Next: (1) the injury report's time on each game; (2) the line's move since open; (3) nfl/players' phone
  height (31,611 px). Not built: bets10 edits the NFL pages this round.
- **Politics** (desk.tsx PoliticsPage). Next: (1) reach the paired questions sooner (built: Everything folds the other
  sub-tabs; 38,273 px on a phone); (2) the gap between the two exchanges after fees on each pair; (3) the days to each
  race's resolution.
- **Macro** (macro-markets.tsx). Next: (1) the next release time beside each indicator; (2) the surprise of the last
  release against the crowd; (3) the curve's month-on-month change. Not built: time.
- **Sources** (data status). Next: (1) the research card's layout shift (sources/research 0.46: bets10's file);
  (2) each source's next read time; (3) a red source's last good read. Not built: time.
- **Economy** (not in the list, folded with the others): Everything now folds the other sub-tabs (40,521 px on a phone).

## 3. Empty cells (tabs over 8% in the baseline)

| Page | Empty | Column: cause | This round |
|---|---|---|---|
| screener/breakout | 27.1% | EPS on a year ago 23/30, Sales 21/30, Growth leg 21/30: no growth stored for the stock (the SEC quarters not read yet, or read with none usable), or the quarter a year back missing or not positive | reason words: "not read yet", "none filed", "no year-ago" (`growthWhy`), the full reason on hover. Filling them needs the growth store refreshed from the kept SEC copies for the 23; tabs19 added that path and the cells are still empty, so the next round should read the store's entries for PANW, CRWD and FTNT through the cron endpoint and see which branch they take |
| undervalued | 6.6% (10.1% before tabs21) | Signal 44/100: no Signal card reading for the stock this session; News mood 81/100: no media record; EV/EBIT 14, FCF yield 10, Altman Z 8, 3-yr dilution 6: score.ts's own reasons ("not used for banks and insurers", "no cash figure filed", "no operating income filed", …) without a short form | reason words: "not scored", "no news", and short forms for every score.ts reason ("n/a: finance", "no cash filed", "EV ≤ 0", "not filed", "< 3 years", "parts missing", "not read yet") |
| crypto/sentiment | 19.7% | no table cell is empty; the empty share is slots outside tables | not changed: needs the check's slot list read per slot |
| fx/context | 15.6% | 1 week, 1 month, 1 year, place in 52 weeks 25/59: "daily history jumps" (the row's own note says so); policy rates "not read" for all nine banks | not in this round's tab list (Currencies); the policy-rate read failing for all nine is worth a data round |
| board/scoreboard, report/scoreboard, board/all | 13.4-13.8% | Graded and Status 123/153: picks not graded yet (by design until their horizon passes) | not changed: an ungraded pick is not a missing figure; a reason word there would add 246 words to say "not yet" |
| events/all, exploder/research, strategic/companies | 8.3-9.1% | events: headline cells with no column text (layout cells); exploder/research: the study's prose tables | not in this round's tab list |

## 4. Phone pages over 30,000 px

| Page | Phone px | This round |
|---|---|---|
| setups/all | 44,043 | Everything folds the other sub-tabs (status drawn: 3,240 px) |
| econ/all | 40,521 | Everything folds (next drawn: 3,076 px) |
| bets/questions, kalshi/questions, polymarket/questions | 38,819, 32,560, 29,606 (4,239, 4,145, 4,227 wide) | the question row's layout bug fixed (above) |
| cheap/price | 38,853 | not changed: its flag cards already fold to 25; the remaining height needs a per-section trace |
| politics/all | 38,273 | Everything folds (same drawn: 4,974 px) |
| deals/all | 37,591 | Everything folds, and the waiting headlines above every sub-tab show 10 (each sub-tab was 14,000-18,000 px) |
| nfl/players | 31,611 | not edited (bets10) |
| screener/all, screener/opportunities | 31,714, 30,848 | Best buys shows its first 25 BUYs |
| futures/all | 30,711 | Everything folds (prices drawn: 9,873 px) |
| bets/markets | 30,609 | not changed (bet-board.tsx: bets10) |

Seen on the way: the Record views are 4.5-7× taller on a phone than wide (econ/record 13,607 vs 1,909, politics/record
13,790 vs 2,111), the same shape as the question rows. Next round: the same squeeze is likely there.

## Tests

src/lib/tabs23.test.ts (run from scripts/tabs23-suite.test.mjs): reads in batches (width and order); the per-market range
wiring; the three loading holds; growth reason words; Undervalued's short reasons and context words; Everything folds on
the five tabs; the question row's phone wrap; the headline and Best buys folds; the next-report cell words and its
wiring; the buy-by day across a weekend, a Saturday estimate, New Year's Day and an overdue payment. Every test that
greps a changed file ran normally and under scripts/clock-ahead.mjs (exit 0 both).

## Skipped as low value

- A reason word on ungraded scoreboard picks: "not yet" on 123 rows says nothing a reader does not know.
- Next report on Under $10 rows: each row already carries the next catalyst and an earnings-window chip.
- Next report on every Dividends row: the table runs to thousands of rows; the buy-by day carries the decision there.
- Folding cheap/price further without a per-section trace: folding the wrong part would hide what the page is for.

## Changelog lines (src/lib/changelog.ts, 2026-12-21)

- feature: Undervalued: each row says when the company next reports ("Jan 29 · 39d", bold inside a week), from the earnings dates the site already stores, so you can see a cheap stock that sits just before its results.
- feature: Dividends: under the estimated next ex-day, the last session to buy and still be paid it ("buy by Jan 13"), so you know how long you have; both are estimates, never an announced date.
- fix: Fund, coin and currency pages read only their own market's 5- and 20-day range, instead of waiting for all fourteen markets' charts read one after another, so the page finishes loading seconds sooner.
- fix: On a phone, every open question on Bets, Kalshi and Polymarket keeps the screen's width: the badge and chance sat beside it and squeezed it to one word a line, about 1,300 px a question.
- fix: Empty cells say why: the Breakout watchlist's growth columns ("not read yet", "none filed", "no year-ago") and Undervalued's figures, Signal ("not scored") and News mood ("no news"), so a blank no longer looks like a zero or a fault.
- fix: Everything on Economy, Politics, Setups, Deals and Futures shows the main part and folds the rest, like the other long tabs; Deals' waiting headlines and Best buys show their first rows with the rest one tap away, so a phone reaches the figures sooner.
- fix: The likely-laggard list, the model portfolio and Futures in context hold their place while they load, so what sits under them no longer jumps.
