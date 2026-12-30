# The bench for coins, currencies and commodities, exactly

Written 2026-12-30, before either program. It takes the place of the section "Markets with closes only" in
research/buytest/bench-rules.md, which priced one call at a time, had no opponents, and had been tried on made-up cases only.
Program one: `src/lib/buytest/closes.ts`. Program two: `research/strat1/second/closes.py`, written from this page alone.

All times are milliseconds UTC. "Day t" is a number: the place of a closing moment in `days`. A "row" is one name's close on one day.

## The world handed in (JSON)

```
{ "kind": "coin" | "currency" | "commodity",
  "days": [ms, ...],                 the moments at which each day's close was known, in order
  "asOf": t,                         the last day finished when the bench is run
  "cash": null or [number or null, ...]   what a dollar kept in bills was worth on each day; null: cash earns nothing here
  "names": { "ABC": {
      "cost": 0.01,                  one round trip
      "ended": bool,                 true: known to have stopped for good after its last row
      "rows": [[t, close], ...],     in order, one a day at most, closes above 0
      "doubts": [[t, "kind"], ...],  doubts the caller already has
      "windows": null or [[t1, t2], ...],     commodity only: days on which a joined chart may have changed contract
      "front": null or [[t, "H"], ...],       commodity only: the contract the row of that day belongs to
      "contracts": null or { "H": [[t, close], ...], ... } } },     commodity only: each contract's own closes
  "calls": [{ "id", "name", "seenAt": ms, "hold": days, "writtenAt": optional ms }] }
```

No row, front or contract close with t after `asOf` is looked at by any step.

## Fixed numbers

| | coin | currency | commodity |
|---|---|---|---|
| Wait after the call was seen | first day whose moment is at least 60 minutes after seenAt | first day whose moment is after seenAt | the same |
| `bad`: a print this far off, gone the next day | 1.0 | 0.05 | 0.25 |
| `up`: a rise in one day too large to be a day's move | 5 times | 1.25 times | 1.5 times |

Patience: 5 days. Padding for doubts: 2 days. Equal closes in a row that mean the price stands still: 5. Smallest group: 3. Fewest days for a name's usual move: 30.

## Doubts the bench finds itself, name by name

Go through the rows in order. `p` is the last row before this one that is not itself a bad print; `c` this one; `n` the next row (any).
- **Bad print:** there is a p and an n, max(c/p, p/c) - 1 is over `bad`, and |ln(n/p)| is under |ln(c/p)| / 4. Doubt on the day of c, kind "a print that did not hold". It is a bad print for the rows that follow.
- **Step up:** otherwise, there is a p and c/p is over `up`. Doubt on the day of c, kind "a rise too large for a day". A fall is never a doubt, however large: that is what a coin does when it dies.
- **Stands still:** this row and the four rows before it (any rows) hold exactly the same close. Doubt on the day of c, kind "the price stands still". This is asked of every row, whatever else was found on it.

All doubts of a name are these and the ones handed in. "The earliest doubt between two days" is the one with the smallest t; on the same t: handed in (in their order), then bad print, step up, stands still.

## One call, in this order

1. **a**: the newest day whose moment is at or before seenAt. None: refused, "before the calendar starts".
2. **Refusals**, first that fits: "no such name"; writtenAt after seenAt: "written after it says it was seen"; no row at or before a: "no price before it"; newest row at or before a is more than 5 days before a: "not trading when it was seen".
3. **f**: the first day after the wait (table). None, or after asOf: open, "not started".
4. **e**: the first row on days f to f+5. None: if f+5 is after asOf and the name is not `ended`: open, "not started"; else "could not be bought": a case with results of 0 and a lead of 0 over everything.
5. **x = e + hold.** After asOf, or past the end of `days`: open, "not over".
6. **Sale.** A row on x: last = x, "time". Else the first row on x+1 to x+5: last = that day, "sold late". Else, a later row exists: refused, "hole in the prices". Else g is the name's last row: if `ended`, or asOf is at least 5 days after g and at least 5 after x: sold at the close of g, last = x, "ended", the money lies still from g to x. Else open, "no price yet".
7. **Hole.** Two neighbouring rows of the name, both on days e to last (e to g when "ended"), more than 5 days apart: refused, "hole in the prices".
8. **Doubts.** The earliest doubt with t from a-2 to last+2: refused, "doubt: " and its kind.
9. **Contracts** (commodity only). S = days from e to the day it was sold on (last, or g when "ended").
   - `front` and `contracts` are both given: a row of the name in S has no front: refused, "no contract". held = the front on e; its own close on e is the first price; none: refused, "no price for the front contract". Then for each later row day t in S before its last day, in order: when the front on t is not held, and both held and the front have a close on t, held is sold and the front bought at those closes. If either is missing, nothing happens on that day and it is asked again on the next. At the end the last price is held's own close on the last day of S; none: refused, "no price for the contract held".
   - Else `windows` is given (it may be empty): a day t in S with t after e lies in a window (t1 and t2 belong to it): refused, "may hold a change of contract". Otherwise first and last price are the closes of the rows.
   - Else refused, "no contract".
10. **The result.** For each piece from price p to price q: before q/p, after q (1 - k/2) / (p (1 + k/2)), k the name's cost. The result is the product over the pieces, less 1. Without a change of contract there is one piece. For "ended", beside it: worth nothing, -1.
11. **Opponents**, none of them paying costs, each from e to last:
    - **Cash**: 0 when `cash` is null; else cash[last] / cash[e] - 1; one of them missing: none.
    - **Its own usual move**: the mean result before costs of holding the same name `hold` days from every day s with: A0 <= s <= A1, where A0 and A1 are the smallest and largest a among ALL calls of the run that have an a (refused ones too); s + hold not after asOf; a row on s and one on s + hold; no doubt from s-2 to s+hold+2; no hole between s and s + hold (step 7); and, for a commodity, step 9 passed from s to s + hold. Fewer than 30 such days: none.
    - **The group**: the mean result before costs of the other names of the world, each from e to last: a row on e and one on last (or, when it has `ended` before last, its newest row after e; no such row: it drops out), no doubt from a-2 to last+2, no hole on the way, and, for a commodity, step 9 passed over its days. Fewer than 3: none.
    Lead before: result before less the opponent. Lead after: result after less the opponent. Without an opponent the call is left out of that comparison only.

A call that is not "bought" has no figures, except "could not be bought", whose before and after are 0.

## Readings settled after the second program's writer asked, before either program was run on a shared world

- A refused or open call shows only its `a`; "could not be bought" also shows before and after as 0. `cash`, `own` and `group` on a call are the opponents' results, not leads.
- `counts` and `exits` carry every state and exit, zeros too. `changes` is the number of changes over all bought calls. `cashIfNothing` is a full set of figures.
- With no error there is no t and no p. An error of exactly 0 gives no t either. No rows: no figures.
- `a` is not capped at asOf, and every call with an `a` widens A0 to A1. Handed-in doubts count whatever their day; found ones never read a row after asOf.
- Step 6: a "later row" is one after x+5 and up to asOf. A name that merely fell silent also ends as "ended".
- Step 9: a change of contract is not made on the day of the sale (it would cost a round trip for nothing). A window counts on any day after e up to the sale, with or without a row. When `front` and `contracts` are both there, `windows` is not read.
- For an "ended" call the opponents run to x. A silent name not marked `ended` drops out of the group.
- Great falls: bought calls only; a row after e up to the sale against the row before it; on commodities the joined rows.

## The whole

- Every call is one of: bought, could not be bought, refused (by reason), open (by reason).
- For each opponent, before and after: rows (a, lead) of the bought calls and the ones that could not be bought (lead 0). One case is a decision day a. The figures are those of "The error" and "Middle value ..." in research/buytest/bench-rules.md, with H the longest hold among the rows of that comparison: days, mean, error, degrees, t, p, calls, middle, shareAhead, worstTenth.
- `cashIfNothing`: the lead after costs over cash with every "ended" call at -1.
- Counts of exits, of changes of contract, and of calls that had a one-day fall to a fifth or less of the row before between e and last ("great falls"): kept, and counted so that a reader can look at them.

The answer: `{ "calls": [{ id, state, why, a, e, last, exit, p, q, changes, before, after, cash, own, group }], "whole": { counts, refused, open, exits, changes, greatFalls, cash: {before, after}, own: {before, after}, group: {before, after}, cashIfNothing } }`. For a changed contract p is of the first piece and q of the last.

## How stored charts become a world

- A daily bar is stamped when it BEGINS. A coin's close is known 24 hours after its stamp; a currency's at the end of its London day; a future's at 17:00 New York time on its day. The newest bar of a file was still running when it was fetched and is dropped.
- Since 2026-12-30 (2026-12-30-audit32-price-clock-rule): a currency's close is a price from the START of its day, so the end of day D is the open of the next weekday's bar, and a day without a next one is left out; a future's settlement is stamped 11:30 New York, before the earliest settlement, so a call seen during the day is never filled at it. The registered check above used the lines before this one and stands; its script keeps them.
- Currency days are Monday to Friday by the London date. Commodity days are those on which any of the names has a row. Coin days are all days.
- A day a file holds twice is one day: its last row stands. (Added after the first scoring; see audit.md.)
- A joined commodity chart is handed over with the windows of `rollWindows` (src/lib/futures-roll.ts), never as if it were one contract.
- Costs: coins 1.0%, or 2.0% outside the thirty the site calls large; currency pairs 0.05% (seven majors and their crosses); commodities 0.1%.

## What this bench cannot do

- It has no coin that died. A pass on coins can never prove a rule; it can earn a live record.
- Interest paid or earned on a currency pair overnight is not held, so it is on neither side.
- On a joined commodity chart it can only price holds that fit between two windows. Longer holds need each contract's own prices, or a fund that holds the futures.
- "Its own usual move" is worked out over the whole span, so it is a yardstick and not something a person could have earned by a rule.
