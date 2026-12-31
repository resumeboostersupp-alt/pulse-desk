# kpm164 (with 165 and 218): Best bets with one row a bet, the cheaper exchange, the newest price and the most to pay

Register: 2026-12-31-kpm164-one-row-best-price (a rule, no pass or fail), entered alone and before the code. Everything is behind one
switch, off. No request to an exchange is added, no result of a bet was read, and no running record reads anything new.

## Before, counted from stored answers

The list of version 2 made at 05:33 UTC on 31 December 2026, as the site had answered it:

| | Count |
|---|---|
| Rows | 40: 27 lock-ins, 12 by the outside view (7 with no fresh chance), 1 model flag |
| Names that stand there twice | 6, each once as a kept pair and once as a live pair of the two exchanges |
| Listings joined in one row because of one outside figure | 0 |
| Rows that say the most to pay | 0 |
| Age of each price | not in that answer |

Round 151 counted 14 of 15 Kalshi rows over 45 minutes old at 21:39 UTC on 30 December. That was version 1. Version 2, shown since,
already reads the newest price when it is made, so the figure today is not known. `/api/jobs?mode=best-one` counts it.

**After: not counted.** It needs the live site: the route gives before and after side by side, with the switch off or on, from the
first half-hourly run after the deploy.

## Which record reads which list

| Record | What it reads | After this round |
|---|---|---|
| 2026-12-12-bestbets-* (five) | version 1's list, top 20, once a day | the same |
| 2026-12-30-kpm156-outside-view-v2-forward | each outcome while version 2 is worked out, not its rows | the same |
| 2026-12-31-kpm157-shown-buys-forward, its leans | places 21 on of the stored list of the version in use | the same, but no longer what a visitor sees |

The third one parts from the page, so that is what the entry registers. The page says that the daily list can differ. A test runs the
whole chain twice on made-up data, switch off and switch on: the two stored lists and the rows of all three records are equal to the
letter, while the page's list differs.

## What it does

1. **One row.** Two rows are joined only across the exchanges, on the same side, and only where the page's rule check calls the two one
   bet. A kept pair and a live pair are joined when they buy the same two listings the same way round. Version 2 also put two listings
   in one row because they rest on one outside figure, without asking the rule check; on the page such a listing now has its own row.
2. **The cheaper exchange**, after its own fee, for the same number of shares. A price over 45 minutes old never beats a newer one. The
   other price stays beside it. An exchange that stopped trading the bet is left out.
3. **The newest price held** by any reader the boards use, looked up when the page is read, at most once a minute, and never waited for
   longer than half a second. The prices kept for coin cards are not used: their entry says that only those cards read them.
4. **The most to pay.** From the near end of the range, by the cards' own rule. An outside figure has no range of its own, so our doubt is
   set at 5 points or more either way, the smallest range on the cards. When the limit is below today's price the row says so and stays.
5. **Easy words.** The bet, where, pay at most, why, how sure. The older text is in the detailed reading and behind the row's link.

No limit is given where the only outside figure is over an hour older than the price (7 of the 12 outside rows above), and for news
and price apart. A limit from an old figure would look surer than it is.

## Three fresh readers

Ten made-up rows, no code, no key. On which exchange, how much at most and how old the price is, two readers were right on every row. On
which side, both were right on nine and could not tell on one, a set of four bets. Both stumbled on "doubt" and "gap", on "we give no
limit", and on "What to pick" above a bet the row then calls too dear. After the words were changed a third reader was right on all ten rows. That reader
named more sentences that could mislead; six were changed after that, and nobody new has read those six.

## Left as it is

- Which stored rule makes a listing "the same bet" is unchanged, and so is the order. The place of a row does not follow the newer price.
- The three rows on the Today card show the cheaper exchange but not the most to pay.
- The rows do not say how two rules differ in easy words, only that they do; the full sentence is in the detailed reading.

## Changelog lines

- feature: Each row of Best bets can now say, in plain words, what the bet is, where to look, the most to pay for a share, why it is there and how sure we are. Where our doubt is bigger than the gap at today's price, the row says so and keeps its place.
- fix: The same bet no longer takes two rows. When both exchanges have it under the same rules, you see the one that costs less after its fee, with the other price beside it. Bets that only look the same keep a row each and say why.
- data: Rows can use the newest price we already hold for a bet, and say how old it is. No exchange is asked more often for this.
- data: The lists we write down each day and check later stay exactly as they were. The page now says that they can differ from the rows you see. All of this is off until we switch it on.
