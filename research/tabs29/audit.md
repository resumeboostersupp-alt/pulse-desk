# tabs29 audit, 2026-12-21

Before figures: the live check after tabs27 (tabs27-after) and page timings read at 14:00 UTC on 12-21, both before
tabs28 went live. No live check of tabs28 existed when this was written, so "slow run or slow page" is still open.

## Speed

| Read | Before | Cause | Change |
|---|---|---|---|
| Today, "What changed since your last look" | every exchange-price and pick row ever written, grouped by day, for each new visitor time. The estimates table holds 76,723 rows in all; the timing read now counts these two lists | the look's snapshot was found by listing every snapshot | two index steps a list, two rows back at most, however long the lists grow. Bench, 61,800 made-up rows: 22 ms to 1 ms, the same two days named at eight different looks |
| Today, "What changed" since the last session | the same two lists, whole | same | same |
| Politicians' trades, the tab and Today's card | 1.6 to 3.4 s on a cold server | the 2022-2026 record was put together for each cold server | the four unfiltered first answers are kept and refreshed every 30 minutes by the collector; a copy over three hours old is not shown. Any filter reads as before. Prices are laid over live |
| Stocks, 5- and 20-day columns | up to 8 s of dashes in every row (25% of cells empty in the last check) | stored figures waited for the rows only Yahoo has | stored figures show first; the rest say "reading…" |
| Live, Now | ended when the last of 999 stocks had a price | outside read, left alone | the lead counts what has arrived and says how many have no price yet |

Timings to read after this ships: `/api/jobs?timing=today` (since a look a day ago, a week ago, since the session, and
the rows in each growing list) and `/api/jobs?timing=congress` (the kept answers, then the same ones built).

Read at 14:00 UTC, before tabs28: Kalshi questions 1,132 ms, record 924, picks 2,062, board 1,115. Nothing was changed
there: tabs28 rewrote the question query that the first and third wait on. Opportunities and picks are already kept
answers, so the next step depends on that timing after tabs28.

## The question each tab is opened with, and whether its first screen answers it in a sentence

| Tab | Question | Before | Now |
|---|---|---|---|
| Today | What are the markets doing? | a sentence about the page's own order | SPY and Bitcoin against their 50-day averages, and the biggest stock and coin moves |
| Explosive | What could move big? | yes: the list's intro and ten rows | no change |
| Undervalued | What is cheapest and is it a buy? | how the list works | first on the list, its score, and how many read as leaning up |
| Deals | Which small companies just signed something? | yes (the newest deals lead) | no change |
| Buy | What reads BUY? | yes | no change |
| Under $10 | Which cheap stocks stand out? | ten rows under a description | no change: the rows are the answer and carry their risks |
| Screener | What passes today? | yes | no change |
| Stocks | What moved? | yes | blanks above; the source line names the newest price |
| Live | Is the market up, and what is moving? | how many stocks were priced | stocks up and down, the biggest move, and how many have no price yet |
| Kalshi, Polymarket, Bets | Is there value now? | a description | whether anything locks in money, the widest gap between the exchanges, the biggest move of the hour |
| Macro | Where does the economy stand, what is next? | yes | no change |
| Politics | Where do the exchanges disagree? | under the method | the widest gap leads |
| Politicians' trades | What are they buying and selling? | that copying them has not worked | the stock most leaned to and the one most leaned away from, with counts, under that verdict |
| Crypto, Currencies, Futures | What moved? | yes | the source line names the newest price |
| Commodities | What moved? | yes | says which day's closes |
| Weather | Which range is likely? | yes | no change |
| NFL | Who is likely to win next? | a rule about the cards | the next game with a price and the clearest favourite still to play |
| Other sports | same | under the method | the clearest NHL favourite leads |
| Dividends | Where is a good yield? | tiles | the highest yield with no flag, how many flagged ones sit above it, the middle payer |
| Options | Where is the unusual money? | a count of prints | calls against puts and the largest sum in one stock |
| Swing | What ranks first, can I trust it? | the method | the first stock, out of how many, and that the ranking did not pass its test |
| Models, Record | What works? | yes | Record says when it was counted |
| News | What is everyone talking about? | a list of chips | the three most named, with counts |

Each sentence uses figures the page already loads (`src/lib/tab-leads.ts`), describes and never recommends, and is left
out when there is no figure. Where one could land late its place is held.

## Staleness a visitor can see

- **Swing.** The chip's rhythm, "each close", could not be read by the clock behind it, so it never turned amber. The
  list now carries its session, which turns amber when a newer close is due.
- **Today.** SPY's and Bitcoin's tiles showed the 50-day state in place of the price's age; they show both. "What holds
  up" says when its records were read.
- **Record.** The headline counts say when they were counted.
- **Stocks, Crypto, Currencies, Futures.** The lead's "as of" was the page's own read time; it now names the newest price.
- **Commodities.** The lead's "as of" was the read time; it names the closes' day too.
- **Undervalued.** "Signal reading not stored for this session" now names the newest session that is stored.
- **Macro, checked.** The code that adds FRED's later claims weeks and TreasuryDirect's sales is in place. At 14:00 UTC
  the kept claims were read 12-20 23:05 (promised every 3 hours) and the auctions 102 minutes before (every 2 hours).
  The claims card says so ("The source did not answer this time; showing the figures read..."). The newest week and sale
  kept cannot be read from here, so `/api/jobs?timing=calendar` now says them.
- **Macro, two others that do say why:** EIA's stocks of crude were last read 12-18 14:31, and the pump-price section has
  never been read. EIA's own spot prices (12-18) are replaced by FRED's copy.
- **Currencies, checked.** Japan and New Zealand come from the BIS table the collector keeps (code and tabs27's test).
  `timing=calendar` now says the two stored rates and their dates.

## Pages that move while loading

- **strategic/companies, 0.096.** The late thing was columns, not a row: Price, Day, Market value and Money ÷ value were
  left out while no row had a figure, then pushed in at about 1.1 s. They keep their place and say "reading…", or "not
  read" when the read failed.
- **swing/all and swing/ranking, 0.091.** Two notes landed above the filters with the list. They now sit under the
  filters, where the loading rows were.
- Left: strategic/all 0.082, portfolio on a phone 0.079, crypto/prices 0.075. Under the 0.1 line.

## Phone length

The only page over 18,000 px was a stock's page (19,940), shortened in tabs28 and not measured since. The next longest:
record/all 17,878. No change.

## Left, and why

- Kalshi Opportunities and picks: wait for `timing=kalshi` with tabs28 live.
- Claims when the Labor Department does not answer at all: FRED's later week is not used then, because no answer cannot
  be told from a refusal, and refusals are not worked around.
- A pick or price row written later for an older day would be taken as that look's snapshot. The collector writes days in
  order; a backfill would have to keep that.

## Changelog lines (for the integrator)

- feature: Today opens with what the markets are doing: the S&P 500 fund and Bitcoin against their 50-day averages, and the biggest stock and coin moves.
- feature: Undervalued, Dividends, Options, News, Live, Swing, NFL, Politics, Politicians' trades and the bets boards each open with one sentence that answers the tab's question, from the figures on the page.
- fix: Politicians' trades opens from a kept answer, at most three hours old, so a visit no longer waits while the whole record since 2022 is put together.
- fix: Stocks shows the stored 5- and 20-day changes at once and says "reading…" on the rows still being read; every row was blank for up to eight seconds.
- fix: Today's "What changed since your last look" finds the two days it compares without reading every price ever written down, so it stays quick as the record grows.
- fix: Swing says which close its list is from and turns amber when a newer one is due; it could not before.
- fix: Prices, records and closes say when they are from on Today, Stocks, Crypto, Currencies, Futures, Commodities and Record, not when the page was read.
- fix: The government-backed companies and Swing pages no longer jump as their figures arrive.
