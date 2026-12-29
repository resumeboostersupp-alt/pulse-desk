# sig21 audit: every strategy against every market

Builder sig21, 2026-12-29. Studies ran in GitHub Actions on stored data only. No new outside host was asked. No order, no
size, no advice. Nothing on a page changes.

## The short answer

The register now has a map: 32 kinds of strategy by 19 markets, 608 cells. 191 have a finished test. 22 passed after costs on
past data, and none of those is a proven edge today. 377 are empty, and in 331 of those the strategy makes no sense on that market.

20 of the empty cells were then tested in one batch, with published rules. None passed: 16 did not pass and 4 had too few cases.
So the honest answer to "test everything on everything" is that it adds knowledge of what not to follow, and no new BUY.

## Why whole markets and never one stock

One stock, coin or bet gives a rule only a handful of separate tries, too few to tell skill from luck. Trying 32 strategies
on thousands of names would also make hundreds of winners by luck alone, and they would look just like real ones. So each
rule is tested on a whole market at once: many names, many dates, one answer. A single page can then say which rules that
passed on its market apply today.

## The map

The table is research/sig21/strategy-map.md (and .json). scripts/sig21-map.mjs builds it from the register, the test ledger and the
results files; no verdict is typed by hand. The placing of each entry (src/lib/sig21/placements.ts) was read by hand, so a
placing can be argued with, but a verdict cannot be changed there.

| Cells | Before the batch | Now |
|---|---|---|
| All | 608 | 608 |
| Tested with a finished result | 171 | 191 |
| ... passed after costs on past data | 22 | 22 |
| ... tested, no pass after costs | 122 | 138 |
| ... ahead before costs only | 3 | 3 |
| ... forecast score only, no trade tested | 17 | 17 |
| ... cost of placing a trade only | 2 | 2 |
| ... too few cases or void | 5 | 9 |
| Forward test running, no answer yet | 38 | 38 |
| Written down, not yet run | 2 | 2 |
| Empty, stored data could answer | 36 | 16 |
| Empty, cannot be tested (data missing) | 30 | 30 |
| Empty, does not apply on that market | 331 | 331 |


- Data checks, range tests and tests of how big a move is are not strategies that make money: 334 of the first 678 entries
  are left off the map for that kind of reason, each under a named one.
- Filled cells are fewer separate tests than they look. Most stock tests pooled large, mid-size and small companies, and most
  Kalshi and Polymarket tests pooled every kind of question.
- "Passed" means at least one test in the cell passed after costs on past data, even when others in it failed. The map lists what
  became of each pass. None of them is a proven edge today.
- Every new register entry now needs a place on the map, or src/lib/sig21/map.test.ts fails. An entry can carry its own place in
  the field "strategyMap".

## The batch

Register 2026-12-29-sig21-empty-cells-batch: 20 of the 36 open cells, published rules with published settings, one setting each. It was
pushed at 17:11 UTC, before the store was read for the scoring. The coverage run before it counted days only.

Run 52571837752, scored once at 17:32 UTC. None of the 20 passed: 16 did not pass and 4 had too few cases. That was the expected answer.

| Strategy | Market | Months | Points a month over its control, after costs | t | Early half | Late half | Random controls beaten, of 100 | Verdict |
|---|---|---|---|---|---|---|---|---|
| The site's own stock BUY rule | stock funds | 159 | -0.04 | -0.5 | +0.04 | -0.12 | 48 | did not pass |
| The site's own stock BUY rule | commodity funds | 159 | 0.00 | 0.0 | -0.07 | +0.07 | 62 | did not pass |
| The site's own stock BUY rule | currency funds | 159 | -0.04 | -1.1 | -0.04 | -0.03 | 20 | too few to tell |
| The site's own stock BUY rule | bond funds | 214 | +0.05 | 1.1 | +0.13 | -0.03 | 87 | did not pass |
| Quiet stretch, then a break upward | stock funds | 162 | -0.03 | -1.7 | -0.01 | -0.06 | 16 | did not pass |
| Quiet stretch, then a break upward | commodity funds | 162 | -0.03 | -1.0 | -0.04 | -0.02 | 35 | too few to tell |
| Quiet stretch, then a break upward | currency funds | 162 | -0.03 | -1.9 | -0.04 | -0.01 | 9 | too few to tell |
| Quiet stretch, then a break upward | bond funds | 217 | -0.01 | -0.6 | -0.02 | -0.01 | 35 | too few to tell |
| Buy what just fell | stock funds | 179 | +0.05 | 0.4 | +0.20 | -0.11 | 92 | did not pass |
| Buy what just fell | commodity funds | 179 | -0.32 | -1.5 | -0.08 | -0.57 | 14 | did not pass |
| Buy what just fell | currency funds | 179 | -0.14 | -1.7 | -0.19 | -0.09 | 17 | did not pass |
| Own less when it swings more | commodity funds | 144 | -0.15 | -1.4 | -0.19 | -0.12 | 14 | did not pass |
| Own less when it swings more | currency funds | 144 | -0.06 | -1.1 | -0.08 | -0.04 | 13 | did not pass |
| Own less when it swings more | bond funds | 199 | 0.00 | 0.1 | 0.00 | +0.01 | 50 | did not pass |
| Own the strongest of the group | commodity funds | 168 | +0.06 | 0.2 | -0.27 | +0.38 | 66 | did not pass |
| Own the strongest of the group | currency funds | 168 | -0.03 | -0.5 | -0.02 | -0.04 | 44 | did not pass |
| Own the calmest (or the wildest) of the group | stock funds | 144 | -0.13 | -1.4 | -0.03 | -0.22 | 2 | did not pass |
| One market moves first, another follows | bond funds | 211 | -0.04 | -0.6 | -0.14 | +0.05 | 36 | did not pass |
| Buy a dip inside an uptrend | currency funds | 159 | -0.02 | -1.1 | 0.00 | -0.04 | 74 | did not pass |
| Volume and money flows | stock funds | 166 | +0.01 | 0.1 | +0.05 | -0.04 | 67 | did not pass |

- The control is the same funds held at the rule's own average weight, or the whole group for a rule that picks from it.
- The best t was 1.1 (the site's own BUY rule on bonds), and that one was behind in its later half. The bar was 2, plus both halves,
  the random controls and the correction over 919 tests.
- The site's stock BUY rule was also behind on stock funds, level on commodity funds and too thin on currency funds. Nothing
  here supports using it outside stocks.
- Only one rule was ahead in both halves: owning less when bonds swing more, by under 0.01 points a month, which is nothing.
- So no forward shadow entry starts, and none of the 20 is tried again with other settings.

Limits, all named in the entry before the result: only funds that still trade are in it; country funds have no dividends in the
store; six currency funds and four bond funds are a handful of separate markets, so a failure means not shown, not shown false.

## How a page would show it (design only, nothing built)

One short block on a stock, asset or bet page, under the price. It reads the map for that page's market and only the rules
that passed there, with what became of each.

When no rule stands on that market (every market today):

> **Tested strategies**
> No strategy we tested on currencies has made money after costs. We tested N kinds.
> See what we tested

When a rule has passed a forward test and applies now:

> **Tested strategies**
> Points up: Own the strongest of the group. Passed on past data and on new days since May 2027.
> N other kinds of strategy were tested on commodities and did not pass.
> See what we tested

When a rule passed only on past data:

> **Tested strategies**
> Being checked on new days: Own the strongest of the group. It passed on past data only, so it is not a BUY.
> N other kinds were tested on commodities and did not pass.

When two passed rules disagree:

> Points up: rule A. Points down: rule B. Our tests do not say which to follow.

Rules for the block:

- Failed strategies are counted, never named as pointing anywhere, and never vote.
- No total score, no "3 of 5 agree", no colour for the whole block.
- N is counted from the map on the server, never typed. N counts kinds of strategy, not register entries.
- A rule that does not apply today is left out, not shown as neutral.
- "BUY" appears only through the page's own rating, never in this block.
- On a bet page the same block uses the bet's kind (Kalshi: politics, Weather and so on).

## Skipped as low value

- Sixteen open cells, all lower on the work list: calendar rules on commodities and currencies, five-year reversal with about two separate
  periods, volume of a fund as a stand-in for a currency or commodity, volatility rules on single stocks, and models on four
  to six funds.
- Coins: no coin price history is kept where a study can read it. Keeping one is the cheapest way to open eight cells.

## Changelog lines

- model: We made a map of every kind of strategy against every market we cover, from stocks and bonds to sports and weather. It shows what we have tested, what failed and what cannot be tested yet. We then tried 20 well-known strategies on stock, commodity, currency and bond funds where we had never tried them. None made more than its comparison after costs in a way we can trust, so nothing on the site changes.

## After deploy

- Nothing on a page should change. The Tests list shows one more entry, "Twenty published rules on groups of funds they were never tried on here", with its verdict.
- `node --experimental-strip-types scripts/sig21-map.mjs` runs on the merged register with no entry missing a place.

## Not verified

- The placing of 678 entries by hand was checked by code for gaps and doubles, not read by a second person.
- The published settings were written from memory of the papers and books, not read again.
- How much closed funds and missing dividends move the results is not measured.
- Costs are fixed guesses for each group, not measured spreads.
- The work list's "rough looks" are planning numbers, not a measured sample.
- Short interest for funds may be in a kept file; its cover was not checked, so that cell is listed as data missing.
- The page block is words only. Nobody has seen it on a page.
