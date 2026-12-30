# The bench's rules, exactly

Written 2026-12-30 before either program. Section 4 of round1.md says what the bench must do; this page fixes each step so that two programs written apart give the same figures. Program one: `src/lib/buytest/bench.ts`. Program two: `research/buytest/second/bench.py`, written from this page alone.

All times are milliseconds UTC. "Session t" is a number: the place of a day in `days`. "Row" is one name's stored day; a session without a row is a session without a trade.

## The world handed in (JSON)

```
{ "days": [["2026-01-02", openMs, closeMs], ...],            the exchange's sessions in order
  "asOf": last session finished when the bench is run,
  "spy": "SPY",
  "cash": yearly rate of Treasury bills (0.04) or null,
  "names": { "ABC": { "kind": "stock" | "fund" | "fund-other", "basis": "price" | "dividends in", "sector": text or null,
      "rows": [[t, open or null, high or null, low or null, close, closeAsTraded, shares or null], ...],
      "doubts": [[t, "kind"], ...], "divs": null or [[t, amount], ...], "ended": bool, "takeover": price or null } },
  "calls": [{ "id", "name", "seenAt": ms, "hold": sessions, "stop": null or 0.1, "target": null or 0.2,
      "writtenAt": optional ms, "asks": optional { "t", "at": "open" | "close" }, "likeAsOf": optional session }] }
```

A row after `asOf` is not known when the bench runs: it is never looked at, by any step. `"sizesHeld": false` on the world (true when it is not there) says that shares traded are not held or are not relied on.

Prices are on today's share basis; `closeAsTraded` is the close as it stood that day. `divs` null: dividends not held. A dividend's t is its first day without it. `kind` "fund-other": a fund that is not a stock fund.

## One call on a stock or fund, in this order

1. **The last close known, a.** The newest session whose closeMs is at or before seenAt. No such session: refused, "before the calendar starts".
2. **Refusals**, first that fits: name not in the world: "no such name". writtenAt after seenAt: "written after it says it was seen". `asks` a price whose moment (openMs or closeMs of its t) is before seenAt: "asks for a price from before it was seen". likeAsOf after a: "like names chosen with later prices". `basis` of the name and of SPY differ: "dividends on one side only". The name's last row at or before a: none: "no price before it"; more than 5 sessions before a: "not trading when it was seen".
3. **Dividends.** They must be counted when hold is over 63 or the kind is "fund-other", unless both sides are "dividends in". If they must and either side's `divs` is null: refused, "dividends not held". Otherwise the test is on price alone, for both.
4. **First session, f.** The first session whose openMs is at least 30 minutes after seenAt. None in `days`, or f after asOf: open, "not started".
5. **Buying, e.** Look at sessions f to f+5. The first with a row is e. The first price is its open; if that is null, its close (kind "close"). No row in any of them: if f+5 is after asOf and the name is not `ended`, open, "not started"; else "could not be bought": it counts as a case with a result of 0 and a lead of 0 over everything.
6. **Planned last session, x = e + hold - 1**, but never before e + 1 when the stock was bought at a close. After asOf (or after the last of `days`): open, "not over". This is asked before anything else is known about the name's end.
7. **Stop and target**, as parts of the first price (stop 0.1 = 10% under it). For each row s from e to x (from e+1 when bought at the close): first, when s is after e and the open is held: open at or under the stop level: sold at the open, "stop at the open"; open at or over the target level: sold at the open, "target at the open". Then low (or the close, when low is null) at or under the stop: sold at the stop level, "stop". Then high (or the close) at or over the target: sold at the target level, "target". The stop is asked before the target.
8. **No stop or target met.** A row on x: sold at its close, "time". None on x, but a row after x and up to asOf: sold at the first such row's open (its close if null), "sold late"; that session is the last. No row after x: the name has ended if `ended`, or if asOf is at least 5 sessions after its last row and at least 5 after x; then sold at the close of its last row g (g is e or later), "ended"; the money then lies still until x, and x stays the last session. Neither: open, "no price yet".
9. **Doubts.** A doubt of the name with t from a-2 to last+2: refused, "doubt: " and the kind of the earliest such. The same for SPY: "SPY doubt: " and the kind.
10. **Costs, k**, one round trip, from the name's last row at or before a: `closeAsTraded` P, and the usual dollars D: the middle value of close x shares over the rows with sessions a-19 to a that hold shares above 0, at least 15 of them, else unknown. k = 0.5%; at least 1% if P is under 5; at least 1% if D is under 5 million or unknown; at least 0.75% if D is under 20 million; at least 2% if D is under 250,000 or unknown. Where `sizesHeld` is false: k = 0.5%, or 1% if P is under 5, and the call is marked "size not known"; its true cost may be higher.
11. **Too thin** is marked when 10,000 is more than 1% of D, or D is unknown. The call stays in. Where `sizesHeld` is false nothing is marked too thin, since nobody can tell: `sizeKnown` is false on the call instead (true on every other bought call), and the whole counts them as `sizeNotKnown`.
12. **The result.** p first price, q last price, v the dividends counted (t after e, up to and with the last session held; when "ended", up to g). Before costs: (q + v) / p - 1. After: (q (1 - k/2) + v) / (p (1 + k/2)) - 1. For "ended" beside it: at nothing, -1 each; and with `takeover` as q where one is given.
13. **Opponents**, from the same first price to the same last one, before any cost of their own (a holder of SPY pays none):
    - SPY: its open of e (its close when the name was bought at the close) to its close of the last session, or its open when the name was sold at an open. Its dividends are counted when the name's are. A price missing: refused, "no SPY price".
    - Like names: up to five chosen by `src/lib/rise/like.ts` (2026-12-30-rise2-matched-controls-and-power, "same") from what was known at the close of a; none where `sizesHeld` is false, since they are chosen by size. Each from the same open (or close) of e to the same close (or open); without a row on the last session, its newest close after e. A like name with no first price or no later one, or a doubt from a-2 to last+2, drops out. A like name whose `basis` is not the call's is never a candidate. Its dividends are counted when the call's are, up to the session it is priced at, and it drops out when they are not held. Fewer than three left: none, and the call is left out of that comparison. Their mean.
    - Cash: (1 + rate) to the power (calendar days from e's day to the last session's day / 365), less 1.
    Lead before costs: result before costs less the opponent. Lead after: result after costs less the opponent.

## The whole

- Every call is one of: bought, could not be bought, refused (by reason), open (by reason). They add up.
- **One case** is a decision day: the calls with the same a. Their results are averaged first. `mean` is the mean of the days' means.
- **The error.** Days i = 1..n with means m, sessions a, H = the longest hold among the calls. e = m - mean. Near pairs are pairs (i, j), both orders and i = j, with |a_i - a_j| < H; M is their number. V = (sum over near pairs of e_i e_j) / (1 - M / n²). If V is under W = n/(n-1) x (sum of e²), V = W. With one day, or M / n² of a half or more, there are too few separate stretches: no error, no t, no p. Error = sqrt(V) / n. Degrees = max(1, n²/M - 1). t = mean / error. One-sided p from Student's t.
- Middle value, share above zero and worst tenth (the value at place floor(n/10) counted from 0 in the calls sorted upward) go by calls.
- **The cost at which the lead is gone:** the one k, the same for every call, at which the mean lead over SPY after costs is 0; none when the lead is not above 0 at no cost.

## Markets with closes only (coins, currencies, commodities)

Replaced on 2026-12-30 by research/strat1/closes-rules.md and src/lib/buytest/closes.ts (register 2026-12-30-strat1-closes-bench-check). What follows is kept as it was first used.

Rows `[atMs, close, contract or null]`. First price: coins, the first close at least 60 minutes after seenAt; the others, the first close after seenAt. Sold `hold` rows later. Cost: coins 1.0% (2.0% small), currencies 0.05%, 0.2% or 0.5% by class, commodities 0.1%, taken as in step 12.
A commodity must have, for each contract, its own closes, and for each day the contract held that day (`front`). A row without a contract is refused. The call buys the front contract. On the first day the front differs from the one held, and both have a close, the old is sold and the new bought at that day's closes, for one more round trip. The result multiplies the pieces, each inside one contract.

## Bets

Quotes `[atMs, bid, ask, bidShares or null, askShares or null]`. The first at or after seenAt, no more than 60 minutes later, with both sides and bid not over ask; none: "no price". Yes pays the ask, No one dollar less the bid. Shares: 100, or what stands there. Not known: the group "size not known", never counted as filled. Fee: `legFee` on that order. Result a share: 1 or 0 at settlement, less price and fee. Against cash: result over cost, less the Treasury bill rate from the purchase to the day it settled. Not settled: open. A pair needs both halves, each by this rule, and as many shares as the smaller has; else "no pair". A resting order at a price fills only when a later trade goes under it (Yes); at it is not enough.

## What differs from round 1's page

Fixed here, before either program: SPY and the like names pay nothing, which is harder on the call than charging both. A stop is looked for on the first day too when the stock was bought at its open, since all of that day comes after. Money from an ended name lies still and earns nothing.

## Changed after the page was registered, before the two programs were run on any shared or random world

Found by the writer of the second program while reading this page: a name not trading when the call was seen is refused, where it had counted as a case of 0; a stock bought at a close is held at least to the next session; like names count dividends when the call does; and with too few separate stretches no error is given, where the page had fallen back on one that was far too small. Known and left: the longest hold does not grow when a purchase comes some sessions late, and on prices with dividends taken out the old dollar volumes read a little low.

## Second version (2026-12-30-buytest2-bench-check-v2)

The first registered run did not pass: one call of 18,000 was "not over" in one program and "not started" in the other. The page had not said that a row after `asOf` may not be looked at. It says so now. Added at the same time: what is done where sizes are not held.
