# buytest2: one bench for every BUY

Registered: `2026-12-30-buytest2-bench-check` (did not pass), `2026-12-30-buytest2-bench-check-v2` (passed), `2026-12-30-buytest2-open-test-cautions` (descriptive). Rules: [bench-rules.md](bench-rules.md). Stored runs: `round2-first.json`, `round2.json`, `round2-cautions.json`.

## For the owner

Until now each test of a BUY did its own sums, and some of them used prices nobody could have paid. There is now one shared way to do them. You give it a rule; it shows the rule only what was known at the time, buys at the next price a person could get, takes off trading costs, and compares the result with SPY, with similar stocks and with cash. We checked it on made-up markets where we knew the answer. It cried "winner" about 4 times in 100 when there was none, and found real leads as often as it said it would. A second program, written separately from the same page of rules, agreed on every one of 18,000 trades. The first version failed that check on one trade, so we mended the rules and ran it again on new data. This proves the counting. It does not make any BUY better, and no past verdict changed.

We also measured 19 live tests that worried us. The largest problem is in three tests that count the best price in the following weeks as if one could have sold there: that reads 13 to 25 points too well. One that starts before the news reads up to 5 points too well. Most of the others are off by under 1 point. Seven cannot be measured with what we store. Each of the 19 now carries a plain line saying so in the Tests list.

## The check, line by line

1 and 2. Share of 1,000 made-up worlds called a yes:

| Sessions | Planted lead, points | Bar | First run | Second run (new seeds) |
|---|---|---|---:|---:|
| 250 | 0 | at most 6.5% | 3.4% | 3.8% |
| 250 | 1 | at least 22% (stated 27%) | 33.5% | 32.1% |
| 250 | 2 | at least 63% (stated 68%) | 80.7% | 77.4% |
| 250 | 3 | at least 89% (stated 94%) | 98.0% | 96.3% |
| 500 | 0 | at most 6.5% | 3.8% | 4.2% |
| 500 | 1 | at least 47% (stated 52%) | 55.7% | 56.2% |
| 500 | 2 | at least 91% (stated 96%) | 97.3% | 97.6% |
| 500 | 3 | at least 95% (stated 100%) | 100.0% | 100.0% |
| 500 | none, before costs | at most 5% | 0.5% | 0.4% |
| 1250 | 0 | at most 6.5% | 3.6% | 4.1% |
| 1250 | 1 | at least 84% (stated 89%) | 90.9% | 90.7% |
| 1250 | 2 | at least 95% (stated 100%) | 100.0% | 100.0% |
| 1250 | 3 | at least 95% (stated 100%) | 100.0% | 100.0% |

It finds one year's leads more often than stated because the formula used beforehand is rough with so few separate stretches. The false-yes share stays under 5% there.

3. The 20 planted mistakes, each caught by the test of the same number in `src/lib/buytest/bench.test.ts`:

| | Test |
|---|---|
| 1 | a jump every night after a call: the gone close would have made 1%, the bench makes 0 less costs |
| 2 | seen two minutes before the open: the next session's open |
| 3 | a call written after the price it asks for is refused and counted |
| 4 | a stored 2 for 1 split gives no loss or gain; a 1 for 20 with none stored is left out and counted |
| 5 | a $3 stock that later merged its shares is a $3 stock |
| 6 | one name in ten stops at 40% of its price: kept at the last trade, shown again at nothing, none dropped |
| 7 | a halt on the first session buys at the next trade; on the last it sells at the next trade, and says so; six sessions without one is no purchase |
| 8 | a fund that pays 1% a month: refused without its dividends, ahead by what it paid with them |
| 9 | SPY with dividends in its prices beside a stock without is refused |
| 10 | a stock that opens 30% under where it was bought, with a stop at 10%, loses 30% |
| 11 | a day that holds both the stop and the target counts as the stop |
| 12 | a joined commodity chart that jumps 5% at the change of contract: 0 from the jump, one more cost |
| 13 | a lead of 0.6% on a stock that trades $1M a day is gone after costs |
| 14 | forty copies of one stock on 30 days are 30 cases, not 1,200 |
| 15 | like names are the bench's own, from what was known; a list made with later prices is refused |
| 16 | a bet pays the asking price, for the shares on offer; half a pair is no pair |
| 17 | an order left at a price is not filled by trades at that price |
| 18 | a bet that pays 1% after 60 days is behind cash when bills pay 7% |
| 19 | a rule that picks at random makes 0 less costs, and is called ahead no more often than stated |
| 20 | a true lead of 3 points is found, and the mean is what was planted |

The tests of 19 and 20 are small copies; the 1,000-world runs are the table above. Three more tests cover a strategy that looks ahead, counts that must add up, and the error itself.

4. The second program (`research/buytest/second/bench.py`) on 300 rough worlds of 60 calls. First run: 1 of 18,000 differed, in the reason only ("not over" against "not started"). The rules page had not said that rows after the last known day may not be looked at. Second run: 0 of 18,000.

5. Two judged strategies, both programs: 0 differences on 10,179 BUY calls and 292 results-day calls (samples: every strict call, every tenth plain one, every third results call in three stretches).

**DID NOT PASS on the first entry, PASSED on the second.** No bar moved between them. The second is the weaker evidence, since it was written knowing how the first went; the worlds were new.

## The judged strategies, priced again

They keep their verdicts (both: did not pass). Points:

| | Published way | Bench | Why |
|---|---:|---:|---|
| Plain stock BUY, 20 sessions, over SPY after costs | -1.09 | -1.28 | start at the next open -0.05, cost by dollars traded -0.14 |
| Strict stock BUY, the same | -0.93 | -1.00 | start at the next open -0.07, cost by dollars traded -0.00 |
| After results, 21 sessions, over SPY, one mean over calls, before costs | 0.10 | 0.10 | on the 95,314 calls both price: no difference at all |
| The same, over like stocks, on the 78,271 calls with both | 0.22 | -0.07 | all of it is which stocks count as alike. One known difference: the study left out any with results of its own within 20 sessions, the bench does not. How much that one explains was not measured |

The entry expected every move to be under 0.2 points. That held against SPY and **missed for like stocks (0.29 points)**. So "ahead of like stocks" depends on who counts as alike. A study around a dated event should hand the bench its own list, chosen from what was known then.

## The 19 open tests

Points by which the test's way reads better than a person could have done, on past stand-in trades to 2026-12-01. Differences only. No row of an open test was read; no entry, bar, date or judge changed.

| Test | Stand-in | Points | Where from (largest) |
|---|---|---|---|
| 2026-12-20-screener2-wide-indicator-forward | the same rule's past BUY readings on kept stocks trading $1M to $20M a day | 0.3 (over 20) | start 0, cost 0.3, way out 0.  |
| 2026-12-22-ratings6-lag-short-forward | the fifth of kept stocks that did worst over six months, sold short | 0.1 (over 60) | start 0, cost 0.1, way out 0. Priced over 60 sessions, not its 120, because dividends are not stored for these stocks. What a short seller pays to borrow the shares, and in dividends, is not in this figure. |
| 2026-12-02-cheap-growth-forward | every kept stock from $1 to $10 trading $1M a day or more | 25 (over 60) | start 0.1, cost 0.9, way out 24.  |
| 2026-12-07-cheap-accel-forward | every kept stock from $1 to $10 trading $1M a day or more | 12.6 / 25 (over 20 / 60) | start 0.1, cost 0.9, way out 24.  |
| 2026-12-13-under10-setup-forward | every kept stock from $1 to $10 trading $1M a day or more | 0.5 / 0.5 (over 20 / 60) | start 0.1, cost 0.4, way out 0.  |
| 2026-12-05-breakout-rules-forward | kept stocks closing at a 60-session high | 16.4 (over 60) | start 0.1, cost 0.7, way out 15.6. Its coins and commodities are not in this figure. |
| 2026-12-07-buying-windows-forward | kept stocks closing at a 60-session high, held 20 sessions | 0.7 (over 20) | start 0.1, cost 0.7, way out 0. Its funds, coins and commodities are not in this figure. |
| 2026-12-07-news-press-events-forward | company news filings of kept stocks, from the close of the filing's day | 0.9 / 0.9 / 0.9 (over 1 / 5 / 20) | start 0.1, cost 0.8, way out 0.  |
| 2026-12-14-sentiment4-event-study | company news filings of kept stocks that rose on the filing's day, as good news that agrees with the jump | 4.9 / 4.8 / 4.8 (over 1 / 5 / 20) | start 4.3, cost 0.6, way out 0. A headline that did not move the price would add less, so this is the high side. |
| 2026-12-14-media6-entity-features-forward | company news filings of kept stocks that opened higher the next day, as a good reading that agrees with the move | 1.6 (over 5) | start 1.1, cost 0.6, way out 0. A reading that did not move the price would add less, so this is the high side. |
| 2026-12-07-drivers-readings-forward | every kept stock from $1 to $10 trading $1M a day or more | 0.5 / 0.5 (over 5 / 20) | start 0.1, cost 0.4, way out 0.  |
| 2026-12-02-options-unusual-forward | kept stocks trading $50M a day or more that rose on twice their usual volume | 0.6 (over 5) | start 0, cost 0.5, way out 0. Past option volumes are not stored, so share volume stands in. |
| 2026-12-20-media7-pdufa-runup-forward | | cannot be measured yet | The drug makers whose shares halted or vanished before a decision are not in the stored prices, and they are where the loss is. |
| 2026-12-07-commodity-shock-headlines-forward | | cannot be measured yet | Prices by contract are not stored, so the jump when one contract replaces another cannot be taken out. |
| 2026-12-12-shortage-tightness-forward | | cannot be measured yet | Prices by contract are not stored, so the jump when one contract replaces another cannot be taken out. |
| 2026-12-07-explosive-direction-commodity-forward | | cannot be measured yet | Prices by contract are not stored, so the jump when one contract replaces another cannot be taken out. |
| 2026-12-07-crypto-dev-forward | | cannot be measured yet | Past prices of the coins it flags, and of coins that died, are not stored. |
| 2026-12-12-bestbets-lockin-forward | | cannot be measured yet | How many shares were on offer on both sides at one moment is not stored for past pairs. |
| 2026-12-19-bets6-ladder-forward | | cannot be measured yet | How many shares were on offer on both sides at one moment is not stored for past pairs. |

Against what was expected: the gone close is under 0.2 points on average, as expected, though half of single trades move by about 0.6 either way. Missing costs came to 0.1 to 0.9, less than the 0.5 to 1.5 expected. The best close was expected to add over 5 and added 12 to 24. Starting before the news was expected to add 1 to 3 and added 1.1 and 4.3 on stocks picked because the price agreed, which is the high side by design.

Round 1 marked all 19 "could decide it" by reading the rules. By these figures the gone close alone rarely would.

## How to run it

- A new idea: `node --experimental-strip-types scripts/bench.mjs <strategy.mjs> <kept charts dir>`. Its register entry comes first. It refuses a strategy whose past calls change when later prices are changed.
- The check: `scripts/buytest2-worlds.mjs part ...` for each case (13 jobs on GitHub, under four minutes each), then `join`.

## What it does not cover

- **Coins, commodities, currencies, bets:** the rules are built and tested on made-up cases (`bench-other.ts`), and were run on no stored history. Missing: prices by contract, interest on currency pairs, coins that died, sizes on offer for past bets. The second program has these parts too, but the two were not compared on them.
- **Companies that are gone.** A run on past dates can turn a rule down; it can never prove one.
- **Shares traded.** Where they are not held or not relied on, cost goes by price alone and every call says "size not known". The results study was priced again with the same usual dollars it was judged on.
- **Dividends.** Holds over 63 sessions are refused without them.
- Real spreads, and the bid and ask of the moment.

## Changed after the page was registered

Before the first run: calls with no price before them or on a halted day are refused; a stock bought at a close is held at least to the next session; when like names count; no error from too few stretches. After it (second entry): no row after the last known day is looked at; what to do where sizes are not held. Both lists are in bench-rules.md.

## Not verified, and left out as low value

- The seven hours between a close and its list was not measured again.
- The stand-ins are not the tests' own picks. Their figures say how large a difference is, not what to take off a result.
- Left out: a chart of the cautions; a separate page for the bench; the bench as a scheduled job (nothing would read it).

## Next round

Move each new BUY study onto `runBench`; let a study hand in its own like names; compare the two programs on `bench-other`; store contract names and sizes on offer from now on, so the seven can be measured.

## Owner decisions

None.

## Changelog lines

- feature: 19 live tests in the Tests list now say how far their way of counting is from what a person could really have done. Three count the best price in the weeks after, which on past trades looks 13 to 25 points too good. No test was changed.
- model: New BUY ideas can now be tested one way: the next price you could get, trading costs taken off, compared with SPY. On made-up markets with nothing to find, it cried winner about 4 times in 100. This checks our counting; it does not make any BUY better.
