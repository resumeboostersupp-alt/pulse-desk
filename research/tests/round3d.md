# Tests audit, round 3, third part: a fit that ran away, and the squeeze tests on prices as they traded

2026-12-31. Two entries were registered first, each alone in its commit, with its expected answer and before any of its figures:
`2026-12-31-tests3d-squeeze-tests-with-a-steady-fit-and-traded-prices` and `2026-12-31-tests3d-bollinger-squeeze-tests-on-traded-prices`.
No older verdict, bar, date or stored file was changed, no live record was re-scored and no open test was read.

## The answer for the owner

- **Nothing a visitor sees today rests on a broken fit.** Every model's last month, the one whose weights the live pages use, is sound.
- **Some past months were broken.** The fit behind several squeeze tests takes full steps and can run away. When it does, nearly every stock gets a chance of zero.
  It broke in one month (April 2025) of squeeze-v2's +25% chance, of the combined chance and of the rival squeeze-v3 is measured against. In the test of a 25% move either way it broke in 31 of 44 months.
- **No verdict moves.** With a steady fit, and then on prices as they really traded, every test that passed still passes and every test that failed still fails.
- The combined chance is the closest: t 2.21 as published, 2.16 mended, 2.18 on traded prices, with 2 needed.
- The big-move test's failure was partly the fault's doing: t 0.19 as published, 1.64 mended, 1.87 on traded prices. It needed 2.24, so it still did not pass.
- No new version of any model is proposed: no live weight is broken, and the mended big-move model does not clear its bar.

## The fit, script by script

`fitLogisticMulti` in `src/lib/squeeze-v2.ts`. Every fit of every published run was made again in a scratch copy with a check on each; the copies gave back every published results file, apart from the time stamp.

| Script | Fits | Broken | Which | Live weights |
|---|---|---|---|---|
| squeeze-v2 | 344 | 1 | +25% within 10, April 2025 | sound (October 2026) |
| squeeze-v3 | 270 | 1 | not its own: squeeze-v2 fitted again as its rival, April 2025 | sound (November 2026) |
| squeeze-rebuilt | 90 | 0 | | sound (November 2026) |
| picks-models, combined chance | 132 | 3 | the model, its rival and its shuffled check, April 2025 | sound (October 2026) |
| models3, 25% move either way | 352 | 67 | the model in 31 of 44 months (August 2023, then February 2024 to July 2026), its rise-only part 28, its fall-only part 7, the combined chance 1 | sound (October 2026), and no chance is shown |
| squeeze-v1, its own one-input fit | 868, and 176 inside v2 | 0 | | sound |

The safer fit is `src/lib/tests3/steady-fit.ts`: it halves a step that makes the error grow, and says so when it does not settle instead of giving weights. It is for new entries only. The old one is untouched, because published figures rest on it.
In the reruns every fit settled. "Shorter step" was needed at least once in 37 of 344 (v2), 7 of 270 (v3), 0 of 90 (rebuilt), 33 of 132 (combined) and 332 of 352 (big move). Most of those are only a last tiny step near the answer, not a broken fit.

## Both figures for every study

"Mended" is the published rule with the steady fit. "Traded" is mended, with every price line read on the price as it traded.

| Study | Published | Mended | Traded | Reading |
|---|---|---|---|---|
| Squeeze-v1, six passing arms of eight | passed | not refitted: its fit was sound | passed | stands |
| Squeeze-v2, +10% within 5: gain over v1 | t 3.94, slope 0.745 | same | t 3.90, slope 0.742 | did not pass, stands |
| ... +25% within 10 | t 7.17 | **t 7.26** | t 7.07 | passed, stands |
| ... +50% within 20 | t 5.35 | same | t 5.26, slope 0.93 | passed, stands |
| ... −10% within 5 | t 6.68 | same | t 6.51 | passed, stands |
| Squeeze-v3, chance of +25%: gain over v2 | t 4.05 | t 4.06 | t 4.23 | passed, stands |
| ... which way: sorting skill (AUC) | 0.531 | same | 0.510 | did not pass, stands |
| Rebuilt score: "likely" stocks rose 25% / any stock | 7.5% / 2.6% | same | 7.5% / 2.6% | passed against all stocks, stands |
| ... fell 25% / any stock | 4.5% / 1.7% | same | 4.1% / 1.6% | |
| Combined chance: gain over v2 | t 2.21 | **t 2.16** | t 2.18 | passed by very little, stands |
| ... does it depend on the market? | too few to tell | same | same | stands |
| 25% move either way: gain over recent swing | t 0.19 | **t 1.64** | t 1.87 | did not pass (2.24 needed), stands |
| Bollinger squeeze: later moves larger by, 5 / 10 / 20 sessions | 26% / 28% / 31% | no fit in it | 26% / 28% / 31% | passed, stands |
| ... break upward with the trend, per week against SPY after costs | −0.83% (t −2.5) | | −0.83% (t −2.5) | did not pass, stands |
| ... the same on 1.5 times the volume | −0.47% (t −1.0) | | −0.45% (t −1.0) | no edge, stands |

- Who leaves and joins: squeeze tests 914 and 8 of 322,641 rows; Bollinger tests 2,831 and 395 of 1,468,457 stock-days.
- This settles tests3-c's open difference on "+50% within 20". Its two programs differed because the site's fit broke on the changed rows. With the steady fit both pass (t 5.26 and slope 0.93 in the site's rules). Both older figures stay on the page.

## Expected, and what came

- **Right:** squeeze-v2 and the rebuilt score as written; v3 still passes; the combined chance still clears; the regime check stays too few to tell; no bar moves on traded prices; every Bollinger answer.
- **Wrong:** I expected the big-move model to clear 2.24 once mended (70% sure). It reached 1.64. I expected v3's gain to fall a little when its rival was mended and on traded prices. It rose a little both times.
  I expected 0.1% to 1.5% of the Bollinger stock-days to join. It was 0.03%.

## The two programs

- Entry 1 (`second/round3d_squeeze.py` with `round3d_fit.c`): agrees within every limit but one, on the row names too (904 of 914 leaving rows the same, all 8 joining).
  **The one difference:** the rebuilt score's second-half t, before traded prices, is 5.06 in the site's rules and 4.58 in the second program. The bar is 2, so both pass. It comes from two dates in September 2026 with
  about 15 "likely" stocks each, where 2 or 3 stocks sit on the line between likely and unlikely. Neither is picked. On traded prices the two agree.
- Entry 2 (`second/round3d_bands.py`): agrees on every figure and every name, to the last digit where I compared them by eye.
- Planted mistakes, and the registered limits each one broke: entry 1, the old full steps put back 5, factors turned over 9 (both lists of names among them), outcomes one session late 29. Entry 2, factors turned over 7 (both lists), no cost 8, a buy one session late 8.
- The second program's fit stopped with an error when the old full steps were put back, so I changed that one planted path to keep the last weights. The honest path did not change.
- In the first program only: squeeze-v1, squeeze-v3's direction part, the regime check, the shuffled checks and the random stand-ins.

## Found on the way

- The squeeze scripts' own trading calendar misses the market's closing on 9 January 2025, so one of 89 dates is 13 January in the site's scripts and 14 January in the second program. It changes no reading. This is the known limit written at the top of the site's calendar (a day of mourning can not be worked out ahead), so nothing new to mend.

## Studies that can not be run again

Ten results files now carry their own words in `src/lib/tests2/price-basis.ts`: the price file they read was not kept (learn2, learn3, learn3-c, learn5 and its robust run, learn6, ratings5, ratings6, buys4, and buys1's 47 splits).
The second arm of wl-challenger is in the same place; its first arm can be run.

## Changelog lines

- fix: The math behind some past squeeze tests failed in a few months and gave nearly every stock a chance of zero. We ran those tests again with a steadier method. No result changed, and the chances shown today were never touched by the fault.
- fix: The past test of a 25% move either way was the worst hit: its math failed in 31 of 44 months. Run again, it does better but still does not pass, so no chance is shown.
- fix: The squeeze tests were run again on prices as they really traded. Every test that passed still passes, and every one that failed still fails. The pages now show both figures.
- fix: The tight Bollinger band tests were run again on prices as they really traded. Moves after a quiet spell were still 26% to 31% larger than usual, and buying the break upward still did not beat SPY.
- data: Ten past studies can not be run again, because the price file they read was not kept. Our records now say so.

## After the deploy

1. Squeeze, "Squeeze-v2: what the history test found": a new paragraph that starts "In one past month (April 2025) the math behind the +25% chance failed".
2. Squeeze, the +25% chance's hover text: "Its rival, squeeze-v2, was worked out wrongly for one past month".
3. Squeeze, "How far to trust it": "Run again on prices as they really traded: a "likely" stock rose 25% 7.5% of the time (was 7.5%)".
4. Picks, under the combined chance's chart: "Mended, its gain is t 2.16". In "Three new model tests": "The math of this test failed in 31 of its 44 months".
5. Swing setups, tightest Bollinger bands: "With its $5 line read on prices as they really traded" and "With the $5 line read on prices as they really traded, buying these breaks made −0.45%".
6. Tests list: two new rows, "Correction, history", with those figures.

## Not run, and why

- swing2, first on the list: the published script holds about 300,000 rows by every input at once and asks for 12 GB of memory. It can not run on an 8 GB Mac. It needs a trimmed path, proved against the published figure first. It is its own round.
- explosive v1 to v3, m8, exploder-exits, ticker-header, drivers, drivers-readings, models5-b, catalyst-study, wl-challenger's first arm, edge-ledger, buys12: not started. 14 results files still stand on prices later splits had changed.

## Not verified

- The live pages were not opened, so what a visitor sees is read from the code and the stored files.
- Today's listings only: companies that failed are missing from every study here. A split our price store does not list stays wrong.
