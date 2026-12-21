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
- fix: On a phone, a stock's page starts its long lists with their first rows and a button that says how many there are.
