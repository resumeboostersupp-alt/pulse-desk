# Swing round 2: one ranking from all our data, twelve strategy families, five engines (design, 2026-12-08)

Owner 2026-12-08 (Swing setups screenshot, all five families "No edge after costs on history"): "We need to use our
current data to suggest stocks we think are about to swing upwards with all data taken into account", then the strategy
document ("Please factor all of this into the swing trading tab ... Let's also upgrade our buy signals") and the picks
decision "Rank all, label honestly". This file, `src/lib/swing2.ts` (every formula as code) and the register entries
`2026-12-08-sw2-*` were written and saved (`~/.config/pulse-desk/patches/swing2-register.patch`) before any outcome of
any of these tests was computed. Brief: `swing2-brief.md`.

What the builder had seen when writing this: the five scored swing families' verdicts and p-values in
`src/lib/swing-results.ts` (all five did not pass; full-sample one-sided p 0.93 to 1.0 against SPY), models4's results
(direction: no edge; fitted volatility: void against HAR) and the edge ledger. Nothing else: no feature in this file
was looked at against any later price before registration.

## 1. Data and what is NOT in it

| Input | Source (cache, no new read) | Point-in-time rule | Coverage |
|---|---|---|---|
| Daily open, high, low, close, volume | `data/cache/cheap-stocks-yahoo-*.json` (Yahoo v8, 5y, split-adjusted), 3,897 of TODAY'S listings | bars to the close of t | 2021-12-02 to 2026-12-01 |
| SPY, 11 SPDR sector funds, VIX, HYG, IEF, 10-year yield | `data/cache/exploder/yahoo-*.json` | close of t | 2016-12 on |
| Report dates | `data/cache/earnings-swing-nasdaq/` (saved Nasdaq calendar) | a past report is known; a report in the next 14 calendar days is read as scheduled (small look-ahead: a date confirmed or moved inside those 14 days is read as known) | 2008 on |
| FINRA daily short-sale volume | `data/cache/squeeze-shortvol/` | sessions t-25..t-1 only (never t's own file) | 2021-05-27 on |
| FINRA short interest (twice a month) | `data/cache/explosive/finra/` | a report is used from its settlement date + 8 sessions (the publication lag the squeeze tests use) | 2021-06 on |
| Sector of each stock | `src/lib/cheap-universe-data.ts` (today's sector) | today's label applied to the past (a stock that changed sector is mislabelled) | all |

Not on file point-in-time for single stocks, so NOT in the model or its history test: options IV and skew, dark-pool
share, insider and congress trades, 13F changes, news count and tone, 8-K items, analysts' earnings surprise. They can
join by a new register entry once the store holds history for them. The squeeze-v3 fitted score is not recomputed here
(it needs its own walk-forward refit): its short-interest inputs (days to cover, short-interest change, short-volume
share) enter directly. models4's point-in-time store (`src/lib/store/pit.ts`, migration 0068) holds macro, sector-fund
and coin series, not single-stock features; its rule (a value is used only from its known-at time) is the rule every
row above follows, and its harness (`src/lib/harness.ts`) supplies the statistics: `neweyWestT`,
`benjaminiHochberg`, `isotonicFit`, `reliability`, `gbtFit`/`gbtPredict`, `ridgeFit`/`olsFit`, `deflatedSharpe`,
`mulberry32`, `COSTS`; walk-forward splits with purge and embargo come from `src/lib/model-eval.ts walkForwardSplits`.

**Survivorship**: today's listings only. Companies that failed or were bought are missing, which flatters every long
rule and the universe average alike; comparisons against the universe and random entries on the same dates are less
affected than raw returns. Said on screen. The forward record has none.

## 2. Universe, trade and cost (every test below)

- A stock qualifies at session t: 252 bars to t, close >= $5, mean close x volume over t-19..t >= $20 million,
  ATR(14, Wilder) > 0 (`qualifies2`).
- Trade: entry E = close(t+1); reference stop E - 2 ATR(t); reference target E + 3 ATR(t); ends at the first close of
  t+2..t+1+H at or beyond either, else at close(t+1+H); net = exit/E - 1 - 0.005 (`COSTS.stock`; every qualifying stock
  is $5 or more and trades $20M a day, so the wider cost for cheap or thin names never applies). Stops and targets are
  descriptive reference lines, never orders. The brief's first section wrote the swing as +1.5 ATR before -1 ATR; the
  owner's later section fixes the lines at 2 and 3 ATR (the same 1.5 to 1 ratio), and that is used everywhere.
- "Up-swing" label y = 1 when the H = 20 trade ends at its target.
- Signals 2022-12-01 to 2026-12-01 (cutoff); a window that would end after the cutoff is dropped.

## 3. Features (exact formulas: `FEATURES` and `featuresAt` in src/lib/swing2.ts)

58 readings in six groups; the formula name of each is the `formula` field shown in the per-asset detail. Trend (8):
close and averages (20/50/200), MACD histogram, higher highs and lows, Ichimoku cloud position, ADX. Momentum (9):
RSI(14), 20-session change, 63- and 126-session return against SPY, sector fund against SPY, stock against its sector
fund, distance from the 250-session high, a fresh MACD cross, 10- against 50-session volume. Reversal (8): RSI(2),
Bollinger %b, 5-session return against SPY, Fibonacci depth in the 60-bar range, a reversal bar, bullish RSI
divergence, falling sell volume, VWAP anchored at the 60-bar low. Breakout and accumulation (12): Bollinger width
percentile, ATR against 20 bars ago, successively narrower 10-bar ranges, Donchian 20 break in ATRs, place in the
Donchian 55 range, volume against its 50-bar mean, touches of the 50-bar ceiling, Chaikin Money Flow, Money Flow Index,
on-balance-volume slope (20 bars) and A/D-line slope (50 bars; over 20 bars it would equal Chaikin Money Flow), up-day against down-day volume. Catalyst and shorts (10): report due within 14
days, sessions since the last report, the two-session report reaction and its volume, today's gap, short-sale share and
its change, days to cover, short-interest change, holding up on SPY's down days. Context (11): SPY against its 200-day
average and its 20-session return, VIX and its 5-session change, credit (HYG minus IEF), 10-year yield change, breadth
(share of the universe above its 50-day average), turn of the month, ATR%, dollar volume, 20-session realised swing.
Advanced items of the owner's list are features: VWAP reclaim (`avwap`), Fibonacci depth, MACD and RSI divergence,
average crossovers, support/resistance (`touches`, `don20`), Ichimoku, Donchian 20/55, sector rotation, seasonality
(`tom`). Pairs trading is out of scope (it needs short legs and a borrow cost model the site does not have). Coin
funding, open interest and liquidations belong to a coin model, which this round does not register (section 9).

A missing reading enters a model as the training average. Indicators run on the whole stored series in the history
test and on the stored window live (290 closes, 126 bars of open/high/low/volume); Wilder and EMA warm-up makes the two
differ by well under 1% of the value (ADX the most, about 0.1%), checked by a unit test.

## 4. The twelve families (owner's list), each an exact rule

One register entry (`2026-12-08-sw2-families-history`), nine arms scored as trades exactly like the five old
families but judged against the universe (the brief's baseline): F1 momentum and trend, F2 breakout through a tested
ceiling, F3 pullback to the average in an uptrend, F4 oversold then a reversal bar, F5 strongest stocks in the strongest
sectors, F6 quiet accumulation, F7 volatility contraction then the break, F10 earnings drift (price and volume reaction:
no analyst-surprise history is on file; analyst-surprise drift is the separate entry 2026-12-07-pead-history), F11
short squeeze with confirmation. The rules are the `rule` strings of `FAMILIES2` and the code of `fires`.
Not new tests: family 8 (news catalyst) has no point-in-time headline or 8-K history on file and is not registered;
family 9 (gap and go) is the scored "Gap and hold" and is reused as is; family 12 (institutional accumulation) is a
confirmation chip only (`confirmation`), not a signal. The five scored families keep their entries and verdicts.

The owner's flagship combination (contraction + accumulation + relative strength + a catalyst ahead) is its own entry
(`2026-12-08-sw2-flagship-history`, rule `FLAG`).

## 5. Five engines and the ensemble (`2026-12-08-sw2-ensemble-history`)

- Rows: every qualifying stock on every 5th SPY session from 2022-12-01 (the "decision dates"); label y of section 2.
- Engines: Trend, Momentum, Reversal, Breakout, Catalyst, each on its own group's features. Two forms are fitted for
  each at every refit: a logistic regression (`fitLogit`: standardised, L2 = 1, z clipped to +/-5; the method of
  model-eval's `logisticModel`) and gradient-boosted trees (`gbtFit`: logistic loss, 120 rounds, rate 0.08, depth 3,
  minimum leaf 500, 32 bins, subsample 0.5, seed 20261208, monotone rising where `FEATURES.mono` is +1). The form an
  engine uses in month M is the trees only if their mean log loss beat the logistic's over ALL earlier out-of-sample
  months whose labels were complete before M (at least 6 such months); otherwise the logistic.
- Walk-forward: refit at the start of every calendar month on rows of earlier months whose trade ended before the
  month's first day (purge) and whose decision is at least 7 calendar days before it (embargo); 6 training months
  needed, so engines are out of sample from 2023-06.
- Ensemble (stacked): a logistic regression (L2 = 1) on the five engines' out-of-sample log-odds plus ten context
  readings (`STACK_CONTEXT`), fitted each month on earlier out-of-sample months only (same purge and embargo, 6 months
  needed: out of sample from 2023-12). Calibration: isotonic, fitted on the stack's own training rows each month.
- Baseline: one logistic regression on eight close-only readings (`BASELINE`), same walk-forward, isotonic.
- Two arms. **L (what the page shows)**: on each date the 60 highest baseline chances are the stocks the live step
  can afford to read charts for; the 20 highest ensemble chances among them are the list. **U (research)**: the top
  tenth by ensemble chance of every qualifying stock, as if every chart could be read.
- Held-out last 12 months: decisions from 2025-12-01. Nothing is tuned (every setting above is fixed here), the form
  choice and the stack only ever read earlier months, and the last 12 months are reported on their own line.

## 6. The fixed-weight checklist (`2026-12-08-sw2-checklist-history`)

The owner's illustrative 100 points as 19 items of 5 points (`checklist`): Trend 20, Momentum 15, Volume accumulation
15, Breakout potential 15, Relative strength 10, Catalyst 10, Market conditions 10, Derivatives 5. Derivatives has no
per-stock options history on file: it scores 0 for every stock in the test and on screen, so the most a stock can score
is 95; the bands stay 80+, 65-79, under 65. Shown as "Checklist score (fixed weights, not fitted)" and tested against
the universe and against the fitted ensemble.

## 7. What is predicted per asset (`2026-12-08-sw2-horizons-history`)

On the same rows, from the entry close: higher after 1, 3, 5, 10, 20 sessions; a close 3%, 5%, 10% higher within 20
sessions; a close 3%, 5%, 10% lower within 20 sessions (eleven logistic models on twelve readings, isotonic); the
expected 20-session return (ridge) with an 80% interval (training residual quantiles scaled by ATR% x sqrt(20)); the
expected swing (HAR on the stock panel, the baseline models4 kept); typical sessions to +3/5/10% when reached
(descriptive). Prior, from models4: direction at a week was no edge and size is forecastable, so the direction arms are
expected to fail and the touch and drawdown arms to pass. Every arm is reported.

## 8. On screen and live

The nightly step (`swing2.server.ts`) scores every scanned stock's stored closes with the baseline, reads one 6-month
Yahoo chart (politeFetch) for the 60 highest and for 15 context symbols (11 sector funds, VIX, HYG, IEF, 10-year
yield), and ranks the 60 by the frozen ensemble (the last walk-forward fit, on every row with a complete label at the
cutoff). Reads count inside the existing cap of 120 Yahoo charts per collector run shared with the five-family step
(the cap is NOT raised; a heavy day finishes over more runs). Differences between the test and the live list, stated on
the page: live, the 60 are chosen among scanned stocks ($1 billion or more today) at $5 or more and the $20M-a-day rule
is applied after the chart is read; breadth is the scanned universe's; a family fires only among the stocks read.
The top 20 are written to `estimates` (kind `swing2-top20-day`) before any later close exists and graded at the
window's end (`2026-12-08-sw2-ensemble-forward`). Until history AND forward pass, the table is labelled "Untested
ranking: not a call that these will rise" and the chance is "the model's estimate".

## 9. Not in this round

ETF and coin versions (separate universes and tests: not registered here; the coin model needs funding, open interest
and liquidation history as features); the news-catalyst family; per-stock options, insider, congress, 13F and news
inputs; moving the frozen rule files (`swing-rules.ts`, `breakout-rules.ts`, `explosive-v3.ts`) onto
`src/lib/indicators.ts` (their own simple-mean ATR and RSI(2) are part of scored register entries; changing them would
re-define scored tests).

## 10. Results (one scoring run, 2026-12-08 23:37-23:52 UTC; nothing passed except the volatility baseline)

Everything below is after a 0.5% round trip, on today's listings (survivors only): 3,725 stocks, 1,625,823 qualifying
stock-days, 318,237 decision rows on 197 dates. All stocks reached the 3-ATR target before the 2-ATR stop 28.1% of
the time; the average 20-session trade made +0.19% net while SPY made +0.90% over the same days.

| Test | Result | Key figures |
|---|---|---|
| Ensemble, arm L (the page's list) | NO BETTER THAN THE UNIVERSE (worse) | 146 dates from 2023-12-07: list -0.47% a trade, average stock +0.20%; difference -0.67% (t -1.94; halves -0.47 / -2.86); last 12 months -1.06% (t -2.14); against the simple model's list -0.28% (t -0.8); random-entry p 1.00 |
| Ensemble, arm U (top tenth of all) | NO BETTER THAN THE UNIVERSE | difference -0.12% (t -0.48; halves -0.19 / -0.62); beat the simple model's top tenth by +0.49% (t 2.17, halves 1.87 / 1.29) |
| Ensemble's chances | NOT CALIBRATED | AUC 0.522 (simple model 0.520); Brier worse than the base rate (t -2.12); the highest tenth averaged an estimate of 57.8% and reached the target 29.7% of the time, the lowest 13.1% against 27.8% |
| Engines (out-of-sample AUC) | | trend 0.488, momentum 0.498, reversal 0.476, breakout 0.490, catalyst 0.554; boosted trees never beat the logistic form on earlier months, so every month used the logistic |
| Checklist (top 20 scores) | NO EDGE | -0.18% against the average stock (t -0.58); stocks scoring 80+ made -0.49% a trade, 65-79 -0.25%, under 65 +0.37%: higher scores did worse in this sample |
| F1 momentum and trend | NO EDGE | 4,307 trades; weekly mean against the average stock -0.77% (t -2.86); per trade -0.31% |
| F2 tested-ceiling breakout | NO EDGE | 1,662 trades; weekly -0.86% (t -2.11); per trade -0.47% |
| F3 pullback to the average | NO EDGE | 4,949 trades; weekly 0.00% (t 0.0); per trade -0.02% |
| F4 oversold then a reversal bar | NO EDGE | 9,483 trades; weekly -0.30% (t -1.40); per trade +0.19% |
| F5 strongest in the strongest sectors | NO EDGE | 6,196 trades; weekly -0.32% (t -0.80); per trade +0.01% |
| F6 quiet accumulation | NO EDGE | 28,297 trades; weekly -0.12% (t -1.34); per trade -0.04% |
| F7 volatility contraction then the break | NO EDGE | 547 trades; weekly -0.54% (t -1.11); per trade -0.31% |
| F10 earnings drift (price reaction) | NO EDGE | 4,754 trades; weekly +0.05% (t 0.13); per trade +0.30% |
| F11 squeeze with confirmation | NO EDGE | 1,912 trades; weekly -0.11% (t -0.31); per trade +0.04% |
| The owner's combination | NO EDGE (closest) | 2,065 trades; weekly +0.85% against the average stock (t 1.75; halves 2.08 / 0.32; random-entry p 0.065; BH-adjusted p 0.72); per trade +0.40% |
| Higher after 1, 3, 5, 10, 20 sessions | NO BETTER THAN THE BASE RATE | AUC 0.49-0.51 |
| +3%, +5%, +10% within 20 sessions | NO BETTER THAN THE BASE RATE | AUC 0.57, 0.61, 0.69; Brier gains fail in the first half (t -1.75, -0.95, 1.03) and hold in the second (2.36, 3.38, 4.67) |
| -3%, -5% within 20 sessions | NO BETTER THAN THE BASE RATE | AUC 0.58, 0.61; halves -0.64 / 1.66 and 0.0 / 2.93 |
| -10% within 20 sessions | NOT CALIBRATED | AUC 0.69; Brier gain t 2.62 / 4.29, but a tenth was off by 8.6 points |
| Expected 20-session return | NO BETTER THAN ITS AVERAGE | MSE 2.7% worse |
| 80% interval | DID NOT PASS | held 73.3% and 80.1% by half (bar: 77-83% in each) |
| HAR swing forecast against persistence | PASSED | MSE 20.1% lower; t 9.4 / 4.07 |

Reading: on these four years, set-ups that look strong by the textbook (trend, momentum, accumulation, a high
checklist score) were followed by slightly worse outcomes than the average liquid stock, and the fitted model, which
learned those relations month by month, was over-confident and ranked no better than chance (AUC 0.52). The size of a
stock's coming swing is forecastable (HAR); which way is not. The market-context readings in the second stage are the
likely cause of the calibration failure: with about 20 independent dates a training month they move every stock's
chance together, and that did not carry forward. A corrected method is a new register entry, not an edit.

## 11. Changes after registration

- `src/lib/swing2.ts`: added the optional `earningsPastUnknown` input (live only: past report dates are not stored
  live, so three readings stay missing instead of reading "no recent report"). The history script never sets it.
- Before the scoring run, the script was run once in its `SW2_DEBUG` mode on every 13th stock with every outcome
  (trade results, labels, universe averages) replaced by seeded noise, to check the plumbing. No real outcome was read.
- The horizons' first out-of-sample month is 2023-07 (the entry estimated 2023-06; its purge uses the end of the
  20-session window). The ensemble's first out-of-sample date is 2023-12-07 (146 dates).
- `src/lib/swing2.ts score`: the plain-word reasons no longer name market-wide readings (VIX, breadth, turn of the
  month...), which move every stock's chance alike on a day; only a stock's own readings can be its reasons. The
  chance and the rank are unchanged.
- Rebased onto main f3f8a80 (math audit 3, explosive4, betsmodel landed meanwhile). Following math audit 3: the family
  table shows the weekly-mean statistic the test judges (beside its t and random-entry p), not the per-trade mean; and
  because the nightly scan's stored closes are not split-adjusted, the live step rescales the stored closes before a
  chart's first day by chart close / stored close, and leaves out any stock whose stored closes still hold a
  one-session move of 30% or more (`splitSuspect`). The history test read split-adjusted bars and is unaffected.
- Display, decided after the result: because the ensemble's chances were not calibrated, each row shows under the
  model's own figure the share of past stocks it scored the same way that reached the target; and a ranking that ran
  its history test and did not pass is labelled "No edge on history", never "untested".
