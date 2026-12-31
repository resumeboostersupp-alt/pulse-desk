# card2: bookmakers' lines read on time, and practice cards from them (31 December 2026)

Register: `2026-12-31-card2-lines-on-time-rule`, `2026-12-31-card2-names-matched`, `2026-12-31-card2-line-cards-forward`. Entered alone, before any code.
Everything is off until switched on. No result of any contract was read.

## 1. Why nothing of The Odds API was stored since 3 December

Told from the code and the stored listing; the site was not watched while it happened.

- The outside pass takes ten Kalshi questions a run: never read first, then the soonest to close.
- Kalshi closes the question of a game **48 hours after its start** (20 of 20 games that both exchanges list).
- So a game reaches the front of the queue when it is already over. The list is paid for, and the reader rightly refuses a game that has begun.
- Polymarket's titles name no league, so the older reader never looks for them.

**Not mended.** Another order would change which questions `2026-12-02-outside-forward` collects. So those requests go on being spent mostly for nothing; ending that needs a decision about the running record.

## 2. The reads

- **Cost:** one market (who wins) in one region is one credit. All the site's calls are of that kind; it made 279 in 30 days, about 9 a day.
- **Now:** at most three more on a New York day, so about 12. The provider's free 500 and the site's cap of 400 stand.
- **Which:** the three leagues with the most open bets on who wins a game that day. No game, no request.
- **When:** the group is the hour of starts with the most of those bets. It is read when its first game is 15 to 65 minutes away.
- **Where it runs:** `collect.yml`, right after the lanes that store the exchanges' prices, about minutes 10 and 40. For a start on the hour or half hour that is about 50 minutes before.
- **Kalshi's prices** can be hours old. One side of each game about to be read is added to the free places of the half-hourly re-read (minutes 2 to 6). No request is added to an exchange.
- **No fresh price, no request.** A line with nothing beside it is of no use here.
- **These reads stop first:** none when the month's count, plus 10 for each day still to come, is 390 or more; none when the day's count is 12 or more. In a full month, or when card7's 32 credits come on top, the last days of a month may go without.
- **A refusal** (401, 403, 429) stops them for a day.
- **Only `game_lines` gets the answers,** in rows whose id begins with `card2|`. A test proves that the older reader's kept lists stay empty and that kpm166's step matches and writes nothing from them.

## 3. Names

A fixed table: 365 schools, from bp15's list, the names of algo13 and algo25, the stored listing of 31 December, and common short forms from general knowledge. A name is looked up whole.

| | Pairs | Found | Wrong |
|---|---|---|---|
| Part used to build the table | 293 | 293 | 0 |
| Part kept aside, read once | 43 | 43 | 0 |

- The bar (no wrong pair, 80 in 100 found, 300 pairs in all) is **passed**.
- 684 near misses stood on the lists of the second reading: another day, a swapped team, the women's game. None was taken.
- **Men's college basketball, by game:** the older reader found 18 of the 68 listed games with a chance; the table finds 65. The other three have a school outside the first division (Concordia, Bowie State, Regent).
- **What this does not show:** the names are the exchanges' own or full names from fixed tables. How The Odds API spells them could not be read from here. The status route lists every name of a live list that the table does not know. **The first live college list is the real test.**
- The kept-aside part is small, 31 of its 43 pairs are college basketball, and only one is from Polymarket.
- A Polymarket title that names no league counts only where one league has both teams. Two schools count only where Kalshi lists that game the same day.

## 4. The cards

- **Chance:** the bookmakers' own. Margin out by plain scaling, plain average, at least three books seen in the last five minutes.
- **Range:** 8 points either way, or the lowest to the highest book. It comes from NFL seasons; for the other sports it is borrowed.
- **Ages:** line and price at most 15 minutes old and 10 minutes apart. The card ends 40 minutes after its line or 10 minutes before the start.
- **A bet with any BUY on the boards gets no card.** If the BUYs cannot be read, no card is made.
- **A game with several kinds:** hockey cards of kpm159, then card7's NBA cards, then these. One card a game.
- **Judged once,** on 8 July 2028. 100 games will most likely not come together.

## 5. How many gaps are only old prices

**Not known yet.** No line had ever been stored within 15 minutes of a price, so there is nothing to count, and none is claimed. Every run now counts, at 3, 5 and 8 points either way, the bets with 2 cents or more left after the fee: once for prices under 15 minutes, once at any age. `line-cards` shows the sums.

**Expected, not measured:** nearly none at 8 points, and fewer than one card a week. On most days the page will show none of these.

## 6. The reading test

Ten new made-up cards (eight open, one PASS, one DONE), two fresh AI readers, not people. Four questions: what to pick, how much, the most to pay, what can be lost. **Both right on all ten.** Both also said the chance is the bookmakers'.

Behind the closed card every practice card now says what "not proven yet" means; the readers did not see that line. Still unclear to them: what Kalshi, Polymarket and bookmakers are; who counts as a top player and where to look; that NO means the first team does not win; whether "at this price" is the price when we looked.

## 7. Left out as of low value

Soccer (three outcomes and a draw), baseball and women's basketball (out of season), point spreads and totals (two more credits a list), a second read a day for one league.

## 8. Routes

- `/api/jobs?mode=line-read&dry=1` and `line-cards-make&dry=1`: count only, ask nobody, work while off.
- `/api/jobs?mode=line-read-on` and `-off`: the reads. `/api/jobs?mode=line-cards-on` and `-off`: the cards. The cards also need `bet-cards-on`.
- `/api/jobs?mode=line-cards`: all counts. The same block stands in `bet-cards` under `lines`.
- All answer in the first 20 minutes of each half hour.

## Changelog lines

- feature: Practice cards from bookmakers' odds, for who wins NBA, NHL, NFL and men's college games. Each card says that the chance is the bookmakers' and not ours. Untested, so real money reads $0.
- data: Bookmakers' odds can now be read about an hour before the games with the most open bets, at most three times a day.
- fix: Men's college basketball teams are matched by a fixed list of 365 schools. On one stored listing 65 of 68 games were matched, against 18 before.
- fix: Every practice card now says what "not proven yet" means.
