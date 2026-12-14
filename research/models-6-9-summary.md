# What holds up, and what does not: four audits of the buy signals (models6 to models9, 2026-12-14)

One page for the owner. Four independent audits (each by a builder that wrote none of the earlier ones) checked every
buy signal and model on the site for weaknesses, re-tested the passes against harder comparisons, and fixed the page
wording. Every figure below comes from a registered test's stored result or from the live records read on
2026-12-14; details and ids are in research/models6-weakness-audit.md, models7-audit.md, models8-audit.md and
models9-audit.md. Not advice; no orders, no sizing.

## The one-sentence answer

**The site can tell how much a price is likely to move, and how wide a range to expect, far better than chance; it
cannot tell which way a stock will go after costs.** Every "buy" pass that was re-checked against stocks that were
already swinging as much turned out to be a bigger-swings result, and the site's own chance has not beaten the
exchange price live.

## What holds up (size, volatility, ranges, calibration)

| Result | Evidence | Caveat |
|---|---|---|
| Price ranges, stocks, 5 and 20 sessions (conformal) | Said 80 in 100, held 79 in 100 of about 520,000 and 501,000 cases; 78 to 80 in each half; 79 in earnings windows (older table 55) | Today's listings only; first live grades 2026-12-18 |
| Ranges for funds, coins, currencies (conformal) | Held 80 and 79 in 100 of about 35,000; every class 76 to 84 | First live grades 2026-12-18 |
| Size of the next move (vol panel) | Error 25% lower than the plain swing at 5 sessions, 36% at 20 | Gain comes mostly from daily high-low ranges and earnings dates |
| Ranges widen by themselves when markets are stressed | Held 78 to 83 in 100 in calm, mixed and stressed states | 34 stressed days in five years |
| 12-month price range | Held 78 in 100 (76 and 80 in the halves) | Only 40 to 48 for ranges set in 2007-08 |
| Chance of a 25% move either way within 10 sessions (explosive4) | AUC 0.861; miss score 0.0419 against 0.0480 for the base rate | About two thirds of the gain is volatility alone; about a sixth rests on earnings dates whose known-since time history cannot check (models9); short selling and tight ranges add nothing |
| Earnings weeks move more | 25%+ two-session moves 1.5x as often as ordinary windows in 10 of 12 cells; weekly ranges break 43% of the time in earnings weeks vs 17% | Size, not direction |
| Size of an earnings move (catalyst size score) | Rank correlation 0.32 vs 0.24 for volatility alone (t 11.4) | |
| After a Bollinger squeeze, bigger moves | 26 to 31% larger than equally quiet stocks | Against the stock's own calm; in plain size not larger |
| Under $10 momentum list (arm B): more 30% rises than same-volatility cheap stocks | +2.2 points, both halves (the only pass surviving the whole-register correction) | It also falls 30% more often; no return edge |
| Exchange prices (Kalshi, Polymarket) are roughly right | Live: said 37%, happened 38% of 4,713 graded | Mostly NFL props over 8 Sundays; within noise when grouped by question |
| Weather station correction of the forecast | Beat the uncorrected forecast on log loss (t 7.7 and 7.5) | Still worse than the crowd's price, on history and live |
| Bitcoin 15-minute chance is calibrated | Live: said 58%, happened 57.5% of 762 | Not yet compared with the exchange price |

## What does not hold up (direction and return)

| Claim | What happened |
|---|---|
| Any stock "buy" rule beats the market after costs | Only four rules passed, all on today's survivors, none survives the whole-register correction (adjusted p 0.36); survivor-free re-test waits for data (about 2027-05) |
| Under $10 lists, squeeze score, breakout list as buy signals | Against stocks of the same volatility: no return edge (Under $10 A and B), no edge at all for the squeeze score (jump and return), breakout's extra rises mostly volatility |
| Swing setups, swing families, the combined swing list, four ranking models | All did not pass after costs; the ranker's top tenth trailed its bottom tenth by 0.7 to 2.2 points; the swing chance is flat (said 13% to 58%, happened 27% to 30%) |
| Picks engine; boosted-tree picks | Did not pass (18.3% a year vs 17.2% for the average stock, deeper falls) |
| Options lean (calls) | Passed before costs only; did not pass after a 0.5% cost |
| Squeeze break with the trend | Trailed SPY by 0.83% per 10-day trade (t -2.52) |
| Which way a big mover goes (squeeze v3, explosive direction) | Could not tell up from down (AUC 0.53), except commodities at 10 sessions, which does not survive the whole-register correction |
| The site's own chance against the exchange price | History: market better (NFL games, weather, likelier side, long shots). Live: worse on the same 4,112 questions (t -2.1), weather t -3.2 |
| Coin order flow | Live so far: right 52% of the time at 4 hours (nothing yet; judged 2027-03-07) |

## Still open (registered, waiting for data)

Every stock list's live record (first grades 2026-12-18 to 2027-01); the catalysts study and its volatility
companion (runs after deploy); companions for the squeeze watch, Explosive board and swing list (judged only if the
parent passes, about 2027-03); survivor-free re-tests (Tiingo store, about 2027-05); the 15-year Marketstack history
(about 2027-01); the favourite-longshot cells (2027-06-30).

## "What holds up" list for the next-level work

1. Ranges and size-of-move forecasts (conformal ranges, vol panel, regime widening): the strongest results on the site.
2. Big-move chance either way (explosive4), shown as size, with its volatility share and earnings caveat.
3. Earnings-window and catalyst size (event study, catalyst size score, earnings-week range breaks).
4. Calibrated chances where a market price exists: show the price; show the site's chance only beside it, as the
   pages already do.
5. Treat every direction or return claim as untested until a survivor-free, volatility-matched, after-cost test passes.
