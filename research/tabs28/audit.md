# tabs28 audit, 2026-12-21

Before figures: live check of tabs26 (tabs26-after) and its page timing at 10:03 UTC (tabs26-timing).

## The check after tabs27 (tabs27-after, 522 loads)

- Pages that move more than 0.1 while loading: 0 (9 before). Dividends, Everything, wide: 0.118 to 0.034 in that run,
  without this round's fix, so the cause below was still there and its size varies by load.
- Phone pages over 18,000 px: one, a stock's page (19,940). Polymarket questions 21,643 to 15,756, Under $10 price 20,546 to 14,647.
- Closest to the line, for the next round: strategic/companies wide 0.096, swing/all and swing/ranking wide 0.091.
- Slowest: an index's and a fund's page on a phone (6.8 s), Kalshi questions wide (6.5 s, before this round's query change).

## Speed: what was measured first

| Read | Before | Cause | Change |
|---|---|---|---|
| Kalshi, All questions | 1,069 ms, 1,051 of it one query (Polymarket's same query: 53 ms) | the day in each ticker was worked out by a pattern run about 20 times a row | read once a row |
| Kalshi picks board (build) | 1,274 ms, 1,108 of it the same query | same | same |
| A stock page | 79 requests on a phone | four pairs of cards asked for the same thing twice | asked once each: about 4 fewer |

Bench on 20,000 made-up tickers in PGlite: the old test took 229 to 242 ms, the new one 57 to 59 ms, with the same answer
on every row (1,810 played). Production's gain is expected, not measured.

## Load time: what the slow pages wait on (tabs27-after against tabs26-after)

Loads over 3.5 s: 67 of 522, was 41. Two different things are in that rise.

- **The whole run was slower.** The median request took 129 ms against 52, and the first content came 1.35 to 1.39 times
  later on the same page. That is every page, cheap reads included, so it is the check's machine, the network or the
  server's own load, not one page. One run each; the report cannot say which of the three. Today's board on a phone
  (2.4 to 6.0 s) is this: its first content came at 4.5 s against 0.8 and nothing of its own got longer by that much.
- **Our own server time**, where a server instance does not already hold the data:

| Pages | Waited on | Cause | Change |
|---|---|---|---|
| kalshi/markets, kalshi/opportunities, questions (4.4 to 6.5 s) | the question list: 3.0 to 4.6 s cold, 0.1 to 0.2 s warm; its own query is 1.1 s | the list waited for every row's verdict, which needs the whole 20,000-bet board and 70,000 record rows | the list answers without them; the page asks for them next and says "Reading the verdict..." |
| markets:index, fund, stock, coin; congress | politicians' reads: activity 2.5 s at the median (0.9 before), trades 1.8, chart marks 2.1 | each read put together all 22,000 disclosures to answer for one stock | a stock's page reads that stock's rows. Bench: 185 to 201 ms to 9 to 12 ms, same answer |
| markets:index (6.8 s) | everything after 4.2 s | the address says "equity" and the site files an index with futures: the page opened twice and asked for some 60 company reads | an index opens once, as an index, whatever its address says |

- **Outside reads**, not changed: live/now (5.5 to 5.9 s) ends when the last of 999 monitored stocks gets a pre-market
  price from the exchange stream and /api/quotes; daily charts (loadSeries, up to 2.1 s) are Yahoo's; Kalshi's live prices
  are laid over the list after it shows.
- **Next round, first item:** read the same pages again with this shipped, twice, to tell the run from the site. Then the
  politicians tab itself (it still builds the whole record: 1.8 s cold) and Kalshi's Opportunities board
  (loadValueBoard 2.2 s) and picks (4.8 s on the page, 1.3 s alone: it shares a server with the other board reads).

## By tab

- **Today.** "What changed" compares with your last look at the page: starred markets, price flags, pick lists, evidence
  families, tests, bet prices, House filings, commodity supply levels. Each list compares the stored snapshot written by
  the time of that look with the newest one; a list with no snapshot from before the look is left out. The look's time is
  kept in this browser only (a reload within an hour is the same look). A first visit says so and shows the last session's
  changes, as before. One button swaps between the two. Bet price changes are counted in full; the count stopped at 200.
  Next: the same comparison for the holdings a reader has entered.
- **Bets (Kalshi, All questions).** The query above. Next: the next live check's timing decides whether more is needed.
- **Stocks (a stock's page).** Company figures, stock facts, the options card and the macro readings are each asked once
  for the two cards that show them. P/E, price to sales and price to book are worked out from the price on screen, so
  they no longer stay blank when the figures arrive before the price. On a phone (19,876 px before) the readings and
  stories under "What people are saying", the evidence families (those showing something first), the identified
  catalysts and the market state's explanation start short, each with a count or a name and one tap to open.
  Next: read the height again; the Signals part's remaining length is many short cards.
- **Dividends.** The 24 px move (0.115 of 0.118 on a computer): the "On this page" row arrived at 1.5 s, and its negative
  top margin passes through the page's box and lifts the whole page. Its place is now held from the first paint, as on
  nine other pages. A stock's drawer says whether its regular yield is high or low against its own last five
  year-ends, from the payments and December closes the drawer already had.
- **Futures, Commodities.** Not built: days to roll and last trading day. A search confirmed the exchange's own rule for
  Brent (with a February exception) and cocoa only; the rest would have been from memory, and a wrong date is worse than
  none. Next: each contract's rule read from the exchange's rule book and kept with its link.

## Left out, and why

- The live check's index address (scripts/smoke-lib.mjs says k=equity): cicd2 holds scripts/. It now opens the index page either way.
- One batched request for a stock page's small calls: one slow part would hold the rest, for calls that already run side by side.
- Holding back other tabs' feeds on a stock page: they start after the page is done (about 2.8 s).
- The politicians table's build: 107 to 145 ms for 22,337 rows, 7 to 8 ms after that.
- Keeping the Kalshi question page in the store: the query is fixed instead.
- Breakout growth cells after an evening's passes: needs a check of tonight's stored rows.
- AAA gas prices: refused, dropped for good.

## Not verified

- Neither new query has run on the production database: the Kalshi question list's gain is from a bench, and the
  since-your-last-look reads from tests on PGlite. The next page timing run shows the first.
- The since-your-last-look view on the live site: the live check always arrives as a first-time visitor, so it can only
  show the first-visit line. The view is covered by tests on a database with made-up rows.

## Changelog lines (for the integrator)

- feature: Today: "What changed" now compares with your last look at the page: your starred markets first, then price flags, pick lists, evidence, tests, bet prices and House filings, each from the site's stored rows. The time of your last look is kept in your browser only.
- fix: Kalshi, All questions: the list no longer works out each question's day about twenty times over, the cause of its one-second read.
- fix: A stock's page asks once for figures two of its cards share, and P/E, price to sales and price to book fill in even when the company's figures arrive before the price.
- feature: Dividends: open a stock to see whether its yield is high or low against its own last five year-ends.
- fix: Dividends, Everything: the page no longer jumps up as its row of sections arrives.
- fix: Kalshi and Bets questions show as soon as the list is read; each question's verdict follows a moment later, and the row says it is being read.
- fix: Stock, fund and index pages no longer put together every politician's trades to show one stock's, which was among the longest waits on those pages.
- fix: An index's page opens once, as an index, even from a link that calls it a stock.
- fix: On a phone, a stock's page starts its long lists with their first rows and a button that says how many there are.
