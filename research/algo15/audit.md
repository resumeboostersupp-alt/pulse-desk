# algo15: which kinds of contract does the price get wrong? (2026-12-28)

Not advice. No page, shown chance, test version or stored record changes in this round.

## The answer

**Too few to tell, for all twelve kinds, and no outcome was read.** The expected answer was "none survives". This is a weaker
statement: our own store cannot answer the question yet, so nothing was found and nothing was ruled out.

Two things are missing:

1. **The number on offer.** Our daily record keeps the asking price of thousands of contracts but not how many were on offer. Only
   461 of 118,744 settled Kalshi contracts have a stored quote with that figure beside it, and 304 had 100 or more on both sides.
2. **Free days.** The record is 29 days old, and almost all of it belongs to forward tests that are read on 2027-06-30.

What the owner can now trust: nobody has quietly read those tests early, and we know what to store so the question can be asked once.

## 1. Asked before

| Entry | What it asked | Its answer |
|---|---|---|
| `2026-12-02-archive-discover-confirm` | the same find-then-check, by category, time left and price band, on older Kalshi trades | did not pass: 1 kind of 9 carried, not repeated |
| `2026-12-02-kalshi-longshot-fills` | long shots, and resting orders on favourites | did not pass |
| `2026-12-06-h9-maker-taker-split` | cheap and dear side, by who placed the order | in part: resting orders at 91 to 99 cents, not after the whole-register step |
| `2026-12-20-bets7-time-decay-backtest` | exchange, price band and hours to close, our own marks to 12-20, asking price after fees | judged 12-21: 60 cells, 46 with enough questions, none passed |
| `2026-12-21-learn6-bets-why-study` | why those lost | a side won within 1 cent of its price in every band; the loss is the spread and the fee |
| `2026-12-22-outside2-class-history`, `-outside3-edge-check` | finer kinds; trading where a base rate differs | did not pass |
| `2026-12-08-favourite-longshot-bands-forward` | price band by family | open, read 2027-06-30 |
| `2026-12-02-live-scorecard-tier-test` | quotes wider than 10 cents | open, by 2027-06-30 |
| `2026-12-08-sig-08-longshot-by-category-horizon` | price correction by category and time left | open, to 2027-12-31 |
| `2026-12-26-bp4-weather-settlement-day-forward`, `2026-12-28-algo9-weather-morning-forward` | settlement day, hour of the write (our own chance) | open |

So family, price band and hours to close are asked already. New here: only prices with a known number on offer, and that number as a kind.

## 2. The rule, registered first

`2026-12-28-algo15-which-contracts-mispriced-history`. Twelve kinds: five families, three spans to the close, two price bands of the
dearer side, two sizes on offer. The first 60% of days pick the side, the rest check it once. Bought at the asking price with 100 or
more on offer, after the fee. A kind is read only with 300 contracts on 30 days. Holm over twelve.

- **Spread is not a kind.** The open test on wide quotes bars another spread threshold on these rows if it fails.
- **Number of traders is stored nowhere.**
- Polymarket is out: its listing gives no size.

## 3. The counts

Two reads, both in Actions, counts only. Which way a contract settled was dropped on the line that read it.

| Settled contracts | Contracts | Questions | Close days |
|---|---|---|---|
| With a daily mark, both exchanges | 153,736 | 62,906 | 29 |
| Of those, outside the two largest open tests (price bands, wide quotes), size unknown | 25,023 | 14,707 | 28 |
| Kalshi, asking price and 100 or more on offer on both sides | 304 | 100 | 20 |
| Of those, outside every open test we can list | **6** | 5 | 2 |

Of the 304, the price band test holds 268, the wide quote test 272, the last-day test 65 and the tests on trade tapes 88 (many are in several).

| Kind | Before leaving out open tests (contracts, days) | Allowed (contracts, days) |
|---|---|---|
| Sports | 182, 5 | 0, 0 |
| Economy | 23, 9 | 2, 1 |
| Weather | 1, 1 | 0, 0 |
| Crypto | 58, 7 | 3, 2 |
| Politics | 8, 5 | 0, 0 |
| Under 24 hours | 36, 4 | 6, 2 |
| 24 to 72 hours | 165, 14 | 0, 0 |
| 72 hours or more | 103, 14 | 0, 0 |
| Dearer side 50 to 75 cents | 171, 12 | 2, 2 |
| Dearer side 75 to 98 cents | 118, 16 | 4, 2 |
| Under 1,000 on offer | 179, 13 | 6, 2 |
| 1,000 or more on offer | 125, 17 | 0, 0 |

**Leaving out the open tests did not decide this.** Without that rule no kind reaches 300 contracts or 30 days either.

**Why the 25,023 were not read instead.** They have no size, which the brief asks for, and 28 days, not 30. Those with a stored
time were all first written down 6 to 24 hours before the close, a span the time-decay test has already read to 12-20. Lowering a bar after seeing the
counts would be choosing the test to fit the rows.

## 4. What this closes, and what it does not

- **Closed:** asking this of the rows stored up to 2026-12-28 under this entry. It is not run again.
- **Closed earlier, not by this round:** price band by hours to close on our marks to 12-20, after fees.
- **Not closed:** whether some kind of contract is priced wrong. Nothing here is evidence that prices are right.
- No kind survived, so no forward entry is drafted.

## 5. What would make it answerable

1. **Store the number on offer beside each daily mark.** The `bets` table already holds it (`bid_size`, `ask_size`) when the mark is
   written, so it needs two empty columns on `bet_marks` and no new request. Sizes cannot be filled in afterwards: each day without
   it is lost. Not built here: it is a change to what the site stores, outside this round's brief.
2. **Ask again after 2027-06-30** under a new entry, once the price band and wide quote tests have their verdicts.

## 6. Found on the way, not changed

The test ledger still says "not yet run" for `2026-12-20-bets7-time-decay-backtest` and `2026-12-20-bets7-history-v2-backtest`,
which were judged on 2026-12-21 (none passed; `research/bets9/audit.md`).

## Runs

- Counts before the registration: Actions run 52357293205 (`research/algo15/counts.mjs`).
- The study: Actions run 52361970945 (`research/algo15/study.mjs`), at the commit after the registration.

## After-deploy checks

1. The Tests list shows this entry as "too few to tell".
2. Nothing else: no route, table, job or page was added.

## Not verified

- The reading half of the study ran only on made-up contracts, since no kind opened. Its tests cover a real gap, a fair price and a
  gap that ends.
- Contracts held by forward tests in tables the export does not give (`bet_verdicts`, `bet_ladder_marks` and others) could not be
  left out, so even 6 is an upper bound.
- `2026-12-01-cheap-yes-forward`, still shown as running, was missing from the registered list of open tests. Its rows are nearly all
  inside the two largest ones. No outcome was read, so nothing leaked.
- "100 or more on offer" is the best price at one moment. Whether an order would have filled is not known.

## Changelog lines

- model: We tried to check whether one kind of Kalshi contract is priced wrong by more than its costs. Our own records cannot answer yet: too few contracts have a known number on offer, so no result was read.
