# learn8 audit: an edge search, fair ties, base rates, judging dates

Builder learn8, 2026-12-21. Studies ran in GitHub Actions on stored data only. No market-data host was asked, no order,
no size, no advice, and no running forward test's result was read (counts only).

## Is there an edge usable now

No. Nothing on the site is a proven edge today, and six new ideas tested on the stored past all failed after costs. No stock
BUY rating has a graded live session yet. Three things are closest, none proven:

- The best-buy formula: +3.1% over 20 sessions against SPY after costs on past dates with ties treated fairly. Its live
  record can be judged from about mid-April 2027.
- The likely-laggard list, as names to avoid: on past dates 70% trailed SPY by more than costs over 120 sessions, against 60% of any
  stock on the same dates. Its live record is monthly and runs into 2029.
- Resting buy orders on Kalshi at 91 to 99 cents, which passed in part on history; its forward test has no result yet.

## Studies, in the order they were registered

| Register id | Registered (UTC) | Run | Result |
|---|---|---|---|
| 2026-12-21-learn8-formula-fair-ties | 10:39 | 50783304724 | holds at 20 sessions, does not hold at 60 |
| 2026-12-21-learn8-rating-base-rates | 10:39 | 50783304724 | described only |
| 2026-12-21-learn8-edge-scan | 10:39 | counts 50783304724, test 50788705392 | did not pass |
| 2026-12-21-learn8-edge-scan-early-look | 10:45 | none | a disclosure, see below |

All three studies were pushed in one commit (da68b4e8, on builder/learn8-run) before scripts/learn8.mjs existed. The brief
asked for one commit per study; they share one, so their order against the data is public but not their order against each
other.

## 1. The best-buy formula with tied stocks level

45 dates, 2025-07-25 to 2026-06-10, against SPY after 0.5% a round trip (1% under $5), weights as scored.

| Order of tied names | 20 sessions | 60 sessions |
|---|---|---|
| Ties level (the scored arm here) | +3.13%, t 2.41, p 0.008 | +3.62%, t 1.28 |
| Stock-list order, same prices | +4.19%, t 2.56 | +3.90%, t 1.20 |
| The live record's order (shared rank, then symbol) | +2.48%, t 2.34 | +2.99%, t 1.07 |
| Every BUY in the pool | +0.32% | +1.21% |

- 75% of the gain survives (73% of the gain over the pool). The first run scored +4.02% on the older export; the same list
  order on today's export gives +4.19%.
- List order was lucky: only 0.9% of 2,000 shuffled tie orders did as well (the middle nine tenths of them: +2.41% to
  +3.84%). Reversing the alphabet gives exactly the list-order result, so the first run favoured the end of the alphabet.
- None of 2,000 random top tens reached the fair figure at 20 sessions; at 60 sessions 4.7% did.
- Limits. The 45 dates overlap: about 11 separate 20-session windows. On every fourth date the four figures are +1.7%
  (t 1.2), +2.4% (2.1), +5.6% (1.9) and +2.9% (1.1). The dates had been judged before, and only today's listings are in
  it. This checks the first result; it adds no new evidence.
- In history an average of 18% of the pool shared one chance. On 2026-12-18 it was 1,652 of the 2,391 stocks rated, so
  the live top ten rests on far more ties than the past one did.

## 2. Base rates

Hit rate, then how often any stock read on the same dates went that way. The gap is in points; its t treats every date
equally while the gap weights dates by names, so their signs can differ. 15 cells: some |t| over 2 are expected by luck.

| Rating | Side | Sessions | Names | Dates | Span | Hit | Any stock | Gap | t |
|---|---|---|---|---|---|---|---|---|---|
| model SELL | sell | 20 | 8,169 | 65 | 2025-07-25 to 2026-11-02 | 49.5% | 49.1% | +0.4 | 0.0 |
| model STRONG SELL | sell | 20 | 13,277 | 59 | 2025-07-25 to 2026-11-02 | 46.0% | 48.0% | -2.0 | 1.7 |
| model any sell call | sell | 20 | 21,446 | 65 | 2025-07-25 to 2026-11-02 | 47.4% | 48.4% | -1.1 | 0.1 |
| Signal card BUY | buy | 5 | 39,123 | 113 | 2024-02-15 to 2026-06-10 | 41.7% | 41.3% | +0.4 | -0.7 |
| Signal card STRONG BUY | buy | 5 | 11,678 | 113 | 2024-02-15 to 2026-06-10 | 43.8% | 41.8% | +2.0 | 1.0 |
| Signal card SELL | sell | 5 | 33,715 | 113 | 2024-02-15 to 2026-06-10 | 47.1% | 47.1% | +0.1 | 0.3 |
| Signal card BUY | buy | 20 | 39,049 | 113 | 2024-02-15 to 2026-06-10 | 41.2% | 40.7% | +0.5 | -0.7 |
| Signal card STRONG BUY | buy | 20 | 11,653 | 113 | 2024-02-15 to 2026-06-10 | 41.5% | 40.9% | +0.6 | -0.2 |
| Signal card SELL | sell | 20 | 33,588 | 113 | 2024-02-15 to 2026-06-10 | 51.1% | 50.8% | +0.3 | 0.9 |
| Signal card BUY | buy | 60 | 38,665 | 113 | 2024-02-15 to 2026-06-10 | 40.9% | 40.3% | +0.7 | -0.5 |
| Signal card STRONG BUY | buy | 60 | 11,515 | 113 | 2024-02-15 to 2026-06-10 | 41.0% | 40.5% | +0.4 | -0.2 |
| Signal card SELL | sell | 60 | 33,233 | 113 | 2024-02-15 to 2026-06-10 | 56.7% | 55.9% | +0.9 | 1.8 |
| likely laggard | sell | 20 | 34,172 | 113 | 2024-02-15 to 2026-06-10 | 55.3% | 52.7% | +2.6 | 0.9 |
| likely laggard | sell | 60 | 34,184 | 113 | 2024-02-15 to 2026-06-10 | 63.8% | 56.6% | +7.2 | 1.6 |
| likely laggard | sell | 120 | 34,184 | 113 | 2024-02-15 to 2026-06-10 | 70.1% | 59.9% | +10.2 | 3.1 |

No calls in the held-out years, so no figure: model STRONG BUY (5), model BUY (5), model SELL (5), model STRONG SELL (5), model any buy call (5), model any sell call (5), model STRONG BUY (20), model BUY (20), model any buy call (20). No stored history at all: Undervalued, Opportunities, Best buys (its own order).

Every eligible stock, 2012-12 to 2026-12:

| Sessions | Stock-dates | Beat SPY after costs | Trailed SPY by more than costs |
|---|---|---|---|
| 5 | 1,601,570 | 41.5% | 46.1% |
| 20 | 1,589,346 | 43.0% | 51.2% |
| 60 | 1,555,539 | 41.8% | 55.2% |
| 120 | 1,502,093 | 39.8% | 58.2% |

By year: research/learn8/ratings.json. The stock model's strong sells trailed SPY less often than any stock did on the same
dates (46.0% against 48.0%): 50% was the wrong yardstick, and against the right one those calls show nothing. The
Signal card's BUY and SELL are within a point of any stock. The likely-laggard tenth is the one rating well apart from
its base rate at its own 120 sessions; its dates overlap heavily and its forward record is not graded yet.

From the first deploy, each graded session of the stock model also stores both base rates. The judge does not read them.

## 3. The edge scan

Six ideas, one Holm correction over six, stocks charged 0.5% to 1% a round trip and 3% a year to borrow. Means are per
trade, averaged by month (SPLIT by quarter). Placebo: the share of 200 random-date paths with a t at least as high.

| Idea | Side | Events, earlier / later | Earlier years, net | Later years, net | Later, before costs | Placebo | Verdict |
|---|---|---|---|---|---|---|---|
| SPLIT | buy | 246 / 167 | -0.77% (t -0.72, n 23) | 2.44% (t 0.74, n 20) | 2.21% | 65.0% | did not survive: lost in the earlier years; not clear of chance in the later years |
| LATE | sell | 2,818 / 4,983 | -0.85% (t -2.15, n 84) | -0.41% (t -0.65, n 81) | 0.61% | 65.5% | did not survive: lost in the earlier years; lost in the later years |
| OFFERING | sell | 3,203 / 4,042 | -0.65% (t -0.27, n 45) | 1.89% (t 1.84, n 45) | 3.20% | 13.0% | did not survive: lost in the earlier years; not clear of chance in the later years |
| ACTIVIST | buy | 773 / 1,202 | 0.84% (t 0.20, n 36) | -4.89% (t -4.32, n 44) | -4.01% | 93.5% | did not survive: lost in the later years |
| BOND-END | buy | 115 / 119 | 0.46% (t 3.25, n 115) | 0.16% (t 1.23, n 119) | 0.21% | 0.0% | did not survive: not clear of chance in the later years |
| REBALANCE | pair | 149 / 143 | 0.65% (t 2.78, n 149) | 0.03% (t 0.18, n 143) | 0.13% | 17.5% | did not survive: not clear of chance in the later years |

Survived: none. Forward registrations: none, because none survived.

Order broken, and disclosed: at 10:42Z a test of the script read the real fund charts cached on the builder's machine and
printed the BOND-END and REBALANCE results before the counts were committed. The scan's rules were already public and
nothing was changed after it. It is its own register entry, with the output in research/learn8/edges-early-look.json. The
four stock ideas ran on made-up prices in that test.

Ideas left out, and why:

- Failed here already, so not tried again: stock momentum in every form, 52-week high, residual, industry and customer momentum, same month last year (2026-12-01-short-horizon-signals); profit, issuance, low short interest and earnings-surprise sorts (2026-11-30-published-signals); one-week reversal, pullback, breakout, gap, squeeze and swing setups (2026-12-05, 12-08 sw2, 12-14); earnings drift by surprise or by reaction (2026-12-07-pead-history, 12-13, 2026-12-20-learn3-event-family); change in days to cover; high days to cover and largest-day effect; House members' trades (six entries); turn of the month in stocks; options-expiry week, sell in May and Fed days (2026-12-07-history-seasonality); credit, dollar, oil, copper and curve leading stocks (2026-12-07-history-lead-lag); 12-month trend in currencies, commodity funds and coins; currency carry; coin momentum, weekend and funding; hedging pressure, country funds and volatility-managed exposure (void, not retried); buying likelier sides, long shots or corrected prices on Kalshi and Polymarket.
- Already registered and waiting or running, so not touched: earnings-announcement premium, abnormal short volume, dividend starts, opportunistic insider buys, option-implied spread and borrow, commodity basis, filing changes, filing tone, resting orders at 91 to 99 cents, ladder and cross-exchange gaps, every live record.
- Mechanism but not enough here: tax-loss rebound in January (one observation a year, 13 years); Russell reconstitution (the same); the Fed-cycle weeks (only 2026 meeting dates stored); lock-up expiry (no clean stored listing dates); Treasury auctions (dates not stored); insider sales, buybacks, index additions, spin-offs and analyst revisions (no dated history stored); any bet idea on stored quotes (they start 2026-12-06).
- Costs more than its published size: dividend-month premium (about 0.4% a month against 0.5% a round trip); window dressing at quarter ends; overnight-only holding (a round trip a day).

## 4. learn7's challenger and next-round items

- The quality and value challenger was not run. The filings reader has finished the first pass for 167 of 5,489 companies
  and holds usable facts for 278 (5%), read 10:37Z. An input needs 30% of stock-dates, so none can be near it. When
  it does run, its script must name export version 4 (scripts/learn3.mjs assemble now takes one).
- The two mark-fill reads are in research/learn7/mark-fill.json and research/bets11/mark-fill-floored.json and the two ledger
  lines say what they found. No band clears, so no forward test.

## 5. What is close to its judging date

Counts from /api/jobs?scorecard=1 at 11:00Z on 2026-12-21; results were dropped before anything was printed or kept.
"About" dates assume one session graded a day from the first due date. 23 lines, soonest first; the register holds
150 running entries, and most of the rest are judged on 2027-12-31.

| Record (register id) | Graded so far | Needed | Expected date |
|---|---|---|---|
| NFL teammate who gains from an injury (2026-12-08-nfl-injury-benefit-forward) | 66 rows; only those where the two rules name different players count | 60 such cases, 30 at least | when the count is met, else first grading after 2027-02-15 |
| NFL props where usage and matchup agree (2026-12-07-props-usage-matchup-forward) | 919 props; only those where both agree count | 400 agreeing, 150 at least | when the count is met, else week 8 of the 2027 season |
| How long Kalshi/Polymarket price gaps last (2026-12-06-h10-gap-sightings) | not in this count | 30 spells of a kind | 2027-03-06 |
| Coin order flow (2026-12-07-crypto-orderflow-forward) | 1,540 coin-hours | 60 days | 2027-03-07 |
| Driver chances on stocks (2026-12-07-drivers-ensemble-forward) | 3 sessions | 60 sessions and 3,000 stock-sessions | about 2027-03-15 |
| Formula's top 10 against Best buys' top 10 (2026-12-21-signals1-best-buys-formula-challenger) | 0 sessions | 40 shared sessions | about 2027-03-19; latest 2027-09-30 |
| Big-move chances v4 (2026-12-08-explosive4-forward) | 0 sessions | 60 sessions, plus row minimums | about 2027-03-23 at the earliest |
| Explosive top 10 (2026-12-12-explosive-top10-forward) | 0 sessions | 60 sessions | about 2027-03-29 |
| Fuel and spark (2026-12-13-explosive-fuel-spark-forward) | 0 sessions | 60 sessions | about 2027-03-30 |
| News lean and the next move (2026-12-14-media5-lean-next-move) | not in this count | 60 days and 500 rows a cell | 2027-03-31 |
| Swing model top 20 (2026-12-12-sw2-ensemble-forward-v2) | 0 of 6 written sessions | 60 sessions | about 2027-04-08 |
| Signal card BUY and SELL (2026-12-14-signals1-indicator-rule-forward) | 0 sessions; the 4 written ones are empty | 60 sessions, 40 at least | about 2027-04-16; latest 2027-06-30 |
| Screener BUYs outside the scan (2026-12-20-screener2-wide-indicator-forward) | 0 sessions | 60 sessions, 40 at least | about 2027-04-16; latest 2027-06-30 |
| Opportunities (2026-12-20-screener3-opportunities-forward) | 0 sessions | 60 sessions, 40 at least | about 2027-04-16; latest 2027-06-30 |
| Best-buy formula (2026-12-20-learn5-best-buy-formula, forward half) | 0 sessions | 60 sessions, 40 at least | about 2027-04-16; latest 2027-09-30 |
| Best buys (2026-12-21-screener4-best-buys-forward) | 0 sessions | 60 sessions, 40 at least | about 2027-04-19; latest 2027-06-30 |
| Stock model ratings (2026-12-14-learn1-wl-model-forward) | 0 of 1 written session | 60 sessions, 40 at least | about 2027-04-19; latest 2027-06-30 |
| Bet verdicts, ladder, time decay, history v2, best bets, media and mood on bets (24 records) | best bets 4 of 160 rows; the rest not in this count | 100 to 300 rows by record | 2027-06-30 |
| Earnings movers (2026-12-13-catalysts4-explode-next-forward) | 90 reports | 400 reports, 80 in the top fifth | next two earnings seasons; latest 2027-09-30 |
| Big option calls (2026-12-07-big-calls-forward) | 0 of 16 written | 250 events | latest 2027-12-31 |
| Buying windows (2026-12-07-buying-windows-forward) | 0 of 194 written | 200 windows over 40 sessions | spring 2027 if the pace holds; latest 2027-12-31 |
| Undervalued score (2026-12-14-value1-value-score-forward) | 0 of 1 monthly list | 18 lists, 12 at least | 2028-06-30 |
| Likely laggards (2026-12-20-learn2-laggard-forward) | 0 lists | 24 lists, 12 at least | about early 2029; latest 2029-12-31 |

No stock rating can be judged before about mid-April 2027.

## Data notes

- The run read export version 4 (price screen on), 5,484 stocks to 2026-12-01. Marketstack series only, so pipeline7's
  repair of screen_days and closes_daily does not reach it.
- Today's listings only, everywhere: failed companies are missing.

## Changelog lines (for the integrator)

- data: "We searched for an edge you could use now: six new ideas (stock splits, late earnings, share offerings, activist stakes, month-end bonds, month-end rebalancing) were written down first and tested on past prices after costs. None held up, so none was added to a list."
- model: "The best-buy formula was checked again with stocks that share one model chance treated as level. It keeps about three quarters of its past gain: 3.1% over 20 sessions against SPY after costs, not 4.2%. It is still being tested forward, not proven."
- data: "The stock model's detail now shows how often any stock went the same way on the same dates, for sells as well as buys, so you can tell a good call from an easy one."
- fix: "Sources > Research says what the test of resting bet orders at the middle price found: no price band paid enough to trust."
