# What is predictable across asset classes: designs, build plans and site use (2026-12-02)

Three designs, each corrected by a skeptic. No result was computed in the design run.

```


===== RANGES =====
SOUND
Sound once the fixes below are folded in. Nothing was computed: I checked the hashes, the date stamps and the file layouts only.

- E1, swing-size forecast: sound. A pass mostly confirms that big moves bunch together (well known), so the site must not oversell it.
- E2, range calibration: sound only with fixes 1-4. As drafted it had a dating bug in the currency data, in-sample quantiles, and a calibration rule that could pass on a point estimate alone. It is the entry that matters most for the site.
- E3, options gauge: sound for SPY, EFA, EEM, TLT and GLD, with a timing check added. The Deribit (DVOL) arm cannot decide anything and is now report-only.
- E4, how funds move together: sound at the weekly horizon. The monthly ranges are now expected to be 'too few to tell'.

Two errors as drafted would have made results wrong, not just weak:
- The currency-weekend bug would have silently dropped every summer Monday.
- The in-sample z quantiles (past moves divided by forecast swing) would have made ranges look narrower than they really are out of sample.

FAULTS FIXED
1. DATA BUG, currencies (confirmed in the files). Yahoo stamps each currency bar at London midnight. During British Summer Time that is 23:00 UTC the day before, so all 703 / 916 / 703 'weekend' rows that the shape note counted by UTC are really MONDAY bars: Sunday 23:00 UTC, exactly 703 for EURUSD. Dated in Europe/London, every row falls Monday to Friday. As written, the data section says to date rows in exchange time AND to drop weekend rows. If the build drops them by UTC, every summer Monday disappears, and Friday-to-Tuesday two-day returns land inside weekly realised swing (RV). Fix: date in Europe/London, assert that zero rows fall on Saturday or Sunday (stop if not), and drop nothing for 'weekend'.
2. LOOK-AHEAD INSIDE TRAINING, E2 and E4 z quantiles. z_i used 'the CURRENT year's parameters'. Those HAR parameters were fitted on the same rows whose outcomes z_i measures, so the z values are in-sample and too narrow, which biases coverage downward in a way the design never stated. Fix: z_i uses the forecast actually issued at i, meaning the parameters in force on that date. Origins before the first fit give no z.
3. QUANTILES FROM TOO LITTLE DATA. 500 overlapping 21-row windows is only about 24 independent months, so the 2.5% monthly quantile would rest on about one observation. Weekly, 500 is about 100 independent weeks. Fix: pool z across the series of a class (z is scale-free) and require at least 1,000 values (weekly) and 2,500 (monthly). Single-series classes (US long, E4 portfolios) use their own. Origins with no range are counted, and E2's power gate is re-stated on the periods that actually get a range. Consequence: E4 monthly ranges cannot start before about 2016 and are pre-labelled 'too few to tell'.
4. CALIBRATION PASSED ON A POINT ESTIMATE. 'Calibrated' is a claim that nothing was rejected, and check (iii) accepted any point estimate inside the tolerance (delta), so a noisy cell could pass. Fix: for the 80% level that the site prints in bold, the 90% confidence interval of pooled coverage must lie inside delta80 (an equivalence test, TOST). The point-estimate rule stays for 50% and 95%.
5. EXAM DATA NOT AS CLEAN AS CLAIMED. (a) The nine funds, EFA, EEM, VNQ, IEF and DBC included, had next-month daily swing read in 2026-12-01-below-line-swing. 2026-12-01-check-flip-chance scored the calibration of a normal s60 x sqrt(sessions left) crossing chance on those same funds over their whole history; that is a monthly bell-curve range, close to E2 monthly. (b) French US daily fed 2026-12-01-derisking-matched-risk's volatility share, min(1, median/last month's swing), which passed the worst-fall test; that rule profits only if swing persists. (c) The design excludes Developed ex US as 'seen by volshare' yet uses Europe, Japan and Asia-Pacific ex Japan, which are most of that composite. Fix: E1's claim no longer says 'data no site test has used'. Each class carries a 'touched by' label, and E2-monthly verdicts on fund classes carry 'partly seen (flip-chance)'. No series is pristine; what is true is that no forecast of swing has ever been SCORED on any of them.
6. STANDARD ERRORS TOO OPTIMISTIC. Volatility has long memory, so differences in QLIKE loss are persistent and heavy-tailed. Newey-West at lag 6 / 4 can understate the SE, and 2.5% tail misses (about 12-17 per half per tail) make normal-theory t unreliable. Fix: the deciding SE is the LARGER of Newey-West at the registered lag and a circular block bootstrap (blocks of 26 weeks or 12 months, 2,000 draws, fixed seed). Also report Newey-West at lags 3, 12 and 26 (weeks) and 2, 8 and 12 (months).
7. YARDSTICKS. Y1 is a low bar (stated). Y2 is the right hard bar, but beating it at the weekly horizon mostly re-proves that big moves bunch together, which is textbook. The yardstick that matters to the site, its own 60-day swing, was absent. Fix: add Y3, the site's 60-day sample variance, scored and reported, and governing wording. The site may say its forecast is 'better than the 60-day figure it used to show' only if t(m vs Y3) >= 2 in both halves.
8. TIMING, E3. Cboe gauges close at 16:15 ET, the funds at 16:00. Using the origin-day close lets the gauge see 15 more minutes, a small look-ahead. Fix: keep the origin-day close for deciding, and require the same verdict when the previous session's close is used; otherwise the cell reads 'timing-sensitive; no clear difference'. Deribit candles are stamped at the start of the UTC day, so candle D closes at the same instant as Yahoo's crypto bar D (confirmed: the last candle stamped 2026-12-02 is unfinished). Synchronous.
9. E3 DVOL CANNOT DECIDE. Clean DVOL history runs 2021-04 to 2022-12, about 90 weeks, under the design's own 100-per-half minimum, and 2023 onward is partly seen. Fix: report only.
10. E3 PLACEBO WEAK. A gauge that is a year out of date would almost never beat the model, so the stale-gauge placebo can hardly fail and catches no alignment bug. It stays as a weak check. The previous-session check in fault 8 is the one that can expose a timing artefact.
11. POWER SIMS OPTIMISTIC FOR BONDS, CURRENCIES AND GOLD. GARCH alpha 0.08 / beta 0.90 is an equity-like setting. Fix: also simulate alpha 0.05 / beta 0.90, persistence 0.95 instead of 0.98, a gentler bunching of big moves, and label 'underpowered' by the weaker of the two.
12. CONTRADICTION BETWEEN KILLS. E1's kill said 'no swing forecast or range is ever shown', while E2 allowed EWMA ranges on calibration alone. Fix: E1 governs only the swing-forecast NUMBER and the 'better than yardsticks' wording; whether a range is shown is decided by E2 alone.
13. SITE STATEMENT NOT WHAT WAS TESTED. Every tested range is issued at the END of a week or month for the whole next period. A range shown mid-month for 'by the end of this month' is a different, untested forecast. 'Most likely between A and B' also overstates an 80% range, and the test is on total return (adjclose) while the card shows a price. Fix: show only the range issued at the last period end, labelled 'issued <date>', held unchanged to the target date, with the wording '80-in-100 range, held N in 100'. The range is stated for value with payouts, plus a note that a payout inside the period lowers the quoted price by about that amount. The French classes have no daily live source, so they are evidence only and never a card.
14. FRENCH US BEFORE 1952 traded on Saturdays, so some weeks have 6 rows. F = n x v absorbs this; it is stated, and HAR lookbacks stay counted in rows.
15. MULTIPLE LOOKS ACROSS RUNS. A concurrent run shares the xasset- series (it re-downloaded the ten Yahoo files at 05:45 and added about 45 more). Hashes match the manifest as of this check (30 of 30 files). Any design from that run that scores swing or co-movement on these series must be counted in the same family, or registered after these results with these entries named. The hash pin stays, re-verified immediately before the exam.
16. DATA SHAPE CONFIRMED (no result computed): funds use America/New_York stamps (09:30 local) with adjclose = total return (dividend events present; GLD has none). BTC is UTC 00:00 stamps, price only. FX high == low rows are few (EURUSD 14, GBPUSD 17, JPY 11, clustered in 2009) and identical consecutive closes number 25 (EURUSD) and 43 (JPY). French files are in percent; US ends 2026-09-30, regions 2026-10-30. Cboe VIX/VIX9D have OHLC columns and GVZ/VXTLT close only, in MM/DD/YYYY format. The French regional zips say 'Missing data are indicated by -99.99'. The build must still test for it.

BUILD PLAN
Nothing was committed, run or edited. The only work done was reading files and checking the cached data's shape (hashes, timestamps, column layouts, high = low counts). No forecast, coverage, correlation or volatility level was computed.

Order for the next run. Each step is committed before the next one starts.

1. The owner registers the four corrected entries in research/register.json, with the date filled in, and commits them before any script reads the data.

2. src/lib/ranges.ts, as pure functions:
- parseYahoo(json), which dates every row by meta.exchangeTimezoneName and asserts that no Europe/London row falls on a weekend;
- parseFrench(zip), which drops -99.99 values;
- parseCboe(csv), which reads MM/DD/YYYY dates;
- parseDeribit, with candles stamped at the start of the UTC day;
- logReturns, isoWeek and month periods, harFit and harForecast, ewmaState, quantile7, qlike;
- neweyWest (Bartlett kernel) and circularBlockBootstrapSE;
- regimeOf, re-exported from entry.ts;
- ewmaCov, mulberry32;
- issuedForecastAt(i), which uses only the parameters in force on that date.

3. src/lib/ranges.test.ts, with hand-checked fixtures. In addition to the drafted ones:
- a BST Monday currency bar stamped 23:00 UTC Sunday that must be dated Monday and kept;
- the z-quantile builder must refuse a z whose window ends after the refit date;
- the bootstrap SE on a fixed seed.
The owner runs the tests.

4. scripts/backtest-ranges.mjs, in stages:
- check: verifies all 30 hashes and writes ranges-check.json with dropped rows by reason, the weekend assertion, spike, high = low and stale-print lists, and the actual first exam period per series. No scores.
- power: both GARCH settings, with the bootstrap SE included. Also the E2 power gate re-stated on the periods that actually get a range. Commit.
- placebo: the i.i.d. bootstrap, stale forecast, stale gauge and whole-day bootstrap. Commit.
- exam: runs once, only if the check, power and placebo outputs are committed and all hashes still match. Re-hash immediately before running, because the concurrent run shares the xasset- prefix.

5. Wire the site from ranges-results.ts only.

Rules for the build:
- One test-running job at a time.
- No re-downloads are needed.
- cdn.cboe.com stays unused after its 403.
- No Kalshi, stooq, FRED or sec.gov.

SITE USE
This applies only where 2026-12-xx-range-calibration passes for that class and horizon.

1. The card shows the range issued at the last week-end or month-end. It is fixed until the target date and labelled "issued <date>". No range is ever shown for the rest of a period from mid-period, because only period-end ranges were tested.

2. Wording on the card:
- "80-in-100 range for <target date>: $A to $B (value including payouts). Ranges like this held N in 100 on <class> history this forecast never scored (<exam years>)." N is the measured coverage, not 80.
- The 50- and 95-in-100 ranges are shown on a tap.
- "This is how far it may move, not which way. It ended below the range L in 100 times and above it U in 100."
- A note that a payout inside the period lowers the quoted price by about that amount.
- If 2026-12-xx-swing-size-forecast did not pass for that cell, add "width not shown to beat a constant range".
- Say "better than the 60-day figure the site used to show" only if the Y3 condition passed.

3. The French classes (US long and foreign long) have no daily live source. They appear only as evidence ("also held on US stocks 1930-2022"), never as a card.

4. The options figure leads a page only if that cell reads 'options figure better' and passed the timing check. Otherwise it is shown second, as "what option buyers are paying for, usually a little wider than what happens". DVOL is always secondary.

5. The holdings tracker shows a range only on the E4 range pass, labelled as an extension of the result to the user's own weights.

On a fail:
- The 60-day swing is relabelled as a description, not a forecast.
- The card states the measured hit rate of the failed ranges.
- "Too few to tell" cells say "too little clean history to test; no range shown".

ODDS
These are judgement odds, stated before any data is analysed.

E1, swing-size forecast:
- Weekly: US stock funds 0.85, foreign stock funds 0.8, bond funds 0.7, commodity funds 0.6, currencies 0.65, US long 0.95, foreign long 0.85. Bonds, currencies and commodities are a little lower than the draft's figures because the bootstrap SE and the weaker power setting apply.
- Crypto: mostly 'too few to tell'.
- Monthly: 0.45 to 0.65 for the big classes.
- Beating the site's 60-day figure (Y3) in both halves, weekly, on stock classes: about 0.5.
- Weekly headline 'across asset classes': about 0.35.
- Chance the i.i.d. placebo voids the design: about 0.05. Higher if the currency dating bug goes unfixed.

E2, range calibration:
- Weekly, per class: about 0.4 to 0.5. This is below the draft because the 80% rule now needs the 90% confidence interval inside the tolerance.
- Monthly: mostly 'too few to tell'.
- Headline: about 0.15.
- Chance the stale placebo wrongly passes and voids E2: about 0.1.

E3, options gauge:
- SPY monthly 'options figure better': about 0.4. Each fund-option gauge: about 0.3.
- Chance some cell reads 'timing-sensitive': about 0.15.

E4, co-movement:
- C1 beats C2 on EW9 weekly in both halves: about 0.3. C1 beats zero correlation: about 0.9.
- Weekly tracker ranges calibrated: about 0.4.
- Monthly: about 0.85 that it reads 'too few to tell'.

NOTES
What I checked:
- All 30 pinned files match the manifest's sha256 as of this check. The Yahoo fund files carry a 05:45 modified time and the manifest 05:50, so the pinned copies are the concurrent run's.
- The currency bug is confirmed from the timestamps: EURUSD has exactly 703 bars at Sunday 23:00 UTC, and in London time every row falls Monday to Friday.
- Funds are stamped 09:30 America/New_York. BTC is stamped 00:00 UTC.
- The Deribit file holds candles from 2021-03-24 to 2026-12-02. The last one is unfinished, which shows candles are stamped at the start of the UTC day.
- French US ends 2026-09-30 and the Japan file 2026-10-30, both in percent.
- Cboe VIX and VIX9D have OHLC columns, while GVZ and VXTLT have a close only.

Data touched by earlier tests:
- The design said EFA, EEM, VNQ, IEF and DBC are 'entirely unread'. That is true only for 5-day ranges.
- All nine funds had next-month swing read (below-line-swing) and a normal monthly crossing range scored (flip-chance).
- French US fed a volatility-share rule that passed on worst fall.
- The French regions make up most of Developed ex US, which the design itself excluded as seen.
- These series are labelled, not dropped, because none of them has ever had a swing FORECAST scored.

Plain-word glossary:
- QLIKE: a score that is zero for a perfect swing guess and punishes guessing too small more than guessing too big.
- Newey-West / block bootstrap: ways to compute the margin of error when nearby weeks are related.
- TOST: an equivalence test; here, 'the whole 90% margin-of-error band sits inside the tolerance'.
- HAR / EWMA: forecasts of swing built from recent daily, weekly and monthly swing (HAR) or a fading average of past squared moves (EWMA).

Nothing was committed, pushed, tested, built or edited. Only scratch inspection scripts were written, under /private/tmp/claude-501/sk/ (shape.py), and they print shapes only.

DATA
Everything is in /Users/campbellaabbott/Documents/GitHub/pulse-desk/data/cache/. A shape-only manifest with sha256 hashes is in /Users/campbellaabbott/Documents/GitHub/pulse-desk/data/cache/xasset-ranges-manifest.json, which is a new file; no existing file was edited.

Downloaded in this run:

1. Yahoo, xasset-yahoo-<SYM>.json: chart endpoint, period1=0, interval 1d, events div and split.
- SPY: 1993-01-29 to 2026-12-01, 8,518 rows.
- IWM: 2000-05-26, 6,668 rows.
- EFA: 2001-08-27, 6,353 rows.
- EEM: 2003-04-14, 5,947 rows.
- VNQ: 2004-09-29, 5,579 rows.
- TLT and IEF: 2002-07-30, 6,125 rows each.
- GLD: 2004-11-18, 5,543 rows.
- DBC: 2006-02-06, 5,238 rows.
- All funds have daily OHLC plus adjclose and no null closes. adjclose differs from close on about 98-99% of rows for distributing funds, so adjclose is a TOTAL RETURN (dividends reinvested). GLD pays nothing, so adjclose = close: its return is the gold price less the fund fee, which is the true holding return. SPY, IWM and EFA have one 7-day gap (September 2001).
- BTC-USD: 2014-09-17 to 2026-12-02, 4,460 rows. ETH-USD: 2017-11-09 to 2026-12-02, 3,311 rows. Both are 7 days a week, UTC, price only, and the last row is unfinished.
- ^VIX9D: 2011-01-04, 4,001 rows. ^VIX1D: 2023-04-24, 906 rows. These are cross-checks only; Cboe is the primary source.

2. Cboe, xasset-cboe-<IDX>.csv, from cdn.cboe.com daily_prices:
- VIX: 1990-01-02, 9,328 rows.
- VIX9D: 2011-01-04, 4,001 rows.
- VIX1D: 2022-05-13, 1,142 rows.
- GVZ (gold ETF): 2009-09-18, 4,325 rows, close only.
- OVX: 2009-09-18, 4,325 rows.
- VXEEM: 2011-03-16, 3,948 rows.
- VXEFA: 2008-01-02, 4,755 rows.
- VXTLT: 2004-01-02, 5,753 rows, close only.
- All run to 2026-12-01 with no blanks and a maximum gap of 5 days. Unchanged consecutive closes (possible stale prints): GVZ 28, OVX 29, VXTLT 53, VXEEM 16, VXEFA 11, VIX9D 14.
- Cboe answered 403 for EVZ_History.csv (the euro volatility index). Per the house rule I stopped using cdn.cboe.com there and did not retry; VXGDX was never requested. So no options-implied figure exists here for currencies.

3. Deribit, xasset-deribit-DVOL-BTC.json and -ETH.json: public get_volatility_index_data, resolution 1D, 3 pages each. 2021-03-24 to 2026-12-02, 2,080 daily candles each, no gaps, last candle unfinished. DVOL is a 30-day implied volatility, annualised on a 365-day basis.

Already on disk and reused, not re-downloaded:
- history-world-yahoo-EURUSD_X.json: 2003-12-01, 6,002 rows.
- history-world-yahoo-JPY_X.json (dollar-yen): 1996-10-30, 7,850 rows.
- history-world-yahoo-GBPUSD_X.json: 2003-12-01, 6,002 rows.
- The three currency pairs are clean PRICES with no interest carry, so they are not a holding return. Carry is about 0.01-0.02% a day against daily moves around 0.5%, which is negligible for a size forecast. They have 34, 48 and 22 null closes, and 703, 916 and 703 rows dated on a weekend by their UTC stamp; these are dropped and counted.
- history-us-french-F-F_Research_Data_Factors_daily.zip: 1926-07-01 to 2026-09-30, 26,338 rows. Mkt-RF+RF is a total return with dividends included, and CRSP keeps dead companies.
- history-world-french-{Europe, Japan, Asia_Pacific_ex_Japan}_3_Factors_Daily_CSV.zip: 1990-07-02 to 2026-10-30, 9,480 rows each, in US dollars, dividends included, no -99.99 values.
- Coinbase BTC and ETH daily: cross-check only.

Not usable to decide:
- GC=F: front-month futures with roll seams, 83 null closes and 979 rows where high = low. Reported only.
- CL=F: one non-positive close (2020-04-20) and roll seams. Excluded.
- ^GSPC (price only) and ^SP500TR: duplicates of the S&P 500, not used.
- N225, FTSE, GDAXI, HSI: reserved for audit hints 4 and 5.
- Developed ex US: already read by the volatility-share test.

Exam counts (shape only). The exam runs from the first January 1 after 750 return rows to 2022-12-31. Counts are calendar periods, then series-periods:

| Class | Weeks | Series-weeks | Months | Series-months | Split at |
|---|---|---|---|---|---|
| US stock funds | 1,357 | 3,132 | 312 | 720 | 2009-W53 / 2010-01 |
| Foreign stock funds | 939 | 1,774 | 216 | 408 | 2014-01 |
| Bond funds | 887 | 1,774 | 204 | 408 | 2014-07 |
| Commodity funds | 783 | 1,461 | 180 | 336 | 2015-07 |
| Crypto | 314 | 471 | 72 | 108 | 2020-01 |
| Currencies | 1,148 | 2,710 | 264 | 624 | 2012-01 |
| US long (French) | 4,852 | 4,852 | 1,116 | 1,116 | 1976-07 |
| Foreign long (French) | 1,513 | 4,539 | 348 | 1,044 | 2008-07 |

Each series also has about 205 weeks and 48 months in the 2023 to 2026-11 'recent' block.

Two hazards for the build:
- The xasset- prefix is shared with a concurrent run. At 05:45 it re-downloaded the SPY, IWM, EFA, EEM, VNQ, TLT, IEF, GLD, DBC and BTC-USD files about a minute after this run fetched them, and it added many other xasset- files (international indices, QQQ, USO, UUP, mutual funds and others). The manifest records the hashes as they are now. The exam must pin these sha256 values and refuse to run on a mismatch.
- No volatility level, forecast error, coverage, correlation or signal-outcome figure was computed. Power below is stated from counts only.

ALREADY TESTED
Nothing was computed in this run. This is what the repo already holds on swing (how much a market moves), read from the code and the result files.

1. Entry levels: src/lib/entry.ts, scripts/backtest-entry.mjs, scripts/compare-vol.mjs, src/lib/entry-results.ts, generated 2026-11-29. This work was NOT registered. It used Yahoo range=10y daily bars (about 2016-11 to 2026-11) for 60 US stocks and funds (including SPY, IWM, GLD, TLT and HYG, but NOT EFA, EEM, VNQ, IEF or DBC), 18 coins (including BTC and ETH), 7 currency pairs (EURUSD=X, JPY=X, GBPUSD=X and others) and 14 futures (GC=F, CL=F, ES=F, ZN=F, ZB=F and others).
- The question it asked: the deepest low and the highest high over the next 5 sessions, measured in units of 'range' volatility (Parkinson high-low, EWMA 0.94 over 60 days, times sqrt 5).
- How it was scored: the dip shape was learned on each market's older 60% and scored on the newer 40%, about 2023-01 to 2026-11. compare-vol.mjs picked 'range' over flat20, ewma and blend on that same newer 40%, so the choice of method was made on the exam data.
- Result: the 50% buy level filled 5,954 of 11,700 times (equity), 1,885 of 3,486 (crypto), 695 of 1,414 (fx) and 1,430 of 2,730 (futures). Calm, middling and wild thirds were near half, for example equity 2,119, 1,939 and 1,896 of 3,900. Waiting for a dip 'costs' for equity, at about -0.3% with t near -10.
- So 5-day range calibration was effectively SEEN for 2023-01 to 2026-11 on those symbols. It was the low and high, not the end-of-week move, but the question is close. In the design below, every deciding exam ends 2022-12-31, and 2023 onward is reported as a labelled 'recent, partly seen' block.

2. Below-line swing: register entry 2026-12-01-below-line-swing, results in src/lib/below-line-swing-results.ts. The question was whether next month's daily swing is larger after a month-end below the ten-month line. Data: the 9 funds, 12 R2 funds and French 49 industries daily. Verdict: 'no clear swing difference'. The industries passed (ratio about 1.11 and 1.17), the funds did not (1.09 and 1.23, missing in one half). This conditions swing on a trend state. It never forecast the size of a move or scored a range.

3. Flip chance: entry 2026-12-01-check-flip-chance, results in src/lib/flip-chance-results.ts. A normal bell curve built from the 60-session swing (s60) times sqrt(sessions left) was used as the chance of crossing the ten-month line. Verdict: no pass, and the calibration failed. Spiegelhalter z was -1.35, -1.54, -5.05 and -1.44, and the audit (hint 4) reads this as over-forecasting flips. This is the only registered calibration test of a swing-based range, and it failed. Possible causes are the normal tails, the ignored drift, or the level crossing itself. The design below uses empirical (fat-tailed, drift-keeping) quantiles for this reason. Data used: French 49 industries daily 1926-2025, the 9 funds and the 12 R2 funds.

4. Volatility share: matched-risk and volshare-episodes. Last month's swing was used to set a stock share (min(1, median / last)) on the US market and 30 industries, Developed ex US monthly and daily from 1990-07. Verdict: worst-fall pass on one series only, failed on the Ulcer index, and the repeat was 'too few to tell'. This used last month's swing as an implicit forecast but never scored it as one.

5. Live outside readers, model audit 2026-12-02 sections 1D and 2A. The Cboe reader (src/lib/outside/cboe.ts) turns VIX1D, VIX9D and VIX into a symmetric bell curve. It has 1 live read, no calibration, and is excluded from the record. The Deribit DVOL reader matched Polymarket on 90 coin reads (average miss 1.5 points) but has never been scored against outcomes.

6. What the site already shows: portfolio.ts dailySwing is a 60-day standard deviation, shown as 'yearlySwing' on fund cards. portfolioSwing is the 60-day sample swing of the blended portfolio, shown for each model portfolio. Both are presented as descriptions. Neither has been scored as a forecast.

Never tested anywhere in the repo:
- forecasting the SIZE of next week's or next month's move against plain yardsticks;
- calibration of end-of-period ranges;
- options-implied swing against any model;
- whether forecasting how markets move together (correlation) helps a portfolio range.

Clean exam data for THIS question:
- EFA, EEM, VNQ, IEF and DBC are entirely unread for 5-day ranges.
- SPY, IWM, GLD, TLT, BTC, ETH and the three currency pairs are clean only before 2023.
- The French daily US market (1926-2026) and the French Europe, Japan and Asia-Pacific ex Japan daily series (1990-2026) have never been read for any forecast of swing. The US file was read for trend and state-conditional questions, which is disclosed.
- The Yahoo N225, FTSE, GDAXI and HSI series are deliberately left out. They are reserved for audit hints 4 and 5 (flip calibration and out-state swing), which ask a related magnitude question.

===== HINTS =====
SOUND
Neither entry is sound as drafted. Both can be registered once the fixes below are made. I computed no result: no forecast error, coverage rate, state average or signal-outcome link. My only checks were on the cached files' shape: timestamps, dates and the scripts' symbol lists.

SWING ENTRY (2026-12-xx-xasset-swing-within). The question and the within-index measure are good. Three things were not sound.
1. Its only placebo shuffles days at random. That kills volatility clustering, so the placebo cannot fail on the thing most likely to make the SE too small: swing persisting from month to month while 23 markets move together. It can only catch a tilt in the average.
2. The "strictly unseen" condition (c) only asks that the gap be above zero. That is almost no bar.
3. The FX, oil and gold arms are called never used, but they are partly seen (see faults).
With a second placebo that keeps clustering (a circular shift), t ≥ 2 on the unseen arm, and honest labels, it is sound to register.

FLIP ENTRY (2026-12-xx-xasset-flip-recal). Not sound as drafted. Four problems:
1. "Sessions left" is counted from the session that later turned out to be the month's last close. That is a small look-ahead, and it matters on foreign calendars with 11-15 day Lunar New Year and holiday gaps.
2. The power claim scales by sessions (65,000 per half). The real unit is calendar months: 209 in the second half, against 180 for the funds. So the claimed 0.92x/1.10x sensitivity is about two to three times too optimistic.
3. Calibration "passes" whenever the test fails to reject. A noisy test therefore passes more easily, so pass-by-low-power is built in.
4. The deciding yardstick is weak. The frozen US band table measures distance in %, and foreign indexes swing more, so beating it shows only that "scaling by swing beats ignoring it", which the industries already showed (t 5.18).
Also, the size-check placebo draws each index on its own, so it cannot test clustering honesty when crashes hit every market at once.
The corrected entry fixes all of these. It counts sessions left as weekdays to the month-end check, the way the site would. It adds an equivalence bar for calibration, makes the foreign expanding table the deciding yardstick, uses a placebo with a shock shared across markets, and requires a calibration check on the unseen arm. With those fixes it is sound, at lower odds.

FAULTS FIXED
LOOK-AHEAD (flip): left = (index of E_(j+1)) - t uses the realised last session of the month, so future holidays and closures are known at time t. That is the sessions() rule copied from backtest-flip-chance.mjs line 210. On TWII, JKSE and 000001.SS (Lunar New Year gaps of 11-13 days) and on N225 (546 null closes), a 12-day gap counts as about 1 session, which states too small a variance. Fix: left = weekdays after date t up to and including monthEndCheck(t) (src/lib/portfolio.ts line 109), the way the live site would compute it. Use it in BOTH stages, so k* is fitted on the same definition it is scored on; the realised-left version is reported only.
LOOK-AHEAD (both): none in the state/outcome timing itself. State at m-1 uses E_(m-1); swing uses returns dated in m; L = mean of nine finished month ends matches nextExitLevel; s60 = dailySwing(closes,t,60) uses closes up to t only. Dropping a month j+1 for being stale or a reset break uses future data availability. That is accepted as data hygiene and must be stated. No lead-lag claim is made, so the closes not being synchronous across time zones is not an issue here. Calendar-month clusters are the right unit.
UNSEEN (swing/flip FX, OIL, GOLD arms): the design says no entry used H.10, EIA oil or GC=F 'for either question'. In fact GLD (2004-11+), DBC (2006-02+), USO and SLV (R2 funds) were read for BOTH hints. Also, scripts/compare-vol.mjs and backtest-entry.mjs read EURUSD=X, JPY=X, GBPUSD=X, AUDUSD=X, USDCHF=X, USDCAD=X, NZDUSD=X, GC=F and CL=F over range=10y (about 2016-2026) to test calibration of range levels in calm and wild stretches, which is a magnitude question. These arms must be labelled partly seen: gold from 2004-11, oil from 2006-04, FX majors 2016+.
UNSEEN (indexes): confirmed by grep that no script reads history-world-yahoo-N225/FTSE/GDAXI/HSI. But the index sample is fresh in its series, not in time. From 2001 (EFA) and 2003 (EEM), almost every one of the 23 markets sat inside an aggregate fund whose swing and flip results were read, and the funds' second half (2011-07+, t 5.14) overlaps this H2 (2009-07+). The only sample fresh in both series and time is the months before 1996-04. It is added as a reported pre-ETF arm.
OVERLAP/SE (swing): the iid daily-shuffle placebo removes volatility persistence and the co-movement across markets, so its t-share (at most 0.06) almost surely passes. It cannot fail on a dishonest SE. Added a circular-shift placebo: a common calendar offset of 24 months to M-24 moves every index's state sequence against its own swings. That keeps persistence and co-movement but breaks the link. Gate: share of t >= 2 at most 0.08.
OVERLAP/SE (flip): the size-check placebo draws each index independently, so the month-clustered z is tested only where the clustering hardly matters. Added a shock shared by all indexes on each calendar date (rho 0.5), so the gate can fail when 2008-style months flip together.
POWER (flip): the design scales detectable error by sessions. The effective unit is the calendar month (453 and 209). H2 has barely more clusters than the funds sample (180), so the detectable log-odds error is about 0.88x/1.15x, not 0.92x/1.10x. Rough arithmetic with no data: a 6% flip rate with a monthly SD of the flip share around 0.15 gives a relative SE of about 17% in H2. The build must print the exact figure from the correlated placebo before scoring.
PASS-BY-LOW-POWER (flip): '|z| < 2 and |z_L| < 2' rewards noise. Added an equivalence bar: in each half, the month-clustered 2-SE interval of observed/mean(F) must lie within [0.67, 1.5]. This is fixed now and matches the precision the site's 'about N in 100' can honestly carry.
YARDSTICK (flip): the frozen US % band table T is a low bar on foreign markets. Foreign daily SD runs 0.6-1.6% against about 1.0% for the US, so T misplaces their flip rates and any swing-scaled formula clears it. A pass on T would mean only that scaling by recent swing beats ignoring it, which is already known. The deciding yardstick is now E: an expanding foreign band table, with check months strictly earlier, pooled across indexes, and falling back to T in cells with fewer than 30 earlier sessions. T is reported. G_1 > 0 is nearly assured once k* < 1 is fitted on US data. It is kept as a sanity condition, not as evidence.
YARDSTICK (swing): there is no 'last month's swing' yardstick in the pass rule. The claim is only that out-state swing is higher. A pass shows that 'out' marks volatile months. It does not show that 'out' adds anything to recent swing; only the conditional regression can show that. The site copy may not imply more than that.
TAILS/REGIMES (flip): the reliability table covers both ends. Added: reliability reported separately for calm months and stressed months, split at the index's own s60 median taken from earlier months only, plus the top-band misses in 1987-10, 2008-10 and 2020-03.
DATA (checked by opening the files): the gmtoffset date rule is safe. Local session hours are 6-11h for every index, none near midnight, and there are no duplicate dates inside the window. AORD and NZ50 hold a 2026-12-02 duplicate (a null row plus a 17h live row), which the date cut drops. The manifest's 'lastSessionInFile 2026-12-01' is slightly wrong for those two. BSESN/NSEI hold Diwali Muhurat one-hour sessions (local 17-18h, some on weekends: 2019-10-27, 2020-11-14, 2021-11-04, 2022-10-24, ...). Their near-zero returns lower s60 and count toward the 10-close minimum, so a rule drops them. TWII, HSI and STI weekend rows are real make-up sessions and are kept. BVSP 13:00 rows are Ash Wednesday half sessions and are kept. GC=F is front-month and not roll-adjusted, so roll days put false jumps into both swing and line about every two months; it stays a reported arm. H.10 has no weekend prints (no stale weekends) but is a noon New York rate. WTI 2020-04-20 is a reset break.
PLACEBO ABLE TO FAIL: the swing tilt placebo can fail only on the mean. The new circular-shift gate and the correlated-shock flip gate make both size checks able to fail.
MULTIPLE COMPARISONS: these two entries carry four decision lines: the swing pass, the flip pass, the hint-4 line, and 'adds to recent swing'. A concurrent run in the same workflow is drafting calibrated-range tests (data/cache/xasset-ranges-manifest.json), so the family is larger than 'two new tests'. The two-halves conjunctions keep the chance of a pass by luck small. The developed/emerging split and the FX, oil and gold arms are reported only and may never become site sentences without their own registration.
SITE TRUTH: the flip chance is validated only on stock indexes, so it may be shown only on stock funds (SPY, IWM, EFA, EEM, VNQ, not TLT, IEF, GLD or DBC). The swing sentence is likewise for stock funds only; gold's predicted sign is opposite (Baur 2012). The bin count shown on the card must be index-months and calendar months, not days: sessions inside a month share one outcome, so a day count inflates the apparent sample by about 20 times. 'Sessions left' on the site must use the same weekday rule. 'X times' is a ratio of typical daily moves (geometric mean), and the copy must say 'mostly 1990-2026', because 1970-1989 rests on one to seven indexes.
ODDS: the swing PASS odds of 0.8 assumed 80% power at 1.36x. The US results cited (0.10/0.16 log, minus a tilt of about 0.05) come from the cross-sectional measure, which removes the shared time component, so they do not calibrate the within-series gap. That gap should be larger (bear-state swing about 1.5x in the literature). With the added gates, a fair estimate is about 0.6. Flip PASS falls to about 0.15 under the equivalence bar and the E yardstick.

BUILD PLAN
Order (one workflow at a time, under the machine load ceiling):

0. Owner step. Paste the two corrected entries into research/register.json with a real date, replacing "xx", and commit before any script below runs. Also pin in the entry text the sha256 of data/cache/xasset-idx-manifest.json.

1. scripts/backtest-xasset-swing.mjs (new). Steps:
(a) Refuse to run on any sha256 mismatch.
(b) Parse with the fixed close, date, duplicate-date (stop), BSESN Muhurat, break, stale and BVSP rules. Print each index's segments, stale months and scorable months. Differences from the manifest's scorableShape come only from the Muhurat drop and must be listed.
(c) Recompute the split from dates; stop if it is not 2009-07.
(d) Placebo P1 (200 paths, seed 5101) and P2 (all circular offsets 24..M-24). Print both gates and the old measure's tilt. VOID and exit if either fails.
(e) Print the real SE_h and the smallest detectable gap 2 x SE_h before any Dbar.
(f) Real Dbar_h and t_h; t_all on the unseen arm; the pre-ETF arm; reported arms labelled partly seen; the conditional regression with its own P2 check; the seen US arm.
(g) Write src/lib/xasset-swing-results.ts, with the verdict from the registered rule only.
Copy seriesTables and seeded() from backtest-below-line-swing.mjs rather than importing them.

2. scripts/backtest-xasset-flip.mjs (new). Steps:
(a) STAGE 1: a copy of sessions() changed only so that left = weekdays to monthEndCheck(date). Fit k* on S1 and S2, build T, write data/cache/xasset-flip-k.json, and print k*. VOID at a grid edge.
(b) STAGE 2a: the correlated-shock size gate (seed 5201, common g per date). Print the gate, the mean R, the SE of R and the detectable G_E per half. VOID if the gate fails.
(c) STAGE 2b: real scoring with the E yardstick (earlier check months only, T fallback below 30 sessions); the unseen and pre-ETF arms; the calm/stressed reliability; variants D and P; the realised-left version; the arms.
(d) Write src/lib/xasset-flip-results.ts.
clusterStat() and normCdf() are copied exactly. dailySwing, nextExitLevel and monthEndCheck are imported from src/lib/portfolio.ts.

3. A reviewer (not the builder) re-derives N225 D_ih for both halves, one P2 offset, and N225's held sessions for 2008, including the weekday left. Then the repo's tsc checks, run by the owner's workflow, not here.

4. Site: the tracker reads only the results files; both cards appear on stock funds only; every sentence cites its register id; 9-locale changelog entries follow, per the house rule.

No file was edited or written by this skeptic pass.

SITE USE
Swing PASS (stock funds only): "After past outs on 23 foreign stock markets (mostly 1990-2026), the next month's typical daily move was about {X} times that after ins. Out means bigger moves are likely, not that a fall is likely. Register 2026-12-xx-xasset-swing-within." X = exp(Dbar_all), one decimal. "This adds to what recent swings already show" may be added only if the conditional coefficient has t >= 2 in both halves and passes its circular-shift check. Without it, the card should lead with recent swing and present 'out' only as a marker of jumpy months. Swing FAIL: no ratio; only "after past outs, the next month's swing was not shown to differ on fresh markets."

Flip PASS (stock funds SPY, IWM, EFA, EEM and VNQ only): "Chance this month's check turns it out: about {N} in 100." N = round(100 x p_k*) from the fund's adjusted closes, with left = weekdays to monthEndCheck, held between 1 and 99. Second line: "On 23 foreign markets the formula never saw, months stated near {N} in 100 turned out {M} in 100 ({C} fund-months across {D} calendar months)." The counts are in months, not days. Flip FAIL: level, distance and the band's past flip rate with its month count. Hint-4 line only: "the plain formula states flip chances that are too high (fresh markets: {mean F1}% stated against {observed}% seen)."

Each card can be computed daily from closes plus frozen results files, and its truth rests only on the registered verdict. Neither card ever says which way prices will go, and no FX, oil, gold, developed or emerging sentence comes from the reported arms.

ODDS
Swing entry: PASS about 0.6, VOID about 0.07, FAIL about 0.33.
- Down from 0.8 because the circular-shift gate and t ≥ 2 on the unseen arm are now required, and H1's early years rest on 1-7 indexes.
- The US t values (6.55 and 11.58) come from a cross-sectional measure and do not calibrate the within-series gap. The literature's bear-state ratio of about 1.5x (0.41 log) is above the 80%-power line of 0.31 log; a 1.2x truth would likely be missed.

Flip entry: PASS about 0.15.
- Calibration with the equivalence bar [0.67, 1.5] in both halves, plus the unseen arm: about 0.35. H2 has only 209 clusters, and one US-fitted k may not carry to emerging markets.
- G_E ≥ 2 SE in both halves against the fair foreign yardstick: about 0.45.
- G_1 > 0: about 0.8, since it is nearly assured if k* < 1.
- Hint-4 line: about 0.5.

Luck: these two entries carry four decision lines. Under a true null each needs both halves (or a conjunction of gates), so the chance that any one passes by luck is about 1-2%. The workflow's concurrent calibrated-range drafts (xasset-ranges-manifest.json) belong to the same family and must be counted when that family is registered.

NOTES
Checks I ran, all on shape only, with no outcome computed:
- I grepped the scripts. No script reads history-world-yahoo-N225/FTSE/GDAXI/HSI, so the claim that they are unused holds.
- compare-vol.mjs and backtest-entry.mjs pulled Yahoo range=10y for the seven FX majors, GC=F and CL=F, to test range calibration (a magnitude question). GLD, DBC, USO and SLV are in the both-hint fund samples. So the FX, oil and gold arms are partly seen, not unused as the design says.
- I opened all 28 index files. Local session hours under the gmtoffset rule are 6-19h, so the fixed offset cannot shift a date across midnight. The only duplicate dates are 2026-12-02 rows in AORD and NZ50 (one null row plus a live 17h row), which the date cut removes. The manifest's 'lastSessionInFile 2026-12-01' is therefore slightly wrong for those two.
- BSESN/NSEI contain Diwali Muhurat evening sessions at 17-18h local, some on weekends. TWII, HSI and STI weekend rows are make-up sessions. BVSP has Ash Wednesday 13:00 half sessions and some 19:05-stamped rows that look like ordinary closes.
- H.10 has no weekend prints.

Main corrections, in one line each:
1. Sessions left counted as weekdays to monthEndCheck, the same in both stages.
2. A circular-shift placebo for the swing SE.
3. A shock shared across markets in the flip size gate.
4. A calibration equivalence bar, so failing to reject cannot pass on low power.
5. The foreign expanding table as the deciding yardstick, the US table reported only.
6. t ≥ 2 required on the unseen arm, plus a pre-ETF arm.
7. Power counted in calendar months, not sessions.
8. Both site cards limited to stock funds, with counts shown in months.

I made no network request, edited no file and wrote no file.

DATA
Cached in this run: 28 files, one Yahoo request each, 600 ms apart. Host: query1.finance.yahoo.com, chart endpoint, interval=1d, period1=0, User-Agent "Mozilla/5.0 (compatible; PulseDesk/1.0)". There was no 429, 403 or challenge. Other hosts were not needed. Each file holds the raw JSON as served, at /Users/campbellaabbott/Documents/GitHub/pulse-desk/data/cache/xasset-yahoo-idx-<SYMBOL>.json, with the caret removed (for example xasset-yahoo-idx-N225.json). The shape manifest, with sha256 for every file and the fixed build rules, is /Users/campbellaabbott/Documents/GitHub/pulse-desk/data/cache/xasset-idx-manifest.json.

All files are daily exchange sessions in local currency, from the first session to 2026-12-01; the last finished month is 2026-11. Each row lists: first session; sessions with a close; null closes; repeated closes; whole-sample daily log SD, which is the allowed volatility-level statistic, reported for power; then the scorable months and first scorable month under the build rules.

Price-only indexes (no dividends):
- N225: 1970-01-05; 13,992; 546 null; 111 repeats (stale clusters in 1970, 1972 and 1977, so 12 months are not scored); SD 0.0132; 662 months from 1970-11.
- FTSE: 1984-01-03; 10,842; 183; 19; SD 0.0107; 505 from 1984-11.
- HSI: 1986-12-31; 9,852; 252; 12; SD 0.0163; 469 from 1987-11. 1987-10-26 is -40% (real).
- FCHI: 1990-03-01; 9,336; 147; 16; SD 0.0133; 431 from 1991-01.
- AORD: 1984-08-03; 10,702; 169; 55; SD 0.0098; 496 from 1985-06.
- KS11: 1996-12-11; 7,377; 149; 4; SD 0.0174; 350 from 1997-10.
- GSPTSE: 1979-06-29; 11,908; 250; 17; SD 0.0097; 559 from 1980-05. Adjclose differs from close by up to 0.25% on early rows (a rounding artefact), so use the close.
- TWII: 1997-07-02; 7,208; 142; 3; SD 0.0138; 343 from 1998-05. Lunar New Year gaps of 12-13 days. Adjclose differs from close by less than 0.001%.
- SSMI: 1990-11-09; 9,056; 162; 10; SD 0.0109; 423 from 1991-09.
- AEX: 1992-10-12; 8,712; 94; 10; SD 0.0128; 400 from 1993-08.
- BSESN: 1997-07-01; 7,246; 128; 3; SD 0.0141; 343 from 1998-05.
- MXX: 1991-11-08; 8,781; 173; 6; SD 0.0138; 411 from 1992-09. Believed price-only.
- JKSE: 1990-04-06; 8,924; 315; 9; SD 0.0138; 430 from 1991-02. Holiday gaps of 11-12 days.
- STI: 1987-12-28; 9,729; 221; 20; SD 0.0114; 457 from 1988-11.
- IBEX: 1993-07-12; 8,463; 139; 15; SD 0.0138; 391 from 1994-05.
- FTSEMIB.MI: 1997-12-31; 7,387; 13; 55; SD 0.0148; 333 from 1998-11. December stale months in 1998 and 2001-2003.
- BFX: 1991-04-09; 9,054; 143; 13; SD 0.0113; 418 from 1992-02.
- ATX: 1992-11-11; 8,466; 204; 4; SD 0.0134; 399 from 1993-09.
- KLSE: 1993-12-03; 8,106; 200; 6; SD 0.0117; 386 from 1994-10. 1998 moves of ±20% are real (capital controls).
- 000001.SS: 1997-07-02; 7,126; 172; 2; SD 0.0146; 290 from 1999-01. Lunar New Year closures of more than 15 days reset the record in 1998-2002.

Total-return indexes:
- GDAXI (DAX performance index): 1987-12-30; 9,844; 168; 0; SD 0.0136; 457 from 1988-11.
- BVSP (Ibovespa, gross): 1993-04-27; 8,322; 178; 19; SD 0.0210. Rows before 1994-07-01 are dropped because of hyperinflation, leaving 379 months from 1995-05.
- NZ50 (gross): 2003-01-03; 5,904; 122; 2; SD 0.0072; 263 from 2003-11. Null closes in 2012-11..2013-02 force a reset.

Reported only, not deciding:
- STOXX50E, from 2007-03-30, 4,933 sessions, no currency field. It is an aggregate of the European indexes above.
- AXJO, from 1992-11-23. A near-duplicate of AORD.
- NSEI, from 2007-09-17. A duplicate of BSESN.

Excluded:
- TA125.TA: 1,273 repeated closes, with 248 stale months in 1992-2013.
- MERV: Yahoo returned 1 row.

Fixed rules for these files:
- Use the quote close, never adjclose.
- Date = timestamp + meta.gmtoffset. A UTC date would move 4,791 AORD, 4,001 AXJO and 6,026 NZ50 sessions to the previous day, which corrupts month ends.
- Reset break: a calendar month with no data, fewer than 10 closes, or a gap of more than 15 days. The record restarts the month after.
- Stale month: 3 or more repeated closes. The month is not scored, but the record is not reset.

Shape from dates alone (no outcomes): the deciding 23 indexes give 9,595 scorable series-months, 1970-11..2026-11. The series-month median puts the second half at 2009-07. The first half has 4,802 series-months over 453 calendar months; the second has 4,793 over 209. The strictly unseen arm (dropping N225, FTSE, GDAXI, GSPTSE and AORD from 1996-04, when their own-country ETFs EWJ, EWU, EWG, EWC and EWA begin) has 4,007 and 3,748 series-months. Series per month: 1 in 1975 (N225 alone), 7 in 1990, 21 in 2000, 23 from 2010.

For power only: the SD across months of each index's log monthly swing is 0.35-0.58, median 0.47. The geometric-mean daily SD is 0.60%-1.57%.

Why price-only matters little at one month:
- Dividend yields of 1.5-4% a year are 0.1-0.35% a month. A typical one-month SD is 4-6%, so the drift shift is under 0.1 SD.
- L and P are both price levels of the same index, so the month-end check is self-consistent.
- Ex-dividend drops add almost nothing to a daily SD.
- The exception to watch is Japan's ex-dates in late March and late September (about 0.5-0.9% just before the check). It is reported.

Already cached and reused (sha256 in history-world-manifest.json):
- history-world-github-exchange-rates-daily.csv: Fed H.10, 22 currencies, 1971-01-04..2026-11-20, spot with no carry, about 4% blank rows. 19 are used. Hong Kong (peg), China (managed) and Venezuela are dropped.
- history-world-github-oil-prices-wti-daily.csv: EIA spot 1986-01-02..2026-11-24. The non-positive close on 2020-04-20 counts as a reset break.
- history-world-github-oil-prices-brent-daily.csv: 1987-05-20..2026-11-24.
- history-world-yahoo-GC_F.json: COMEX gold front month, 2000-08-29 onward, not roll-adjusted, price only.
- For fitting k only, the seen data: flip-chance-49_Industry_Portfolios_daily.zip and flip-chance-yahoo-*.json.

Could not be had:
- Clean daily gold spot on an allowed host. GC=F has small jumps at each contract roll. The datahub gold file is monthly only.
- Argentina (MERV).
- A usable Israel series before 2014.
- Pre-1984 daily history for any foreign index except N225, plus GSPTSE from 1979.

Other xasset-* files in the folder (xasset-cboe-*, xasset-deribit-*, xasset-yahoo-<ETF>.json) came from another run. They were not touched or read.

ALREADY TESTED
What the repo has already tested on these two questions, read from research/register.json (31 entries), src/lib/below-line-swing-results.ts and src/lib/flip-chance-results.ts:

(1) 2026-12-01-below-line-swing (test 41). Measure: within each calendar month, the average log swing of the series that were below their line minus the average of those above it, with Newey-West lag 1 standard errors. Data: 49 US industries 1927-05..2026-09 (split 1977-01) and 21 Yahoo funds 1996-03..2026-11 (split 2011-07). Results: industries +0.103 log (t 6.55) and +0.156 (t 11.58); funds +0.091 (t 1.67) and +0.211 (t 5.14). The funds' first half missed, so the verdict was FAIL, "no clear swing difference". The builder's placebo showed the measure is tilted even on memoryless paths. The placebo average gap was +0.052/+0.054 on industries, where 99.5% of placebo paths would have passed, and +0.040/+0.076 on funds, where 19.5% would have passed. The cause: series that are jumpier by nature sit below their line more often. The pass rule did not subtract this tilt.

(2) 2026-12-01-check-flip-chance (test 42). Formula: p = NormalCDF(ln(L/P)/(s60 x sqrt(sessions left))), with nothing fitted. It was compared with an expanding band table (yardstick).
- Industries: gain t 5.18 and 2.11. Calibration z -1.35 and -1.54 (did not reject). Mean stated chance against observed rate: 5.7% vs 5.4%, then 6.7% vs 5.75%.
- Funds: gain t 1.35 and 2.70. z -5.05 (rejects) and -1.44. Stated 7.7% vs observed 4.5%, then 7.7% vs 6.2%.
- Verdict: no pass, and no chance is shown.
- The stated chance was too high in 4 of 4 halves.

Audit 2026-12-02 section 4 ranks these as hint 5 (odds 0.9) and hint 4 (odds 0.55). It names N225, FTSE, GDAXI and HSI as unused.

The two "spent" lists show what each data source has already been read for:
- Direction: French International Countries monthly 1975-1990 (ten-month-fresh-markets), JST yearly 1872-1974, AQR commodities and GW long bonds to 1999.
- Both hints: the country ETFs EWJ, EWG, EWU, EWC and EWA, plus EFA and EEM, 1996-2026.
- Never read by any script: the daily foreign index levels. The 2026-12-01 history-world copies of N225, FTSE, GDAXI and HSI were cached but no script reads them. The other 19 indexes are new in this run.
- No register entry has used FX H.10 daily, EIA oil spot or GC=F for either question.

Every other stock-side test of direction failed. The one pass anywhere is the weather station correction.

===== CO-MOVEMENT =====
SOUND
As drafted, entry 2 is NOT sound and should not be registered. Four faults could each produce a false pass, or a fake fail, that the pass rule would accept.

(a) K1, K2 and K7 have the wrong null. "Null" means the no-effect case the test compares against. If correlations do not persist, the half-recent forecast does not tie the long-run figure; it LOSES, because it adds last quarter's sampling noise. So under no effect, t is negative, not centred on zero. The two-sided carry rule (|t| >= 2) can therefore carry pure noise "against the literature". Synthetic check (a) fails by construction. The placebo "use a quarter at least 9 back" is not a null either: stock-bond regimes last about 20 years, so an old quarter still carries real information.

(b) VUSTX and VFITX have a data fault I confirmed from the files. These funds accrue income daily, so their NAV does not drop on distribution dates. On about 485 and 427 monthly distribution days, the median close-to-close change was +0.18% and +0.09%, against 0.0% on other days. TLT, which does pay out of its price, dropped a median -0.35% on its distribution days. Yahoo's adjusted close still adds each payment on a single day, which plants a fake jump of about 0.3-0.4% in every month. K2, K4 and K7 decide on VUSTX, so this enters all three.

(c) The K9 and K10 trade version has look-ahead. It reads oil's or the dollar's Friday New York close and trades emerging stocks at that same close.

(d) The placebo runs the whole pipeline, confirm half included, BEFORE the shortlist hash is committed. That breaks the design's own rule that no confirm-half row is read first.

The corrected entry 2 below fixes all four and is sound to register, with three conditions:
- K6 decides only if the parallel calibrated-range run has not first scored a VIX-based emerging-market swing forecast on K6's confirm months. If it has, K6 is report-only.
- K2 and K4 are labelled replications. The stock-bond sign history (2022 flip) is already written into src/lib/price-drivers.ts, so their confirm half is not unknown to the designer.
- K8 to K10 are sound but nearly powerless. They can only detect a lean larger than any published one.

Entry 1 (the descriptive record) is sound once these fixes are folded in:
- weekly figures shown for every pair with an asynchronous member, meaning one not priced at the 16:00 New York close (futures, the dollar index, the commodity index, VEIEX, French Developed, BTC);
- the VUSTX/VFITX income fix;
- longer blocks and a placebo of its own for the calm-versus-stressed difference;
- per-decade figures, so that a whole-record stock-bond correlation is not shown as one stable number;
- no "worst fall" figure for front-month futures or the spot commodity index, which are not holdable.

Nothing in this run computed a correlation, forecast error, coverage rate, signal-outcome link or swing level.

FAULTS FIXED
1. NULL NOT CENTRED (K1, K2, K7). If correlation does not persist, A = 0.5 x last quarter + 0.5 x long-run mean has a larger expected squared error than the long-run mean. The difference is about 0.25 x sigma^2 - 0.75 x sigma^2/k > 0 for k > 3, where sigma^2 is the sampling variance of one quarter's z and k the number of earlier quarters in the mean. So under 'no effect' t is NEGATIVE, and pooled over 55 pairs it can be strongly negative. Consequences: the two-sided carry |t| >= 2 can carry noise 'against the literature'; synthetic check (a) ('|t| >= 2 in at most 8% of runs') fails by construction; and the placebo that replaces last quarter by a quarter at least 9 back is not a null, because correlation regimes last years, so an old quarter is still informative and the placebo can 'confirm' real persistence and void the entry. FIX: one-sided carry (t >= 2 in the published direction only). The placebo becomes a null-imposed circular block bootstrap of the de-meaned d series (blocks of 8 quarters). The old-quarter comparison is kept as report-only.
2. VUSTX/VFITX INCOME ARTEFACT (decisive for K2, K4, K7; also entry 1 LTSY/ITSY). Checked on the cached files: on about 485 monthly distribution days the median VUSTX close-to-close change was +0.18% (VFITX +0.09%, about 427 days), against 0.0% on other days; the median distribution was 0.41% and 0.33% of NAV. TLT, a fund that pays out of its price, fell a median -0.35% on its 290 distribution days, as it should. So the Vanguard Treasury NAVs accrue daily and do not drop at payment, while Yahoo's adjclose adds each payment on one day. Every month gets a fake jump of about 0.3-0.4% in the bond series, which distorts daily correlation, monthly swing and the 60/40 mix's realised swing. FIX: for VUSTX and VFITX, daily return = ln(close_t/close_t-1); on a distribution of at least 1% of the previous close (capital gains, which do lower the NAV), use the adjclose ratio instead; FALLS uses adjclose levels.
3. LOOK-AHEAD IN THE K9/K10 TRADE VERSION. The signal x_t is USO's or UUP's weekly return to Friday's 16:00 New York close, and the trade buys or sells EEM at that same close. Nobody can know a close and trade at it. FIX: positions change at the close of the first session after F_t and are held to the first session after F_t+1. K8 is fine as written: the Coinbase price is set 3-4 hours after the US close.
4. THE PLACEBO READS THE CONFIRM HALF EARLY. In the order given, the whole-pipeline placebo (confirm and Holm included) runs before DISCOVER and before the shortlist hash is committed, so it reads every confirm-half outcome row. FIX: P1, run before DISCOVER, uses the discover half only and gives each candidate's false-carry rate. P2, run after the shortlist hash is committed and before the real CONFIRM, gives the whole-pipeline false-confirmation rate. Both print rates only.
5. ASYNCHRONOUS CLOSES ARE WIDER THAN DECLARED. Not only VEIEX, French Developed and BTC: GC=F and CL=F (settlement around 13:30 and 14:30 ET), ^SPGSCI (built from settlement prices), DX-Y.NYB, and the bond-fund NAVs (priced to the 15:00 bond close) are not set at the 16:00 stock close, so their daily correlations with US stocks are biased toward zero. VEIEX also moved to fair-value pricing during the 2000s, a bias that CHANGES OVER TIME and can make correlation look more persistent in K1. FIX: entry 1 shows weekly figures for every pair with a non-16:00 member, with daily as reference only. K1 also reports a version without the DEV and EM pairs. K6 reports EEM, and also VEIEX's swing corrected for neighbouring-day carry-over (sum of squares plus twice the lag-1 cross-products).
6. THE VIX SOURCE IS A FORK. The design picks Cboe 'if pinned in a manifest', which a builder could resolve either way. xasset-cboe-VIX.csv is already pinned (sha256 486c8969771583342d9c28a0b31ea9711504277d1dde01c507b6344636768123) in data/cache/xasset-ranges-manifest.json. FIX: Cboe is fixed as primary now; Yahoo ^VIX (96fae02c...) is a cross-check only.
7. THE DESIGN'S DATA CLAIMS DO NOT MATCH THE CACHED FILES. DX-Y.NYB: 2,917 of its 3,129 null rows are empty Sunday placeholders, and with the date rule (NY date of timestamp + 12 h) there are 0 duplicate dates, not 58. CL=F's -37.63 is stamped 2020-04-20 00:00 ET, not 04-19. GC=F and CL=F start 2000-08-30 and 2000-08-23 by NY date. 44 bars in each of GC=F, CL=F and DX-Y are stamped 09:30 on early-close days; their dates are unaffected. Yahoo ^VIX's 331 nulls are US holidays in a calendar that fills every weekday. ^SPGSCI's one null is today's unfinished bar. history-us-yahoo-GSPC-from1927.json has no Saturday sessions before 1952 (about 250 rows a year). VFITX has 1,297 and VUSTX 747 unchanged consecutive NAVs, because the NAV is rounded to the cent. The ETF files the design says it downloaded were downloaded again by the parallel run at 05:45 (xasset-ranges-manifest.json), and the current hashes match that manifest.
8. THE SPENT-DATA LIST IS INCOMPLETE. French Developed ex US daily was read in 2026-12-01-volshare-episodes (swing). GC=F, CL=F, BTC, SPY, QQQ, IWM, GLD and TLT had ten years of daily swing read in compare-vol, compare-regime and backtest-entry. QQQ, USO, TLT and IEF were read in below-line-swing and flip-chance. EEM, EFA, GLD, DBC, VNQ, IEF and TLT were read in deep-break, cut-winners and the portfolio covariance forecast (2007-2026, which is K7's confirm era, by proxy). The statement that the fund layer never decides is false: K8-K10 decide on QQQ, EEM, USO and UUP. The stock-bond sign history (the 2022 flip) is already written into src/lib/price-drivers.ts, so K2 and K4's confirm half is not unknown to the designer. None of these series was ever used for correlation or lead-lag, but each must be disclosed.
9. OVERLAP WITH THE PARALLEL RUN. K6 (VIX to next month's emerging-market swing) is the same question family as the concurrent calibrated-range run, whose manifest pins VIX, VXEEM and EEM. Two entries scoring the same months would double-dip and break each other's 'unseen' status. FIX: K6 decides only if its CONFIRM runs before any other registered entry scores a VIX- or VXEEM-based emerging-market swing forecast on months from 2010-10. Otherwise it is report-only. claims.py must record which run goes first.
10. K1's UNITS AND SPLIT ARE AMBIGUOUS. Pairs such as USL-USD (1971) and USL-COM (1984) could be scored decades before 1988Q3, so a 'mechanical cut at the middle unit' would move the split. FIX: K1's scored quarters and halves are fixed by date: 1988Q3..2007Q2 and 2007Q3..2026Q3.
11. THE CALM-VERSUS-STRESS ERROR BANDS ARE TOO NARROW (entry 1). The stress state lasts for months, so 21-day or 8-week blocks understate the error, and the error-band check tests only zero correlation, never the difference. FIX: blocks of 63 days or 13 weeks for the difference, plus a placebo that shifts the stress state in time.
12. A WHOLE-RECORD CORRELATION ACROSS SIGN REGIMES IS MISLEADING. The stock-bond FULL figure averages the regimes before 2000, from 2000 to 2021 and after 2022. FIX: per-decade weekly correlations are added, and every band is labelled 'sampling error only; does not show how much the relationship changed over time'.
13. FALLS ON SERIES NOBODY CAN HOLD. Front-month futures have unadjusted roll jumps, and CL=F's negative close must be dropped, which removes the April 2020 crash from its path. The spot GSCI is not holdable either. FIX: no WORST or TYPICAL fall is shown for CL=F, GC=F or ^SPGSCI. Gold, oil and commodity falls are shown on the F layer only (GLD, USO, DBC).
14. GC=F STALE PRINTS. The ranges manifest counts 979 rows with high equal to low, plus 83 nulls (mostly 2000-2006). FIX: a stale-month rule, the same as the idx run's: a month with 3 or more closes equal to the previous valid close is not scored for K5.
15. FORBES-RIGOBON IN K4 AND K5. Higher stock swing in stress enlarges a measured correlation in whichever sign it already has. So a mechanical c < 0 is expected while the stock-bond correlation is negative, and c > 0 while it is positive. FIX: c is reported split by the sign of Z_m (report only), and any confirmation is worded as 'what happened'.
16. PERSISTENT PREDICTORS (K4 STRESS, K6 ln VIX). Their innovations are correlated with the outcome's, which can bias the coefficient in samples this size (Stambaugh). A circular-shift placebo cannot see that bias, because the shift breaks the innovation link. FIX: report each predictor's AR(1) coefficient and the correlation of its innovations with the regression residuals. For K1, K2 and K7, use the Harvey-Leybourne-Newbold small-sample factor and Student t(n-1).
17. POWER. The figures follow the stated formula. With the odd unit going to CONFIRM, the confirm n are K8 296, K9 538 and K10 515, which changes nothing material. HAC with persistent loss differences lowers the effective n, so the stated thresholds are optimistic. K8-K10 can only detect leans 2 to 5 times larger than any published one.
18. HOW MANY FIGURES LUCK MAKES. K1 by pair gives 55 t's (about 2.75 above |2| by luck), plus the regime splits, the EEM versions and the old-quarter comparison. All of them must be labelled 'reference, not deciding', with their luck count printed. The three concurrent magnitude designs (co-movement, ranges, idx) are one programme; the luck count over the programme must also be printed.
19. THE SITE STATEMENT IS UNDERSPECIFIED. A confirmed K1 is about L-layer pairs, while the site shows fund pairs. FIX: the site's figure is tanh(0.5 x z of the funds' last full quarter + 0.5 x the pair's mean quarterly z from the L layer, continued by the funds after the L file ends). It is labelled as tested on the long series, 2007Q3-2026Q3. It never comes with a range or a 'how often it held' claim.
20. SMALL GAPS. IRX has 102 null closes (carry the last valid one forward). The stress state's 80th-percentile threshold starts in the 1930s and drifts (report the share stressed by decade). The USL series appended from SPY must use SPY's adjclose log returns and be labelled.

BUILD PLAN
0. Before registering. Go through coordination/claims.py, because the parallel runs (ranges, idx) share the 'xasset-' prefix and the magnitude question.
   - Write data/cache/xasset-manifest.json with the sha256 values listed in entry 1's provenance. Several are already in xasset-ranges-manifest.json, and they match the files on disk today.
   - Record the corrected shape facts: DX-Y's 2,917 empty Sunday rows; CL=F's -37.63 dated 2020-04-20; the first NY dates 2000-08-30 (GC=F) and 2000-08-23 (CL=F); the 44 bars stamped 09:30 on early-close days; Yahoo VIX's 331 holiday nulls; no Saturdays before 1952 in GSPC-from-1927; the VUSTX/VFITX NAV not dropping on payment dates.
   - Fix Cboe VIX as the source now.
   - Record in claims.py the order between K6 CONFIRM and any emerging-market swing test in the ranges run.
   - Paste both corrected entries and commit.

1. Loaders, copied into each script.
   - Yahoo: NY date of (timestamp + 12 h); keep the later duplicate; drop nulls and non-positive values, counting each by reason.
   - The bond-fund return rule for VUSTX and VFITX: close returns, except the adjclose ratio on distributions of at least 1% of the previous close.
   - French zip, first block.
   - Coinbase candles.
   - Cboe CSV (MM/DD/YYYY).
   - Stop on any sha256 mismatch. Unit tests on fixed fixtures cover the date rule, the bond-fund rule (a fixture with a 0.4% monthly payment and an unchanged NAV) and weekly alignment.

2. scripts/backtest-xasset-confirm.mjs, with stages synth | p1 | discover | p2 | confirm.
   - hac() and sharpeTest() are copied unchanged from scripts/backtest-lowvar.mjs. Add the HLN factor and Student-t p-values.
   - Synthetic checks:
     (a) Independent random walks with fixed swings (round numbers, not read from the data): K3-K6 and K8-K10 reach |t| >= 2 in at most 8% of 500 runs. K1, K2 and K7 reach t >= 2 in at most 8%; their t is EXPECTED to be negative on average, and the script prints that mean.
     (b) A DCC process (a = 0.03, b = 0.95): K1 comes out positive in more than 80% of runs.
     (c) A planted lag of 0.15: K9's detection rate is within 10 points of the stated power.
     (d) A fixture with a planted same-close trade: the K9 trade version must refuse it, which proves the one-session delay.
   - p1 runs on the discover half only.
   - discover writes research/xasset-shortlist.json. Its sha256 goes into the register and is committed.
   - p2 prints rates only.
   - confirm refuses to run on a hash mismatch, then writes src/lib/xasset-confirm-results.ts.
   - The placebo is the heavy part, about 10-20 minutes. Keep to one test-running workflow at a time.

3. scripts/xasset-record.mjs (entry 1).
   - Stage A at any time.
   - Stage B is refused by code until the shortlist and confirm-results hashes match the register. It writes src/lib/xasset-record-results.ts with the weekly, decade, stress and down-week figures, both placebos (P-a and P-b) and FALLS for holdable series only.
   - The monthly refresh (LAST1Y, stress state, down-week tallies) goes in src/lib/xasset.ts, with the same rules and fixture tests.

4. Site. Every number is generated from the results files and cites its register id.
   - holdings.tsx panel; action-board.tsx fund line; sell-tests.ts 'what was tried' lines; changelog entries.
   - Weekly figures for asynchronous pairs.
   - No range or coverage claim anywhere.

Builders must not:
- download anything new;
- swap the VIX source or the bond-fund rule;
- tune any window, weight, threshold, lag or block length;
- read confirm rows before the shortlist hash is committed;
- run entry 1 stage B early;
- hand-write any number into the copy.

SITE USE
What the site gets is mostly description, plus at most one or two tested forward-looking figures. Every number comes from the results files, cites its register id, and says "how these have moved", never "will". Not advice, and the site places no trades.

Holdings panel, "How your holdings move together":
- Each fund is mapped to one of the 14 classes. Anything unmapped is listed as "not in the record".
- A grid of weekly correlations: the whole record with its band (labelled "sampling error only"), the last 52 weeks beside it, and the stock-bond and stock-gold figures by decade, so a reader can see the regime changes.
- One calm-versus-stressed line per pair, with the Forbes-Rigobon caution (part of any rise in stress is a side effect of bigger swings).
- The bad-weeks line: "In the {N} weeks since {year} when US stocks fell 5% or more, {fund} fell in {a} of them."
- The current stress state, with its date.

Depending on entry 2:
- K1 or K2 confirmed: an "estimate for this quarter" column. It is half the funds' last-quarter correlation and half the long-run figure, labelled "tested on long index series 2007Q3-2026Q3: closer than the long-run figure alone". There is no range and no "how often it held".
- K7 confirmed: the 60/40 swing estimate may use the recent correlation. Otherwise the long-run correlation is used, labelled.
- K4 or K5 confirmed: a dated "after stressed month-ends" line, worded as what happened, not why.
- K3 confirmed: one line on sector funds moving more alike after a VIX jump.
- K6 confirmed (only if it still decides): the EEM card's swing line may use VIX.

Fund card: weekly correlation with US stocks (whole record and last year), down-week tally, worst fall and typical within-year fall. Falls are shown for holdable funds only, never for futures or the spot index. A K8-K10 lead-lag line appears only if it is USABLE; the expected outcome is that none is.

Every figure can be computed daily or monthly from fresh Yahoo pulls with the same date and return rules. The only claims that go beyond history are the quarterly correlation estimates, and they are stated as more accurate than the long-run figure, never as a range.

ODDS
These are estimates made before any data is read.

Entry 1:
- Error-band check P-a flags its bands: about 0.10.
- Stress-difference placebo P-b flags its bands: about 0.25, because the stress state persists for months.

Entry 2, chance each candidate is CONFIRMED:

| Candidate | Chance | Why |
|---|---|---|
| K1, correlation persistence across all pairs | about 0.85 | Persistence is well replicated, and the null now correctly expects A to lose, so a pass is a real result. |
| K2, stock-bond alone | about 0.55 | |
| K7, recent correlation in a 60/40 swing forecast | about 0.35 | |
| K3, VIX jump to industry co-movement | about 0.30 | |
| K4, stress to stock-bond correlation | about 0.20 | The pooled sign regimes and the Forbes-Rigobon effect partly cancel. |
| K5, stress to stock-gold correlation | about 0.15 | |
| K6, VIX to emerging-market swing | about 0.45 if it still decides | About 0.4 that the parallel ranges run makes it report-only first. |
| K8, Bitcoin after the Nasdaq | about 0.04 | |
| K9, oil to emerging stocks | about 0.04 | |
| K10, the dollar to emerging stocks | about 0.04 | |

USABLE after costs, for any of K8-K10: about 0.01-0.02.

At least one confirmation: about 0.9, carried by K1. That would be a replication, not a discovery.

The chance the whole-pipeline placebo (P2) voids the entry: about 0.05. It is driven mostly by HAC standard errors being too small in K1, K2 and K7 over 77 quarters.

The chance the drafted (uncorrected) entry would have produced a misleading verdict: about 0.3. The main routes are the fake monthly jump in VUSTX and a K1 "carried against the literature" by noise.

NOTES
This was a skeptic pass only. Nothing was registered or edited; there was no commit or push, and no test or server was run.

What I read:
- research/register.json, all 31 entries;
- model-audit-2026-12-02.md, section 4;
- the spent-data passages of long-history-2026-12-01.md and entry-exit-2026-12-01.md;
- the ticker lists in scripts/backtest-entry.mjs, compare-vol.mjs, compare-regime.mjs, backtest-below-line-swing.mjs, backtest-flip-chance.mjs, backtest-matched-risk.mjs, backtest-volshare.mjs, backtest-deep-break.mjs and backtest-cut-winners.mjs;
- src/lib/portfolio.ts and src/lib/price-drivers.ts;
- data/cache/xasset-ranges-manifest.json and xasset-idx-manifest.json.

Shape checks run on the cached files: dates, row counts, timestamp hours, weekdays, nulls, duplicates, unchanged consecutive closes, distribution counts and sizes, and the full sha256 values listed in entry 1's provenance.

One check went a little further than counting. To confirm the return definition of VUSTX and VFITX, I compared the median close-to-close change on distribution days with the median on other days, within each single series. This is a check on how the data is built, not a result: no correlation, forecast error, coverage rate, signal-outcome link or level of volatility was computed. The check script is /private/tmp/claude-501/-Users-campbellaabbott-Documents-GitHub-resume-signal-pro-New-Folder-With-Items/6f30db3c-00d4-41c6-8fd4-b280238275aa/scratchpad/shape.py; it and shape2.py there are throwaway.

No network requests were made in this pass.

Coordination warning: the calibrated-range run and the idx run share the 'xasset-' prefix. The ranges manifest says that run downloaded the ETF files again at 05:45, so the current hashes are of its copies. Its tests on EEM and VIX swing overlap K6.

DATA
Everything I downloaded in this run is in /Users/campbellaabbott/Documents/GitHub/pulse-desk/data/cache/. sha256 prefixes are given below; the full hashes go into the entries' provenance at registration.

General rules for the Yahoo files:
- Each came from one request: query1.finance.yahoo.com v8 chart, interval=1d, period1=0, User-Agent "Mozilla/5.0 (compatible; PulseDesk/1.0)", 500 ms apart. Every reply was 200.
- Each file holds open, high, low, close, volume, adjclose, and dividend and split events.
- "adj" means adjclose includes reinvested distributions, so the series is a total return. "price only" means adjclose equals close.

ETFs (total return, New York close):

| File | Dates | Rows | Distributions / notes |
|---|---|---|---|
| xasset-yahoo-SPY.json | 1993-01-29..2026-12-01 | 8518 | 136 |
| xasset-yahoo-IWM.json | 2000-05-26..2026-12-01 | 6668 | 107 |
| xasset-yahoo-EFA.json | 2001-08-27..2026-12-01 | 6353 | 47 |
| xasset-yahoo-EEM.json | 2003-04-14..2026-12-01 | 5947 | 47 |
| xasset-yahoo-TLT.json | 2002-07-30..2026-12-01 | 6125 | 290 |
| xasset-yahoo-IEF.json | 2002-07-30..2026-12-01 | 6125 | 292 |
| xasset-yahoo-VNQ.json | 2004-09-29..2026-12-01 | 5579 | 88 |
| xasset-yahoo-GLD.json | 2004-11-18..2026-12-01 | 5543 | none (it pays no distributions; total return equals price) |
| xasset-yahoo-DBC.json | 2006-02-06..2026-12-01 | 5238 | 9 |
| xasset-yahoo-USO.json | 2006-04-10..2026-12-01 | 5194 | none; 1 split |
| xasset-yahoo-UUP.json | 2007-03-01..2026-12-01 | 4971 | 9 |
| xasset-yahoo-QQQ.json | 1999-03-10..2026-12-01 | 6976 | 90 |

None of these files has a null close. Each has one gap longer than 5 days: 2001-09-10 to 09-17, when the market was closed.

Mutual funds (total return; the price is the NAV, set from local-market closes):

| File | Dates | Rows | Distributions |
|---|---|---|---|
| xasset-yahoo-VUSTX.json (long Treasuries) | 1986-05-19..2026-12-01 | 10213 | 504 |
| xasset-yahoo-VFITX.json (intermediate Treasuries) | 1991-10-28..2026-12-01 | 8836 | 436 |
| xasset-yahoo-VGSIX.json (REITs) | 1996-05-13..2026-12-01 | 7688 | 123 |
| xasset-yahoo-VEIEX.json (emerging markets) | 1994-05-04..2026-12-01 | 8200 | 149 |

No nulls in any of the four.

Indexes and futures (price only, no income):

| File | Dates | Rows | Notes |
|---|---|---|---|
| xasset-yahoo-GSPC.json | 1970-01-02..2026-12-01 | 14351 | |
| xasset-yahoo-IXIC.json | 1971-02-05..2026-12-01 | 14073 | |
| xasset-yahoo-RUT.json | 1987-09-10..2026-12-01 | 9881 | |
| xasset-yahoo-SPGSCI.json, 'S&P GSCI' | 1984-01-03..2026-12-02 | 10814 | 1 null. Whether it is the spot, excess-return or total-return version could not be confirmed, so treat it as earning no collateral interest. |
| xasset-yahoo-DX-Y_NYB.json, dollar index | 1971-01-04..2026-12-02 | 17327 | 3129 null closes spread over 1971-2026. 58 duplicate dates, all bars stamped on a Sunday. |
| xasset-yahoo-GC_F.json, gold front future | 2000-08-29..2026-12-02 | 6673 | 83 nulls, mostly 2000-2006. 2 duplicate dates. |
| xasset-yahoo-CL_F.json, oil front future | 2000-08-22..2026-12-02 | 6678 | 80 nulls. One non-positive close: -37.63, the 2020-04-20 session, which carries a 04-19 timestamp. 2 duplicate dates. Roll jumps are not adjusted. |
| xasset-yahoo-VIX.json | 1990-01-02..2026-12-02 | 9632 | 331 nulls |
| xasset-yahoo-BTC-USD.json | 2014-09-17..2026-12-02 | 4460 | UTC days, no gaps |

Date rule found from the shape: futures and the dollar index are stamped at the session open, which can be the previous evening. Every entry therefore dates a Yahoo bar by the New York calendar date of (timestamp + 12 hours) and, when two bars share a date, keeps the later one.

Kenneth French (mba.tuck.dartmouth.edu), one request each:
- xasset-french-Developed_ex_US_3_Factors_Daily_CSV.zip (96f4ea8f...). Daily, 1990-07-02..2026-10-30, 9480 rows, columns Mkt-RF, SMB, HML, RF in percent, no -99.99 values. It is a total return in dollars, built from local closes.
- Emerging_5_Factors_Daily_CSV.zip answered 404, so there is no free daily emerging total-return series from French.

Deribit public API, two requests: xasset-deribit-dvol-btc-1.json and -2.json. Bitcoin's implied-swing index (DVOL), daily open, high, low and close, 2021-03-24..2025-12-02, 1715 rows. The last year is missing because I set the end timestamp to 2025-12-02 by mistake. The two-request limit was used up, so it was not re-requested. It is descriptive only.

Not obtained:
- cdn.cboe.com VIX_History.csv answered 307, redirecting to cdn-api.cboe.com, a host not on the allowed list. I did not follow it.
- home.treasury.gov's all-years par-yield CSV answered 404. The per-year route would need about 36 requests, so it was not used.
- fiscaldata has no daily bond return series, so it was not used.
No host answered 429, 403 or a bot challenge.

Files I did not download, used as they are, each pinned:
- history-us-french-F-F_Research_Data_Factors_daily.zip (96c23b88..., 1926-07-01..2026-09-30)
- history-us-french-Portfolios_Formed_on_ME_daily.zip (ec992e06..., two blocks: 'Average Value Weighted Returns -- Daily' first, then equal-weighted; the '<= 0' column is always -99.99)
- history-us-french-30_Industry_Portfolios_daily.zip (e9278f00..., value-weighted block first, then equal-weighted; 26338 days each, 1926-07-01..2026-09-30, no -99.99)
- history-world-coinbase-BTC-USD-daily.json (81927cb6..., Coinbase candles [time, low, high, open, close, volume], 4153 days, 2015-07-20..2026-12-01, UTC days closing at 24:00 UTC, 3-4 hours after the US close)
- history-us-yahoo-GSPC-from1927.json (7c8373cf..., 24847 rows, 1927-12-30..2026-12-01, no null closes; it supplies the stress state)
- history-us-yahoo-IRX.json (089b3ec9..., T-bill yield, used as cash in the trade versions)

Files from a parallel run. These appeared with the same 'xasset-' prefix, written at about 05:43-05:45 by another process:
- xasset-cboe-VIX.csv (486c8969..., DATE, OPEN, HIGH, LOW, CLOSE, 01/02/1990..12/01/2026, 9328 rows)
- xasset-cboe-VIX9D, VIX1D, VXEEM (2011-), VXEFA (2008-), VXTLT (2004-), GVZ, OVX (2009-)
- xasset-deribit-DVOL-BTC/ETH.json
- xasset-yahoo-ETH-USD, VIX1D, VIX9D
- xasset-yahoo-idx-*.json (28 world indexes, local currency, price only)
The entries use xasset-cboe-VIX.csv as the primary VIX only after it is pinned in a manifest; otherwise Yahoo ^VIX is used. That run may have written xasset-yahoo-VIX.json before I wrote mine at 05:45:15, from the same endpoint.

Its Yahoo requests ran at the same moments as mine, so the combined rate went over 2 per second for about 20 seconds. Nothing refused.

No manifest file was written, because this run forbids new report files and edits to existing ones. A builder should write data/cache/xasset-manifest.json from this list before registering.

ALREADY TESTED
What the repo has already done on this question, and on which data. All of it was read from research/register.json (31 entries), research/model-audit-2026-12-02.md, research/long-history-2026-12-01.md, research/entry-exit-2026-12-01.md, research/archive-tests-2026-12-02.md, scripts/backtest-macro.mjs with src/lib/macro.ts, scripts/backtest-portfolio.mjs and src/lib/price-drivers.ts.

1. The 195 macro pairings (scripts/backtest-macro.mjs, src/lib/macro-results.ts, 2026-11-29). There were 13 economic states, each tried on 15 Yahoo targets: SPY, IWM, the 11 sector funds, TLT and GLD. The targets' price histories start between 1993 and 2018. The outcome was only the DIRECTION over the next 20 sessions (up or down), in non-overlapping blocks. The states were: two yield-curve inversions, curve steepening, a 10-year yield surge and a drop, two credit-spread states, VIX at 25 or more, VIX at 14 or less, jobless claims rising, the dollar above its 200-day average, and oil up or down 20% over 60 sessions. 79 pairings were scored and 0 were kept; about 0.1 would have been kept by luck alone. What this already covers:
   - VIX level as a predictor of US stock and bond direction.
   - A slow-moving dollar state and 60-day oil spikes or slumps as predictors of the direction of US stocks, sectors, TLT and GLD.
   What it does not cover:
   - Any emerging-market, foreign, Bitcoin or commodity target.
   - Any weekly lag.
   - Any CORRELATION or SWING outcome.
   Below, candidates K9 and K10 (oil and the dollar leading emerging stocks) are flagged as cousins of those pairings. They are not repeats: their target, horizon and signal differ.

2. Swing (magnitude) work.
   - 2026-12-01-below-line-swing: after the ten-month rule turns out, does the next month swing more? The audit records large t values on the 49 industries (6.55 and 11.58) but a miss in the funds' first half. Hint 5 in the audit gives this odds of about 0.9.
   - 2026-12-01-check-flip-chance: a swing-scaled flip chance. The audit says its calibration failed and it over-forecasts flips.
   - 2026-12-01-volshare-episodes and derisking-matched-risk: volatility scaling of the share held. This is a swing forecast used for sizing, on US industries.
   - compare-vol.mjs and compare-regime.mjs: ways to measure swing for entry and exit levels. These are not registered.
   - price-drivers.ts already tells the reader that risk, unlike direction, is partly predictable. It also says the stock-bond correlation turned positive in 2022. That belief has never been tested here.

3. Portfolio swing forecast (scripts/backtest-portfolio.mjs, src/lib/portfolio-results.ts). Not registered. For the equal-risk mix of the nine funds, the swing predicted from the last 60 days was compared with the next month's swing over 209 months from 2007-01 to 2026-10. The two correlated 0.44; realised swing was within 30% of predicted in 68% of months, and more than 30% above it in 17%. This figure is already in the repo, and I only read it. It means the nine funds' daily data since 2007 is SPENT for portfolio-swing forecasting. So the correlation-forecast candidates below (K1, K2, K7) use the long series from 1986, and they make the fund layer report-only.

4. Correlation and co-movement. No script in the repo has computed cross-asset correlations, stress-conditional correlations, average correlation among industries, or lagged cross-asset return effects. A grep for 'correl' in scripts/ and src/lib finds only portfolio.ts portfolioSwing (a covariance-aware swing) and the exchange lead-lag table.

5. Data already spent for other questions, so that no confirmation here leans on it:
   - The French US market monthly and daily series: direction, matched risk, turn of month and after-exit returns.
   - The 49 and 30 industries: swing after an out, flip chance, volatility share, trend age.
   - The nine funds since 2008: every timing rule.
   - VIX: the macro direction states.
   None of these was read for co-movement. They are re-used below only for a different outcome (correlation or swing), and each entry says so.

Verdicts so far on direction: about 40 stock and fund rules failed. The ten-month rule could not be told apart from holding less. The exchange prices were the best forecast found. The one correction that passed anywhere was the per-station weather correction.
```
