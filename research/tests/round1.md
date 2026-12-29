# Tests audit, round 1 of 10: what we ask

2026-12-29. 685 register entries, all read. The list is `ledger-of-checks.json` (built by `build.ts`), one row an entry. Fields marked "hand" are one reader's answer; "words" are patterns over the entry's text and are empty where it says nothing; the rest is read from the register, the test ledger and the code. No outcome of an open test was read, and no verdict, bar or date was changed.

## The answer for the owner

Most of our tests ask a fair question, but few ask yours: "if I act on this, do I end up ahead?" Of 685 entries, 191 are rules or records too thin to answer anything, 225 can answer the question they ask, and 269 answer it only in part. The usual reasons are that a past result leaves out companies that failed, or that a new version of our chance is compared with our own old chance and not with the price. None of the 21 tests marked "passed" says that something we show beats SPY, or a bet's price, after costs. The pages already say "not a proven edge" beside every BUY, and that is right. One fault mattered: the BUY we show on stocks took its word from the test of an older rule, so a pass there, possible from mid April 2027, would have turned our present BUY plain without its own test passing. Coins, futures and currencies had the same fault and have no test at all. That is mended, and no word on a page changed today.

## Findings

1. **The stock BUY read another rule's test.** Shown since 28 December: the stricter rule. Its word was decided by the older rule's record. Mended in `tests1-b.mbox`.
2. **Coins, futures, FX and funds have no test of their BUY.** The entry they pointed to says coins and futures are "recorded and described, not judged". Mended: those words cannot turn plain, and the Crypto and Commodities lists no longer quote the stock record.
3. **"Weather corrected chance" on Proof cited the wrong live record** (`holds-up.ts`, `leaderboard.ts`). The record beside it, 2026-12-02-weather-forward-nbm, judges the official forecasts, not our correction. Mended in `tests1-b.mbox`: both now cite 2026-12-14-weather-correction-cli-forward, say it is judged once on 2027-04-07, and name the baseline its tests use, the uncorrected forecast. No verdict changed. Still true, and not on the page: the old pass was on a different source of station readings, which the site no longer uses.
4. **Four of the eight signals on Today's board read "no edge" after costs** in the site's own edge table, though each passed its test on another question: a move, or a return before costs. The page says this itself and folds them under "Context, not picks". Nothing wrong here.
5. **Best buys and Opportunities show one list and keep a record of another.** The page lists the stricter rule's names, the record the older rule's. Both pages now say so plainly (`tests1-c.mbox`). When those records are judged in 2027 their verdict is about the older list.
6. **Running averages were shown before the day** on the Kalshi and Polymarket cards ("+x cents a share so far"). Mended in `tests1-c.mbox`: a count stands there until the test is judged. The same went from the bets rows of the report card, the ladder and history lines, the outside-source and story-lean lines, and the "worse than its prices so far" filter, which now acts only on a judged failure.
7. **2026-12-25-models3 mean-of-three weather chance cannot be judged as written**: its judge reads each contract's first row, which never carries that chance. algo21 has the ending tests.
8. **Rules read "not yet run" in the list of tests** (for example #358, #359, #405, #406 by position). They are repairs, not tests waiting for a run.
9. **Eleven baselines on the Track record did not match a test their row cites.** Mended in `tests1-c.mbox`: each row names what its live test compares with, and beside it what its past test did where that differs. Squeeze chances now say "squeeze version 1". The revenue growth row now cites the record its live figure comes from. The list of known mismatches is gone, so any new one fails.

## Where a pass of one test would change something it did not test

Closed in `tests1-b`: the weather correction's status on Proof; the word on every stock board, on funds, coins, futures and FX; ladder bets, history bets and our own chance on Kalshi and Polymarket, which would have turned plain on the pass of 2026-12-14-bets5-verdict-forward; the full-strength badge on Today for a stock named by another rule; the "turned ..." notification for a fund.

Closed in `tests1-c`: the "passed" chip on Screen everything (no screen's test asked "up or down?", so none can turn it); the chip over the Kalshi and Polymarket lists (it needs every picking test there); "Named by a rule whose test passed" beside a stock BUY; the report card's "On the boards" words, which now follow the badge; labels that count stocks and funds together, which will say both words once they differ.

Left as they are, on purpose:

| Where | Why |
|---|---|
| Best buys order (`screener-best.ts`) | It is the registered order. The page now says what lifts a name, and that a lift is not a test of the BUY shown. |
| Best bets and Picks weights: 1 for a family whose own test passed, 0.25 before | 2026-12-08-picks-bets-forward fixes them for Picks. The five 2026-12-12-bestbets entries record the Best bets list "exactly as shown" by version 1 of its rule, so a changed weight would be a new entry. |
| Today's board | Two signals sit beside a forward record that tests something else; the code marks both as not deciding. |

## What we do not ask, by how much it matters

1. Does the stock BUY we show make more than SPY after costs? Asked, but the first answer is 2028-01-31.
2. Does acting on our Weather or Props chance make money after fees? Asked, first on 2027-03-31 and 2027-02-17. Until then the price has been closer than we are.
3. Do the coin, commodity and currency readings beat holding the asset, after costs? Not asked.
4. Does the Explosive list, or Under $10, beat SPY? Not asked. They are tested for the size of a move.
5. What did the past stock results look like with failed companies in? Bounded (2026-12-27-buys3-failed-companies-bound), not answered, because their prices are not stored.
6. About fifteen running tests ask whether a new version beats our old chance. A pass would not say it beats the price.
7. Is the chance a company beats forecasts still right on new reports? No live record.
8. Is the middle of the 12-month range any good? Not tested, and the page says so.
9. Funds on the site keep the older rule and have no test.

sig21's map (`research/sig21/strategy-map.md`) holds the market-by-strategy gaps; it is not repeated here.

## The order for rounds 2 to 10

| Round | Check first | Stored rows |
|---|---|---|
| 2 Only what was known | 2026-12-27-buys1-strict-buy-forward (first session 2027-01-04), the older stock record, Undervalued's monthly list, Weather and Props first rows | `estimates` kinds signals1-day, screener2-wide-day, value1-month, crowd (`made_at` against `due_at`); `screener_rows`; `value_rows` |
| 3 The right answer key | Weather settlements by station and local day, voided and tied bets, splits and dividends in stock labels. At least 300 worked out apart, leaving out contracts an open test holds | `bet_results`, `climate_reports`, `closes_daily`, `universe_bars` |
| 4 A fair comparison | 2026-12-28-bp13 after-fee entries, 2026-12-14-bets5-verdict-forward, the older-chance challengers | `bet_ticks`, `bet_marks`, `bet_verdicts`, crowd rows |
| 5 The arithmetic of luck | seq-v1 looks, the 20-session block judge of the strict BUY, the whole-register correction | made-up series only |
| 6 Passed and shown | The 21 passed and 35 passed in part, weather correction first | the committed results files and the caches they name |
| 7 Failed unfairly | 2026-12-27-buys1-strict-buy-history, 2026-12-14-learn1-wl-model-history, the 14 void entries | learn export, results files |
| 8 Is it the one we tested | Strict BUY (`buys1/strict.ts` against `buys6/shown.ts`), our Weather and Props chances, Best buys order | kv strict days, crowd rows |
| 9 What the page says | finding 5, then every row of `shown-claims.json` | the page code |
| 10 The whole line, blind | One stock BUY, one Weather and one Props chance, from source to verdict | all of the above |

## Changelog lines

- A stock's BUY now waits for the test of the very rule that picks it. Before, an older rule's test could have made it look proven. No word on a page changed today.
- Coins, commodities, currencies and funds say plainly that no test judges their readings yet. The Crypto and Commodities lists no longer quote a record that was about stocks.
- Proof's line on our weather correction now names the correction's own live test, judged on 2027-04-07. Before, it showed the count of a different record.
- Kalshi and Polymarket cards no longer show how a test is doing before it is judged. They show how many bets are graded.
- A "passed" chip now stands only beside what its test judged. A test of how big a move is can no longer mark a list as passed for which way it goes.
- Best buys says what lifts a name to the top, and both it and Opportunities say that the list being recorded is the older rule's.
- The Track record names the right yardstick for every model, and says that the weather correction's past test read an older source of station readings.
- Every one of our 685 tests now has a plain question beside it and an honest answer on whether it can settle that question.

## Not verified, and skipped

- No stored row was read and nothing was recomputed: that is rounds 2 to 8.
- `shown` can miss an entry a page reaches only through a results file. Round 9 reads the pages.
- Side, span and unit are missing for many entries whose text gives them in no fixed form.
- Skipped as low value: renaming the older entries that read "not yet run", and a page for this list.
