# tabs26 audit (2026-12-21)

Every tab, next round. Base 18eed258 (tabs25 plus this round's timing read). Evidence: the live checks after tabs23 and
tabs24 (request waterfalls with each server call named), and one timing read of the live site at 10:03:12 to
10:03:27 UTC, just after 18eed258 went live. It overlapped the live check's warm-up step (10:03:04 to 10:03:44), not its page
loads, so a figure here can be high: SPY's evidence read has every query in one group ending 1.6 s later, which is a wait,
not a slow query. Each stage was read once. Page results below are predictions until the next live check.

## 1. What the timing read found (one loader at a time, one server, no outside request allowed)

| Page part | Time | Of it, database | What it reads |
|---|---|---|---|
| Stock: evidence, AAPL / SPY | 0.41 s / 1.74 s | 0.39 / 1.70 s | 27 small reads; 0.03 to 0.06 s the second time |
| Stock: growth card | 0.02 s | 0.02 s | |
| Stock: politicians' trades | 1.30 s / 1.20 s | 0.39 / 0.28 s | the whole congress record, built again for one stock |
| Stock: chart events | 0.15 s / 0.36 s | 0.15 / 0.33 s | asked after the record was built; it needs the same build |
| Economy calendar: kept sections | 0.01 s | 0.01 s | 14 sections; 5 past their refresh time (claims 11 h, EIA prices 64 h, EIA stocks 68 h, auctions 2 h, gas never kept) |
| Kalshi: questions | 1.07 s | 1.06 s | one pass over the open bets |
| Kalshi: this site's record | 1.20 s | 1.01 s | 69,636 + 67,577 rows, 9.1 MB |
| Kalshi: picks | 1.27 s | 1.22 s | 900 questions |
| Kalshi: prices checked against each other | 0.40 s | 0.38 s | 15,661 rows, 2.5 MB, of settled bets |
| Kalshi: market board | 1.97 s | 0.44 s | 20,000 rows, 13.3 MB; 1.5 s is work on the server |

The five Kalshi parts take about 6 s one after another. A page asks for them together, on one server, so each waits on
the others: that is the 2 to 6 s the live check sees for each.

The tabs25 audit named the evidence read (2.4 to 2.8 s) as the stock pages' long call. The named waterfalls show other
calls at that length: politicians' trades and activity, chart events, the ranges, Marketstack's live read.

## 2. Speed changes

- **Stock pages.** Politicians' trades, the activity chip and the chart events each built the whole congress record on a
  cold server; they now share one build, and its reads go out together. The chart's BUY history replays three times
  faster (272-334 ms to 89-95 ms for 1,260 days on this Mac), is not started again when a live price redraws the chart
  with the same finished days, and drops queued jobs the page no longer wants.
- **Funds and currencies.** The ranges were read from Yahoo, one full history after another, on each cold server. The
  answer is now kept for every server for an hour (never served past six) and warmed by the collector.
- **Economy calendar, Macro.** The page waited for late outside sources although kept copies were there. It now gets the
  kept copy at once, marked "Kept figures, read <time>. The source is being asked again now."; the late sources are asked
  once behind the answer, and the page asks again after 15 s, twice at most. A kept copy is never called fresh.
- **Kalshi, Polymarket, Both.** The record is kept for half an hour, warmed by the collector, and shows when it was
  counted; one of its heavy reads is gone (the same rows were read twice). The settled-bets count is kept the same way,
  with its time. The picks board carries exchange quotes, so it is still never served past ten minutes; from five
  minutes on it is rebuilt behind the answer.

## 3. Phones: tall pages

`max-sm:hidden` on a table row did nothing inside a WideTable: the phone card rule in styles.css is outside every layer and
wins. So tabs24's "first 12 markets" on the Record views still drew all 60 (11,272 to 12,112 px each). A class of the
stylesheet's own (`phone-cut`) hides them now, and `usePhoneRows` / `PhoneFold` use it.

| Page | Before (after-tabs24 check) | Now a phone starts with |
|---|---|---|
| record/* (all sub-tabs) | 24,000 to 27,000 px | the sub-tab chosen: the scorecard and the best-buys record moved into Calls graded; lists start with 1 to 5 rows |
| works/all, Proof | 16,621 px | 5 passed tests, 2 readings a group |
| Record views of Kalshi, Polymarket, Bets, Weather, Politics, Economy | one table of 11,272 to 12,112 px | 12 markets |
| futures/context, fx/context | tables of 9,055, 5,125 and 5,424 px | 10 markets; a search shows every match |
| picks/all | two lists of about 8,000 px | 8 names a list |
| politics/busiest | 15,482 px | 4 questions an exchange |
| report/edge | table of 11,573 px | 10 tests |

Every cut has a button saying how many rows there are; one tap opens it. Computers are unchanged. The live check's "tallest"
list no longer counts what a closed fold hides (it traced the Record views to two tables no reader saw).

## 3b. Layout that moves while loading (live check 50776002164, of 18eed258)

Loads over 0.1 fell from 69 (after tabs24) to 16. Fourteen of the 16 are changed here; each part now holds its place, by the
cause the check's trace names. Two are left (markets, markets:fund on a phone).

| Page | Shift, before | Cause, and the change |
|---|---|---|
| dividends/method phone / wide | 0.484 (was 0.100) / 0.108 | the list filters landed above the method text; not drawn on that view, where there is no list |
| screener/all, screener/opportunities wide | 0.310 (was 0.162), 0.299 (was 0.066) | Best buys grew from one line; holds a screen |
| screener/unusual wide | 0.160 (was 0.073) | Scans today landed above the flag tables; holds a screen |
| model/scorecard phone | 0.283 | the register's lead landed above the scorecard; its place is held |
| cheap/squeeze wide / phone, exploder/squeeze wide | 0.273 / 0.157, 0.256 | the watch grew from one line above seven folds; holds a screen |
| bets/events wide | 0.217 (was 0.048) | the event cards had no loading state; they hold a screen |
| macro/money wide | 0.202 (was 0.005) | two cards grew from one line; each holds a screen |
| options/chains phone | 0.167 (was 0.042) | the explorer's code arrived above the chain; its place holds a screen |
| fx/context wide | 0.146 (was 0.325) | the table waited for the price list with no height; holds a screen |
| exploder/board wide | 0.142 | the week's cards landed above two folds; hold a screen |

## 4. Tab by tab: built, and next

- **Bets, Kalshi, Polymarket.** Built: each market line says where a side breaks even after the taker fee ("breaks even:
  Yes above 45.3%, No below 39.1%"). Next: the market board's 1.5 s of server work on 20,000 rows; the questions pass.
- **Currencies.** Built: each policy-rate card names the bank's next decision day, from the dates copied off its own
  calendar (a dash with the reason where none was read). Next: yen and NZ dollar rates.
- **Undervalued.** Built: a filter by 52-week place (near its low, between, near its high). Next: the rank's change since
  the last session.
- **Track record, Proof.** Folds above. Next: one line per passed test above its table.
- **Economy, Macro.** Speed above. Next: AAA gas prices have never been kept; find out whether the source answers.
- **Stocks, funds, indexes.** Speed above. Next: about 70 server calls a page; join the small ones.
- **Futures.** Folds above. Next: days to roll. Needs each exchange's expiry rule; only gold's and silver's is in the code.
- **Politics, Model picks.** Folds above; Congress trades by stock starts a phone with 10 of its rows. Next: windows/all on a phone.
- **Commodities.** Next: the front contract's last trading day (the same expiry rules as Futures).
- **Dividends.** Next: the yield against the payer's own five years (no such history is stored yet).
- **Breakout.** Next: check the growth cells after an evening's passes.
- **Today, Crypto, Options, News, Weather, NFL, Props, Swing, Sources, Under $10.** No feature this round.

## Skipped as low value

- Coins' 5 and 20-day range: the change columns already say it.
- Days on the list for swing candidates; the digest's date; a source's next read time: no decision turns on them.
- Folding the coin and currency price lists: the list is the page.

## Left, and why

- **markets and markets:fund on a phone** (0.161 and 0.137): the verdict chip under the name draws and the Signal card moves
  26 px. Its line already has a fixed height, so the cause is not found; not changed.
- **Congress members and late-filers tables** on a phone: not folded (sub-tabs). The By-stock table is.
- **Kalshi market board.** Measured at 1.97 s, not changed: its quotes may not be kept longer than now, so it needs less
  work per visit, not a kept copy.
- **stock pages' Marketstack live read** (1.6 to 2.9 s): an outside request for a live price; not slowed by the site.
- model/tests on a phone: its list of tests (10,989 px) is not folded.

## Tests

src/lib/tabs26.test.ts (run by scripts/tabs26-suite.test.mjs), two tests in macro-extra.test.ts. Updated because the text they
pin moved, each checking the same thing: tabs24 (the 12-market cut), tabs16 (the band worker's answer), tabs21 (the Dividends hold).

## Changelog lines (for the integrator)

- feature: Every line on the Kalshi and Polymarket boards says the chance at which Yes or No breaks even after fees, so you can see at a glance how far from the price you would have to be right.
- feature: Currencies shows each central bank's next decision day beside its rate, so you know how long the rate gap you are reading is likely to stand.
- fix: Economy's calendar and Macro's published figures show at once from the last read, with the time of that read, while late sources are asked again, so you no longer wait on a slow agency site.
- fix: Stock, fund and index pages do less repeated work: politicians' trades, chart events and the chart's BUY history arrive sooner.
- fix: The Kalshi and Polymarket records load from one kept count that says when it was made, instead of counting every settled bet on each visit.
- fix: On a phone, Track record opens on the part you chose, and long tables there and on Proof, Futures, Currencies, Politics and Model picks start with their first rows and a button that says how many there are.
- feature: Undervalued can be filtered to stocks near their 52-week low or high, so you can tell cheap and still falling from cheap and recovering.
- fix: The Screener's Best buys and Scans, Dividends' method, the squeeze watch, Bets' event cards, Money markets, the option chain and Currencies in context hold their place while they load, so what you are reading is not pushed away.
