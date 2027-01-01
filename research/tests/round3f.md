# Tests audit, round 3, fifth part: earnings reports and the Drivers card's readings on prices as they traded

2027-01-01. Two entries were registered first, each alone in its commit, with the expected answers and before any figure:
`2026-12-31-tests3f-catalyst-study-on-traded-prices` and `2026-12-31-tests3f-drivers-tests-on-traded-prices`.
No older verdict, bar, date or stored file was changed, no live record was re-scored and no open test was read.

**Only half of the second entry was run.** The Drivers card's seven readings are done. The combined drivers model is not: see "Not run".

## The answer for the owner

- **No verdict a visitor sees is wrong** in the two studies that were run again. Every group that passed still passes and every one that failed still fails.
- **Earnings reports move cheap stocks a little more often than we said, and dearer ones a little less.** Under $10, 6.8% of reports moved the stock 25% or more, not 6.6%. At $10 or more it is 2.2%, not 2.3%.
- **None of the Drivers card's price readings has an edge**, as before. "Under $1 million a day traded" still points the other way from the card's lean.
- The pages now show both figures.

## Both figures

Run as published, both studies gave back their stored results files in every figure, apart from time stamps and entry hashes.

| Family | N, before and after | Published | On traded prices | Verdict before | Verdict after |
|---|---|---|---|---|---|
| All reports, moved 25% or more | 73,815 and 73,359 | 3.15% | 3.13% | passed in part | passed in part |
| Under $10 (ordinary days) | 14,799 and 15,035 | 6.59% (0.60%) | 6.78% (0.64%) | passed | passed |
| $10 or more (ordinary days) | 59,016 and 58,324 | 2.28% (0.14%) | 2.19% (0.10%) | passed | passed |
| Under $1M traded a day | 8,294 and 7,964 | 3.71% | 3.62% | passed | passed |
| $1M to $10M | 18,188 and 18,075 | 4.91% | 4.91% | passed | passed |
| $10M to $100M | 26,232 and 26,195 | 3.08% | 3.08% | passed | passed |
| $100M or more | 21,101 and 21,125 | 1.48% | 1.48% | passed | passed |
| Beats, $100M or more | 1,644 both | 1.64% | 1.64% | passed | passed |
| Beats, $10 or more | 1,731 both | 1.62% | 1.62% | passed | passed |
| Misses, $100M or more | 333 both | 1.80% | 1.80% | passed | passed |
| Misses, $10 or more | 362 both | 1.66% | 1.66% | passed | passed |
| Beats, $10M to $100M | 99 both | 1.01% | 1.01% | did not pass | did not pass |
| Misses, $10M to $100M | 35 both | 0% | 0% | did not pass | did not pass |
| After a beat, bought | 1,502 both | −0.50% | −0.50% | too few | too few |
| After a miss, sold short | 315 both | −1.17% | −1.17% | too few | too few |
| After a 10% jump, bought | 7,396 and 7,349 | −1.03% (t −1.93) | −0.96% (t −1.74) | did not pass | did not pass |
| After a 10% drop, sold short | 7,916 and 7,817 | +0.38% (t 0.59) | +0.28% (t 0.45) | did not pass | did not pass |

The means after the news are averages of quarters, after costs, over 20 sessions against the market. The page's sentence quotes the average of single reports instead: −1.24% and now −1.16% after a jump, −0.07% and now −0.17% after a drop.

The card's readings, at 20 sessions against the same-day average, before cost and signed by the card's lean:

| Reading | Flagged stock-days, before and after | Published | On traded prices | Verdict before | Verdict after |
|---|---|---|---|---|---|
| Within 5% of the 52-week high | 95,590 and 95,565 | −0.48% (t −1.6) | −0.48% (t −1.6) | no edge | no edge |
| 50% or more below it | 81,459 and 77,286 | −1.30% (t −2.3) | −1.42% (t −2.6) | no edge | no edge |
| Up 10% or more in 5 sessions | 50,834 and 49,998 | +0.53% (t 1.1) | +0.55% (t 1.2) | no edge | no edge |
| Under $1 million a day traded | 100,589 and 96,882 | −1.18% (t −6.3) | −1.11% (t −6.0) | points the other way | points the other way |
| Sector fund ahead of SPY | 200,482 and 199,023 | −0.21% (t −1.2) | −0.23% (t −1.4) | no edge | no edge |
| Sector fund behind SPY | 235,178 and 233,336 | +0.04% (t 0.3) | +0.03% (t 0.2) | no edge | no edge |
| Reverse split within a year | 9,601 and 9,279 | −2.23% (t −2.4) | −1.83% (t −2.2) | no edge | no edge |

Who leaves and joins: 490 and 34 of 73,815 reports, and 1,490 change price group (975 of them to under $10). For the readings, 6,140 and 89 of 796,052 stock-days.

## Expected, and what came

- **Right, earnings reports:** under 3% leave and under 0.5% join; all reports between 3.0% and 3.15%; under $10 between 6.6% and 8%; $10 or more between 1.7% and 2.2%; the ordinary share up under $10 and down above it; all ten passes stand and both failures stand; nothing after the news passes.
- **Right, readings:** between 0.5% and 4% leave; none passes; thin trading still points the other way; "50% or more below the high" and "reverse split" move the most, each by more than 0.1 point.
- **Wrong:** I expected 3% to 12% of reports to change price group (70% sure). It was 2.0%. I expected buying after a jump to lose a little more than published (75% sure). It lost a little less.
- **Not answered:** every expectation about the combined model.

## The two programs

- `second/round3f_catalyst.py` and the readings half of `second/round3f_drivers.py` agree with the site's own scripts on every registered limit, as published and on traded prices. The lists of who leaves, joins and changes group are the same name by name.
- Planted mistakes, and the registered limits each one broke. Earnings reports: factors turned over 46, outcomes a session late 54, the $10 line left on saved prices 22. Readings: factors turned over 36, outcomes a session late 27.
- The third planted mistake of the second entry (the month being predicted let into its own fit) concerns the model, so it was not run. Nor was the look at 9 January 2025: no reading uses the site's calendar.
- In the first program only: moves 5 and 20 sessions later, the run-up and the volume ratio.

## A fault seen, not measured

The published combined drivers model has a shuffled check, which should come out near nothing. At 10 sessions it is worse than the plain share by 0.212 (t −12.2), where the other three horizons stand near 0.002 to 0.007. That looks like a fit that ran away. Whether the model's own fits did the same is not known. No horizon of that model passed, so no pass rests on it, and no verdict was changed.

## Not run, and why

- **The combined drivers model.** This Mac is shared and short of memory. Loading its data alone, with no fit, took 816 MB where 700 was allowed for this round. Its register entry stays as entered, and the Tests list says this half has not been run. The programs for it are written: the site's script in `round3f-studies.mjs`, the second in `round3f_drivers.py` and `round3f_fit.c`. Only the first's loading has been tried. The comparison of the two was cut from `round3f-results.mjs` and stands in this branch's commit "what compares the two programs, and the models5-b steps".
- **models5-b.** Not registered and not run. `round3f-studies.mjs` holds untried steps for it. It needs its own entry first.
- **The winners-and-losers challenger's first arm.** Not started.

Files whose averages still rest on a moved price level: **6** (was 8): the drivers model, models5-b, the challenger, swing2, the edge ledger and buys12.

## Owner decisions

None. Nothing here asks for a change of a shown call.

## Changelog lines

- fix: We re-checked how far earnings reports move stocks, using prices as they really traded, because later share splits change saved prices. Under $10, 6.8% of reports moved the stock 25% or more, not 6.6%. At $10 or more it was 2.2%, not 2.3%. Every result that passed still passes.
- fix: The price readings on the Drivers card were run again on prices as they really traded. None of them shows an edge, as before, and each reading's note now gives both figures.

## After the deploy

1. Catalysts, "What moves stocks most", the notes under the table: "The share-price rows: Run again on prices as they really traded", and a second line after "After the news".
2. Catalysts, "Most likely to explode next", the notes: "The base rates in the score stay as they were written down before this list started."
3. An earnings catalyst under "Just happened", for a stock with a price: "On prices as they really traded it is 6.8%" (under $10) or "2.2%".
4. Drivers, a stock's card, the note on "From the 52-week high": "Run again on prices as they really traded".
5. Tests list: two new rows, "Correction, history". The drivers one ends by saying the combined model has not been run yet.

## Not verified

- The live pages were not opened, so what a visitor sees is read from the code and the stored files.
- Today's listings only: companies that failed are missing from both studies. A split none of our sources lists stays wrong.
- The forward test behind "Most likely to explode next" keeps the base rates it was registered with.
