# buys14: our own Weather and Props predictions as BUYs, the day their tests pass (2026-12-28)

Answer: built and shut. No page changes until one of the two registered after-fee tests passes, and neither is expected to.

Register: `2026-12-28-buys14-own-chance-buy-shown` (a display rule, no pass or fail), committed alone before any code. It follows
the owner's yes to bp13's first question. The two tests it waits for are untouched.

| Group | The test that opens it | First look |
|---|---|---|
| Props | `2026-12-28-bp13-props-after-fees-forward` | 2027-02-17, with 500 graded flags |
| Weather | `2026-12-28-bp13-weather-after-fees-forward` | 2027-03-31, with 1,500 graded flags |

**What the owner can now trust:** if a prediction of ours earns a BUY, it appears by a rule written before the answer was known, and it
goes away by a rule written then too.

## 1. What opens a group

All of these. Anything missing, unreadable or in disagreement reads as shut.

1. A look committed to the site's list of looks (`src/lib/bp7/sequential-looks.ts`), at which the test's own frozen design says PASSES.
   That includes the correction over the whole register.
2. The first reading of that look, kept in the store when it was read. It must be the same look (date, rows and z) and say that it made
   money in both halves.
3. No close since.

No setting, address, stored key or date opens it. A line added by hand to the list fails on 2, and a stored value alone fails on 1.
Because the look has to be committed, a BUY can appear only from the deploy that carries it, not at the moment the test is read.

## 2. What a contract needs

| | |
|---|---|
| Edge | Our chance beats the cost with the fee by 7 cents: 5 for our own error and 2 left over. This is the test's own rule, applied again to the quote now, at the dearer of the standard fee and the contract's own |
| Quote | A bid and an ask, 10 cents apart or less, read in the last 30 minutes |
| Price | Within 5 cents, either way, of the price the test would have paid |
| Size | Listed, and $25 fits at that price |
| Forecast | The contract's first flagged one, under 24 hours old, and the newest one still flags the same side |
| Time | Weather: before 04:50 UTC on the contract's day. Props: more than 10 minutes before kickoff |
| Other edges | None pointing the other way; then it is NO BET |

The price rule is there because a price that has run away from our forecast usually knows something the forecast does not, and the test
never bought at such a price.

## 3. What ends it

Counted on bets due after the day of the passing look, at the test's own cost.

- **Running loss:** 100 graded bets on 10 days, with a loss at t -1.64 or lower on any day.
- **Later look:** every 91 days, over that stretch's bets if there are 300: not above zero.
- The half-hourly bets job keeps the first close it sees. It is final: only a new register entry can open that group again.

This closes too often rather than too seldom. Worked out, not measured: a rule truly worth 2 cents a share would still fail a 300-bet
look about one time in four.

## 4. What it says

- Badge: BUY YES or BUY NO, without "not a proven edge", because that rule's own test passed. The other bet calls keep their words.
- Record, for example (made-up figures): "tested: passed on 2027-02-17: +3.1¢ a share after fees, give or take 1.2¢ (1,600 bets, 24
  days); since then 120 graded, -0.4¢ a share". The error is one standard error.
- The board's answer line stops saying that no test has passed, and one paragraph under "How this board works" explains the edge. Both
  appear only when a group is open.
- It is shown wherever a bet's verdict is shown: the boards, question lists, value cards, "Bets only" and its counts.

The pages already say the tests are running and when the first answer is due (bp13's sentence where a board has no BUY). Nothing was
added to that.

## 5. Proof that it is shut

| Case | Result |
|---|---|
| No look, a look that failed, too few rows or days, the register-wide step missed | shut, and not one database statement sent |
| A look before its date, short of its rows, on a changed design, or added after a pass | shut |
| A pass on the list and no kept reading, or one that differs in any figure | shut |
| Passed | one BUY, on the one contract that meets every condition |
| Passed, then lost | closed; stays closed when later bets win |
| Stale quote, one-sided book, wide spread, size not listed, price moved | no BUY |

With no pass, the boards get the very same answer object as before this round. The registered bet records (bets5, bets6, bets8) read the
verdicts without this edge, open or not.

## 6. Limits

- The test bought once a day, when the forecast was written. A page is read at any hour, so what is shown is near the tested bet and not
  the same bet.
- No stored row names the version of the formula behind our chance. Whoever changes that formula after a pass must close the group with a
  new entry; nothing detects it.
- Only these two tests count. A pass of the morning Weather chance, the props gate or any challenger opens nothing here.
- The Weather and Props tabs show no bet verdict today and still would not. The BUY would be on the bet boards.

## Checks after the deploy

1. `mode=bp13-map` inside the database window: `ownBuy` holds two groups, both `open: false`, `why: "no look recorded"`.
2. `mode=buys6-check`: under `bets.calls` no key ends in "own".
3. The Kalshi board: the same "read BUY now" sentence and the same NO BET rows as before.

## On the day of a look

1. Read it with `mode=looks&id=<the test's id>`, save the answer, run `scripts/algo7-look.mjs` on it, and commit the row it prints.
2. If the row says PASSES, `ownBuy` should read `open: true` after that deploy. If it does not, `why` names the reason.
3. bp13's sentence names a look's date up to and including that day, and drops it after.

## Not verified

- Nothing here has met a real pass. Every open case ran on made-up rows in an in-memory database.
- No page was opened. The badge and the board's wording are held by the typecheck and by a check of the source.
- How many contracts a day would meet every condition. The live rows were not counted; few are expected.
- The time the read of open contracts takes on the full table. It is sent only after a pass, at most once in five minutes a server.

## Skipped as low value

- A line on the Weather and Props tabs that a test is running: the bet boards already say it.
- A route of its own: two groups fit in `mode=bp13-map`.

## Owner questions

None.

## Changelog lines

- model: Our own temperature and player-prop predictions can now be called a BUY, but only once their own test shows such bets make money after fees. Neither has been tested yet, neither is expected to pass, and until one does nothing on the site changes. First answers: Feb 17, 2027 for player props and Mar 31, 2027 for temperatures.
- model: If one passes, its BUY will show what it made in its test and how uncertain that is, and it will be taken away for good if those bets then lose money.
