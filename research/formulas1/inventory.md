# formulas1 inventory: the site's formulas, where they live and what tests them (2026-12-21)

Owner, 2026-12-21: "Let's also audit our formulas and implement any fixes we find". One row per formula: its file and
line on builder/formulas1, what it computes, the test files that import its module and call it by name ("none found"
means no test names it; most of those are reached through a caller's test), and the audit verdict (research/formulas1/audit.md).

Scope and method. Every exported statistic of src/lib was listed by name (normal CDFs, BH, Holm, Wilson, t, clustered
standard errors, Spearman, quantiles, medians, standard deviations, Brier, log loss, fees) and each copy was run on the
same hand-worked inputs side by side; the copies agree except where the table says. Returns, valuation, technical
levels, betting, scoring and time formulas were read against their textbook definitions (three read-only sweeps, one
per family, then each finding re-checked by hand). Rows already settled by dataaudit9 and dataaudit11
(research/dataaudit11-formulas.md) are listed with their earlier verdict and not re-derived.
Files of the running builders (signals1: screener-every*, screener-best*, signals/today.server.ts; tabs24) were not
changed; their formulas are listed where they are shared.

Verdicts: **right** matches the definition; **choice** differs, documented or registered, kept; **fixed Fn** changed
here (audit.md); **owner / left** listed with the reason; **nit** a difference too small to matter.

| Family | Where | Formula | What it computes | Tests that call it | Verdict |
|---|---|---|---|---|---|
| Returns and annualisation | src/lib/indicators.ts:521 | realisedVol | sample sd of log returns x sqrt(252) | define.test.ts | right |
| Returns and annualisation | src/lib/features/define.ts:118 | rv | sd (n-1) of k log returns x sqrt(252) | define.test.ts | right |
| Returns and annualisation | src/lib/macro-markets.ts:394 | realizedVol | sd of log returns x sqrt(252), FX x sqrt(260) | dataaudit3-b.test.ts, dataaudit7.test.ts, macro-markets.test.ts | right |
| Returns and annualisation | src/lib/desk-figures.ts:53 | yearBarsOf | bars a year by kind: 365 coins, 260 FX, 252 else | accuracy-audit.test.ts | right |
| Returns and annualisation | src/lib/desk-figures.ts:287 | drawdowns | min(v / running peak - 1) | desk-figures.test.ts | right |
| Returns and annualisation | src/lib/desk-figures.ts:318 | monthlyReturns | month-end close / previous month-end - 1 | accuracy-round2.test.ts, desk-figures.test.ts | right |
| Returns and annualisation | src/lib/dividends.ts:245 | growth | dividend CAGR (last/first)^(1/k) - 1 on calendar-year totals | dividends.test.ts, tabs21.test.ts | right |
| Returns and annualisation | src/lib/value/score.ts:285 | profitGrowth | 3-year net income CAGR, both ends > 0, 1000-1200 days apart | score.test.ts | right |
| Returns and annualisation | src/lib/bet-value.ts:710 | lockWorth | lock-in profit share compounded to a year (365/days), labelled | tabs21.test.ts | right |
| Returns and annualisation | src/lib/screens.ts:22 | metricsAt | ret1/ret5/ret20, z over prior 20 returns, 63-session high/low (by array index) | screens.test.ts | choice; missing-session span known (audit1, pipeline7) |
| Returns and annualisation | src/lib/explosive-assets.ts:95 | moveMultiple | |ln(1+d1)| / (vol20 / sqrt(252 or 260)) | dataaudit4.test.ts, explosive-assets.test.ts, explosive-canttell.test.ts | right |
| Returns and annualisation | src/lib/portfolio.ts:74 | portfolioSwing | yearly swing = daily sd x sqrt(252) | none found | owner (population sd, dataaudit11) |
| Returns and annualisation | src/lib/learn/learn2.ts:181 | armStats | annualised mean 252/sessionsPerPeriod, Newey-West | learn2.test.ts | right |
| Returns and annualisation | src/lib/harness.ts:135 | deflatedSharpe | deflated Sharpe (Bailey-Lopez de Prado) | harness.test.ts | right |
| Yields and valuation | src/lib/value/score.ts:89 | marketValue | close x cover-page shares x later splits | dataaudit11.test.ts, score.test.ts, shares.test.ts (+1) | right |
| Yields and valuation | src/lib/value/score.ts:327 | altmanZ | Altman 1968 Z, zones 1.81 / 2.99 | score.test.ts, view.test.ts | right (Z'' owner) |
| Yields and valuation | src/lib/value/score.ts:371 | percentileOf | percentile of a value among peers | score.test.ts | right |
| Yields and valuation | src/lib/value/score.ts:383 | median | median | chart-catalysts.server.test.ts, dataaudit11.test.ts, events.test.ts (+2) | right |
| Yields and valuation | src/lib/dividends.ts:56 | median | median | chart-catalysts.server.test.ts, dividends.test.ts, tabs7.test.ts | right |
| Yields and valuation | src/lib/outside/sec-facts.ts:538 | valuation | P/E, P/S, P/B, FCF yield on the price's share basis | company-fundamentals.test.ts, dataaudit11.test.ts, score.test.ts (+1) | right (fixed dataaudit11 V1) |
| Yields and valuation | src/lib/yield-change.ts:9 | yieldBp | yield change in basis points (level in percent x 100) | dataaudit3.test.ts | right |
| Yields and valuation | src/lib/commodity-overview.ts:218 | basis | futures basis annualised (fraction), matches its formatter | commodities-round2.test.ts, commodities3.test.ts | right |
| Yields and valuation | src/lib/filings/xbrl.ts:232 | measuresAt | Piotroski F (9) and the other filing measures, registered variant | filings.test.ts, facts.test.ts | choice (registered) |
| Technical levels | src/lib/indicators.ts:81 | rsi | Wilder RSI 14 | dataaudit3-b.test.ts, define.test.ts, indicators.test.ts | right |
| Technical levels | src/lib/indicators.ts:141 | macd | MACD 12/26/9, SMA seed | indicators.test.ts | right |
| Technical levels | src/lib/indicators.ts:151 | bollinger | SMA20 +- 2 x population sd | bb.test.ts, chart-rows.test.ts, define.test.ts (+1) | right |
| Technical levels | src/lib/indicators.ts:221 | atr | Wilder ATR 14 | desk-figures.test.ts, define.test.ts, indicators.test.ts (+1) | right |
| Technical levels | src/lib/indicators.ts:118 | stochRsi | Stochastic RSI 14/3/3 | indicators.test.ts | right |
| Technical levels | src/lib/signals.ts:84 | rsiAt | simple (Cutler) RSI 14, labelled | none found | choice |
| Technical levels | src/lib/signals.ts:221 | ema | EMA seeded with first close (Reads MACD) | none found | low, not changed (dataaudit11) |
| Technical levels | src/lib/features/define.ts:49 | rsiWilder | Wilder RSI | define.test.ts | right |
| Technical levels | src/lib/features/define.ts:89 | atrWilder | Wilder ATR | define.test.ts | right |
| Technical levels | src/lib/breakout-rules.ts:167 | atr | plain ATR | define.test.ts | right |
| Technical levels | src/lib/breakout-rules.ts:218 | rsRaw | relative strength weights 63/126/189/252 | none found | right (sessions, registered; coins see audit) |
| Technical levels | src/lib/swing-rules.ts:91 | rsi2 | Connors RSI 2 | define.test.ts, math3.test.ts, swing-rules.test.ts | right |
| Technical levels | src/lib/swing-rules.ts:131 | quantile | type-7 quantile | none found | right |
| Technical levels | src/lib/cheap-screen.ts:74 | dayStats | high63 incl. today, ret20, prior-20 dollar volume | cheap-screen.test.ts | right |
| Technical levels | src/lib/ticker-header.ts:35 | yearRangePos | position in the 52-week intraday range | ticker-header.test.ts | owner (three 52-week readings, dataaudit11) |
| Technical levels | src/lib/explosive4.ts:640 | touchChance | barrier touch chance with the 0.5826 discrete shift | explosive4.test.ts | right |
| Technical levels | src/lib/explosive4.ts:658 | volFromStraddle | straddle / spot to annual vol on calendar/365 | explosive4.test.ts | right |
| Technical levels | src/lib/pm-fair-value.ts:67 | lognormalChance | lognormal chance with -s^2/2 drift | pm-edge.test.ts | right |
| Technical levels | src/lib/options-flow.ts:266 | impliedVol | Black-Scholes implied vol, days/365 | options-flow.test.ts | right |
| Technical levels | src/lib/live-now.ts:171 | storedBreadth | breadth: above 50-day, 52-week highs/lows from screen_days closes | live-now.test.ts | left: raw closes across a split (dormant until price_adjustments is filled) |
| Statistics | src/lib/bets-strategy.ts:278 | clusteredMean | mean, CR1 cluster SE sqrt(G/(G-1) sum S_g^2)/n | bets-strategy.test.ts | right; zero-variance floor queued for bets11 |
| Statistics | src/lib/bets-strategy.ts:295 | clusteredSlope | OLS slope, CR1 cluster SE | bets-strategy.test.ts | right |
| Statistics | src/lib/bet-verdict.ts:464 | clustered | mean, CR1 cluster SE | bets6.test.ts | right |
| Statistics | src/lib/props-score.ts:20 | clusteredMean | mean, CR1 cluster SE | props-score.test.ts | right |
| Statistics | src/lib/bets.ts:474 | clusteredSe | CR1 cluster SE of a mean | math-fix-b.test.ts | right |
| Statistics | src/lib/bet-value.ts:142 | groupedMean | mean, CR1 cluster SE by day | bet-value.test.ts | right |
| Statistics | src/lib/learn/report-card.ts:128 | clusteredT | CR1 clustered t | report-card.test.ts | right |
| Statistics | src/lib/nfl-role-news.ts:423 | clusteredT | CR1 clustered t (comment says CR0) | nfl-role-news.test.ts | right (label only) |
| Statistics | src/lib/nfl-game-model.ts:426 | clustered | CR0 cluster SE (no G/(G-1)), named by three NFL register entries | nfl-game-model.test.ts | choice, low (see audit F8) |
| Statistics | src/lib/explosive-v2.ts:338 | tStat | one-sample t, sample sd | none found | right |
| Statistics | src/lib/squeeze.ts:311 | tStat | one-sample t, sample sd | none found | right |
| Statistics | src/lib/model-sources-eval.ts:26 | tStat | t with Newey-West lags | model-sources.test.ts | right |
| Statistics | src/lib/model-eval.ts:103 | neweyWest | Newey-West t, Bartlett, L = min(lag, n-1) | math3.test.ts, model-eval.test.ts | right |
| Statistics | src/lib/harness.ts:84 | neweyWestT | Newey-West t | evidence.test.ts, harness.test.ts, models5-a.test.ts (+1) | right |
| Statistics | src/lib/learn/wl-model.ts:488 | neweyWest | Newey-West, Bartlett on the untruncated lag | wl-model.test.ts | nit (n-1 < lag only) |
| Statistics | src/lib/explosive-today.ts:299 | neweyWestT | Newey-West, Bartlett on the untruncated lag | explosive-today.test.ts | nit (n-1 < lag only) |
| Statistics | src/lib/after-hours.ts:469 | normCdf | normal CDF (A&S) | none found | right |
| Statistics | src/lib/explosive-rules.ts:195 | normCdf | normal CDF | explosive-rules.test.ts | right |
| Statistics | src/lib/explosive-v2.ts:364 | normCdf | normal CDF | none found | right |
| Statistics | src/lib/explosive4.ts:626 | normCdf | normal CDF | explosive4.test.ts | right |
| Statistics | src/lib/harness.ts:52 | normCdf | normal CDF | harness.test.ts | right |
| Statistics | src/lib/multiple-testing.ts:6 | normCdf | normal CDF | math-fix-c.test.ts | right |
| Statistics | src/lib/outside/cboe.ts:132 | normCdf | normal CDF | cboe.test.ts, pm-edge.test.ts | right |
| Statistics | src/lib/pm-fair-value.ts:8 | normCdf | normal CDF | pm-edge.test.ts | right |
| Statistics | src/lib/squeeze.ts:320 | normCdf | normal CDF | none found | right |
| Statistics | src/lib/nfl-game-model.ts:386 | normalCdf | normal CDF | nfl-anchored.test.ts, nfl-game-model.test.ts | right |
| Statistics | src/lib/weather-forward.ts:118 | normalCdf | normal CDF | none found | right |
| Statistics | src/lib/events.ts:19 | phi | normal CDF | events.test.ts | right |
| Statistics | src/lib/bet-value.ts:156 | pAbove | one-sided normal p (A&S 26.2.17) | bet-value.test.ts | right |
| Statistics | src/lib/harness.ts:192 | wilson | Wilson interval, z 1.95996 | harness.test.ts | right |
| Statistics | src/lib/signals.ts:312 | wilson | Wilson interval, z 1.96 | signals.test.ts | right |
| Statistics | src/lib/bets-board.ts:331 | wilson | Wilson interval from a share | math-fix-b.test.ts | right |
| Statistics | src/lib/catalysts5/study-view.ts:40 | wilson | Wilson interval | none found | right |
| Statistics | src/lib/trade-cost.ts:47 | wilsonRange | Wilson interval | explosive-today.test.ts, trade-cost.test.ts | right |
| Statistics | src/lib/bet-value.ts:71 | wilsonGrouped | Wilson on an effective n from a clustered SE | math3.test.ts | right |
| Statistics | src/lib/harness.ts:102 | benjaminiHochberg | BH step-up | harness.test.ts | right |
| Statistics | src/lib/after-hours.ts:478 | bh | BH adjusted p | after-hours.test.ts | right |
| Statistics | src/lib/catalysts5/study.ts:339 | bh | BH adjusted p | study.test.ts, history-study.test.ts | right |
| Statistics | src/lib/explosive-v2.ts:373 | bh | BH adjusted p | explosive-v2.test.ts | right |
| Statistics | src/lib/squeeze.ts:330 | bh | BH adjusted p | squeeze.test.ts | right |
| Statistics | src/lib/learn/events.ts:98 | bh | BH pass set and bar | study.test.ts, events.test.ts | right |
| Statistics | src/lib/explosive-rules.ts:235 | bhAdjust | BH adjusted p | explosive-rules.test.ts | right |
| Statistics | src/lib/multiple-testing.ts:27 | bhAdjust | BH adjusted p | math-fix-c.test.ts | right |
| Statistics | src/lib/bet-value.ts:166 | bhPass | BH pass set at q | bet-value.test.ts | right |
| Statistics | src/lib/harness.ts:117 | holm | Holm adjusted p | harness.test.ts | right |
| Statistics | src/lib/explosive-rules.ts:249 | holmAdjust | Holm adjusted p | explosive-rules.test.ts | right |
| Statistics | src/lib/learn/learn6.ts:102 | holm | Holm pass set | learn6.test.ts | right |
| Statistics | src/lib/learn/wl-challengers.ts:71 | holm | Holm pass set | wl-challengers.test.ts | right |
| Statistics | src/lib/nfl-injury.ts:672 | signFlipP | sign-flip p, share of flips (no +1, as registered) | nfl-injury.test.ts | right |
| Statistics | src/lib/roll-clean-direction.server.ts:198 | binomTail | one-sided binomial tail at 0.5 | roll-clean-direction.test.ts | right |
| Statistics | src/lib/nfl-role-news.ts:437 | binomialP | two-sided exact binomial at 0.5 | nfl-role-news.test.ts | right |
| Statistics | src/lib/props-score.ts:41 | signTestP | one-sided sign test | props-score.test.ts | right |
| Statistics | src/lib/catalyst-size.ts:100 | spearman | Spearman, average ranks | catalyst-size.test.ts | right |
| Statistics | src/lib/congress-signals.ts:81 | spearman | Spearman | congress-signals.test.ts | right |
| Statistics | src/lib/crypto-dev.ts:526 | spearman | Spearman | crypto-dev.test.ts | right |
| Statistics | src/lib/dfs.ts:298 | spearman | Spearman | dfs.test.ts | right |
| Statistics | src/lib/drivers.ts:223 | spearman | Spearman, drops null/NaN pairs | crypto-dev.test.ts, drivers.test.ts | right |
| Statistics | src/lib/onchain-history.ts:75 | spearman | Spearman | onchain-history.test.ts | right |
| Statistics | src/lib/sentiment4/signals.ts:106 | spearman | Spearman | congress-signals.test.ts, signals.test.ts | right |
| Statistics | src/lib/learn/learn6.ts:36 | spearman | Spearman with a minimum count | learn6.test.ts | right |
| Statistics | src/lib/breakout-stats.ts:151 | quantile | type-1 (nearest-rank) quantile | breakout-rules.test.ts | choice |
| Statistics | src/lib/congress-signals.ts:32 | quantile | type-7 quantile | congress-signals.test.ts | right |
| Statistics | src/lib/crypto-drivers.ts:535 | quantile | type-7 quantile | crypto-drivers.server.test.ts, crypto-drivers.test.ts | right |
| Statistics | src/lib/model-portfolio.ts:351 | quantile | type-7 quantile | model-portfolio.test.ts | right |
| Statistics | src/lib/breakout-stats.ts:19 | sd | sample sd | none found | right |
| Statistics | src/lib/harness.ts:43 | sd | sample sd | models5-a.test.ts, swing2.test.ts | right |
| Statistics | src/lib/pm-fair-value.ts:87 | sd | sample sd | none found | right |
| Statistics | src/lib/catalyst-size.ts:47 | sampleSd | sample sd | none found | right |
| Statistics | src/lib/explosive-rules.ts:179 | sampleSd | sample sd | none found | right |
| Statistics | src/lib/conformal.ts:28 | conformalBounds | split-conformal ranks floor((n+1)a/2), ceil((n+1)(1-a/2)) | models5-a.test.ts | right |
| Statistics | src/lib/conformal.ts:57 | intervalScore | Winkler interval score | models5-a.test.ts | right |
| Statistics | src/lib/gas-model.ts:141 | gapWithBlockBootstrap | moving-block bootstrap, fixed seed, type-7 percentile | exam-ledger.test.ts, gas-model.test.ts | right |
| Statistics | src/lib/catalysts5/study.ts:363 | liftInterval | bootstrap 95% interval (index 974 of 1000 for the top; 975 is symmetric) | none found | nit |
| Statistics | src/lib/combine.ts:40 | combineTest | crowd-combination gap, iid SE over rungs | combine.test.ts | owner (rungs of one event correlated; see audit F9) |
| Statistics | src/lib/model-eval.ts:422 | calibrationSlope | logistic calibration slope | model-eval.test.ts | right |
| Statistics | src/lib/nfl-game-model.ts:439 | calibrationFit | logistic calibration fit | nfl-game-model.test.ts | right |
| Statistics | src/lib/harness.ts:236 | plattFit | Platt scaling | harness.test.ts | right |
| Statistics | src/lib/harness.ts:204 | reliability | reliability bins, last closed | harness.test.ts | right |
| Statistics | src/lib/model-eval.ts:402 | calibrationBuckets | equal-count buckets (ties may straddle) | model-eval.test.ts | nit (descriptive) |
| Statistics | src/lib/attention-accel.ts:21 | accelOf | (x - mean) / sample sd, sd floored at 1 | attention-accel.test.ts | right |
| Betting | src/lib/bets.ts:138 | kalshiFee | Kalshi 0.07 p(1-p) unrounded per contract | bets.test.ts | right |
| Betting | src/lib/bets.ts:179 | kalshiOrderFee | Kalshi order fee rounded up to the cent | bets.test.ts, dataaudit3.test.ts, math2-audit.test.ts | right |
| Betting | src/lib/pm-fair-value.ts:98 | kalshiFee | Kalshi fee on a 20-contract order (registered) | pm-edge.test.ts | right |
| Betting | src/lib/bets-strategy.ts:52 | takerFeeOne | one-contract taker fee, either exchange | bets-strategy.test.ts, bets10.server.test.ts, dataaudit3.test.ts (+1) | fixed F5 (unknown Polymarket rate charged 0) |
| Betting | src/lib/bets-strategy.ts:43 | polymarketFee | Polymarket rate x p(1-p) | bets-strategy.test.ts | right |
| Betting | src/lib/bets-strategy.ts:69 | legFee | per-share leg fee rounded as each exchange rounds | bets7.test.ts, bets8.test.ts, dataaudit9.test.ts | right |
| Betting | src/lib/bets-board.ts:90 | spreadAfterFees | spread + a one-contract fee each way | accuracy-check.test.ts, bets-board.test.ts, bets4.test.ts (+1) | right (after F5) |
| Betting | src/lib/bets-board.ts:101 | costNow | half spread + taker fee, each side | bets10.server.test.ts | right (after F5) |
| Betting | src/lib/bets-board.ts:111 | kalshiFeeCents | Kalshi fee for 1, 10, 100 contracts | bets-board.test.ts, dataaudit3.test.ts | right |
| Betting | src/lib/bets-board.ts:436 | brier | Brier of the Yes price on the Yes outcome | bets-board.test.ts | right |
| Betting | src/lib/bets-board.ts:385 | calibrationAt | atlas band for a price | bets-board.test.ts, math-fix-b.test.ts | right |
| Betting | src/lib/bet-models/devig.ts:9 | proportional | proportional devig | bet-models.test.ts | right |
| Betting | src/lib/bet-models/devig.ts:17 | power | power devig (sums to 1) | bet-models.test.ts, insights-b.test.ts | right |
| Betting | src/lib/bet-models/devig.ts:41 | shin | Shin devig | bet-models.test.ts | right |
| Betting | src/lib/bet-models/devig.ts:73 | powerMedian | median of power devigs | bet-models.test.ts | right |
| Betting | src/lib/outside/espn.ts:168 | americanToChance | American odds to chance (+-100 = 0.5) | espn.test.ts | right |
| Betting | src/lib/nfl-game-model.ts:402 | mlImplied | moneyline implied chance | nfl-game-model.test.ts | right |
| Betting | src/lib/nfl-game-model.ts:416 | payout | moneyline payout per 1 | nfl-game-model.test.ts | right |
| Betting | src/lib/events.ts:63 | moneylineChance | moneyline to chance | events.test.ts | right |
| Betting | src/lib/props-book-line.ts:49 | decimalOf | American to decimal (accepts |n| < 100) | none found | nit |
| Betting | src/lib/outside-ledger.ts:17 | entryFor | side, cost and fee of an outside-source paper entry | outside-ledger.test.ts, outside-record.test.ts | right |
| Betting | src/lib/outside-ledger.ts:31 | resultOf | won less cost and fee | outside-ledger.test.ts, outside-record.test.ts | right |
| Betting | src/lib/bet-value.ts:203 | sidesOf | fee charged once on the cost | bet-value.test.ts | right |
| Betting | src/lib/bet-models/mismatch.ts:53 | flagFor | gap less fee >= margin | bet-models.test.ts | right |
| Betting | src/lib/pm-fair-value.ts:106 | paperTrade | registered paper trade with fee | pm-edge.test.ts | right |
| Betting | src/lib/pm-edge.ts:286 | sessionsBetween | NYSE sessions in minutes, holidays and half days | formulas1.test.ts, math-audit-b.test.ts, math-fix-b.test.ts (+1) | right |
| Betting | src/lib/outside/cboe.ts:273 | tradingSessionsBetween | NYSE sessions to a close for the VIX expected move | formulas1.test.ts, cboe.test.ts | fixed F4 (holidays and half days) |
| Betting | src/lib/best-bets-record.ts:118 | gradeBestPick | lock-in, saving and forecast grading | best-bets-record.test.ts | right |
| Betting | src/lib/nfl-clv.ts:87 | clvSummary | closing-line value of leaned rows, clustered | accuracy2.test.ts | right |
| Betting | src/lib/bets-why.ts:40 | groupsOf | cost = spread + fee decomposition | bets-why.test.ts | right |
| Betting | src/lib/bets-mark-fill.ts:149 | markFillStudy | paper fills at the mark held to settlement | bets-mark-fill.test.ts | right (SEs: see bets10; floor bets11) |
| Scoring rules | src/lib/model-eval.ts:66 | brier | Brier (p - y)^2 | model-eval.test.ts | right |
| Scoring rules | src/lib/model-eval.ts:67 | logLoss | log loss, clamped | model-eval.test.ts | right |
| Scoring rules | src/lib/nfl-game-model.ts:422 | logLoss | log loss, clamped | nfl-game-model.test.ts | right |
| Scoring rules | src/lib/pm-fair-value.ts:140 | logLoss | log loss, clamped at 0.01 | pm-edge.test.ts | right |
| Scoring rules | src/lib/props-score.ts:17 | logLoss | log loss, clamped at 1e-6 | none found | right |
| Scoring rules | src/lib/crypto-drivers.ts:532 | logLoss | log loss, floor 1e-9 | none found | right |
| Scoring rules | src/lib/explosive-v2.ts:234 | logLoss | log loss | none found | right |
| Scoring rules | src/lib/squeeze.ts:292 | logLoss | log loss | none found | right |
| Scoring rules | src/lib/outside-observe.ts:385 | logLoss | log loss | outside-observe.test.ts | right |
| Scoring rules | src/lib/learn/wl-model.ts:525 | logLoss | mean log loss over arrays | none found | right |
| Scoring rules | src/lib/learn/wl-model.ts:519 | brier | mean Brier over arrays | none found | right |
| Scoring rules | src/lib/call-scorecard.ts:67 | calibrationOf | calibration and base-rate Brier | insights-b.test.ts | right |
| Scoring rules | src/lib/chance-record.ts:78 | scoreBtc | BTC range chance scored against the price-so-far baseline | models5-a.test.ts | right |
| Scoring rules | src/lib/props-score.ts:73 | passRule | sign test of differing picks against 0.5 | props-score.test.ts | right |
| Scoring rules | src/lib/pm-edge.ts:22 | PM_TESTS | what each edge test is measured against (page text) | formulas1.test.ts, pm-edge.server.test.ts, pm-edge.test.ts | fixed F6 (three said 'after fees') |
| Time | src/lib/nyse-calendar.ts:64 | nyseHolidays | NYSE holidays by rule (2026, 2027 match the exchange) | insights-b.test.ts, nyse-calendar.test.ts | right |
| Time | src/lib/nyse-calendar.ts:130 | closeMinuteOf | 16:00 or 13:00 on half days, null off-session | nyse-calendar.test.ts, nyse-session.test.ts | right |
| Time | src/lib/nyse-calendar.ts:147 | sessionsBetween | sessions after `from` up to and including `to` | formulas1.test.ts, pdufa-forward.test.ts, nyse-session.test.ts | right |
| Time | src/lib/nyse-calendar.ts:174 | sessionCloseMs | the close instant, daylight saving included | dataaudit5.test.ts, screener-best.test.ts, screener3.test.ts | right |
| Time | src/lib/nyse-calendar.ts:196 | lastClosedSession | newest session closed + settle minutes | nyse-calendar.test.ts, nyse-session.test.ts, tabs22.test.ts | right |
| Time | src/lib/nyse-calendar.ts:164 | newYorkNow | New York day and minute (Intl) | nyse-session.test.ts, parser-units.test.ts | right |
| Time | src/lib/sentiment4/events.ts:23 | eventSession | news event's session | formulas1.test.ts, events.test.ts | fixed F1 (21:00 UTC every day) |
| Time | src/lib/sentiment4/events.ts:33 | eventWindow | collector window, previous close to this close | formulas1.test.ts | new (F1) |
| Time | src/lib/news-pipeline.server.ts:346 | eventSession | news event's session from the real close | news-pipeline.server.test.ts | right |
| Time | src/lib/universe-wide.ts:165 | sessionsOld | a stored close's age in sessions | formulas1.test.ts, universe-wide.test.ts | fixed F2 (one too few) |
| Time | src/lib/financials-fresh.ts:57 | reportIsOut | whether an earnings report is out, New York clock and timing | formulas1.test.ts | new (F3) |
| Time | src/lib/financials-fresh.ts:68 | chaseDue | re-read a company after a newer report | financials-fresh.test.ts, formulas1.test.ts | fixed F3 (UTC day) |
| Time | src/lib/outside/cboe.ts:297 | endsInUnopenedSession | settles inside a session not yet open | formulas1.test.ts, cboe.test.ts | fixed F4 (holidays, half days) |
| Time | src/lib/exploder-forward.ts:146 | isSession | hand-typed NYSE holidays 2026-2028 | nyse-session.test.ts | right to 2028 (copy; see audit) |
| Time | src/lib/history-today.ts:39 | sessionInView | the History tab's session (16:00 fixed) | insights-b.test.ts | low (half days, display) |
| Time | src/lib/smalldeals/forward.ts:263 | finalSession | final session at 16:30 fixed | none found | low (safe side on half days) |
| Time | src/lib/options-activity.ts:589 | testWritable | write window on the next weekday | options-activity.test.ts | low (safe side over holidays) |
| Time | src/lib/universe-wide.ts:138 | parseSparkDaily | Yahoo daily stamp to a day (stamp - 5 h) | universe-wide.test.ts | left (Asia-Pacific listings a day early, unverified) |
| Scripts (register test code) | scripts/filings-score-lib.mjs:24 | tStat | one-sample t, sample sd | filings-score-lib.test.mjs | right |
| Scripts (register test code) | scripts/filings-score-lib.mjs:31 | nwT | Newey-West t, Bartlett | filings-score-lib.test.mjs | right |
| Scripts (register test code) | scripts/filings-score-lib.mjs:45 | clusteredT | CR0 clustered t, labelled | filings-score-lib.test.mjs | choice |
| Scripts (register test code) | scripts/filings-score-lib.mjs:68 | holm | Holm pass set | filings-score-lib.test.mjs | right |
| Scripts (register test code) | scripts/cluster-band-lib.mjs:17 | clusteredBand | calibration band z with a cluster design effect, binomial floor | cluster-band-lib.test.mjs | right |
| Scripts (register test code) | scripts/cluster-band-lib.mjs:44 | wilsonEff | Wilson on an effective n | cluster-band-lib.test.mjs | right |
| Scripts (register test code) | scripts/weather-pick-lib.mjs:40 | clusteredMean | mean, CR1 cluster SE | none found | right |
| Scripts (register test code) | scripts/edge-ledger.mjs:41 | normCdf | normal CDF | none found | right |
| Scripts (register test code) | scripts/edge-ledger.mjs:52 | bh | BH adjusted p | none found | right |
| Scripts (register test code) | scripts/edge-ledger.mjs:64 | holm | Holm | none found | right |
| Scripts (register test code) | scripts/indicator-direction-lib.mjs:123 | neweyWestT | Newey-West t, n >= lag + 3 | indicator-direction-lib.test.mjs | right |
| Scripts (register test code) | scripts/indicator-direction-lib.mjs:13 | brier | Brier | indicator-direction-lib.test.mjs | right |
| Scripts (register test code) | scripts/indicator-direction-lib.mjs:8 | logLoss | log loss | indicator-direction-lib.test.mjs | right |
| Scripts (register test code) | scripts/options-lean-lib.mjs:87 | neweyWest | Newey-West, untruncated Bartlett lag | options-lean-lib.test.mjs | nit |
| Scripts (register test code) | scripts/backtest-devig.mjs:168 | blockBoot | circular 4-week block bootstrap | none found | right |
| Scripts (register test code) | scripts/backtest-history-lib.mjs:138 | placeboP | placebo p with +1 | backtest-history-lib.test.mjs | right |
| Scripts (register test code) | scripts/backtest-archive-discover.mjs:206 | wildP | wild cluster bootstrap p, null imposed, +1 | none found | right |
| Scripts (register test code) | scripts/rule-sweep-lib.mjs:40 | quantile | type-7 quantile | none found | right |
| Scripts (register test code) | scripts/rule-sweep-lib.mjs:99 | tStat | one-sample t | none found | right |
| Scripts (register test code) | scripts/price-target-lib.mjs:25 | quantile | type-7 quantile | none found | right |
| Scripts (register test code) | scripts/price-target-lib.mjs:50 | pinball | pinball (quantile) loss | none found | right |
| Scripts (register test code) | scripts/xasset-comovement-lib.mjs:344 | quantile | quantile | none found | right |
| Scripts (register test code) | scripts/xasset-comovement-lib.mjs:597 | normCdf | normal CDF | none found | right |
| Scripts (register test code) | scripts/fit-mortgage-treasury.mjs:125 | brierEvent | Brier of a threshold event | none found | right |

Copies of one formula that agree (no shared helper needed): 12 normal CDFs (A&S 7.1.26 or 26.2.17, within 1e-7), 9 BH
and 5 Holm copies, 6 Wilson copies (z 1.96 vs 1.95996: under 1e-5), 10 medians, 8 Spearmans, 5 sample sds, 7 CR1
cluster standard errors (bets-strategy clusteredMean, bet-verdict clustered, props-score clusteredMean, bets.ts
clusteredSe, bet-value groupedMean, report-card clusteredT, nfl-role-news clusteredT). Copies that differ, each kept
with its reason: nfl-game-model.ts clustered and scripts/filings-score-lib.mjs clusteredT are CR0 (no G/(G-1)), named
by their register entries (audit.md L1); breakout-stats.ts quantile is nearest-rank where the others are type 7
(registered study, choice); the two Cboe and pm-edge session counts disagreed and now agree (F4).
