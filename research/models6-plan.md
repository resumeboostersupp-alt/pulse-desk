# models6 plan, part 1 (2026-12-14): history inventory, what the audit changes, ranked candidates

Read with `research/models6-weakness-audit.md` (the audit comes first; its rows marked c are this plan's blocked
list). Nothing here is registered yet except where an entry id is given. Part 2 waits for the integrator's go.

## 1. What history we hold, and what it can honestly test

| Store | Years | Names | Survivorship | Point in time | Where it can be read |
|---|---|---|---|---|---|
| Yahoo daily OHLCV cache (`data/cache/cheap-stocks-yahoo-*`) | 2021-12 to 2026-12 | 3,899 | today's listings, cut by today's market value ($100M+) | prices yes; universe no | builders' Mac; encrypted export on `builder/models6-data` for Actions |
| Monthly closes with dividends (`monthly-full.json`) | 2001 to 2026-11 | about 1,100 to 2,300 a month | today's survivors worth $1B+ | prices yes; universe and sectors no | same export |
| Saved Nasdaq earnings calendar | 2008 to 2026-11, 4,758 sessions | all reporters | n/a | NO: dates as finally reported, no "known since" | same export |
| 22 fund and index series (`below-line-swing-yahoo-*`) | up to 30 years | 22 | funds only | yes | same export |
| Tiingo research store (server) | 2000 on | 396 of 2,400 planned | survivor-free random sample | yes | deployed server only (no key in Actions); fills 400 names a month |
| Marketstack 15-year history (server) | 2011 on | 310 of 12,981 | today's listings (delisted not served) | prices yes | deployed server; ETA 2027-01-02 |
| FINRA short interest and short-sale volume caches | 2021 on | US | n/a | lagged as published | Mac; not yet exported (113 MB) |
| Feature store (`features_daily`, research/datafound-feature-table.md) | from 2026-12 (forward) plus backfilled macro series | | | known_at stamped | server |
| Forward records (`estimates`, kv) | since each entry's ship date | | none | yes | server; `/api/jobs?scorecard=1` after this patch |

What follows: **direction tests on single stocks cannot reach a firm verdict before the Tiingo sample is full**; size,
range and calibration tests can (they are far less sensitive to missing failures, and they already pass). The
Marketstack years add regimes (2015-16, 2018, 2020, 2022), not survivors.

## 2. Exploratory mining

Not started, on purpose. The brief asks for mining on a DEV period only; with one five-year window that earlier
entries already scored end to end (audit F4), any DEV/held-out split of this cache is contaminated for the
patterns most likely to be found (momentum, reversal, volatility, 52-week high). Mining is worth doing on the
Marketstack 15-year history from 2027-01 with 2011-2019 as DEV and 2020-2026 as held-out, and on the Tiingo sample
when it is full. Until then the candidates below are pre-specified from the literature and the audit, not mined.

## 3. Ranked candidates (at most eight), each to be registered before any outcome

| Rank | Candidate | Predicts | Inputs (stored) | Test | Pass bar proposed | Expected | Benefit |
|---|---|---|---|---|---|---|---|
| 1 | **Squeeze against the passed volatility forecast** | size of the next 5/20-session move | Yahoo cache; m5 vol-panel HAR (2026-12-13-m5-vol-panel-history) | QLIKE of HAR plus a squeeze flag against HAR alone, purged walk-forward, held-out 2024-12 on | QLIKE gain > 0 with t >= 2 in both splits and BH q 0.10 with the family | **Fail**: today's run shows the squeeze is mean reversion of volatility, which HAR's monthly term already carries | Swing card: either "adds nothing to the range" or a better range |
| 2 | **Survivor-free confirmation** (registered: 2026-12-08-survivor-free-rules-history, 2026-12-09-tiingo-rule-sweep-sample, 2026-12-09-tiingo-explosive4-bars-survivor-audit) | monthly excess return; big-move chance | Tiingo sample | as registered | as registered | B12, B14, B17 shrink or fail; B20 uncertain; explosive4 holds (size) | the only route to a firm "Leans up" |
| 3 | **Under $10 arm B, neutralised list backtest** | 20-session return of the top 20 by arm B, equal weight, rebalanced weekly | Yahoo cache, next-open entry, price-band costs, IWM benchmark | portfolio walk-forward with drawdown, volatility, Sharpe-like ratio at 1x and 2x cost, regime splits; sector- and size-neutral version; deflated Sharpe with the register's try count | after-cost excess over IWM > 0 with t >= 2 in both halves AND deflated Sharpe > 0.95 AND the neutral version > 0 | Raw: likely positive (today's re-test: +2.2% vs +0.6% per 20 sessions). Firm: **cannot pass** on survivors-only data; labelled "history on survivors" either way | Under $10 and Best plays get an honest list-level record |
| 4 | **Triple-barrier labels for the swing setups** | hit +x ATR before -y ATR within 20 sessions | Yahoo cache | same families as 2026-12-08-swing-setups-history, new label only | as the swing families' bar | **Fail** (the families failed on fixed horizons; a new label rarely rescues a signal) | closes the swing question with the label traders use |
| 5 | **Regime layer** (SPY vs 200-day, VIX third, 2s10s sign, breadth) | none: conditioning and the "works in which markets" line | fund series, Treasury data | descriptive record per shown signal | none (descriptive) | n/a | every signal card gets its regime line |
| 6 | **Random-signal distribution and deflated Sharpe as library functions** | none: hygiene | n/a | unit-tested | n/a | n/a | every later pass reports a corrected verdict beside the raw one (audit F7) |
| 7 | **Paper record of every shown list** (item 13) | none: the live source of truth | the pages' own lists, next-open entry, costs | forward, server-side, append-only | n/a | n/a | live performance separate from backtests |
| 8 | **Monthly decay check with an automatic pause** (items 7, 8) | live record against the backtest | `/api/jobs?scorecard=1` | registered bar per shown signal: live hit rate or excess below the backtest's lower 95% bound after N graded | per signal, written before it ships | n/a | "paused: stopped working" without a person deciding |

Not proposed: gradient-boosted rankers (2026-12-07-picks-boosted-trees-holdout and 2026-12-13-m5-ranker-history
failed; a new try needs a new input, not a new learner); single-indicator direction tests (2026-12-06 baselines,
no edge); another squeeze direction test (failed today).

## 4. Model hygiene applied to every candidate

- Entry at the next open (or next close where only closes exist); costs by price band (under $5 2.0%, $5-$10 1.0%,
  $10+ 0.3%), also at 2x; a liquidity floor of $1 million a day for cheap names.
- Purged, embargoed walk-forward for any overlapping label; bootstrap or Newey-West intervals; minimum samples.
- The obvious baseline is a BAR, not a report line (volatility alone for size, the same-day average for return).
- Corrected verdict beside the raw one: BH within the family AND the register-wide family (audit F7).
- Calibration (Brier and reliability) for any shown chance; a model card on Track record.

## 5. Best plays view (owner item 3)

Until a signal passes on held-out data that includes failed companies, the view shows: "Nothing has earned a place
yet", the reason in one line, and the strongest candidates labelled "not tested yet" (today: Under $10 arm B, whose
jump-rate pass is on survivors only). No sizing, no orders.

## 6. Blocked, with dates (from the audit)

F1/F9 Tiingo sample (revisit 2027-01-08, ETA about 2027-05; a larger Tiingo plan is an owner money decision);
F2/F3 Marketstack 15-year history (revisit 2027-01-05); F6 earnings-date ablation needs the FINRA caches exported
(revisit 2026-12-21); F7 register-wide family parsers (revisit 2026-12-21); F12 decay bars (with candidate 8);
F13 earnings calendar host (revisit 2026-12-28); F14 weather source switch (when the weather builder ships).
