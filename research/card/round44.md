# card44, with card37 to card41: find an old card, and how the made-up $100 is doing

1 January 2027. Migration 0423 (additive, one new table `card_kept`). No register entry. No new request to anyone. Two switches, both off. Nobody read how a bet ended, a later price, or any sum of real cards. Every sum below is from made-up cards.

## 1. The map: what was kept of a card, and what was lost

| Shown to a visitor | Kept before this round | Lost | Now |
|---|---|---|---|
| State, note, the four lines | `bet_shown`, first showing. Hockey rows are dropped 90 days after their judge's day | The hockey rows, from the end of September 2027 | Copied once into `card_kept`, never dropped |
| Chance and its range, price, limit, fee, practice amount, times, score, facts | `bet_shown`, first showing | Nothing of the first showing | Price, limit, shares, cost and gain copied as well |
| Everything behind "Show me more" | Nowhere | All of it. It is drawn anew, in today's words | Kept once as text, from the next half hour on |
| Price or limit that moved while the card was open | Overwritten each half hour | All but the last | Each change, with its time |
| Why and when a card was taken back | The page's picture, about a day after the end | After that, all | Each time, with our reason |
| That it was over | The same picture | After that, all | Time of the first look after it |
| A chance that moved on a live card | Overwritten | Yes | Still lost: the first chance stays, later ones are not put down |
| A "taken back" a visitor saw between two half-hourly steps | Worked out while the page is drawn | Yes | Still lost, unless it still held at the next step |
| The little picture of a losing run | Nowhere | Yes | Its caption is kept, the picture is not |
| Which other cards stood beside it; the sentences above the list; the mark that a board also says BUY | Nowhere | Yes | Still lost |
| The amount from a visitor's own budget | On that visitor's device only, on purpose | Yes | Unchanged |

Cards of before the switch can only be given back their four lines and figures. They say: "We did not keep this part for this card." If the rest is put down at a later look than the first, the card says so.

`bet_shown` is the record the judges read. It is read here and never changed.

**Storage.** About 1 MB a month at 5 to 8 cards a day and some 4 KB each: an estimate, not a measurement. At every ceiling at once about 30 MB a month. `bytes` in `?mode=card-find` gives the true size.

## 2. "Find an old card"

A closed fold under the cards. Newest first, by kind and by New York day, ten at a time. Each card opens with "As shown on January 10, 2027, 6:20 PM (New York)", its state, note, four lines and the rest as first shown. "What changed later" stands below. Cards taken back stay, and so do cards nobody could have filled: we place no orders, so a card has no fill to lose it. A call-off is not told: the stored ending is not read, and the card points to the exchange in words. An old card says "Do not use it now."

"Did it win?" has no answer there, before or after the day. The same bets are held by other tests, some longer than the card's own. Cards after the last day of their test say that no test counts them.

## 3. "How is the made-up $100 doing?" (card37 to card41)

**Until a kind's day:** the number of its cards, the day, and why we wait. Hockey 1 July 2027; Bitcoin and Ether and weather 8 January 2028; NBA 1 July 2028; bookmakers' odds 8 July 2028. The code does not even ask for a judge's answer before that day.

**From that day:** what the kind's own judge wrote when it read the results once. What is left of the $100 with its line, the deepest fall, the day it was used up, the same cards with $1 on each, how many came true beside how many had to, and passed, not passed or too few for each bet type. If one part is missing, the whole kind waits. Nothing is worked out a second time, so there is no second reading and no entry was needed.

**Near misses (card41)** are proven on made-up cards and used by no page. No stored row says how close a bet was. Real ones need final scores, so a new entry. They would be told only with close wins beside them.

What card33 decided about showing both possible sums on a card is unchanged.

## 4. Proofs on made-up cards

Two programs: `src/lib/card44/record.ts`, and `research/card44/second.py` in whole cents and exact fractions. They agree on all 13 cases to four decimals. Where every card was filled whole, the judge's own curve agrees too.

| Case | Counted | Left out | $100 ends at | Used up |
|---|---|---|---|---|
| No cards | 0 | 0 | no sum | - |
| Only a tie, a call-off, no answer | 0 | 3 | no sum | - |
| A win, a tie, a loss | 2 | 1 | $99.68 | - |
| Half filled, and none bought | 3 | 1 | $98.28 | - |
| Ten losses, then a win | 11 | 0 | $62.24 | - |
| 26 losses, then a big win | 27 | 0 | $23.44 | on the 25th card |
| A long year, a little good | 353 | 47 | $199.46 | - |
| A long year, a little bad | 367 | 33 | $0.90 | in month four |
| A long year, very bad | 276 | 24 | -$575.57 | in week three |

Two rules to know. The count goes on below zero, as the judge's does. The sums name the first card the money could not pay for; the page on the day can only name the first day that ENDED at zero or below, since the judge keeps day ends.

In the test of the database, every stored ending was turned round before the day: not a letter of the list, record or counts changed. On the made-up judge's day the record equals the judge's answer.

## 5. How big luck is

Only weather long shots have past money numbers in the register: 337 picks, 53 came true, 11 cents a share with the fee. If new ones are as good, equal money on 20 cards is behind in 37 of 100, and on 100 cards in 7 of 100. Both programs agree. The page says "about 4 times in 10" and "about 7 times in 100". This takes the past rate as the true one, which is itself not proven, and bets that do not move together. For the other kinds the page says we have no such numbers.

## 6. Reading test

Ten questions and the key were committed before anyone read. Two fresh model readers, page text alone: 10 of 10 and 10 of 10. They still named unclear words, so "Time is up", "came too late" and four others were made plainer, and two new readers read the final words: 10 of 10 and 10 of 10. The builder marked the answers. Model readers, not people.

## 7. The browser, static made-up pages, no network

At 320, 390 and 1280 px, and 390 px with type at 200%, nothing is cut. Everything to press is 44 px high. Filters, older cards, an empty day and a failed read work. **One miss:** at 320 px with type at 200% the "PRACTICE ONLY" badge of an opened old card still runs a little over its line.

## 8. Steps for the integrator

1. Merge; let migration 0423 run.
2. In the database window, `/api/jobs?mode=card-keep-on`. This only keeps and shows nothing. Sooner is better: what is not kept is lost.
3. After two half-hourly steps, `/api/jobs?mode=card-find`: `kept` should equal `cards_shown` (300 are copied a run), and `with_more` should be above 0 if a card stood on the page. `bet-cards-make` also answers with `kept`.
4. `/api/jobs?mode=card-find-on` shows both folds. `card-find-off` hides them and goes on keeping; `card-keep-off` stops keeping.
5. Before 1 July 2027: have the keeping on, so hockey cards are copied before their rows are dropped.

## 9. Not verified

Nothing ran against the live database, and no live route was called. The real size a month, the time the step takes, and how many old rows wait to be copied are unknown. The page was not opened with a real screen reader. Nobody saw a real judge's answer in the record, as none exists.

Left out on purpose, as worth little: the picture of a losing run, every half-hourly chance of a live card, a search by team name, a link to an old card.

## 10. Only the owner can decide

- Whether to show the two folds.
- Whether, after a kind's day, single old cards should say right or wrong, and near misses be told. Both need a new entry, and some bets are held by other tests longer.

## Changelog lines

- feature: You can look up old bet cards, by kind and by day. Each opens as it was first shown, and later changes stand below it.
- feature: A new part says how the made-up $100 is doing. Until the day we check a kind of card, it says only how many cards there are, when we look and why we wait.
- data: We now keep the whole text of each bet card, each change of its price, and why it was taken back.
