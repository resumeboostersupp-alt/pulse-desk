# Tests audit, round 3, fourth part: the sharp-rise tests on prices as they traded

2026-12-31. One entry was registered first, alone in its commit, with its expected answer and before any of its figures:
`2026-12-31-tests3e-sharp-rise-tests-on-traded-prices`. No older verdict, bar, date or stored file was changed, no live record was re-scored and no open test was read.

## The answer for the owner

- **No verdict a visitor sees is wrong.** Every test that passed still passes and every test that failed still fails.
- **The one at risk holds.** Explosive v3's +25% chance still passes on prices as they really traded: its gain over the old score is t 3.64 (was 3.68), and its slope is 0.813 (was 0.808; 0.80 is the floor).
- **The old score's own fault was real but small.** One of its conditions is the share price itself, and saved prices are changed by later splits. v2, v3 and the selling rules all rest on that score.
- **The lists look a little riskier than we said.** The old score's 20 highest fell 25% within 10 sessions 12.6% of the time, not 11.3%. For v3's 20 it is 13.3%, not 12.4%. The pages now show both.
- Only family 1 was done. The drivers, models5-b and catalyst studies are left for tests3-f: this Mac was short of memory and shared, and they would have made the round long.

## Both figures for every study

Run as published, the copy gave back every stored results file to the last digit, apart from time stamps. Two of them (v2, the selling rules) needed the list of stocks as it was then: 12 preferred shares and notes left it on 20 December.
None of the 53 fits v2 and v3 make (their one shared fit) differs from a steady fit by more than 0.0000001 in any weight, so no fit here ran away.

| Study | Published | On traded prices | Reading |
|---|---|---|---|
| Most shorted stocks, next 10 sessions against the average | −0.12% (t −0.7) | −0.13% (t −0.8) | fails, stands |
| Gaps up on heavy volume against light, next 5 sessions | +0.06% (t 0.2) | +0.17% (t 0.5) | fails, stands |
| Biggest one-day jumps, next 21 sessions | +0.37% (t 0.5) | +0.41% (t 0.6) | fails, stands |
| v1's 20 highest: rose 25% / fell 25% within 10 | 16.7% / 11.3% | 16.9% / 12.6% | |
| v2, +25%: gain over v1 | t 0.08 | t 0.12 | not better, stands |
| v2, +50% within 20 / within 60 | no new sign / not better | same | stands |
| v3, +25%: gain over v1, slope | t 3.68, 0.808 | t 3.64, 0.813 | **passed, stands** |
| ... its 20 highest rose 25% / fell 25% | 20.1% / 12.4% | 19.7% / 13.3% | |
| v3, +50% within 20 | t 1.56 | t 1.49 | not better, stands |
| v3, +50% within 60 | no new sign | one sign joins (the year's big winner), t −1.44 | still a no |
| Boosted trees against their rival, three targets | t 3.24 / 2.71 / 3.65 | t 2.98 / 2.60 / 3.52 | beat it, stands |
| Telling rises from falls | no filter | no filter | stands |
| Holding the score's later-half picks 60 sessions | +11.1% (all stocks +3.6%) | +10.5% (all stocks +3.7%) | |
| ... four selling rules against holding | −5.7 to −7.0 points | −4.9 to −6.4 points | none better, stands |
| The score's top tenth: rose 50% / fell 40% | 27.7% / 18.3% | 27.5% / 18.4% | 3.4 times as often as all stocks (8.0%) |
| Figures at the top of a stock page, 20 cells | none passed | none passed (largest t 3.6, average +0.66%) | stands |
| Squeeze score against stocks that swing as much | +1.25%, t 2.28 and 1.83 | +1.21%, t 2.47 and 1.74 | no edge (2.3 needed in both), stands |

- Who leaves and joins: 750 and 6 of 279,377 stock-days; 199 and 173 of the selling study's 13,243 later-half picks.
- What must not move did not: the coin test, the coins and futures tests' figures and the earnings-drift test.
- In the reruns three signs read differently, all for +50% within 60: two go from "not carried" to "not repeated", and the year's big winner is now confirmed. It does not make v3 better there.

## Expected, and what came

- **Right:** no reading of part 1 changes; the four signs stay confirmed; v3's gain above t 2; the trees; no filter; no selling rule; holding under 11.1%; the lowest price fifth keeps the most sharp rises (18.1%); none of the header's readings; no squeeze edge.
- **Even bet:** v3's slope staying above 0.80. It rose a little.
- **Wrong:** I expected v1's top 20 to rise 25% in 15% to 16.7% of cases (70% sure). It was 16.9%. I expected part 1's effects to move by less than 0.001. The gap test moved by 0.0011.

## The two programs

- `second/round3e_rise.py` with `round3d_fit.c` agrees on the lists (741 of the 750 leaving and all 6 joining; every one of the 199 and 173 picks) and gives the same answer on every test both work out.
- **They differ on 30 smaller figures: 16 as published, 14 on traded prices.** I looked for the cause, which was not registered. The site's calendar takes 9 January 2025 for a session, but the market was closed. So one of 94 dates is 13 January there and 14 January in the second program.
  With that one date set the site's way, all 14 on traded prices go away and 15 of the 16 as published. Neither is picked.
- **What that date does:** by the true calendar one more sign, relative strength picking up, is confirmed for v3's +25%, and v3's gain is t 3.50 with four signs in place of 3.64 with three. v3 passes both ways. As published, v2's +25% slope is 0.7999 by the true calendar and 0.802 by ours; v2 fails either way.
- The one left: the squeeze score's extra rise in the second half, before traded prices, is 1.39% and 1.28%. No bar turns on it, and I did not find its cause.
- Planted mistakes, and the registered limits each one broke, counting only figures that did not already differ: factors turned over 98 (all four lists among them), outcomes one session late 104, the score's price condition left on saved prices 36 (the picks' lists among them).
- In the first program only: the other signs, the trees, the stage record, the shuffled checks and the random stand-ins.

## Changelog lines

- fix: The sharp-rise tests were run again on prices as they really traded, because later share splits change saved prices. Every test that passed still passes, and every one that failed still fails. The pages now show both figures.
- fix: The stocks our sharp-rise lists rank highest fell hard a little more often than we said: 13.3% of the newest list's top 20 lost 25% within 10 sessions, not 12.4%.
- fix: The score behind the sharp-rise list uses the share price as one of its signs. Read on real past prices, its top tenth still rose 50% about 3.4 times as often as all stocks, and it still fell hard more often too.

## After the deploy

1. Sharp-rise research, the three stock tests (H1, H5, H6): a line that starts "Run again on prices as they really traded".
2. Explosive v2, under the title: "v1's 20 highest rose 25% within 10 sessions 16.9% of the time (was 16.7%)".
3. Explosive round 3: "Its +25% chance still passes, and still nothing tells the coming rises from the coming falls".
4. The selling rules: "holding the later half's picks made +10.5% on average (was +11.1%)".
5. The sharp-rise study's limits, and "How this test works" under its forward test: "One part of this score is the share price".
6. A stock page, "The numbers behind this" at the top: "still none of the 20 readings passed".
7. Squeeze, "How far to trust it": "the extra rise over stocks that swing as much was +1.21% (was +1.25%)".
8. Tests list: one new row, "Correction, history".

## Not verified

- The live pages were not opened, so what a visitor sees is read from the code and the stored files.
- The score's weights were fitted on saved prices and stay so. Only what they are fed was mended.
- Today's listings only: companies that failed are missing from every study here. A split our price store does not list stays wrong.
