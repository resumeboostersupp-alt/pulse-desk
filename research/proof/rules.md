# What happened to our picks: the sums

Register: `2027-01-01-proof1-what-happened-to-our-picks`. This page says the sums exactly enough to write them twice. Two programs do
them: `src/lib/proof1/after.ts` and `research/proof/second/after.py`. The second is written from this page alone. Nothing here passes
or fails a list.

## What goes in

One JSON object. All prices are as traded on their day (never corrected by the supplier).

| Field | What it is |
| --- | --- |
| `sessions` | every trading session in order: `{ "day": "YYYY-MM-DD", "opens": ISO time }` |
| `through` | the day of the last session that is over. Nothing after it is looked at, even when it is there. |
| `openChecked` | true when the store's opening prices passed the site's own check |
| `payoutsHeld` | true when payouts are held for these stocks |
| `prices` | ticker, then day, then `[open or null, close or null]` |
| `splits` | `[ticker, day, ratio]`: from the open of that day one old share is `ratio` new ones (0.1 for ten into one) |
| `payouts` | `[ticker, day, cash]`: who holds the share at the close before `day` gets `cash` for each share as counted on `day` |
| `renames` | `[old ticker, new ticker, day]`: the company trades under the new one from that day |
| `taken` | `[ticker, day]`: from that day the ticker belongs to another company |
| `ends` | `[ticker, day, why or null]`: the first day on which it no longer trades, and why when that is known |
| `real` | `[ticker, day]`: a step settled by hand as a real move |
| `picks` | `{ "list", "symbol", "written": ISO time, "price": the price on the page or null }` |

A step settled by hand as a split is added to `splits`. Every price given is above nothing; a missing one is null. Rows dated after `through`
count for nothing, a `gone` after it included. Renames of one day are taken in the order given. An end with an empty reason is not given: it is null.

## One pick

**Its name.** The pick begins under `symbol`. Take the renames in order of day: each one dated after the day of `written` (its first ten
letters) whose old ticker is the name held so far changes the name from its day on. Prices, splits, payouts, `real`, `taken` and `ends`
are all looked up under the name held on that day.

**Where it ends.** The pick is *gone* from the earliest day, after the day of `written`, on which an `ends` or a `taken` names the ticker
held on that day. (On the same day `ends` goes before `taken`.) From that day on it has no price, whatever `prices` says. The reason is
that of `ends`; for `taken` it is null.

**The first price.** `f` is the first session whose `opens` is at least 30 minutes after `written`. Look at `f` and the five sessions
after it, in order, only those that are over. In each: if `openChecked` and there is an open, that is the first price, `at` "open";
otherwise, if there is a close, that is it, `at` "close"; otherwise go on. Found: `state` is "followed". Not found: "not bought" when all
six sessions are over, or when the pick is gone by one of those looked at; otherwise "waiting".

**The price later.** For a session after the one of the first price, or the close of that same session when bought at the open:
`F(day)` is the product of the ratios of all splits dated after the day of the first price and up to `day`. The price on the first share
count is `close * F(day)`. The value is that plus, when `payoutsHeld`, the sum of `cash * F(payout day)` over the payouts dated after the
day of the first price and up to `day`. The *change* is value / first price - 1. A day without a close has none and nothing is filled in.

**Price in doubt.** Go through the closes that are there, from the first price on, each against the one before it (the first close against
the first price), on the first share count and without payouts. When the larger of the two over the smaller is within 2% of 2, 3, 4, 5, 6,
7, 8, 10, 15, 20, 25, 30, 40 or 50 (at least 0.98 and at most 1.02 times that number), and that day is not in `real`, the day is in doubt.
A stored split that the price did not follow shows up in the same way.

**Best, worst, newest.** Over all closes since the first price: the highest change and its day, the lowest and its day (the same change
twice: the earlier day), and the newest. None when there is no close yet.

## The four windows

| Sessions | Up, at or above | Down, at or below |
| --- | --- | --- |
| 1 | 0.15 | 1 / 1.15 - 1 |
| 5 | 0.25 | 1 / 1.25 - 1 |
| 21 | 0.40 | 1 / 1.40 - 1 |
| 63 | 0.75 | 1 / 1.75 - 1 |

A change that misses a line by no more than 0.000000001 has reached it.

The window's first session is the one of the first price when bought at the open, the next one when bought at the close. Its last is the
one that makes the number of sessions right.

**When it is over.** Not before its last session is over. Then the first of these that fits:

1. gone by its last session: over; the end is the last close inside the window, or the first price when there is none (change 0). `stopped`.
2. a close on its last session: over; that is the end.
3. otherwise look at the five sessions after its last, those that are over, in order. Gone by that session: as 1. A close there: over, and that close is the end and belongs to the window.
4. all five are over and had none: over, as 1, `stopped`, and the reason is null.
5. otherwise: not over.

**What it says**, over the closes that belong to it (those so far, when it is not over):

- `up`, `down`: the first day whose change reached the line, or null.
- `plainDown`: the first day whose change was at or below minus the *up* line, or null.
- `first`: "up" or "down", whichever day came first, when it has both; otherwise null.
- `gaveBack`: over, went `up`, and the end's change is under half the up line (strictly, without the small allowance above).
- `doubt`: a day in doubt among the closes that belong to it.
- `stopped`, and `nothing`: stopped and no reason known. Such a pick is also counted as if it had ended at nothing.
- `end`: the change at the end and its day (null and null when not over; the day is null when the end is the first price).

## The table

For each list and each window:

- `picks`: all. `notBought`, `waiting`: by state. `tooEarly`: followed, not over. `doubt`: over and in doubt.
- `n`: over and not in doubt. Only these are in the counts that follow: `up`, `down`, `plainDown`, `both` (up and down), `upFirst` (both, up
  first), `neither` (not up and not down), `gaveBack`, `stopped`, `downAtNothing` (down, or `nothing`).
- `alreadyUp`, `alreadyDown`: not over, not in doubt, and the line already reached. Named on their rows; not in any count above.
- `stocks`, `stocksUp`, `stocksDown`: how many different `symbol`s are in `n`, in `up` and in `down`.

Always true: picks = notBought + waiting + tooEarly + doubt + n, and n = up + down - both + neither. Lists are never added together.

## What comes out

`{ "picks": [...], "table": { list: { "1": {...}, "5": {...}, "21": {...}, "63": {...} } } }`. A pick, in the order given:
`{ list, symbol, state, gone: day or null, start: { day, price, at } or null, page: the page's price, best, worst, newest: [change, day] or null,
doubt: [days], windows: { "1": { over, end: [change or null, day or null], up, down, plainDown, first, gaveBack, doubt, stopped, nothing }, ... } or null }`.
`windows` is null unless followed; `doubt` is then empty.

## Lines of thought that are not sums

- A list with more rises than falls has not shown that it knew. Like stocks that were not on it may have done the same that month.
- Picks of one day move together. 200 picks from ten days are closer to ten cases than to 200.
