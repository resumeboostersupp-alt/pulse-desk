# card3: fresh prices for coin bets, an empty day in plain words, long waits last

31 December 2026. Register: `2026-12-31-card3-coin-bet-places`, `2026-12-31-card3-long-waits-last`. No outcome was read. The
place for coin prices has its own switch and is off.

## 1. A place for coin bets, with no added request

The collector's gap check (about minute 9 of the half hour, one or two minutes before the coin price is stored) asks for the
two exchanges' prices by name: up to 100 names a request, of which it uses about 60. **The coin bets take only the empty
places. Nobody loses one.** The most undecided bets by our own chance go first.

- Kalshi: prices and sizes come back in the same two requests.
- Polymarket: the coin names also join the check's one order-book request, which brings sizes. The stored list has no size, and
  the card's rule refuses a bet whose size is not known. So no Polymarket coin bet could have had a card before.
- The answers are kept in a value of their own. Only the coin cards read it. No board, no history of prices and no record does.

The test runs the check twice on the same made-up markets, off and on: the same requests in the same order, every table and every
stored value equal but the two new ones, and the same names in what the records and the boards read.

**Limits.** If the check sends no such request (no pair on both exchanges, a check under 12 minutes old, a refusal), no coin
bet is read in that half hour. The card record's own later price is not fed by this.

**Expected**, written before the code: "price too old" falls from about half of the coin bets to under a third; more then end
as too dear or too thin. Cards stay rare. None is promised. A run has room for at least 80 Kalshi and 40 Polymarket names.

## 2. The empty day

> We checked 182 coin bets 12 minutes ago. 14 cost more than we think they are worth, and for 93 our prices were too old. The
> other 75 failed our other checks. We look again at about 10:41 p.m. New York time, and then every half hour.

One line each for hockey and coins. Counts and age are the last run's own; a count never stands in two groups.

## 3. Two open words

"Not proven yet" is followed by "That means we do not know yet if cards like this one make money." Under "Check first" stands a
link to our own page of the coin.

**Reading test.** Ten made-up texts (four cards to pick, one PASS, one DONE, four empty days), two AI readers who had not built
or seen them, four questions each: is there a bet and at what most, how much real money and what "not proven yet" means, how
fresh or what to check, where or when next. Both had all right, 80 of 80 answers. They also named words of the older card face
that can be read two ways; those are in the next brief and were not changed here. The first is "We show how these cards did on
January 8, 2028", which one can take for the day of the bets.

## 4. Long waits last

A lock-in or a BUY across the two exchanges now says what $100 becomes after fees, when it is paid and, when that is over 90 days
away, the gain a year. Such rows stand after all others in Best bets, in outside view version 2 and among the BUYs of the boards.
Rows whose day is not known stand between. An order a visitor picks (by closing time, by volume) stays as picked. On the list of
all questions on both exchanges, long ones stand after other gaps that gain and before questions with no gap.

No BUY is hidden, thinned or renamed. The stored list, the day's record of it, version 2's marks and the record of BUYs as shown
read none of this, and tests hold that. The status of version 2 gives a pair its `cost`; a whole set has `fillWholeSetDollars` and
`costToGetOneDollar`.

At 03:31 UTC version 2 had six lock-ins on top, all on the 2028 nominees, not about 28 as when the task was written.

## 5. Do turns in company reports pay? Nothing clear

`2026-12-31-earn7-do-turns-pay` was scored once by the coordinator. Kept in `src/lib/trends/turns-pay-results.ts`.

| | Turns | Months | Over like stocks, 63 sessions |
|---|---|---|---|
| All | 3,450 | 129 | +0.42 points, t 1.18 (3 was needed) |
| Before 2021 | 1,289 | 86 | -0.45 |
| From 2021 | 2,161 | 43 | +0.94 |

Of 24 single groups 12 did not hold up and 12 had too few cases. The second program has the same counts, gains and t; its file
holds no p values and no halves for single groups, and it does not see the correction over the whole register. In that
correction the entry now counts as 49 questions tried. "Company documents" and the line on a stock's page say so.

## 6. Skipped on purpose

- No new wording for the older parts of the card: the task kept the face.

## 7. Routes

- `/api/jobs?mode=coin-places`: the switch, the last read, counts. `coin-places-on`, `coin-places-off` (off also drops the kept prices).

## Changelog lines

- feature: Prices for Bitcoin and Ether bets close to their end can now be read just before the coin price is stored, in places that stood empty. No request was added. It starts when it is switched on.
- fix: When there is nothing to bet on, the page says how many bets we checked, how long ago, why none was good enough and when we look again.
- fix: Practice cards explain "not proven yet" in one sentence, and link to the coin's price on our own page.
- fix: Bets that keep your money for more than 90 days now say what $100 becomes, in which year, and how little that is a year. They stand last in Best bets and among the BUYs. None was removed.
- data: We tested whether a turn in a company's reported sales, profit or share count tells where its stock goes next. On 3,450 past turns: nothing clear. "Company documents" says so.
