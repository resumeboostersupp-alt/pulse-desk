# kpm round 188: fresh prices where a bet card can come from, with the requests we already send (1 January 2027, UTC)

No migration. Two new switches, both OFF. **Requests to Kalshi and Polymarket: not one more.** No BUY, bar, date, verdict or rule for a card changes. All cards are PRACTICE ONLY, real money $0. Nothing here has run live.

## 1. Result

- **The best free places are in our grading job.** Two to three minutes before the cards are made, it asks Kalshi how closed bets ended. Its last request in each call has empty places. In 60 half hours, 52 had at least 20 empty places; the middle one had 80. We need about 20.
- **Built (A):** those places ask for the price of bets on coming hockey games (and basketball games, once those cards are on). The price is then 2 to 3 minutes old when the cards are made, not 27 (with kpm186's places) or about 77 (without).
- **Built (B):** most "old prices" of coin bets are not old. We asked a minute before, and nobody was offering both sides. They are now counted as that. This makes no card and loses none.
- **More cards: 0 to 1 a week from this round.** The age of the price is not what stops a card: of 26 hockey looks before a start on 31 December, **none** was cheap enough, whatever the age of its price.

Register: `2027-01-01-kpm188-grading-places`, entered alone, before the code.

## 2. Every Kalshi request in a half hour

Counted on the last full day before 05:30 UTC, 1 January: 6,587 requests, about 137 a half hour. The seven days before ran from 6,435 to 8,135.

| Minute | Job | Requests to Kalshi a day | Names or pages in one | Places left empty | Prices not used |
|---|---|---|---|---|---|
| :02 | The most traded bets | 98 (2 a half hour) | 200 names in 2 | none | none |
| :02 | Pairs on both exchanges | 81 (2, at most 100 a day) | 200 names in 2 | none | none |
| :03 | The Kalshi order test (maker) | 90 | one market each | cannot carry names | none |
| :03 | **Grading, up to 3 calls** | 399 | up to 100 names | **0 to 40 a call, middle 80 a half hour** | the second look at stored results (not ours to read) |
| :05 | Cards and verdicts | 0 | - | - | - |
| :07 | Weather, props, politics and other readers | most of 4,760 for the whole lane | by event or series | cannot carry names | not for our kinds |
| :07 | The lists, in turns | 566 | 200 events a page, 10 to 20 pages a run | cannot carry names | none, all stored |
| :08 | Gap check, 3 lists by name | within the lane | up to 100 names | the coin names (119) and the Best bets names (18) fill most; about 60 stay | **one-sided answers for coins were dropped without a word: now counted (B)** |
| any | Visitors' pages and small jobs | about 1,000 | by event or name | asked by a click, so left alone | none |

The figures come from the site's own count of its requests. The grading places are worked out from the public logs of 60 runs: the log gives both exchanges together, so this assumes Polymarket's share of the queue was full and the second look at stored results took its full 60. The new status route shows the true number.

**Before and after: 137 a half hour and 137 a half hour.** A test sends one grading call and one gap check with the switch off and on and finds the same requests in the same order.

## 3. How old the price is when the cards are made

| Kind | Now | (a) kpm186's places on | (b) grading's places too (**built**) | (c) cards right after the lists | (d) these pages first |
|---|---|---|---|---|---|
| Hockey, before the start | 77 min on average; 8 of 18 fresh enough at 05:06, 0 of 18 at 05:36 | 27 min, nearly all fresh enough (limit 45) | **2 to 3 min in about 52 of 60 half hours**, else as (a) | 15 to 20 in 100 fresh | nearly all, but see below |
| Hockey, during the game | 104 min; limit 20 | 27 min: still too old | left out on purpose, see below | 15 to 20 in 100 | as (a) |
| Basketball, before | no card step yet (switch off) | 27 min | 2 to 3 min | as hockey | as hockey |
| Coins | 1 min where both sides have a price: 63 of 158 asked (35 on Kalshi, 28 on Polymarket) | no change | no change | no change, they are already made right after | no change |
| Football | 217 min (one game) | no kind may have a card | same | same | same |

- **(c) is weak**: a run reads 10 to 20 of 75 to 105 pages. One lap takes 80 to 140 minutes.
- **(d) was not built**: it would change the order in which the lists are read, and running records read those lists.
- **Hockey during a game is left out on purpose.** The price would be read at :03 and the score at :05. After a goal in between, an old price looks like a good bet. Such cards would not be real. The stored looks of 31 December on Kalshi show how strong this is:

| During the game, Kalshi | Looks with a price | Cheap enough at any age | Price fresh (20 min) | Of those, cheap enough |
|---|---|---|---|---|
| Who wins | 70 | 35 (50%) | 23 | 2 (9%) |
| Goals in all | 174 | 123 (71%) | 7 | 1 (14%) |

- These are worked out from averages, run times and two looks at 05:06 and 05:36, not replayed bet by bet: the site keeps no history of the age of each price. The new count keeps one from now on.

## 4. What was built

- **(A) `grading-places`**, switch off. Names: the ones kpm186's card steps already keep, Kalshi only, 30 minutes to 24 hours before the start. They stand behind the bets to be graded and behind the second looks, never over 100 in a request. No such request, or a refusal: nothing is asked. A bet that is no longer trading is passed over; how it ended is not read or kept. **It works only while kpm186's `game-places` is on too.**
- The later of the two answers counts, with its own time. No old price ever gets a new time. If nobody sells or buys any more, there is no card, so a fresh price can also take a card away.
- **(B) `coin-reason`**, switch off. Changes one word in the count: "nobody is offering a price on both sides" and not "too old". At 05:10 UTC 132 of 211 were "too old"; about two in three should move.
- **A count of price ages** by kind, exchange and day, kept eight days, with the switches on or off. It is the before and after.
- Storage: three small stored values, under 60 kB in all. 0 MB a month.

## 5. Which records see another price

| Record | What it reads | Touched? |
|---|---|---|
| Practice cards on hockey (`2026-12-31-kpm159-practice-cards-forward`) | newest price, with the answers on games | Yes, a younger price, same rule. Registered first. It held no hockey card. |
| Practice cards on basketball (`2026-12-31-card7-nba-cards-forward`) | the same | Yes, once its switch is on. Registered first. |
| Cards by bookmakers' odds (`2026-12-31-card2-line-cards-forward`) | the same | Only if it looks at the same bet as the two above. |
| Hockey and football tests (algo29) | the stored boards | No |
| Coin cards | newest price and card3's own | No price changes; only the reason in (B) |
| Best bets list (kpm173), weather, props, Bitcoin | their own reads | No |
| Grading and its second look at stored results | its own names | No: same names, same places, same tables in the test |

## 6. Cards a week

- **Before:** one card in the 23.5 hours to 03:02 UTC, a coin bet. Hockey cards: none so far (its chance has only been shown since last evening).
- **After this round: 0 to 1 more a week**, most weeks 0. With kpm186's places as well: 0 to 3 hockey cards a week, and 0 is the most likely.
- **Why so few:** hockey before the start: 0 of 26 looks were cheap enough at any age of the price, and all 8 with a fresh price were too dear. Coins: 43 of 211 too dear, most others without two prices. The market's price is mostly about right. More cards would need a better chance of ours, not a newer price.

**The next step if prices are fresh and there is still no card.** First, prices during a game with the score read before and after (see section 9). Then count how much room is missing for the bets that are too dear, by kind. If the middle bet lacks several cents, only a better forecast helps (who is in goal for hockey, who plays for basketball). If many lack a cent or less, a test of a waiting order at our own limit is worth a register entry. The rule for a card should not be loosened.

## 7. Steps for the integrator (minutes 0 to 9 or 30 to 39)

1. Deploy. `/api/jobs?mode=grading-places`: `on: false`, and after one card step `priceAge` has rows ending in `|off`. Leave it off for a day: that is the "before".
2. kpm186's `game-places-on` comes first if it is not on yet.
3. `mode=grading-places-on`. After the next half hour at about :06: `lastRequest` with `emptyPlaces` (the true number), `asked` up to about 20 on hockey days, `answeredAndOpen` close to it. 0 asked is right when no hockey game starts within 24 hours.
4. `priceAge` then gets rows `nhl-spread-before|kalshi|on`, mostly in the first group (up to 5 minutes).
5. `mode=coin-reason-on`, then look at `bet-cards` after :10: fewer "too old", more "nobody is offering", the same number of cards.
6. `mode=own-checks`: requests to Kalshi a day must not rise.
7. To undo: `grading-places-off`, `coin-reason-off`. The stored prices are deleted.

## 8. Not verified

- Nothing of this round ran live. kpm186's `game-places` was live but off at 06:00 UTC, so its own places have no count yet.
- All hockey figures come from one day.
- The number of empty grading places is worked out, not read.
- That Kalshi answers a longer list of names in the grading request as it does in the gap check's: the same address and the same 100 names at most, but not tried.
- The type check here covered the changed files alone. The full one is GitHub's.

## 9. For the owner to decide

- Turn on both switches? No cost and no extra request. Our advice: yes, after one day of counting.
- Hockey during a game is the only place where a fresh price was cheap enough at all (3 of 30 looks). A card there would need the score read before **and** after the price, with no change in between. That is a new entry, and maybe more requests to the league, none to the exchanges. Shall we work it out?

**For the owner, in plain words:** We found free room in a request we already send, just before the bet cards are made. We can use it to get hockey prices that are two to three minutes old instead of half an hour or more. It costs nothing extra. It will probably not bring many more cards: when our prices were fresh, the bets still cost more than we think they are worth. That is the real reason you see so few cards. We also found that most coin bets we called "old price" simply had nobody offering on both sides, and we will now say so.

## Changelog lines

- feature: Before we make hockey bet cards, we can now look up prices that are only a few minutes old. Cards stay practice only, and real money stays at $0. (Only once the switch is on.)
- fix: When nobody offers a price on both sides of a Bitcoin or Ether bet, we now say that. Before, we said our price was too old. (Only once the switch is on.)
- data: We now count how old our prices are each time we make bet cards.
