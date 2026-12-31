# algo34: do prices move toward our BUYs after we show them? First: can we tell?

31 December 2026. Register: 2026-12-31-algo34-price-after-buy-counts, entered alone, before any code. It is a count and a rule, not a test.
No later price of a BUY of ours was read, no result of any bet, and no exchange or page of the site was asked.

## 1. The answer so far

**Not by early February.** algo30 guessed that. With 1 to 3 new questions a day, the leans of Best bets need 3 to 14 months to show a move of 2 cents. Every other kind has fewer cases and needs longer.
So no record was built. What was built is a count that reads only, and a rule, fixed now, that says when a test may be built.

## 2. What the stored counts say

| What we show | How many | Can the question be asked? |
|---|---|---|
| BUYs on the two boards | 0 on 30 December at 22:00 UTC; 4 in the dry run of 31 December at 02:30 UTC | All 4 were pairs across the exchanges. A pair pays by its gap; neither price needs to move. Not asked |
| Leans of Best bets | about 40 on the list; the 20 below the first 20 were 13 questions | Yes, but the list repeats itself. Best bets wrote 171 bets in 17 days, pairs among them. New questions: 1 to 3 a day is our guess |
| Bitcoin and Ether cards | 0 in two dry runs | One hour later only: they end within 24 hours. Both coins move together |
| Hockey, NBA, bookmakers' odds cards | 0 so far | One hour later only, and only before the start |

## 3. How many days it takes

A sum, not a measurement. It uses the bar that the register's correction asks today (2.9) and an 80 in 100 chance to see a true move.
A fifth of the spread is taken as shared by all cases of one day. Five bets to compare with stand beside each case.

| New questions a day | Looking for 2 cents, prices move 7 a day | ... 10 a day | Looking for 1 cent, 7 a day | ... 10 a day |
|---|---|---|---|---|
| 1 | 206 days | 420 | 822 | 1,679 |
| 3 | 96 | 196 | 384 | 783 |
| 5 | 74 | 151 | 296 | 604 |
| 20 | 49 | 101 | 197 | 403 |

- **Why 2 cents.** A board BUY claims at least 2 cents after the fee, which is about 4 cents between our chance and the middle price. If others came half way to us, the price would move 2.
  Getting in and out costs 2 to 5 cents, so a smaller move could not pay anyone.
- **Why 7 and 10.** On two stored lists of 14 December (2,697 bets, 722 questions, none picked by us) one-day moves were 7.1 cents at prices of 20 to 80 cents with over 90 days left,
  and 10 to 11 with 1 to 90 days left. Those lists favour busy questions, so quiet ones move less.
- For one hour nothing was measured. The count will.
- With the BUYs we have, 1 cent is out of reach for years.

## 4. The rule for building a test

Read by kind, once it has 14 days of rows, from 14 January 2027 and by 28 February at the latest:

| Decision | When |
|---|---|
| A TEST MAY BE BUILT | A move of 2 cents can be seen within 183 days |
| NOT JUDGEABLE | It takes longer, or a week brought no new question. The question is closed for that kind |
| KEEP THE PRICES FIRST | Under 70 in 100 cases have a stored later price, or two bets to compare with |
| TOO EARLY | Too few rows or too few measured groups by the last date. No test then either |

Expected, written before the code: no kind can be judged 80%, leans can 20%, any other kind under 5%.

## 5. How an ending is kept out

- For our own BUYs the count reads when a price was stored, never the price. A test changes our later price and checks that the answer stays the same.
- A later price counts only if it was read before the bet can have been decided. The cut goes by time, not by the price.
  Games: strictly before the start; if only the day is known, before that day begins; start not known: left out. Weather: 30 hours before the close. The rest: an hour before the close.
- Tests: a price one minute before the start counts, one at the start does not. Three faults put into the cut on purpose each made the tests fail.
- Bets to compare with: if a price goes under 3 or over 97 cents, the bet may have been decided early. It is left out and counted, so the measured size is a little too small.
- Everything left out is counted by reason.

**What is still weak.** A question such as "before 2028" can be decided on any day. Time alone cannot show that. For our own BUYs it does no harm here, because no price is read.
A later test would need a rule for it, and must not simply drop such rows: that would be choosing by the outcome.

## 6. Found on the way

- `bet_shown` cannot answer the question by itself. It keeps the price to buy at, not the middle, and its one later price is also a price to buy at, up to an hour on.
- The stored price path (`bet_snaps`) is kept 30 hours and covers the most traded bets only. A test needs its own row: the middle price at the showing, one hour and one day later, and the bets compared with, picked at that moment. No request would be added.
- Best bets' first 20 stand in another record, written once a day at about 14:00 UTC. The count takes them in, so their first showing can be up to a day late.
- A new kind of card that the entry does not name (football, for one) is counted apart under `notNamed` and gets no decision.

Settled in the code where the entry left it open, before any count was seen: at most one compared bet a question; a case is all rows of a question shown within half an hour of its first; a compared bet must still be listed,
and those that are gone are counted.

## 7. Routes, in order, after the release

1. `/api/jobs?mode=price-after-buy-counts` in the first ten minutes of a half hour. Reads only, no switch. `notAsked` should name pairs; most kinds should have 0 cases.
2. The same call every three hours or so on some days, saved each time: one call sees one-day moves only for showings of 26 to 29 hours ago.
   30 measured groups are needed. Good times are about 17:03 and 18:33 UTC, since the first 20 are written at about 14:00.
3. From 14 January: `node --experimental-strip-types research/algo34/pool.ts <saved answers>` prints the decision by kind.

Expected counts, written before the code:

| Count | Expected |
|---|---|
| Leans, new questions a day | 5 to 10 at first, then 1 to 3 |
| Outside-chance BUYs on the boards | 0 to 1 a day |
| BUYs from our own chance | 0 before 17 February |
| Hockey, coin, NBA, bookmakers' cards | 0 to 3, 0 to 2, 0 until about 21 January, 0 to 1 a day |
| A stored price near one day later | 50 to 80 in 100 leans |
| Near one hour later | 60 to 90 in 100 on Polymarket, 30 to 60 on Kalshi |
| At least two bets to compare with | 70 to 95 in 100 |

## 8. Not built, and why

No table (0407 is not used), judge, switch, health row or calendar line: there is no record for them to serve, and a day on the calendar would be a promise we cannot keep.
Nothing changes for a visitor. No BUY is touched. Real money stays at $0.

## 9. Not verified

- Nothing ran on the live site. On a made-up store of 200,000 prices the count took under a second; the real one is larger in other tables.
- The share of 0.2 within a day is assumed. If the cases of a day move more alike, more days are needed.
- New questions a day after the first week, which decides the matter, is a guess until the count runs.

## Changelog lines

- data: We checked whether we can soon tell if prices move toward our BUYs after we show them. Not soon: with so few new BUYs a day it takes from 3 months to over a year. We now count them by kind, and build the test only where an answer is in reach.
