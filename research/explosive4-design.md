# Explosive round 4: a calibrated chance of a big move, per asset class (design, written before any fit)

Owner 2026-12-08 (screenshot of "Explosive stocks & assets"): "Let's upgrade our stocks and assets tabs to better
identify explosive plays." Written 2026-12-08 before any model in this note was fitted and before any outcome of these
features was computed. Code: `src/lib/explosive4.ts` (features, labels, model, implied chance), history script
`scripts/backtest-explosive4.mjs`, live `src/lib/explosive4.server.ts`.

## What earlier rounds established (not re-tested here)

- The squeeze/explosive scores find BIG moves, not direction: +25% in 10 sessions 7.5% vs 2.6% base; -25% 4.5% vs 1.7%
  (2026-12-07-squeeze-rebuilt-history; edge ledger 2026-12-08).
- explosive-v2 was not better than v1 (t 0.08); the six-stage lifecycle did not precede moves; squeeze-v3's DIRECTION
  failed (AUC 0.531, CI touching 0.5) while its +25% chance beat v2 (Brier gain t 4.05).
- Coins: "trading picking up" (A4) passed for sharp rises; commodities' direction logit passed weakly (54% vs 53%
  always-up); the futures trend template is "not yet testable".

So the realistic target is SIZE: "will it move a lot, either way, soon?". Direction stays "either way" unless a
direction test passed (squeeze-v3 direction did not; only the commodity logit passed, weakly).

## Targets (closes only; "moved" = some close inside the window, either way)

| Class | Primary | Secondary | Base rate (expected) |
|---|---|---|---|
| Stocks (FINRA-covered, price >= $1, $1M+ a day) | \|close/close_t - 1\| >= 25% within 10 sessions | >= 15% within 5 sessions | ~6% / ~8% |
| Coins (28 on the breakout list) | \|ln move\| >= 2 x sd250 x sqrt(10) within 10 days | same with 5 days | ~7% under a random walk |
| Futures (commodities, currencies, stock indexes, rates; 45) | same in bars | same with 5 bars | ~7% |

Asset thresholds are in each market's own sigma units (sd of the last 250 daily log returns), so a 2-sigma 10-day move
is "big" for a bond future and for a coin alike; the page also states the move in percent.

## Features (point in time: bar t and earlier; publication lags applied)

Stocks (20): recent swings ln sd20; compression (ATR5/ATR60, Bollinger-width percentile in 120 sessions, NR7); volume
and attention acceleration (ln vol5/vol60, ln vol1/vol20); move already under way (|5-day return|, 20-day return,
largest gap in 10 sessions, 10%-days in 60); size and liquidity (ln price, ln dollar volume); scheduled catalyst
(earnings within 1-5 and 6-10 sessions, reported in the last 3: Nasdaq calendar, cached 2008-2026); supply/short
(FINRA short-sale volume trend r5 - r20 a day late; FINRA days-to-cover rank and ln change in shares short, about 8
sessions after settlement, as the squeeze tests). Missing parts carry a flag.

Assets (11): vol regime ln(sd20/sd250); ATR5/ATR60; Bollinger percentile; NR7; |5-day log move| and 20-day log move in
own-sigma units; 3-sigma days in 60; coins only ln vol5/vol60; futures class dummies.

Not in any fitted model (no point-in-time history here, shown as context with source and as-of, labelled untested):
halts (live store from 2026-12), the site's own news coverage spikes (feeds3, from 2026-12-08), options IV / call-put
surges (OCC volume 2024-12 on is too short to fit and still hold out months), float, recent offerings/shelf (SEC: the
deployed reader only), FDA/PDUFA and trial readouts (stored catalysts, a few months), lockups/index adds (no lawful
free history), macro release days for futures (FRED release dates on the server only), coin funding and open interest
(Deribit/Kraken BTC and ETH only).

## Model and validation

- Regularised logistic (ridge 1 on standardised features, intercept free), one model per group (stocks; coins;
  futures pooled with class dummies), fitted per month walk-forward on an expanding window. Monotone boosted trees
  are NOT tried this round (each extra model is an extra try; models4 owns the shared harness).
- Purge and embargo: a training row's window must end 5 sessions before the month starts.
- Isotonic calibration (pool-adjacent-violators) fitted on the previous 12 months' OUT-OF-SAMPLE predictions whose
  windows ended before the month; no calibration until 500 (stocks) / 150 (assets) such rows exist.
- Held out: stocks' predicted months from 2025-06, assets' from 2025-01 (JUDGE). Earlier predicted months are DEV:
  reported, never judged. Nothing in JUDGE was looked at while designing.
- Baselines on the same rows, fitted and calibrated by the same procedure: (a) the training base rate; (b) the current
  explosive scores: stocks, squeeze-rebuilt's five parts (the score that "finds big moves", edge ledger) refitted to
  the same target; assets, the explosive-v3 A1-A10 flags refitted to the same target; (b2) recent volatility alone
  (reported); (c) the options market's implied chance where history exists (BTC and ETH from Deribit's DVOL index,
  daily since 2021-03), via the reflection-principle touch chance with a discrete-watch shift.
- Formation dates: stocks on each FINRA short-interest report + 8 sessions (as squeeze-v3: 2 a month, about 2,900
  stocks each); assets every Wednesday (UTC); BTC/ETH vs implied: every day.

## Pass bars (per group and target; JUDGE months only)

A. Brier gain over the base rate: monthly mean above 0, Newey-West t (lag 3) >= 2.0, both JUDGE halves above 0.
B. Brier gain over the current score (b): same three conditions.
C. Calibrated: |mean chance - rate| <= 15% of the rate, and calibration slope (logistic of outcome on logit of the
   chance) between 0.75 and 1.25.
Placebo: features shuffled within each date and run through the same walk-forward; if it meets A the test is VOID.
Group verdict: PASSED (A, B and C on the primary target); PASSED IN PART (A and C on the primary, or A, B and C on the
secondary only); DID NOT PASS.
Display: a chance is printed as a number only for a group whose primary target met A and C; otherwise the list ranks by
the model with "failed its test" and no number.

"Explosive play" (BTC/ETH, history; stocks, forward): a play is a day where our calibrated chance is at least 5 points
above the market's implied chance. Per JUDGE month (months with both play and other rows): D = mean(outcome -
implied chance) on play rows minus the same on the other rows. Pass when at least 60 play rows, the mean of D is above
0 with Newey-West t (lag 1) >= 2.0, and D's mean is above 0 in both halves of JUDGE. Implied volatility carries a
variance premium (implied usually above realised), which is why the test compares the gap on play days with the gap
on other days rather than with zero. Also reported: Brier of our chance and of the implied chance on the same rows.

## Power

Stocks: ~113 formations x ~2,900 = ~320,000 stock-dates; JUDGE ~18 months x 2 formations x 2,900 = ~100,000 rows with
~6,000 big movers: a Brier gain of 0.0003 (half of squeeze-v3's gain over v2) is detectable at t 2 if month-to-month
gains are as stable as squeeze-v3's. Assets: coins 28 x ~100 JUDGE Wednesdays = ~2,800 rows (~200 big); futures ~4,500
rows: A is detectable only for a sizeable gain; a fail is weak evidence. BTC/ETH vs implied: ~700 JUDGE days x 2 coins,
heavily overlapping and highly correlated: low power, stated on the page.

## Forward

Every session after the close: every scored stock (the Explosive board's charted shortlist, about 150) and every coin
and future, with its frozen chance, features and (where a chain or DVOL exists) the implied chance, written before the
next open (kind explosive4-day), graded 10 sessions later from Yahoo closes the board's grader already reads. Judged as
registered (2026-12-08-explosive4-forward; 2026-12-08-explosive4-implied-forward).

## Note after registration (2026-12-08, 23:10Z): a fitting bug, fixed and re-run

The first stocks run's Newton fit had no step control. On the stocks' heavy-tailed features (short-interest change,
dollar volume, jump counts) it diverged to an intercept of -2.6e8; every held-out stock got the same 0.1% chance
(AUC 0.5, calibration slope -19). That run measured the bug, not the registered model. The fit now halves each Newton
step until the penalised log-likelihood does not fall (src/lib/explosive4.ts, with a regression test). The penalised
maximum is unique, so the estimator is the one registered; targets, features, months, bars and the display rule are
unchanged, and register.json is untouched. All three history entries were re-run with the fixed fit so they share one
code path. Run 1's results file and logs are kept in ~/.config/pulse-desk/patches/explosive4-run1/.
