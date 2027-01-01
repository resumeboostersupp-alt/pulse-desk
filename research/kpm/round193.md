# Round kpm193: how much of our difference from the price is real

*1 January 2027. No ending of a bet that a running test holds was read. Nothing scored was scored again. Nobody was asked for anything new.*

**What the owner gains:** one figure for each chance of ours that says if it is worth more work, from every question we have a chance for and not only the few we would pick.

## 1. Result

- **Chance and price are already kept for every question, picked or not.** What was missing is a second price, taken *after* our chance. Without it the figure flatters us. The site already stores such prices, but drops them after 30 hours. From now on the first one is kept. No new request.
- **The figure is w.** What happens = the price + w x (our chance - the price). 1: we are right. 0: the price is right. 0.1: of 10 cents apart, about 1 is real.
- **No kind can be read sooner than its money test. This is the plain answer to the brief's main hope.** w needs far fewer days, but other running tests hold the same bets, and nobody may look before them. What we do get is a much surer answer on that day.
- **Only temperatures are likely to have an answer.** Coins, football players, hockey and basketball will most likely still be too few.

Register: `2027-01-01-kpm193-own-chance-share-real`, one entry with eight parts, committed alone and first.

## 2. What is kept, by record

| Chance | Every question, or only picks | Chance, price, time of price | What was missing |
|---|---|---|---|
| Temperatures, on the board | every one with a price at most 10 cents wide | all three | a price after our chance |
| Temperatures, morning | every one | all three | the same |
| Temperatures, evening (cards) | every range of seven cities | all three, but the price was **over 4 hours old** on average on 1 January | the same, and here it matters most |
| Bitcoin and Ether | every question, once, 12 to 15 hours before | all three | the same |
| Football players | one line a player and figure, the one nearest to even | all three | the same |
| Hockey before the start | every open bet | all three; Kalshi's prices were about 2 hours old on average | the same; **and its rows are deleted about 30 June 2027**, a year before they may be read |
| Basketball (NBA) | the winner and the three spreads and totals nearest to even, on each exchange | price missing for some | the same; **rows deleted about 29 September 2027**; no row before about 20 January |
| Bitcoin in 15 minutes | every window | all three | nothing; see part 5 |
| Hockey during the game | every open bet | all three, but the price is read **before** the score | cannot be answered: our chance knows goals the price does not. It needs a price read after the score (plan of kpm189, one more request to the league; an owner decision) |
| NFL, baseball | every bet they look at | all three, price missing for some | other tests hold them until 2031 and late 2028, so no entry now |

**Kept from now on** (migration 0422, table `share_rows`, off until switched on): one small row a question with the chance, the price beside it, the first price stored 1 to 360 minutes later, and for a game its final score. About 300 to 600 rows a day, **2 to 4 MB a month**, never more than 300,000 rows. Football players fill in only for the nearest line, as today.

How many questions get a later price is not known yet: the site stores prices for the most traded bets. The new page of counts says it, kind by kind.

## 3. Does the figure work? Made-up bets with a known w

`node research/kpm193/made-up.mjs proof 300`. All bets of a game hang on one draw.

| Made-up kind | True w | Found, on average | True w inside our range (should be 95 in 100) | Same, if each bet counted on its own |
|---|---|---|---|---|
| Hockey: 60 days, 6 games, 15 bets a game | 0 / 0.25 / 0.5 / 1 | -0.04 / 0.24 / 0.48 / 0.99 | 94 / 97 / 93 / 97 | 55 / 59 / 58 / 58 |
| Temperatures: 60 days, 30 questions, 6 ranges | the same | -0.01 / 0.25 / 0.50 / 1.00 | 95 / 96 / 92 / 96 | 75 / 78 / 73 / 79 |
| Coins: 90 days, 4 times a day, 15 bets, a day's luck half shared | the same | 0.04 / 0.25 / 0.50 / 1.01 | 97 / 94 / 93 / 94 | 59 / 54 / 57 / 60 |

**So yes: the error is right when many bets hang on one game,** if it is counted by game and day. Counted bet by bet it is far too sure.

**Why two prices.** A chance that knows nothing (true w 0) shows:

| | One price | Two prices |
|---|---|---|
| fresh price, 1 cent between bid and ask | 0.02 | 0.02 |
| 6 cents between bid and ask | 0.13 | 0.02 |
| 10 cents between bid and ask | 0.27 | 0.03 |
| price 5 cents behind news we already had | **0.50** | 0.01 |

With one price a worthless chance can look half right. What the price learns between the two readings counts for the price, so the figure leans against us, not for us.

Two programs written apart (`src/lib/kpm193/share.ts`, `share-b.ts`) agree to 14 decimals. The judge gives no answer if they ever differ.

## 4. How long it takes, beside today's money tests

`node research/kpm193/made-up.mjs plan 120`. Days until the answer is found 4 times in 5. The two figures are for "we and the price are far apart" and "close together". Days, units and distance are counts of 1 January where there were any, else guesses (`research/kpm193/kinds.json` says which).

| Chance | w 0.25 told from 0 | w 0.5 told from 0, or from 1 | Days it will have | Its money test, and what that can find | w may be read | Sooner? |
|---|---|---|---|---|---|---|
| Temperatures, board | **55 to 142** | **14 to 38** | about 330 | 31 March 2027 (about 4 cents), 30 June, 31 December | 10 January 2028 | no, but much surer |
| Temperatures, morning | 123 to 333 | 33 to 85 | about 330 | the same three days | 10 January 2028 | no, but surer |
| Temperatures, evening | 295 to 736 | 75 to 176 | about 330 | 8 January 2028 (4.6 cents, 59%) | 10 January 2028 | no; the same week |
| Coins | 1,900 to 4,000 | 450 to 1,080 | about 340 | 20 April, 20 July, 31 December 2027 (9 to 11 cents) | 10 January 2028 | no; most likely too few |
| Football players | 410 to 1,210 | 96 to 316 | about 75 game days | 17 February and 17 November 2027, 16 February 2028 | 18 February 2028, **or later**: an older test with no last day holds them too | no; most likely too few |
| Hockey before the start | 990 to 1,920 | 240 to 520 | about 95 | 1 May 2027 (9 cents) | 10 July 2028 | no; most likely too few |
| Basketball (NBA) | 580 to 1,720 | 140 to 435 | about 110 | 1 July 2028 | 10 July 2028 | no; most likely too few |

w 0.5 takes the same number of days to tell from 0 as from 1. For board temperatures even a w of 0.13 would be found 6 to 10 times in 10 by the day.

**What each answer leads to,** in the register before any row: *part is real* (2.5 errors above 0, and above 0 in both halves): a later version may be moved toward the price by this w, as a new entry with new rows. *Nothing we can use* (surely under 0.25): no more building time. *Not clear* or *too few*: nothing changes. No BUY, card or running test changes in any case.

## 5. What is known already (quoted, not scored again)

| Chance | What was found before | What it says about w |
|---|---|---|
| Temperatures, new chance, January to March 2025 (kpm190) | on the cheap sides w 0.13 (error 0.07; 1,321 bets, 90 nights). On **every** price 0.40 (error 0.06; 4,930 bets) | days the chance was made from, and one price only, so both lean our way |
| Temperatures, older chance (bp13) | the price was closer: 0.0997 to our 0.1229 (1,051 rows, 27 days) | under one half |
| Football players | the price was closer: 0.2089 to our 0.2173 (3,596 rows). The mix tested in the props gate gives our side a weight of 0.07 | under one half, and near 0 |
| NFL winners | lost to the price on 2,219 games | under one half |

Why "under one half": w = half of (1 + (the price's miss - our miss) / the average squared distance between us). If the price is closer, w is below one half. That is arithmetic.

**Two places where a first hint comes sooner, with no new test:**

- **Bitcoin in 15 minutes,** about 6 January 2027. A running test (`2026-12-13-m5-btc15-vs-exchange-forward` and its quote test) then prints our miss and the exchange's.
- **Temperatures,** 31 March 2027. Running tests print both misses that day.

With the distance from the new page of counts (`square_apart`, no ending in it) the line above turns each into a w. It is a one-price w, so it flatters us: a low one is telling, a high one is not. It decides nothing. This round did not do it.

## 6. A sentence for "Show me more" (a draft, not built)

> We pick the bets where our number is furthest from the price, and those are also the bets where our number is most often wrong. So the real gain is usually smaller than the one shown here.

## 7. For the integrator

1. Merge, run migration **0422** (one new table, nothing else touched), deploy.
2. In the database window: `/api/jobs?mode=share-real-on`. Each half hour without it loses later prices for good.
3. About two hours later: `/api/jobs?mode=share-real`. `lastDay` says for each kind how many chances got a later price. Under half for a kind: its days in part 4 grow in step.
4. Run `scripts/sig21-map.mjs` with the release, as usual. The entry has its own place on the map.
5. After two weeks put the real counts and distances into `kinds.json` and run the plan again. The entry does not change.

## 8. Not verified

- How many questions get a second price. The part "evening temperatures, National Weather Service" had no row at all on 1 January; all seven cities named The Weather Company.
- How far we are from the price for football players, basketball and the morning chance: guesses.
- That a day's temperatures share as little luck as assumed (0.05). If they share more, more days are needed. The error itself stays right, since it is counted by day.
- Nothing was run on the live site but counts-only pages.

## 9. Owner decisions

1. **Hockey during the game:** one more request to the league each half hour while games are on would make that chance answerable. Recommended: not yet; first read the count named in kpm189.
2. **Nothing else.** The switch is the integrator's step and changes nothing a visitor sees.

**For the owner, in one paragraph.** When our number differs from the market's, how much of that is real knowledge? So far we only asked this about the few bets we picked, and that takes years. Now every question counts. The site keeps one more stored price for each, at no cost, and a check on invented bets shows the method finds the right answer. It will not come sooner, because older tests must finish on the same bets first, so the first answers are due in January 2028. For temperatures we then expect a clear yes or no. For coins and games there will probably still be too few. If the answer is no, we stop spending time on that number.

## Changelog lines

- data: For every question where we have our own chance, the site can now also keep the next stored price, not only for the bets it would pick. No new requests are made.
- model: A new test will say how much of the difference between our chance and the market's price is real. It is read once for each kind, from January 2028, because older tests must finish first.
