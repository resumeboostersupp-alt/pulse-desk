# Models round 4: where prediction is realistic, and how we test it (design, 2026-12-08)

Owner 2026-12-08: "We need to upgrade how we use our data for our predictive modeling" and "let's really try to put some
thought and create a really good predictive model". This file was written, and its tests appended to
`research/register.json`, before any model in it was fitted or any outcome of its tests was computed (brief
`models4-brief.md`). It starts from the edge ledger (`research/edge-ledger-2026-12-08.md`): of 25 claims on the site, none
showed a real edge after costs; what did hold up is about the SIZE of moves, not their direction.

## 1. Where prediction is realistic (ranked before choosing any method)

| Rank | Target | Why an edge is plausible | Who builds it | This round |
|---|---|---|---|---|
| 1 | Prediction-market questions with an independent reference (weather with NBM spread, crypto thresholds from Deribit options, Fed from futures, sports from devigged books) | A second, well-calibrated price of the same event exists; the question is only whether the exchange's price is further from the truth than the reference after fees | **betsmodel** (sig-01, 05, 08, 13, 20, 22, 23) | Not duplicated. models4 supplies the shared harness pieces it needs: `blendWithMarket` (market price as the prior, logit pooling), isotonic and Platt calibration, reliability, Brier and log-loss gains with Newey-West t, BH across the family |
| 2 | Volatility and the size of big moves | Volatility clusters (a century of evidence; the site's own squeeze, explosive, catalyst-size and weekly range tests passed on SIZE) | models4 | **Flagship M4-VOL** (new, registered below); sig-04 (funding crash risk) and sig-21 (stress-scaled ranges) scored here |
| 3 | Cross-sectional ranking at a monthly horizon (factor-style) | Published factor premia exist but decay after publication and after costs; every single-signal stock sort on this site failed after 2001 | models4 | **Flagship = sig-09** (the OSAP composite whose members are picked on pre-2001 data only, already registered by signals2); sig-02 (industry momentum, scored by signals2) and sig-25 (country funds) supply the cheap-to-hold arms. **No new stock tree model**: every month since 2001 of the cached stock panel has already been read by the picks engine, the ridge and the boosted-tree tests (2026-12-02-picks-engine, 2026-12-07-picks-engine-harness, 2026-12-07-picks-boosted-trees-holdout); another model fitted there would be a re-try on seen data, and its pass could not be told from luck. Owner D4: a failed sig-09 does not close the search; the next honest step is the survivor-free panel (2026-12-08-survivor-free-rules-history) and a forward record |
| 4 | Short-horizon direction | Expect none: the site's direction tests (indicators, drivers, explosive direction, picks) and the literature (Goyal, Welch and Zafirov 2024) find no usable out-of-sample direction after costs | models4 | **M4-DIR**, tested ONCE (registered below), then stop |

Other targets the brief lists, and why they get no new model here: coin moves (sig-03 cross-sectional momentum and sig-04
tails are scored; a coin direction model would repeat 2026-12-07-crypto-drivers-history, no edge); Kalshi/Polymarket vs
market price and sports lines (betsmodel); weather buckets (betsmodel, sig-01/13); explosive moves (explosive4 builds the
calibrated big-move chance on the Explosive tab; M4-VOL gives it the volatility forecast it can use as an input once
M4-VOL passes).

## 2. The point-in-time store (feature store)

Built as the backend plan's phase 4 (it was not on main): migration `0068_pit_store.sql`, code in `src/lib/store/`.

- `series(series_id, source, unit, frequency, description, publication_lag, reader_id)`: one row per stored series.
- `observations(series_id, period_start, period_end, revision, value, prev_value, known_at, known_basis, fetched_at,
  realtime_end, linked, reader_id)`: **vintages**. Revision 0 is the value at publication; each later revision is a new
  row with its own `known_at`, the value it replaced in `prev_value`, and for FRED/ALFRED series the real-time period
  (`known_at` = realtime_start, `realtime_end`). A reading that does not change the value writes nothing. `known_basis`
  says how `known_at` was set: `release` (the source's own release time), `alfred` (ALFRED real-time start), `fetched`
  (the time we read it: never earlier than that) or `lag-rule` (history from a backfill: period end plus the series'
  stated publication lag, the conservative choice). `linked` holds the prices of linked assets or markets at publication
  (for example SPY and the 2-year yield when CPI prints), filled when the writer has them.
- `facts(entity, fact, value, as_of, known_at, fetched_at)`: per stock, coin or question facts (latest view by
  `distinct on`).
- `features_daily(entity, day, feature, value, known_at, job_version)`: long-format features, defined once each in
  `src/lib/store/features.ts` with their inputs, lag and frequency.
- **No look-ahead, enforced in code**: `asOf(rows, t)` returns, per period, the newest revision with `known_at <= t`;
  `features_daily.known_at` is the max `known_at` of its inputs, and the replay test fails if any feature row is dated
  before an input it used was known. Delisted names: entities are never deleted; a coin or fund that stops trading keeps
  its rows.
- **Who writes**: the collector's `feature store` step (feeds lane) copies what the site's readers already keep (OFR FSI,
  BIS policy rates, Deribit funding, CFTC positions, kept coin and fund closes) into `observations` beside the kv copy
  (dual-write, nothing removed), then computes the day's features. **History** comes from
  `scripts/jobs-backfill-store.mjs` (GitHub Actions runner, `workflow_dispatch`; the same script fills `data/cache/models4/`
  for research runs), one reader per host, politeFetch pacing, refusal stops the host.
- **Coverage report**: `src/lib/store/coverage.ts` lists every feature, its universe and first day; `/api/health?detail=1`
  carries the live counts, `src/lib/store/coverage-results.ts` the research backfill's.

Inputs this round builds (the signals2 report assigned them to models4):

| Signal | Input built | Series / feature ids | History from |
|---|---|---|---|
| sig-02 | month-end closes of the 11 SPDR sector funds; 12-1 momentum rank | `yahoo:<XL?>:close-1mo`, `f:sector-mom-12-1` | 1998-12 (XLRE 2015, XLC 2018) |
| sig-03 | daily coin closes and dollar volume; 28-day return rank among the top 20 by 30-day dollar volume | `yahoo:<COIN>-USD:close-1d`, `yahoo:<COIN>-USD:dollar-volume-1d`, `f:coin-mom-28`, `f:coin-dvol-30` | 2017-11 (BTC 2014) |
| sig-04 | Deribit perpetual funding, daily mean of the 8-hour rate; trailing-365-day percentile | `deribit:<BTC/ETH>-PERPETUAL:funding-8h-1d`, `f:funding-pct-365` | 2019-05 |
| sig-09 | OSAP decile portfolio returns (release 2026.10); the pre-2001 member list and the composite's monthly return | `osap:composite-pre2001:vw`, `osap:composite-pre2001:ew` | 1963-07 (research file; no live per-stock firing exists for OSAP portfolios) |
| sig-15 | SPY daily closes; last month's realised variance and the capped weight min(1.5, c / RV) | `yahoo:SPY:close-1d`, `f:volman-weight` | 1993-01 |
| sig-17 | BIS policy rates (month-end) and month-end FX closes for 9 currencies; rate-gap rank | `bis:<CC>:policy-rate-1mo`, `fx:<CCY>USD:close-1mo`, `f:fx-carry-rank` | 1999-01 |
| sig-19 | CFTC disaggregated positions, weekly; producer/merchant net short over open interest, percentile in its own 156 weeks | `cftc:<code>:prod-net-oi-1w`, `f:hedging-pressure-pct-156` | 2006-06 |
| sig-21 | OFR Financial Stress Index, daily; z against its own trailing 260 days | `ofr:fsi:level-1d`, `f:fsi-z-260` | 2000-01 |
| sig-25 | month-end closes of 20 single-country funds; 12-1 momentum and 60-month reversal ranks | `yahoo:<EW?>:close-1mo`, `f:country-valmom` | 1996 (INDA 2012) |

## 3. The shared harness

`src/lib/model-eval.ts` (picks-models, 2026-12-07) already holds walk-forward with purge and embargo, logistic and
rank-average models, Brier/log loss, calibration buckets and ranking after cost. models4 adds `src/lib/harness.ts`, used
by every models4 test and offered to betsmodel/swing/explosive4:

- `regressionGain(rows)`: per decision date, the mean squared-error gain of a candidate over a baseline; Newey-West t
  over dates (lag = label overlap in decision steps); fixed halves; relative MSE reduction.
- `ridgeModel`, `gbtFit`/`gbtPredict` (gradient-boosted trees, squared or logistic loss, histogram splits, optional
  monotone constraints per feature, fixed settings, seeded), `harModel` (HAR-RV: daily, weekly, monthly variance).
- `isotonicFit`, `plattFit`: probability calibration fitted on training folds only.
- `blendWithMarket(pModel, pMarket, w)`: logit pooling with the market price as the prior (for bets).
- `benjaminiHochberg`, `holm`, `deflatedSharpe` (Bailey and Lopez de Prado 2014), `blockBootstrapMean` (stationary
  bootstrap, Politis and Romano), `reliability` (bins with Wilson intervals).
- `COSTS`: one table (stocks 0.5% round trip, 1% under $5; sector/country funds 0.2%; SPY 0.02%; futures/FX 0.1%; coins
  0.3%; Kalshi/Polymarket fees from `src/lib/bets.ts`). Every return figure a models4 script writes is after these.
- `registerGuard(id)`: hashes the register entry on first run and refuses to score if it later changes.

## 4. New tests (registered in this commit, before fitting)

Family `models4-2026-12-08`: M4-VOL and M4-DIR. Each passes only on its own bar AND if its primary p survives
Benjamini-Hochberg at q = 0.10 within the family; the deflated Sharpe ratio is reported for M4-DIR's return arm with N =
the register-wide count of direction tests at scoring time. Placebo rule as the signals family: more than 7% of 200
placebo paths with |t| > 2 in a half (or more than 1% passing both halves) voids the entry.

### M4-VOL (2026-12-08-m4-vol-forecast-history): flagship for target 2

- **Question**: do gradient-boosted trees with monotone constraints, on point-in-time volatility features, forecast the
  next 20 sessions' realised variance of liquid funds, indexes and the two largest coins better than HAR-RV (Corsi 2009),
  the standard baseline, out of sample?
- **Universe**: every daily series cached in `data/cache/xasset-yahoo-*.json` (funds, futures, coins, 28 world indexes;
  VIX-family series excluded as targets) and `data/cache/below-line-swing-yahoo-*.json` (funds; BIL excluded: cash), one
  series per symbol (OHLC file preferred). Fixed list written by the script before scoring.
- **Label**: y = ln(sum of squared daily log returns over sessions t+1..t+20) (+1e-10). Decisions every 5th session of
  each series (weekly), at the close of t.
- **Features at t** (all from closes up to t, VIX dated t or the last close before): ln RV over 1, 5, 22 and 66
  sessions; ln of the 22-session downside semivariance; ln |r_t|; 22-session return; ln VIX; ln VIX minus its 66-session
  mean; asset class (equity index, bond, commodity, currency, coin) as 0/1 columns.
- **Baseline**: HAR-RV, pooled OLS of y on (ln RV1, ln RV5, ln RV22), refitted at each split. Also reported: persistence
  (y-hat = ln(20/22 x RV22), the last 22 sessions' variance scaled to 20).
- **Candidate**: `gbtFit`, squared loss, 300 rounds, rate 0.05, depth 3, min leaf 200, 32 quantile bins from the training
  rows, subsample 0.5, seed 20261208; monotone increasing in ln RV1/5/22/66, ln downside semivariance and ln VIX; trees
  fitted on residuals of the HAR baseline (so the model can only add to HAR).
- **Validation**: walk-forward, refitted every January on all decisions whose label window ended at least 20 sessions
  before the first decision of the year (purge 20 + embargo 20 sessions). Scored decisions 2008-01-01 to the last date
  with a complete label. Halves by decision date: 2008-01..2016-12 and 2017-01..end.
- **Primary statistic**: per decision week, g = mean over series of (HAR squared error - candidate squared error); its
  Newey-West t over weeks (lag 4).
- **Pass**: g > 0 with t >= 2 in BOTH halves AND the pooled relative MSE reduction is at least 1% AND the candidate also
  beats persistence by t >= 2 pooled; and BH (q = 0.10) in the family. Else NO IMPROVEMENT OVER HAR.
- **Costs**: not a trade (a size forecast); stated as such. Reported only: a SPY volatility-targeted holding using each
  forecast (weight min(1.5, 0.15 / sigma-hat), 0.02% x |weight change|) after cost against the same with HAR.
- **Power**: about 50 series x 470 weeks per half; per-week gains have sd about 0.05 in log-variance squared error;
  a 1% MSE gain (about 0.005) gives t about 2 per half. Prior: modest; HAR is hard to beat (Hansen and Lunde 2005) and
  a fail is a plausible, full answer.
- **Placebo**: features from a random other week of the same series (seed 20261208 + path), labels unchanged.
- **Display if passed**: the Explosive and Market pages may show "expected swing over the next month (tested model)"
  beside the ranges; never a direction.

### M4-DIR (2026-12-08-m4-direction-once-history): target 4, tested once

- **Question**: does a regularised logistic model on standard point-in-time readings call SPY's next-5-session direction
  well enough to beat always holding after costs?
- **Rows**: SPY (`data/cache/below-line-swing-yahoo-SPY.json`, adjusted closes) every 5th session (non-overlapping),
  1994-01 onward; label 1 if the 5-session return > 0.
- **Features at t**: returns over 1, 5, 20, 60, 250 sessions; ln RV22; ln VIX; 5-session VIX change; close over its
  200-session mean; 10-year minus 3-month Treasury yield (`history-us-yahoo-TNX/IRX`), each the last close <= t.
- **Model**: `logisticModel` of model-eval (L2 = 1 on standardised features), refitted every January on all earlier rows
  whose label ended before the year (purge + embargo 5 sessions). Then Platt-calibrated on the training rows' own
  walk-forward predictions (reported, does not change the call).
- **Call**: hold SPY over the next 5 sessions when p > 0.5, else hold cash (3-month bill rate); cost 0.02% per switch.
- **Baselines**: always hold SPY (buy-and-hold) for returns; the training base rate for Brier.
- **Pass**: in BOTH halves (decisions 2006-01..2015-12 and 2016-01..end): (a) Brier below the base rate's with t >= 2
  (Newey-West lag 1 on per-decision Brier gains), AND (b) the after-cost return of following the call minus buy-and-hold
  > 0 with t >= 2; and BH (q = 0.10) in the family. Else NO EDGE, and short-horizon direction models stop here.
- **Power**: about 500 decisions per half; per-decision return differences sd about 2%; a 0.2% per 5 sessions gain
  gives t about 2.2. A pass is unlikely; that is the point of testing it once.

## 5. Signals family entries this round scores (registered by signals2; unchanged here)

sig-03, sig-04, sig-09, sig-17, sig-19, sig-21, sig-25 are scored by `scripts/backtest-models4-signals.mjs` exactly as
registered (choices each entry left open are written at the top of that script before it first runs), with the register
hash guard. sig-02 and sig-15 were scored by signals2; models4 adds only their live steps.

## 6. What shows

A model or signal line shows on a tab only when its registered test passed after costs and survived its family's BH.
Otherwise it stays in research: the Tests page lists it, folded, with its result in plain words. "Model picks score" and
the model portfolio carry one line from the harness's after-cost record (2026-12-07-picks-engine-harness) and the
models4 results. No advice, sizing or orders.

## 8. Results (scored 2026-12-08, after registration; bars unchanged)

| Test | Verdict | Key figures |
|---|---|---|
| M4-VOL (GBT on HAR residuals, 63 assets, weekly, 2008-2026) | VOID (placebo) | MSE 3.3% below HAR; halves t 2.08 / 3.76; beats persistence t 7.5 / 7.1; family BH adj. p 0.076 (survives). Placebo: 100% of half-tests over |t| 2. The placebo keeps asset class and shuffles the other inputs, so the shared gain is a per-class level correction of HAR. SPY vol-target (report only): Sharpe 0.80 vs 0.80. |
| M4-DIR (SPY 5-session logistic, once) | NO EDGE | Brier gain t -0.65 / -2.51; after-cost return gain -0.048% / -0.025% a week (t -0.90 / -1.58); hit 56.2% vs always-up 58.0%; deflated Sharpe 0.0003 (30 trials). Placebo clean (0%). |
| sig-03 coin momentum | NO EDGE | net +0.24%/wk (t 0.62, first half too few coins) / +0.32%/wk (t 1.12); BTC in top 5 in 41% of weeks; turnover 0.31/wk. |
| sig-04 funding crash warning | VOID (placebo) | top-decile minus all-days 15%-fall rate -3.0 / -5.5 points (later half: falls rarer after high funding); placebo 14%. |
| sig-09 pre-2001 OSAP composite (40 members of 167) | VOID (placebo) | VW net -0.16% / -0.36% a month (t -1.33 / -3.09); EW -0.16% / -0.39%; before cost +0.19% / -0.01%; placebo 60.5% (a random favoured tenth differs from the VW market). Per D4 this does not retire stock-factor promotion. |
| sig-17 FX carry | NO EDGE | net +0.32% / +0.07% a month (t 1.64 / 0.59); worst 2008-10 -10.6%. Spot from FRED H.10 (deviation: Yahoo starts 2003). |
| sig-19 CFTC hedging pressure | VOID (placebo) | net -0.60% / -0.60% per 4 weeks (t -1.54 / -1.82); placebo 14.5%. |
| sig-25 country funds value+momentum | VOID (placebo) | net -0.18% / +0.02% a month (t -1.16 / 0.14); placebo 26%. |
| sig-21 stress-scaled ranges | not scored | needs the weekly ranges rebuilt from stored variances. |

Two corrections were made to data reading after a first run and logged in scripts/backtest-models4-signals.mjs (FX quote direction for sig-17; monthly bars read as daily for sig-19); both first runs were also not passes. Nothing shows on screen as a model; every result lives in the test ledger and the signal chips.
