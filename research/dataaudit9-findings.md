# dataaudit9: fifth data and formula audit (2026-12-14)

Owner, verbatim: "Let's continue auditing our data and formulas for any bugs and weaknesses and then upgrading it".
Branch builder/dataaudit9 from integrator 7d51862d. Earlier rounds' rows (dataaudit2-8) are not repeated.
Every fix has a test in src/lib/dataaudit9.test.ts that was run on 7d51862d first and failed there (the builder's
failing-first log is kept outside the repository).

Evidence read from the deployed site with the cron secret (reads only, 2026-12-14 ~16:30-16:50Z): /api/health?detail=1,
/api/jobs?accuracy=truth (868 checks, 7 warnings, 0 fails), /api/jobs?marketstack=status. Formulas were checked by hand
against their definitions with small scripts (inputs, the code's output and the true value are in the rows below).

## Fixed here (high and medium, plus two cheap lows)

| # | Sev | Where | Shown / did | True | Cause | Fix |
|---|---|---|---|---|---|---|
| F1 | high (rule) | macro.yml, scripts/macro-snapshot.mjs, backtest-macro.mjs, backtest-pm-price-ladder.mjs | the Actions runner downloaded fred.stlouisfed.org's CSV each weekday | that host is on the refused list with scope "everywhere": no route may ask it | the copy script predates the refusal (feeds round 2 moved the server, not the script) | the deployed server serves FRED series from the official API with its key (GET /api/jobs?macro=fred&ids=..., fred.ts fredForCopy); the script and both backtests read it there (scripts/fred-via-site.mjs, cron secret). A series the API misses keeps the copy's previous points; the copy's takenAt moves only when every series answered. A test walks every workflow and every script they reach for an address on an "everywhere" host (with a positive control). |
| H1 | medium | My holdings: value, cost, gain, "since you bought", sort by gain, account total | 10 shares at $100, 2-for-1 later, $55 now: value $550, gain -$450, -45% | $1,100, +$100, +10% | price paid and quantity stay on the day-added share basis | holdingSplitFactor (splits the price series reports, after the day added) and onTodaysShares; the card says the per-share price paid after the split |
| G1 | high (grader) | Models scorecard and range lines: conformal 5- and 20-session stock ranges | read under the shown-ranges rule: "holding" from 60 ranges at 74-86 | 2026-12-12-m5-conformal-stocks-forward: read at 5,000 graded over 12 weeks; held 77-83; report windows and each swing third 74-86 where they hold 500 or more | modelRecord was called with the default RECORD_RULE | CONFORMAL_STOCK_RULE and conformalGroups; the line names a failing group. Reading taken: the 500 floor applies to both the report group and each third |
| G2 | medium (grader) | 12-month price range record | needed 12 distinct set-months as well as 60 stocks (about 11 extra months of "too few to read" from 2027-12) | "model 3: at least 60 graded stocks" | default readPeriods | readPeriods 1 for price-12m |
| G4 | medium-high (grader) | Under $10 growth card live record (2026-12-08-revgrowth-forward) | recomputed over every graded row on every read; no deadline | "Judged once at those counts or on 2027-12-31 (TOO FEW TO TELL if short)" | no cut, no deadline | judgeCut: only rows graded up to the day 400 rows over 4 months were first reached (or the deadline); TOO FEW TO TELL after 2027-12-31 |
| L1 | low | Health / db audit: collector run and step times | p90 of 10 runs = the slowest; median of 2 = the larger | p90 = 9th; median = mean of the middle two | floor(p x n) one rank high when p x n is whole | nearest-rank p90, true median (feeds-health.test.ts expectation 33 -> 32 updated with a note) |
| V1 | check | Data status registry | eight stores had no validity rule | — | — | rules for marketstack-history, insider-trades, short-interest-history, congress, senate, dividend-marks, bet-marks, filing-reactions; each reads through a leading key or index |

## Found in other builders' areas (left to them, not changed here)

| # | Sev | Owner | Where | Evidence | Suggested fix |
|---|---|---|---|---|---|
| O1 | medium (high on index ladders) | bets | bets.server.ts gap scanner: ladder stored net (orderFee at :763, used :1113), cross stored net (:1327), live ladder re-check (:1135 hard-codes rate 0.07, fee unrounded at :1146-1147); the ladder SQL (:1085-1089) does not select fee_rate | S&P ladder, easy ask 0.40, hard bid 0.44: stored net 0.00 ("nothing after fees") vs +2.0 cents at the series' 0.035 rate; Polymarket ladders charged no fee at all | carry fee_rate per rung; kalshiOrderFee(p, 1, kalshiRateOf(rate)) / polymarketFee(p, rate); live path from kalshiRates() and rounded like the stored path; GAP_PAIRS_SQL reads k.fee_rate |
| O2 | low | bets | Both board crossGap (bets-board.ts:290) vs event cards pairAfterFees (bet-value.ts:90) | Kalshi 0.47/0.48, Polymarket 0.505/0.515, PM rate null: board +0.50 cents, card -0.50 cents | crossGap calls pairAfterFees |
| O3 | high | tabs7 (Dividends) | dividends.ts buildRow: yT = ttm / close, yF = fwd / close | payer read 12-01 at $100 paying $0.50 a quarter, 2-for-1 on 12-08, close $50 on 12-11: yield 4.0% shown, 2.0% true; reaches the yield filter, traps, and dividend_marks (insert-only forward rows) | divide ttm and fwd by splitFactorAfter(splits, read day, quote day), or blank the row until re-read. V1's dividend-marks rule catches only gross cases (> 50%) |
| O4 | high from 2027-03-07 | tabs7 (Crypto) | 2026-12-07-crypto-orderflow-forward: coin-desk.server.ts writeTally recomputes every hour; verdictOf only checks today >= JUDGE_DAY; KEEP_DAYS 400 later deletes early rows | registered "Judged once, on 2027-03-07" | judge on hours before JUDGE_DAY once, store the verdict, never recompute |
| O5 | medium | tabs7 (Explosive) | 2026-12-07-explosive-v2-forward: explosive-v2-forward.ts judges on all graded weeks on every read | registered "Judged at 26 graded weeks or on 2028-01-31" (exploder-forward.ts already cuts to the first 26) | cut to the first 26 graded weeks or the deadline |
| O6 | medium | bets (Best bets) | bestbets family (5 entries): best-bets-record.ts:215 filters closesAt only; graded_at is read but not cut; query limit 20000 | registered "graded by the judge date" (2027-06-30) | filter graded_at <= 2027-06-30; persist the judged record |
| O7 | low | bets | Kalshi post-count ranges (outside/post-counter.ts:272): quartiles via floor(p x n) | 28 runs 1..28: 8th and 22nd shown, nearest rank 7th and 21st | nearest rank |
| O8 | low | bets | bet-outside view-grade: register's V3 fee says 0.07; code uses the series' stored rate (0.035 on index series); a cell with one subject over 70% is labelled too few to tell where the register makes it a failed condition | — | a register note or a new entry (never an edit of the entry) |

## Notes, not fixed

- Marketstack vs Yahoo (live status 11:04Z): 33,972 closes compared, 283 disagree (0.83%); the examples are whole runs off by
  exact split factors (APH x2 from 2026-08-31, CRWD x4 from 2026-06-29) and CMCSA by 6.3% (a spin-off adjustment).
  These are adjustment-basis disagreements, not bad prints; the gate still reads "not enough compared yet ... 140 of 150
  tickers", which stocks6 (integrator) already re-samples. Worth a split-basis check before Marketstack figures are shown.
- Truth route 16:45Z: three eod-prior warnings are ex-dividend days on 2026-12-14 not yet stored (EMN, REG, WRB), as designed.
- Revenue-growth forward entry names "a (and b where defined)": only chance a is scored. Adding b is a scorer change for the
  models owner; not done here.
- Manual research scripts that still name an "everywhere" host (not run by any workflow; the F1 test covers scheduled
  ones only): backtest-bet-trend.mjs (wikimedia.org), nfl-build.mjs (espn.com), fit-gas-weekly.mjs (gasprices.aaa.com, read
  from a cache first), backtest-earnings-swing.mjs and fetch-earnings-surprise.mjs (api.nasdaq.com, both keep a refusal
  record). Owner decision: retire them or give each the start-of-run refusal universe-build.mjs has.
- Calibration fits on separated data (squeeze.ts calibration, explosive-v2.ts calibration, l2 = 0): return an arbitrary
  slope (35, 77) where the true estimate is infinite; reached only from backtest scripts. Low.
- Positions table (holdings-extra.ts positionRows) "since paid" has the H1 split problem too; it has no price series to read
  splits from. Low; needs the series passed in.
- sentiment4 icCell t ignores overlap of consecutive 5-session returns; the register specifies that plain t, so not a
  code defect; a register note may be worth adding by the owner.

## Checked and found right

BH (7 copies, match R p.adjust), Holm, normal CDFs (12 copies), exact binomial and sign tests, Wilson intervals, Brier
and log loss clamps, Spearman (5 copies, ties), percentile ranks, sample sd/t helpers, Newey-West, clustered SEs;
kalshiOrderFee (606,000 integer cases at 0.07/0.035/0.0175), No-side pricing, odds conversion, devig (proportional, power,
Shin), option premium, dividend CAGR/payout, days to cover sentinel; NYSE calendar 2026-2028 holidays and half days,
DST switch days, changesFrom, realised vol (n-1; sqrt 252 / 260), ATR, Bollinger, YTD, drawdowns. 29 register entries'
runtime rules compared: the 19 listed in the builder's notes match.

## Not verified here

- Live effect of every row: after the integrator deploys. F1 needs the deploy before the next macro.yml run (until then
  the route answers 400 and the run fails without touching the copy).
- PGLite store tests (run.server.test.ts probes every new validity SQL against the real schema): on CI only; this Mac's
  worktree has no node_modules.

## Stage B (2026-12-14): the bets builder's items and the stage A follow-ups

| # | Item | Fix | Test |
|---|---|---|---|
| O1/O8 | gap scanner fees | legFee (bets-strategy.ts) is the one rule for a leg: Kalshi at the series' stored rate (0.07 when not stored), rounded up per order; Polymarket at the listed rate, C x rate x p x (1 - p) rounded to 5 decimals (docs.polymarket.com "Fees", read 2026-12-14: the form the site already used; the stage A worry about a p² form is not borne out), the 0.05 ceiling when the rate is unknown. ladderFee charges the stored and the live ladder figures the same way (the live re-check reads each rung's stored rate: no new requests); the cross figure charges both legs (bet-gap-sql.ts selects k_rate and p_rate). | dataaudit9 O1 (three tests) |
| O2 | Both board vs event cards | pairBest is the one pair function (100-contract order, both legs, Polymarket ceiling when unknown); crossGap and pairAfterFees call it. bets-board.test.ts "cross gap" expectation 0.03 -> 0.0329 (a 100-contract order's fee, noted in the test). | dataaudit9 O2 |
| O6 | bestbets verdict | rows read with their grading day (graded_on); a row graded after 2027-06-30 is left out of a verdict (gradedByJudgeDay). The 20,000-row read limit is unchanged (years of rows at the current pace). | best-bets-record.test.ts "rows graded after the judge date" |
| O7 | post-count quartiles | nearestRank | dataaudit9 O7 |
| S5 | manual scripts naming a refused host | scripts/refused-guard.mjs refuseAtStart (reads the checked-in list) in backtest-bet-trend, nfl-build, fit-gas-weekly, backtest-earnings-swing, fetch-earnings-surprise; the test now reads every script (test fixtures excepted), with a positive control | dataaudit9 S5 |
| H1b | Positions table since paid | the holdings batch reads the splits the site holds (marketstack_splits + the Dividends tab's Yahoo splits, as the Congress tab does); positionRows divides the price paid by the factor after the day added | dataaudit9 H1b |

O8 note (register wording, not code): 2026-12-12-bet-outside-view-forward's V3 fee says "0.07"; the code charges the
series' own rate (0.035 on the index series), which is what a buyer pays. The entry is unchanged; whether the written
0.07 or the true rate is the registered cost is an owner/register decision (an amendment entry, never an edit).

### Item 6 (revgrowth b): not changed; owner decision
The entry scores "(baseline Brier - model Brier) for a (and b where defined)" against "the baseline chances from the
history file (small-filer base rate; persistence rate by the sign of g0)". The history file holds those baselines for
entry a only (revgrowth-score.ts forwardBaselines: "the small-filer base rate and persistence rates of entry a"), and no
forward row stores a b baseline. So b is not defined on any row under the entry's own words, and scoring it would need a
b baseline chosen now (a small-filer kept-pace rate and a persistence rule for pace), which is a new definition, not a
scorer fix. Options: (1) leave b unscored (the entry's "where defined" read literally); (2) register a new entry naming
b's baselines, written onto new rows from then on.
