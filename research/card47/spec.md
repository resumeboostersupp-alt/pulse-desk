# What a bet card must say, in words (for the second program)

Written from the register's entries, for somebody who has NOT read the site's code. `cases.json` holds made-up rows; no game or price is real.
Times are UTC in the file. "Cents" are hundredths of a dollar; a share pays $1 if right, $0 if wrong.

## The row

`exchange`, `listing` (as the exchange writes it), `bid`/`ask` for the YES side of Kalshi, or for `outcome` (the first named side) on Polymarket, where the other side is `otherSide`.
Buying YES (or `outcome`) costs the ask; `askSize` shares are for sale at it. Buying NO (or `otherSide`) costs $1 less the bid; `bidSize` shares are for sale at it.
Kalshi's "X wins by over 1.5" is yes when X wins by 2 or more. A Polymarket spread "Spread -1.5" names no team: its rule says who must win by how much; the other side is right in all other cases.
A Kalshi id for a game holds the away team, then the home team, then the side asked about. Overtime counts, and a hockey game never ends level: overtime adds one goal to one side.

## Our chance of YES (of `outcome` on Polymarket)

**Hockey.** `expectedGoals` before the game: E for a side. With `tables.hockey`: m = avg x (E / avg)^g. At minute t of 60 (0 before the start; period p with s seconds left: 20(p-1) + 20 - s/60)
and with the side's lead L (own less other goals), the share of goals still to come is r[minute][column], column by lead: under -2.5, to -1.5, to -0.5, to 0.5, to 1.5, to 2.5, over (0 to 6), in straight lines between the listed minutes.
Mean goals still to come = r x m. The count is a mixture of three Poisson counts: mean x (1 - s), x 1, x (1 + s) with weights 1/6, 2/3, 1/6, each side by itself and the sides independent.
Level after that: one more goal for home with chance `overtimeHomeWins`, else for away. That gives p. Before the start, p is the answer. During a game: p' = 1 / (1 + exp(-k ln(p / (1 - p)))), k = stretch of that kind of bet.

**Basketball.** Home margin is normal with `expectedMarginHome` and `sdMargin`; points in all normal with `expectedTotal` and `sdTotal`.

**Coins.** YES: the price at the end is above the lower level and not above the upper one. `coin.priceReadAt` is the time t0, `lastPrice` the price P then. Price k hours before t0: k = 0: P; else P x (1 + 0.004 sin(1.7 k) + 0.002 cos(0.61 k)), k to 720 (radians).
Hourly moves are differences of natural logs. `week` holds 168 weights by hour of the UTC week, Monday 00:00 first; the weight of a span is the sum over the hours in it (a part of an hour counts as that part).
For n = 24, 168, 720: v_n = sum of the squares of the last n moves / weight of the span of those n hours before t0.
V = exp(b0 + b1 ln v24 + b2 ln v168 + b3 ln v720) with `har` = [b0..b3]; spread s = sqrt(V x weight of the span from t0 to the end).
Chance above level K = 1 - F((ln K - ln P) / (scale x s)), F the curve of Student's t with `df` degrees. Range: the lowest and the highest of the chance with ln P moved by -0.0015, 0, +0.0015 and s times 0.85, 1, 1.15 (nine values), and at least 3 points either way.

Our chance is kept to four decimals.

## The range

Hockey before the start 8 points either way; winner during the game 5; goals in all during the game 6. Basketball 8. Coins: the range above or 8 points either way, whichever is wider, on each side by itself. Kept inside 0 to 1 and to four decimals.
The near end is the end that is worst for the side bought: for YES the low end; for NO 1 less the high end.

## The fee and the most to pay

Kalshi, an order of n shares at p: rate x n x p x (1 - p), rounded UP to a whole cent for the order; rate 0.07. Polymarket: rate x n x p x (1 - p), to five decimals; the dearer of the row's `feeRate` and the standard 0.05. "The fee a share" means for an order of 100 shares.
Pay up to: the highest whole cent from 2 to 95 at which near end - price - fee a share is 2 cents or more.
A coin card instead says the price we saw, rounded up to a whole cent (never above the limit just described).

## Is there a card

Of the two sides the one with more room (near end - price - fee a share). A card only if all hold:
both bid and ask are there and at most 10 cents apart; price of the side from 2 to 95 cents and at or under "pay up to"; $25 fits at the price (shares for sale at least 25 / price, rounded up);
before a game: more than 10 minutes to the start, price at most 45 minutes old; basketball: at most 24 hours to the start; during a game: price at most 20 minutes old, score at most 10, and the two at most 15 minutes apart; coins: 8 to 24 hours to the end, price of the bet and of the coin at most 15 minutes old and at most 10 apart.
Coins also need room for a line to check, see below.

## How much, out of a made-up $100

cost a share c = price + fee a share. Share of the budget: (near end - c) / (1 - c) / 4. Then the least of that and the cap: 5% of the budget, or 1% where the price is 20 cents or less. All coin cards of one day together: 5%.
Whole shares, as many as fit: the order costs n x price + the fee of an order of n shares, rounded up to a cent, and must be within those dollars. Never more shares than are for sale. None fits: no card.
Win if right: n less the cost. A big payout is a card that pays 3 times (price + fee a share) or more. A long shot is a price of 20 cents or less.

## When

A hockey game is taken to end 3.5 hours after its start, a basketball game 3. A coin bet at its minute.
A card is good until the earliest of: price time + 45 minutes; chance time + 60 minutes; before a game, 10 minutes before the start; during one, score time + 10 minutes; for coins, coin price time + 40 minutes. (For coins the limit "10 minutes before the start" means 10 minutes before the end.)

## The line to check on a coin card

Move the coin's price in steps of 0.0001 in the natural log, up and down, at most 0.05 away, and work the near end out again with the price moved (past moves unchanged). A card holds at a step if near end - (pay up to + its fee a share) is still 2 cents or more.
The line is the last step that holds before the first that does not, rounded toward the price we saw: to $10 for Bitcoin, $1 for Ether. No such step within 0.05: no line on that side; if on neither side, both far ends. If a rounded line is at or past the price we saw: no card.

## What to write

`second.json`: a list, one entry a row in order: `{ "n", "card": true/false, "why": short words if false, "side": "yes"/"no" (yes = the listing's own side), "buy": what to pick on the exchange (YES, NO, or the side's name), "chanceOfYes", "near", "price", "limit", "fee" (a share), "longShot", "bigPayout", "shares", "cost", "win", "endsAt", "goodUntil" (ISO), "endsNewYork": "YYYY-MM-DD HH:MM" of the end on New York's clock, "priceNewYork": the same for the price, "coinFrom", "coinTo" (null if none) , "wins": ... }`.
`wins` (games only): for final scores, a string of 1 and 0. Hockey: home goals 0 to 8, in each away 0 to 8, level scores left out. Basketball: home 90 to 129, in each away 90 to 129, level ones left out. 1 where the side bought pays $1.
For coins `wins`: 400 end prices lastPrice x (0.9 + 0.0005 i), i from 0: 1 where the side bought pays.
