# dataaudit11: every shown formula against its textbook definition (2026-12-19)

Owner, verbatim: "make sure all of our formulas are upgraded and all of our data is being displayed correctly".
Branch builder/dataaudit11 from main ff6f7bd2. dataaudit2-10 rows are not repeated (dataaudit9 "Checked and found right"
covers BH/Holm, normal CDFs, binomial and Wilson, Brier, Spearman, Kalshi fees, devig, option premium, dividend CAGR and
payout, realised vol, ATR, Bollinger, YTD, drawdowns). Verdicts: **right** (matches the definition), **choice** (differs,
documented or registered, kept), **fixed** (differed, changed here with a hand-computed test in src/lib/dataaudit11.test.ts),
**owner** (differs; changing it moves a registered rule or a deliberate design, so it is listed for the owner).

| Figure | Where | Standard definition | Site | Verdict |
|---|---|---|---|---|
| RSI 14, chart and chips | indicators.ts rsi | Wilder: seed = mean of first 14 gains/losses, then (prev x 13 + x) / 14 | same; flat window = 50 | right |
| RSI 14, Signal card Reads and screener | signals.ts rsiAt, screen-all.ts rsiFrom | Wilder | simple 14-day mean (Cutler), labelled "RSI 14 (simple)" | choice (labelled; the registered signals1 rule itself reads Wilder, asset-signal.ts) |
| MACD 12/26/9, chart | indicators.ts macd | EMA alpha 2/(n+1), SMA seed; signal = EMA9 of the line | same | right |
| MACD, Signal card Reads | signals.ts emaSeries | as above | seeded with the first close, 36 closes needed | low, not changed (the seed fades within about 100 closes; only a young listing's Reads line can differ from the chart's) |
| Bollinger 20, 2 | indicators.ts, signals.ts | SMA20 +- 2 x population sd (Bollinger's own) | same | right |
| Stochastic RSI | indicators.ts stochRsi | raw = (RSI - min14)/(max14 - min14); %K = SMA3, %D = SMA3 of %K | same (flat = 50) | right; no classic stochastic is shown |
| ATR 14, chart | indicators.ts atr | Wilder smoothing of true range | same; close-only series get high = low = close, so ATR is a close-to-close range there | choice |
| "atr" in signals.ts | moveAt | (internal) mean absolute close change | not shown with the ATR label (stop/target arithmetic only) | choice |
| 52-week range | asset-signal.ts, ticker-header.ts, screen-all | intraday high/low over 52 weeks | chip: closes over 365 days; header: intraday over 252 bars; screener: closes over 252 bars | owner (three readings of the same words; low) |
| Market value, Undervalued | value/score.ts marketValue | price x shares outstanding on the same basis | close x cover-page shares x later splits | right |
| Market value, P/E, P/S, P/B, FCF yield, stock page | outside/sec-facts.ts valuation | same basis for price and per-share figures | count and profit a share not put on the price's basis after a split (a 2-for-1 read half the market value, half the P/E until the next report) | **fixed V1** |
| P/E | score.ts vs sec-facts.ts | price / diluted EPS (TTM) | Undervalued: market value / net income; stock page: price / diluted EPS | choice (registered on Undervalued; the two differ by diluted vs outstanding shares) |
| EV, EV/EBIT, EV/sales | score.ts | market value + debt - cash | same; no debt tag = 0 debt, said on the row; EBIT = operating income | right |
| EBIT, earnings, sales, book, FCF yields | score.ts | inverse ratios | same; FCF = CFO - capex | right |
| Piotroski F (9) | filings/xbrl.ts | Piotroski 2000 | ROA on beginning assets, CFO > 0, dROA, CFO > NI, dLeverage (LTD / mean assets), dCurrent ratio, no new shares, dGross margin, dTurnover (beginning assets); share test is any net count rise (option issuance counts) | choice (registered 2026-12-14-filings-c1-fundamental-sorts) |
| Altman Z | value/score.ts altmanZ | 1968: 1.2 WC/TA + 1.4 RE/TA + 3.3 EBIT/TA + 0.6 MVE/TL + 1.0 S/TA; zones < 1.81 distress, 1.81-2.99 grey, > 2.99 safe | same model, for every non-Finance sector (Z'' 6.56/3.26/6.72/1.05 is the textbook model for non-manufacturers); "passes" at Z >= 1.81 as registered, but the method text said "a safe Z" | **fixed F1** (text now says Z of 1.81 or more); Z'' owner |
| Dividend yield, trailing / regular / forward | dividends.ts | 12-month dividends / price; forward = latest regular x frequency | same; specials out of regular and forward | right |
| Dividend growth | dividends.ts | CAGR = (last / first)^(1/k) - 1 | same over calendar-year totals | right |
| Payout | dividends.ts | dividends / earnings (or DPS / EPS) | aggregate dividends paid / TTM net income and / FCF | right |
| Implied move, stock page and collectors | implied-move.server.ts, options-activity.ts, options-flow.ts | ATM straddle / spot (about 0.8 sd) or spot x IV x sqrt(days/365) | nearest-strike straddle / spot; the chain view interpolates to spot | choice (said on the page; off-strike reads high by about the strike gap) |
| VIX-type expected move | outside/cboe.ts | annual % x sqrt(calendar days / 365) | x sqrt(sessions / 252) | choice (within 1-2% of the calendar form) |
| Bet fair value | bet-models/devig.ts | proportional, power or Shin devig | same; sig-05 consensus = median of power devigs; the odds-api line = mean of proportional devigs | choice (two registered lines) |
| Media sentiment score | sentiment-core/aggregate.ts | weighted mean of leans | 100 x sum(w x lean) / sum(w), w = tier x half-life 7 days, one outlet group capped at 40% of weight, 3 stories minimum | right |
| Expert blend | aggregate.ts | mean of parts | plain mean of clipped parts | right |
| Buzz z | attention-accel.ts | (x - mean) / sample sd | same, sd floored at 1 | right |
| Realised vol | indicators.ts | sample sd of log returns x sqrt 252 | same | right |
| Portfolio yearly swing | portfolio.ts | sample sd x sqrt 252 | population sd (n), one-pass formula | owner (0.2% on 252 days; low) |
| Market beta | factor-tilt.ts | single-index slope on SPY excess returns | slope on Mkt-RF inside a 6-factor regression on raw returns | choice (labelled from the factor model; alpha is not excess-return alpha) |
| Max drawdown | desk-figures.ts | min(v / running peak - 1) | same | right |
| Correlation | together.ts | Pearson | same, Fisher atanh to average | right |

Not on the site (looked for, none found): classic stochastic %K/%D, EV/EBITDA (EBITDA is not stored), shareholder yield,
Kelly or EV-per-bet figures, Sharpe, Sortino, VaR.
