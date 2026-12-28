# buys1: are the BUY ratings accurate? (round 1, 2026-12-27)

Short answer: no BUY on the site has yet beaten both SPY and other stocks on dates it was not chosen on. The Signal card's BUY is no better than any stock, and nothing we split it by fixes that. The best-buy formula's past gain is fragile. The stricter BUY loses less than today's, but it still does not beat SPY.

What the owner can now do: open Sources > Research, "Has each BUY beaten its base?", and see for every BUY what it has done, against what, and when it will be judged.

Run: GitHub Actions 52162189274 (branch builder/buys1-run, script commit 5941c586, 2026-12-27). 703 decision dates 2012-12-14 to 2026-12-01, 2,122,566 stock-dates, 213,240 BUYs. Results copied unchanged to src/lib/buys1/results.ts and buys1-results.json here. All results are net of a 0.5% round trip (1% under $5). Today's listings only: failed companies are missing, which flatters every figure.

## 1. Truth table

Built by src/lib/buys1/truth-table.ts from stored results; no figure is typed in the module. "Ahead" needs a gap above zero with t of 2 or more. Live counts were read once, 2026-12-27 20:05Z.

| BUY on | Rule | Past n (dates) | Span | Hit / base | Net / base | t | Live graded | Judged by | Ahead of its base? |
|---|---|---|---|---|---|---|---|---|---|
| Signal card | Close over its 50-day over its 200-day average, MACD above its signal, RSI 40 to 70, stronger than SPY over 3 months | 118,453 calls (332) | 2020-04-01 to 2026-12-01 | 41.4% / 40.0% | -0.84% / -0.80% | -0.2 | 0 | 2027-06-30 | no |
| Signal card, STRONG BUY | The same five by a margin | 11,653 calls (113) | 2024-02-15 to 2026-06-10 | 41.5% / 40.9% |  | -0.2 |  | 2027-06-30 | no |
| Every stock | The Signal card's rule on any US listing | 118,453 calls (332) | 2020-04-01 to 2026-12-01 | 41.4% / 40.0% | -0.84% / -0.80% | -0.2 | 0 | 2027-06-30 | no |
| Best buys | Every stock's BUYs, ordered by how many readings agree | none: its readings (value, insiders) have no dated history; its pool is the Signal card's BUY |  |  |  |  | 0 | 2027-06-30 | not measured |
| Best buys, the formula's top ten | Model chance rank plus STRONG BUY, likely laggards out. fragile (2026-12-27-buys1-formula-attack): on 365 earlier dates it never saw, +0.36% over SPY after costs, t 0.5 | 450 places (45) | 2025-07-25 to 2026-06-10 |  | +3.13% / +0.32% | 2.4 | 0 | 2027-09-30 | yes |
| Opportunities | Every stock's BUYs with two or more agreeing readings | none: its readings (value, insiders) have no dated history |  |  |  |  | 0 | 2027-06-30 | not measured |
| Undervalued | Top fifth of the value and quality score | none: no dated company filings stored for enough stocks |  |  |  |  | 0 | 2028-06-30 | not measured |
| Model rating | Winners and losers model, chance over its BUY cut | none: it made no BUY on any held-out date, and its test did not pass |  |  |  |  | 0 | 2027-06-30 | not measured |
| Swing setups | Pullback in an uptrend | 81,592 trades (209) | 2022-12-01 to 2026-12-01 | 46.7% | -0.50% / -0.53% | -6.1 | 0 | 2027-12-31 | no |
| Swing setups | Breakout from a tight range | 8,325 trades (203) | 2022-12-01 to 2026-12-01 | 46.2% | -0.57% / -0.79% | -1.5 | 0 | 2027-12-31 | no |
| Swing setups | Gap and hold | 3,753 trades (207) | 2022-12-01 to 2026-12-01 | 47.2% | -0.76% / -0.65% | -1.5 | 0 | 2027-12-31 | no |
| Swing setups | Rebound after an extreme fall | 8,011 trades (209) | 2022-12-01 to 2026-12-01 | 47.7% | -0.27% / -0.54% | -1.4 | 0 | 2027-12-31 | no |
| Swing setups | Relative-strength leader | 8,829 trades (206) | 2022-12-01 to 2026-12-01 | 44.0% | -0.87% / -0.77% | -2.9 | 0 | 2027-12-31 | no |
| Under $10 | Breakout on heavy volume | 2,685 flags (57) | 2021-12-31 to 2026-11-02 |  | +0.22% v base | 0.3 |  | 2027-12-31 | no |
| Under $10 | Strongest 20-session run | 7,763 flags (60) | 2021-12-31 to 2026-11-02 |  | +0.94% v base | 2.6 |  | 2027-12-31 | yes |
| Picks, monthly stocks | Highest scores of the monthly model | 1,801 picks (250) | 2006-02 to 2026-11 | 56.2% | +0.09% v base | 0.3 |  | 2029-12-31 | no |
| Coins | The Signal card's rule; only a 12-month trend rule has a past record | 94 months | 2019-01 to 2026-10 |  | +1.77% / +5.17% | 0.8 |  | never (described only) | no |
| Futures | The Signal card's rule; only a 12-month trend rule has a past record | 166 months | 2013-01 to 2026-10 |  | +0.58% / +0.38% | 1.6 |  | never (described only) | no |
| FX | The Signal card's rule; only a 12-month trend rule has a past record | 166 months | 2013-01 to 2026-10 |  | -0.04% / -0.02% | -0.4 |  | never (described only) | no |
| Kalshi BUY YES / BUY NO | Stance on the first quote seen a day before close | 1,151 contracts (397) | to 2026-12-23 |  | -4.7¢ | -3.2 | 27,703, -2.2¢ (see below) | 2027-06-30 | no |
| Polymarket BUY YES / BUY NO | Stance on the first quote seen a day before close | 52 contracts (23) | to 2026-12-23 |  | +0.6¢ | 0.5 | 12,656, -2.3¢ (see below) | 2027-06-30 | too few |
| Props | Our chance against the price | none: its exam is sealed until its weeks are played; until then no prop is a BUY |  |  |  |  |  | never (described only) | not measured |

- Live stock records: none has a graded session yet. The first 20-session grades fall due between 2027-01-12 and 2027-01-25.
- Live bets, both exchanges: 40,359 "history at this price" BUYs graded over 11 days, -2.3 cents a contract after fees, t -17.2. The side won 45.0% of the time against 46.2% implied by the price paid. Kalshi 47.7% v 48.6% (gap t -3.5), Polymarket 39.3% v 40.8% (gap t -7.1). Outside fair value: +10.1 cents on 31 graded, t 1.1, too few. Cross-exchange pairs (bets6): +7.1 cents on 16, too few. The live bet record is the clearest evidence on the site that a BUY word is wrong.
- The table counts Polymarket as "too few" from its past file until the live report card is read; on the page the live record answers.
- Two rows are ahead: the formula (section 3 says why not to rely on it) and the Under $10 strongest run, which was compared with stocks as volatile, not with SPY.
- Swing setups are measured in trades by week, coins, futures and FX by month and for a different rule, so rows are not comparable with each other.

## 2. Why the Signal BUY has no skill

Register 2026-12-27-buys1-signal-buy-why. 47 splits. A split helps only if it does so on dates to 2019 and again on dates from April 2020, in both parts of the later period, after the whole-register correction. Expected: none helps. Result: **0 of 47 help, 0 hurt, 2 have too few dates.**

Gap = the BUYs' mean 20-session result minus the comparison's on the same dates.

| Split | To 2019: n, dates, gap, t | From April 2020: n, dates, gap, t | To Jan 2024 / after | Against SPY, later dates |
|---|---|---|---|---|
| every BUY | 91,124, 354, -0.00%, -0.0 | 118,453, 332, -0.04%, -0.2 | +0.11% / -0.26% | -0.84% |
| under $5M traded a day | 24,291, 353, -0.00%, -0.0 | 29,728, 332, -0.02%, -0.1 | +0.07% / -0.15% | -1.01% |
| $5M to $20M a day | 24,259, 353, -0.08%, -0.5 | 28,888, 332, +0.05%, 0.2 | +0.21% / -0.17% | -0.70% |
| $20M to $100M a day | 26,025, 354, +0.06%, 0.4 | 33,865, 332, -0.20%, -0.9 | -0.10% / -0.35% | -0.92% |
| $100M or more a day | 16,537, 350, +0.03%, 0.2 | 25,968, 331, +0.04%, 0.1 | +0.32% / -0.35% | -0.65% |
| under $5 a share | 592, 91, +1.23%, 1.2 | 3,658, 250, +0.21%, 0.3 | +0.77% / -0.29% | +0.38% |
| $5 to $20 a share | 16,980, 353, +0.02%, 0.1 | 21,560, 329, +0.13%, 0.4 | +0.30% / -0.12% | -0.43% |
| $20 or more a share | 72,978, 354, +0.01%, 0.1 | 93,023, 332, -0.02%, -0.1 | +0.18% / -0.29% | -1.02% |
| the calmest third | 29,537, 351, +0.21%, 1.9 | 34,914, 332, -0.08%, -0.5 | +0.11% / -0.34% | -1.35% |
| the middle third by volatility | 33,897, 353, -0.10%, -1.0 | 45,725, 332, -0.08%, -0.3 | +0.06% / -0.27% | -0.76% |
| the most volatile third | 27,674, 353, +0.00%, 0.0 | 37,812, 331, +0.06%, 0.2 | +0.16% / -0.08% | -0.41% |
| within 3% of the 52-week high | 60,550, 354, +0.11%, 1.8 | 62,338, 332, +0.33%, 2.8 | +0.59% / -0.03% | -1.18% |
| 3% to 10% below the high | 23,090, 353, +0.13%, 1.0 | 35,308, 332, +0.27%, 1.3 | +0.53% / -0.08% | -0.79% |
| 10% to 25% below the high | 6,150, 334, -0.01%, -0.0 | 15,898, 329, +0.60%, 1.7 | +1.06% / -0.02% | -0.23% |
| 25% or more below the high | 771, 85, -1.74%, -1.9 | 4,734, 261, -0.44%, -0.6 | -0.62% / -0.23% | -1.43% |
| SPY above its 200-day average | 86,050, 319, +0.14%, 1.2 | 105,633, 268, +0.23%, 1.2 | +0.61% / -0.18% | -0.73% |
| SPY below its 200-day average | 5,074, 35, -1.30%, -1.5 | 12,820, 64, -1.21%, -1.7 | -1.21% / -1.24% | -1.33% |
| SPY up over 63 sessions | 78,286, 287, +0.15%, 1.3 | 99,970, 253, +0.16%, 0.8 | +0.50% / -0.22% | -0.74% |
| SPY down over 63 sessions | 12,838, 67, -0.66%, -1.3 | 18,483, 79, -0.69%, -1.2 | -0.74% / -0.53% | -1.18% |
| SPY volatility under 20% a year | 84,769, 322, +0.19%, 1.7 | 102,163, 265, +0.06%, 0.4 | +0.33% / -0.23% | -0.99% |
| SPY volatility 20% a year or more | 6,355, 32, -1.98%, -2.5 | 16,290, 67, -0.46%, -0.6 | -0.43% / -0.65% | -0.27% |
| strong BUYs, against any stock | 15,180, 350, +0.15%, 0.7 | 30,800, 332, +0.16%, 0.5 | +0.38% / -0.16% | -0.64% |
| the other BUYs, against any stock | 75,931, 354, -0.01%, -0.1 | 87,653, 332, -0.09%, -0.4 | +0.01% / -0.24% | -0.89% |
| likely laggards | 1,013, 73, +0.15%, 0.6 | 1,558, 89, -0.18%, -0.6 | -0.27% / -0.08% | -2.11% |
| neither end of the 120-session chance | 19,284, 162, -0.29%, -1.0 | 64,461, 312, -0.13%, -0.5 | -0.04% / -0.28% | -0.91% |
| the top fifth of the 120-session chance | 23,514, 162, -0.20%, -1.3 | 39,855, 310, -0.24%, -1.1 | -0.06% / -0.54% | -0.35% |
| Basic Materials | 729, 91, +0.03%, 0.1 | 2,505, 193, +0.19%, 0.4 | +1.04% / -0.55% | -0.11% |
| Consumer Discretionary | 16,144, 350, -0.23%, -1.5 | 18,468, 328, +0.03%, 0.1 | -0.07% / +0.17% | -0.33% |
| Consumer Staples | 1,255, 167, +0.17%, 0.7 | 1,702, 193, -0.01%, -0.0 | +0.13% / -0.21% | -1.40% |
| Energy | 2,111, 184, -0.26%, -0.7 | 4,253, 231, +0.27%, 0.7 | +0.26% / +0.28% | +0.37% |
| Finance | 12,816, 336, +0.07%, 0.5 | 16,197, 313, -0.12%, -0.5 | -0.01% / -0.25% | -0.70% |
| Health Care | 7,470, 341, -0.23%, -1.2 | 11,487, 323, +0.06%, 0.2 | -0.04% / +0.21% | -0.65% |
| Industrials | 10,728, 333, -0.16%, -1.0 | 12,257, 314, +0.12%, 0.4 | +0.50% / -0.37% | -0.24% |
| Real Estate | 4,071, 265, +0.42%, 2.5 | 3,652, 224, -0.19%, -0.7 | -0.43% / +0.09% | -1.64% |
| Technology | 9,096, 338, +0.18%, 1.1 | 11,624, 319, +0.37%, 1.1 | +0.26% / +0.51% | +0.08% |
| Telecommunications | 785, 117, +0.24%, 0.9 | 1,053, 144, -0.31%, -0.6 | -0.08% / -0.48% | -1.08% |
| Utilities | 3,540, 256, +0.29%, 1.5 | 3,171, 233, -0.60%, -2.1 | -0.17% / -1.11% | -1.48% |
| close over its 50-day average: added to the other four | 81,061, 294, +0.22%, 0.9 | 113,333, 305, -0.61%, -1.5 | -0.48% / -0.79% | -0.92% |
| close over its 50-day average: on its own | 469,052, 355, -0.02%, -0.1 | 666,679, 332, -0.37%, -1.9 | -0.61% / -0.04% | -1.09% |
| 50-day over the 200-day average: added to the other four | 91,124, 354, +0.40%, 2.0 | 118,453, 332, +0.35%, 0.8 | +0.40% / +0.27% | -0.84% |
| 50-day over the 200-day average: on its own | 502,583, 355, +0.29%, 1.6 | 705,776, 332, +0.24%, 0.9 | +0.16% / +0.35% | -0.73% |
| MACD above its signal: added to the other four | 91,124, 354, -0.11%, -0.9 | 118,453, 332, +0.43%, 2.2 | +0.76% / -0.03% | -0.84% |
| MACD above its signal: on its own | 415,369, 355, -0.21%, -2.0 | 630,485, 332, +0.13%, 0.8 | +0.20% / +0.05% | -0.79% |
| RSI 40 to 70: added to the other four | 90,620, 349, +0.46%, 2.8 | 117,979, 327, +0.12%, 0.5 | +0.24% / -0.03% | -0.80% |
| RSI 40 to 70: on its own | 628,174, 355, -0.03%, -0.3 | 936,314, 332, -0.30%, -1.9 | -0.35% / -0.23% | -0.88% |
| stronger than SPY over 3 months: added to the other four | 89,923, 340, +0.07%, 0.5 | 115,779, 310, +0.06%, 0.2 | +0.37% / -0.32% | -0.73% |
| stronger than SPY over 3 months: on its own | 358,288, 355, +0.08%, 0.5 | 514,866, 332, -0.25%, -1.0 | -0.34% / -0.11% | -0.97% |

What this says:

- **The BUY is the average stock.** Later dates: 41.4% beat SPY v 40.0% for any stock, but the mean is 0.04% lower (t -0.2). It wins slightly more often but its wins and losses average out no better.
- **Every stock loses to SPY here.** The average BUY is 0.84% behind SPY after costs over 20 sessions and the average stock 0.80%. The 0.5% round trip is most of that. A rule that is merely average is a losing rule.
- **Closest to helping:** near the 52-week high (within 3%). Gap +0.11% (t 1.8) then +0.33% (t 2.8), but it misses t 2 on the first period, is -0.03% since February 2024, and still trails SPY by 1.18%.
- **Closest to hurting:** a falling market. With SPY under its 200-day average the gap is -1.30% then -1.21%, but on 35 and 64 dates (t -1.5 and -1.7).
- **The five conditions:** RSI 40 to 70 added 0.46% to 2019 (t 2.8) and 0.12% after (t 0.5). The 50-day over the 200-day added 0.40% (t 2.0) and 0.35% (t 0.8). MACD added -0.11% then +0.43% (t 2.2). The other two added nothing steady. None holds in both periods.
- Since February 2024 the gap is negative in most splits. It was positive in 2013 (+0.59%, t 4.5) and has not been clear of zero in any year since.

## 3. The formula under attack

Register 2026-12-27-buys1-formula-attack. The top ten's stored gain: +3.13% over 20 sessions, t 2.4, 45 dates 2025-07-25 to 2026-06-10 (fair ties; first published as +4.02%). Expected: fragile. Result: **fragile. 3 of 11 checks broke it.** This cannot change its registered forward record, which is untouched.

| Check | Result | Broke it? |
|---|---|---|
| B1 best date left out (worst case of any one date) | +2.88%, t 2.2 | no |
| B2 any one stock left out | +2.90%, t 2.1; 562 different stocks were picked | no |
| B3 the three best stocks left out | +2.82%, t 2.3 | no |
| B4 only liquid stocks | +3.68%, t 2.8 | no |
| B5 random BUYs of the same volatility | those made +1.73%; 7.3% of draws did as well (bar 5%) | **yes** |
| B6a against its own pool of BUYs | +2.83%, t 1.9 | **yes** |
| B6b against any stock | +3.57%, t 2.6 | no |
| B7 resampled dates | 0.9% of samples at or below zero; only 11 separate 20-session windows | no |
| B8 365 dates 2016-10 to 2024-01 it never saw | **+0.36%, t 0.5** | **yes** |
| B9 halves of the period | +1.93% and +4.27% | no |
| B10 each stock capped at plus or minus 50% | +2.38%, t 2.1 | no |

- It is not one date, one stock or tiny caps: 14% of picks trade under $5M a day and 9% are under $5.
- **It is one period, and it is volatility.** Nearly half the picks come from the most volatile fifth of the pool, and more than half the gain is what equally volatile BUYs picked at random made in those months.
- On the unseen years it lost to SPY in five of the seven full years (2017, 2018, 2019, 2021, 2023). 2020 alone was +5.4% and carries the average. On liquid names it was -0.27% (t -0.6).
- One thing did hold up: on those years it beat its own pool by 1.20% (t 2.3), because the pool lost 0.84% to SPY. It ranks BUYs better than chance; it does not make them beat SPY.
- Missing failures: if 5% of picks had been companies that failed and lost 60%, the gain would be zero.

## 4. A stricter BUY

Register 2026-12-27-buys1-strict-buy-history. 16 candidates, chosen on dates to 2019 only, the choice scored once from April 2020. Expected: does not pass. Chosen: today's STRONG BUY, plus $5 or more a share, $20M or more traded a day, not a likely laggard, within 5% of the 52-week high, and only while SPY is above its 200-day average.

| Later dates, 20 sessions, after costs | Today's BUY, same size cut | Stricter BUY |
|---|---|---|
| Names a decision date, median | 150 | 17 |
| Dates with no BUY | 0% | 21% |
| n, dates | 53,407, 312 | 6,922, 247 |
| Beat SPY (stocks as easy to trade) | 42.4% (41.5%) | 43.8% (41.5%) |
| Against SPY | -0.74%, t -2.5 | **-0.26%, t -0.7** |
| Against stocks as easy to trade | -0.02%, t -0.1 | **+0.59%, t 2.0** |
| Its two halves, against those stocks | | +0.54% (t 1.4), +0.66% (t 1.4) |
| 120 sessions, against those stocks (described only) | | +2.39%, t 2.1; against SPY -0.31%, t -0.2 |

**Did not pass**: not ahead of SPY, and not clear of chance once every test on the register is counted. None of 500 random draws of equally tradable stocks did as well. On the dates it was chosen on it was -0.58% against SPY (t -1.5) and +0.31% against those stocks (t 0.8).

Forward test registered before its code: 2026-12-27-buys1-strict-buy-forward, in shadow. Written once a session by the learn5-card call, from the first session with a likely-laggard list in force (January 2027). Judged at 2028-01-31, 2029-01-31 and 2030-01-31, one-sided 2.5% in all. Expected: does not pass. At the past size it would take about six years to be sure of the gap to other stocks. Notes and the stored card show counts only, never a return, until a look is due.

## 5. What each period has been used for

- 2012-12 to 2019-12: chose the stricter BUY; first test of the 47 splits.
- 2020-04 to 2024-01: second test of the splits; the stricter BUY's one score; most of the formula's unseen years.
- 2024-02-15 to 2026-06-10: already used by learn5, learn5 robustness and learn8 (formula weights and report dates, base rates). Not fresh for any rule here.
- The 120-session chance used for "likely laggard" was built walk-forward, but its model family was picked on dates to 2019.
- Nothing after 2026-12-27 has been seen.

## 6. Not done, and why

- **No page shows a different BUY.** That needs an owner yes or a judged pass.
- Company size: market value on past dates is not stored, so dollar volume and price stand in for it.
- Sectors use today's label for past dates.
- Skipped as low value: a second table for the audit's own checks, a chart of the yearly gap, per-sector stricter rules.

## 7. Rounds 2 to 10, re-ranked

1. **buys2 = old buys6, bets.** The live record is 40,359 graded and losing at t -17. Decide what "history at this price" may call a BUY.
2. **buys3 = horizon and cost.** The round trip is most of the loss to SPY, and the stricter BUY and the laggard list both look better at 120 sessions. New registration; the periods above are used.
3. **buys4 = survivorship (old buys8).** Moved up: a 5% failure rate would erase the formula's gain, so it should be measured before anything is built on it.
4. **buys5 = no call in a weak market (old buys5 and buys14).** The gap was about -1.2% in both periods with SPY under its 200-day average, on too few dates.
5. **buys6 = fundamentals (old buys2),** if coverage meets learn7's gate. Price-based splits are now exhausted.
6. **buys7 = the laggard veto on every BUY surface (old buys17).** The avoid side has the best evidence.
7. **buys8 = events (old buys4).**
8. **buys9 = coins, futures, FX (old buys7).** Their BUY has no past record of its own rule at all.
9. **buys10 = combine what survived, and look back.** If nothing survives, say so.

## 8. Checks after deploy

1. Sources > Research: the fold "Has each BUY beaten its base?" opens to 22 rows. Signal card: "No, on past dates", 118,453, 41.4% vs 40.0%, -0.84%, t -0.2. The formula's row carries "fragile (2026-12-27-buys1-formula-attack)".
2. The next learn1-ratings run's learn5-card note ends "strict BUY (shadow): waits: no likely-laggard list in force yet (the first is January 2027's); graded 0, waiting 0". It may instead say "waits: the rule read ..." if the Screener is mid-lap. HTTP 200 either way.
3. After the 2027-01-04 list: "strict BUY (shadow): 2027-01-0x written (N names of M strong, K left out for their history)", with one buys1-strict-day row a session.
4. Test ledger: why "did not pass", attack "descriptive record", stricter history "did not pass", stricter forward "running".

## Changelog lines

- feature: Sources, Research now has one table of every BUY on the site: whether it has beaten its own comparison, on how many past and live calls, after costs, and when it will be judged.
- data: The Signal card's BUY was split 47 ways across 14 years of dates. No split made it beat other stocks in both periods. The best-buy formula's past gain did not hold on the earlier years it had never seen.
- data: A stricter stock BUY is now recorded in the background and tested forward. On past dates it did better than equally tradable stocks but still trailed SPY after costs, so no rating on the site has changed.

## Dated note, 2026-12-28 (buys3; nothing above was changed)

38% of the comparison rows and 33% of the BUYs above are funds or names not in the filings store. On companies only (register 2026-12-27-buys3-company-base-recheck, research/buys3/audit.md): BUY against any other -0.21% (t -1.0) instead of -0.04%; 42.6% of BUYs beat SPY against 42.8% of others, so "it wins slightly more often" no longer holds; "within 3% of the 52-week high" (-0.09%, t -1.1) and the MACD condition (0.00%) are no longer near misses; the stricter BUY's lead over equally tradable stocks is +0.46% (t 1.6). No verdict changes.
