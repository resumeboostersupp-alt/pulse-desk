# formulas1 audit: the maths behind the site's figures (2026-12-21)

Owner, 2026-12-21, verbatim: "Let's also audit our formulas and implement any fixes we find". Branch builder/formulas1
from main f424dae9. audit1 (research/audit1/results.md) recomputes the headline figures against their stored rows; this
round checks the formulas themselves, including the ones audit1 cannot see (time rules, fee rules, statistics inside
registered tests). The inventory of every formula checked is research/formulas1/inventory.md (188 rows in src/lib, 24 in
the register's test scripts).

How: every exported statistic copy in src/lib was run on the same hand-worked inputs side by side (normal CDFs, BH,
Holm, Wilson, t, clustered standard errors, Spearman with ties and NaN, quantiles, medians, sample sds, Brier, log loss,
Kalshi and Polymarket fees). Returns, valuation, technical levels, betting, scoring and time formulas were read against
their textbook definitions, and each finding was re-worked by hand before it was called an error. The hand-worked cases
are in src/lib/formulas1.test.ts; the same cases on the code before the fixes are in research/formulas1/failing-first.log.

Severity says how many figures or verdicts an error touches. No registered verdict changes: no test was re-scored, no
bar or verdict was moved, and both amendments were committed alone, before their code (commit 15263cab).

## Errors fixed

| # | Formula | Was | Textbook / registered rule | Hand-worked case | Touches | Severity |
|---|---|---|---|---|---|---|
| F1 | News event session, sentiment4 event study (src/lib/sentiment4/events.ts eventSession, events.server.ts window) | The close was 21:00 UTC on every day | The entry: "the first session whose close is after the first fetch"; the NYSE close is 16:00 New York with daylight saving (20:00 UTC in summer), 13:00 on a half day | An item fetched 2026-12-24 19:00Z (14:00 New York, an hour after the half-day close) was put on 12-24, should be 12-28; 2027-04-14 20:30Z (16:30 EDT) was put on 04-14, should be 04-15 | Inputs of registered test 2026-12-14-sentiment4-event-study: from the 12-24 half day, and every summer session to its last event day (2027-05-31), items from 16:00 to 17:00 New York would have had their h = 1 return measured before the news. Event days already written (12-15 to 12-19, winter full days) are the same under either rule | Medium (one registered test's primary cell; caught before the first wrong day). **Amendment first**: 2026-12-21-formulas1-sentiment4-session-close |
| F2 | A stored close's age in sessions, Stocks › wider directory (src/lib/universe-wide.ts sessionsOld) | sessionsBetween(day, last) - 1 | sessionsBetween already counts the sessions after the close up to the last one: that count is the age | Close of 12-17, last session 12-18: read 0 ("the last session's close"), is 1 session old; 12-04 against 12-09: read 2, is 3 | Every directory row whose close is not the newest session's: each read one session younger, and a one-session-old close read as current | Medium (display; the number of rows needs a deployed read) |
| F3 | Earnings report "out" (catalysts.server.ts lastReported, financials-fresh.ts chaseDue, daily-tabs.functions.ts) | The UTC date | The New York date, and a report after the close is out only from 16:00 | Read at 2026-12-21 20:30 New York (12-22 01:30Z): a company reporting before the open on 12-22 already counted as reported, so pages showed "Newer quarter reported 2026-12-22, not yet in our source" that evening and the figures reader began chasing it | The amber stale-figures note and the chase pace, for next-day reporters, every US evening after 19:00 (20:00 in summer) | Low-medium (display and read pacing; no grade) |
| F4 | Cboe outside reader's session count (src/lib/outside/cboe.ts tradingSessionsBetween, endsInUnopenedSession) | Every weekday a full 390-minute session | NYSE calendar: holidays add nothing, a half day 210 minutes (the site's own pm-edge.ts sessionsBetween since 2026-12-07) | 2026-12-21 16:00 to 12-28 16:00 New York read 5.0 sessions, is 1380/390 = 3.54 (expected move about 19% too wide); the stored 2026-12-01 reading (S&P 7,404.20, VIX 21.96, to Dec 31) read 22 sessions, is 20.54, and its 7,000-7,500 range chance moves from 38.9 to 40.0 in 100; settling 10:00 on Christmas Day counted as "a session not yet open" | The Cboe chance shown on S&P 500 questions over any span with a holiday or half day, the VIX gauge it picks, and Best bets outside-view rows resting on it. Cboe readings are already never scored marks of 2026-12-02-outside-forward | Medium. **Amendment first**: 2026-12-21-formulas1-cboe-sessions-calendar (for 2026-12-12-bestbets-outside-forward) |
| F5 | Polymarket taker fee at an unknown rate (src/lib/bets-strategy.ts takerFeeOne) | 0 | The site's own rule (POLY_RATE_CEILING, legFee, favourite-quote.ts): an unknown rate is charged at the 5% ceiling so no "after fees" figure is overstated. A null rate means fees are on with a schedule the reader does not take as standard (bets.ts polymarketFeeRate) | Asks 0.30 at an unknown rate: fee 0, should be 0.05 x 0.3 x 0.7 = 1.05¢; a three-way field at 0.30/0.33/0.35 summed 0.98 "under $1 after fees" when it is 1.013 | Display only: the boards' cost to buy now, spread after fees, the one-winner sum check, the market-quality round trip and the tested-source edge, on Polymarket listings with a null rate. The large-trade forward test reads rates as numbers (null read as 0 before this function) and is unchanged | Low-medium (display; count of null-rate listings needs a deployed read) |
| F6 | "Do we have an edge?" table wording (src/lib/pm-edge.ts PM_TESTS) | "after fees" on three tests | Their entries: 2026-11-30-likelier-side and 2026-12-01-cheap-yes-forward "No exchange fee is taken off"; 2026-12-01-bet-trend-attention "before the trading gap and fees" | Three rows said what the scorer did not do | Page text of three rows; all three did not pass, so no claim was overstated | Low |

## Copies that disagreed

The session count (F4) was the only shared formula whose copies disagreed in a way that moved a figure; the Cboe copy now
uses the calendar like pm-edge.ts (the test pins that the two agree). No new helper was needed: every other family's
copies agree on the same inputs (inventory.md, last section).

## Left, with the reason

| # | Finding | Why not changed here | Would a registered verdict differ? (described only) |
|---|---|---|---|
| L1 | nfl-game-model.ts clustered is CR0 (no G/(G-1)); every other cluster standard error on the site is CR1. The t reads sqrt(G/(G-1)) higher: 3% at 17 season-weeks, under 0.2% over 1999-2025 | Three entries name this function as their scorer (2026-12-05-nfl-game-model-history, scored; 2026-12-06-nfl-game-anchored-forward and 2026-12-21-accuracy2-nfl-closing-line-value, running). CR0 is a textbook estimator, so this is a choice, not an error; moving the forward entries to CR1 is an owner call before their judge dates | History test: no (factor under 1.002 at its G). Forward tests: only a t within 3% of 2 at judging |
| L2 | combine.ts combineTest uses an iid standard error over rungs, but several rungs of one event share one outcome | Changing it re-scores the crowd and props studies (scored) | The props verdicts ("no different from the crowd") stay. The crowd verdicts ("worse than the crowd", t 2.27 and 2.44) could read "no different" under an event-clustered error. Either way nothing claims an edge |
| L3 | Screen everything's 3-month change, year to date, distance from the 52-week high and RSI (screen-all.server.ts computeHistory), the breadth counts (live-now.server.ts) and two drawers walk raw screen_days closes, so a split inside the window reads as a crash or a jump (a 2-for-1 split 30 sessions ago shows the 3-month change as about -48%) | The adjusted view screen_days_adj exists, but price_adjustments holds one row (audit1), so moving the readers changes nothing today. pipeline7 decides whether to fill price_adjustments or read closes_daily's adj_factor; these readers should move with that | No (display) |
| L4 | universe-wide.ts parseSparkDaily dates a Yahoo bar by stamp - 5 h. Tokyo, Seoul, Sydney and Mumbai bars open before 05:00 UTC, so they would be dated a day early | Rests on how Yahoo stamps foreign bars, which cannot be checked from this machine without a read | No (display) |
| L5 | learn7's mark-fill cells: t 38.5 and -30.5 come from cells where every market settled one way (bets10 checked: CR1 arithmetic right) | Settled: the binomial floor is queued for bets11 | No (descriptive study) |
| L6 | Half days and holidays in display windows: History tab's "today's session" (16:00 fixed), small deals' final session (16:30 fixed), options and cheap-growth write windows close on the next weekday. All on the safe side | Low value | No |
| L7 | Nits: four Newey-West copies take the Bartlett weight from the untruncated lag (differs only when n - 1 < lag); catalysts5 liftInterval takes index 974 of 1,000 for the top (975 is symmetric); props-book-line decimalOf accepts American odds between -100 and +100; equal-count calibration buckets can split tied prices; nfl-role-news calls its CR1 "CR0" in a comment; signals.ts MACD seeds with the first close (dataaudit11); exploder-forward.ts holds its own NYSE holiday list to 2028 | Each moves no figure in practice | No |

signals1: no buy-rating formula error was found in files outside its diff. Its files were not audited for changes here.

## Skipped as low value

- A shared statistics module for the agreeing copies: they agree, and moving them touches dozens of files of other rounds.
- Rewriting the CR0 copies to CR1: registered, see L1.
- Counting the rows behind F2 and F5 on the server: the fixes are pinned by hand-worked cases; a count adds no decision.

## Checks

- src/lib/formulas1.test.ts (6 tests, one per fix) plus the 38 test files that import or grep a changed file: 399 tests,
  0 failures, both normally and under scripts/clock-ahead.mjs (exit 0 each).
- Two existing pins moved with the fixes, each re-worked by hand: universe-wide.test.ts (12-04 to 12-09 is 3 sessions,
  not 2) and outside/cboe.test.ts (Dec 2 to Dec 31 2026 is 20.54 sessions, not 22; the range chance 40.0, not 38.9).
  financials-fresh.test.ts's past-the-window case now reads at noon UTC, since midnight UTC is the evening before in New York.

## Changelog lines

- fix: "News about a company that arrives after the market's real close (13:00 on Christmas Eve, 16:00 in summer) now counts toward the next session in the news event study, as its test was written."
- fix: "The wider stock directory says how old each price is correctly: a close from the session before reads as one session old, not as the last close."
- fix: "A company reporting earnings tomorrow morning no longer shows as already reported in the evening before."
- fix: "The options-based chance on S&P 500 questions counts the market holidays and half days to the close, so it is no longer about a fifth too wide over a holiday week."
- fix: "Costs shown after fees on Polymarket questions with an unusual fee schedule now include the fee at its highest listed rate instead of none."
- fix: "The edge table no longer says 'after fees' for three tests that took no fee off."
