# dataaudit10: end-to-end flow and look-ahead audit (2026-12-14)

Owner, verbatim: "Continue analyzing all of our data, formula and models to make sure everything is being collected,
flowing and displaying correctly. We need accurate predictions. Continue analyzing for weaknesses then upgrade those".
Branch builder/dataaudit10 from integrator 5da8014d. dataaudit2-9 rows are not repeated. Flow table:
research/dataaudit10-flow.md. Every fix has a test in src/lib/dataaudit10.test.ts or dataaudit10.server.test.ts that was
run on 5da8014d first and failed there (log kept outside the repository).

## Stage A: fixed here

| # | Sev | Where | Shown / did | True | Fix |
|---|---|---|---|---|---|
| F1 | high (look-ahead) | sentiment3-day.server.ts `collectSentiment3Day`, sentiment3.ts `buildView` | session D's news record (registered tests 2026-12-12-sentiment3-*, sentiment4 S1-S3) was built with "now" = the write time (any time from D's close to 13:30 UTC next day); stories after the bell counted in D's media score, and D is graded from D's close, so the overnight reaction sat inside the graded return | read as of D's close | `s3AsOf(day, now)` = min(now, D's NYSE close); `buildView` drops items after `now`; session D's options evidence is still read for D (`evidenceAt`). Records start with the 2026-12-14 session, so no stored record was affected if this deploys before 13:30 UTC 2026-12-15. |
| F1b | medium | same, `freshSince` | "fresh" stories for D started at a fixed 21:00 UTC on D-1 | D-1's real close (20:00 UTC in daylight time from 2027-03-14; 18:00 UTC on half days) | `sessionCloseMs(previousSession(D))` |
| F2 | medium (look-ahead in a study) | catalysts5/export.server.ts | insider-buy events dated by Form 4 filing DAY; one accepted 18:30 ET counted a same-day move as a lead-0 hit | the acceptance session (as every other filing event in the export) | `insiderEventSession`: join `sec_filings.accepted_at` by accession; without a time, the session after the filing day |
| F3 | medium (shown) | signals/context.ts insider chip | "none in 90 days" for every stock whose Form 4s were never read (most of the $1B list) | "not read"; and when the 12 newest filings reach back less than 90 days, "since <day>" | `InsiderCover` from kv `sec-form4:<sym>` |
| F4 | medium (graded record) | buying-windows.server.ts gradeDue | anchor = close stored when the window opened, end = close from a later (re-based) series: a 2-for-1 split read as −48% | +4% | `windowReturn`: both ends from the grading series; the stored anchor only when the series has no opening close |
| F5 | medium (graded record) | under10-setup.server.ts | h20/h60 due as soon as ANY stock had the horizon session; names still missing it (the scan is "done" at 80%, the rest arrive a night later) graded once on an earlier close as "stopped" | wait for the late closes | `setupDue`: due two sessions after the horizon |
| F6 | medium (graded record) | signals/grade.server.ts | due when SPY had the horizon close; names missing it left unlabelled for good (biases n toward the 500 floor) | wait | `readyToGrade`: 95% of names labelled or three sessions later |
| F7 | medium (shown range + forward record) | conformal-assets.functions.ts | the live Yahoo chart's last bar is the running bar: the range's origin "close" was an intraday price and its σ held a partial-day return; graded from the bar's final close | finished bars only | `finishedCutoff(kind, now, tz)` as seriesFromChart's cutoff (funds keep today's bar once the NYSE has closed) |
| D1 | medium (shown) | data-status registry / run.server | small-company deals: owner switch ON, reader never ran (SEC pause), row said "built, off: owner decision" | judged like any store | `waitsOn` switch key; a switched-on store drops its "waiting" |
| D2 | low-medium | registry price-adjustments | "late" on every quiet week (rows only when a split is confirmed) | heartbeat | newest = greatest(last row, kv price-adjust:state) |
| D3 | low-medium (Track record) | after-hours.server.ts | 18:00/04:00/08:00 snapshots carry a due time, are never graded by design: "14 rows overdue, the database does not say why" | closed with the reason | closed once due; hit stays null; the tally reads only 20:00/09:25 |
| L2/L3 | low | signals/context.ts | mood lines at ±15 (boards: ±20); buzz needed 5 earlier records (Sentiment tab: 3) | the tabs' rules | `S3_RULE.high/low`, `SIG_RULE.usualMin` |
| L4 | low | signals/context.server.ts | BRK.B Senate trades missed on BRK-B | matched | `senateNames` |

Existing expectations changed (each with a note in the test): signals/context.test.ts (NOPE insider "not read"),
signals/forward.test.ts (SPY seeded three sessions past H so the job gives up waiting for NOPE), under10-setup.server.test.ts
(62 sessions for the 60-session grade).

## Stage B: fixed here

Tests in src/lib/model-health.test.ts; each B row's test was run on 5da8014d first and failed there.

| # | Sev | Where | Fix |
|---|---|---|---|
| B6 | (brief item 4) | Data status › Model health (model-health.ts, .server.ts, .functions.ts, components/model-health.tsx) | One list: each shown model's history verdict against its live record (decay = live below baseline), each chance's calibration drift (worst band ≥ 10 points with n ≥ 50) and skill (Brier not better than the overall rate with n ≥ 100), each forward record's grading state, a daily writer silent > 5 days (once ≥ 20 rows written), and inputs the data-status check calls late/stopped/empty/unread. Store only. On the 2026-12-14 live scorecard: 94 rows, 3 red (earnings-beat not grading: Nasdaq pause; nfl-top open by design; options-card-day not written since 12-08: Nasdaq pause), 6 amber. |
| B2 | medium | sec-history.ts | `readingsOn(c, D, "before")` in the scorer: a figure counts from the session after its filing date. The sample's survivors-only bias is said beside the verdicts (model-features `SURVIVORS_ONLY`). Stored verdicts change at the test's next run: a leakage fix, not a re-tune (the rules, lines and horizons are unchanged). sec-history.test.ts synth now files each figure the day before its sample date (note in the test). |
| B3 | medium | squeeze-rebuilt.ts, squeeze-watch.tsx | `SAME_CLOSE_ENTRY` said beside every tested figure. A re-run from the next open is not done: the entry is scored and hash-guarded, so it would need its own register entry first (owner decision below). |
| B1 | high (history verdict) | cheap-screen.ts, cheap-stocks.tsx | `ADJUSTED_BAND_CAVEAT` on the Under $10 page. The 3,899 cached responses carry no `events.splits`, so printed prices cannot be rebuilt from the cache; a printed-price re-run needs a fresh fetch with split events under a new register entry (owner decision below). |
| B4 | medium | explosive4 | Already caveated: models9's ablation (2026-12-14-m9-explosive4-earnings-short-ablation) says on the Explosive tab that the earnings calendar was saved after the fact. Nothing changed here. |
| B5 | medium | data-quality.ts judgeQuality, health-daily.server.ts | the stale-quarter line names the active figures pause and its start instead of "the readers ask again daily". |
| O7 | low | leaderboard.ts (learn1/models) | weather-corrected and squeeze-v2 have `kinds: []`, so the leaderboard shows "no live record" although weather-fwd has graded rows; Model health counts them (BOARD_KINDS), the leaderboard itself is left to its owner. |
| O8 | low (base) | data-status/registry.test.ts | on integrator a08a60a3 the table-coverage test fails: migration 0210 creates `bet_verdicts`, which is neither a dataset nor a named bookkeeping table (bets5's table; not changed here). |

## Found, for stage B or other owners (not changed in stage A)

| # | Sev | Owner | Where | Evidence | Suggested fix |
|---|---|---|---|---|---|
| B1 | high (history verdict) | dataaudit10 stage B | scripts/backtest-cheap-stocks.mjs, backtest-m6-next-open.mjs; squeeze/explosive4/models5 price floors | the $1-$10 band and the cost tier run on split-ADJUSTED closes: a $0.40 stock that later did a 1-for-20 reverse split shows as $8 and joins the group the rule excludes (look-ahead through a later split). The picks engine already uses printed prices | printed close = adjusted close × later split ratios (backtest-picks-engine helper); re-run from the cached responses |
| B2 | medium | stage B | src/lib/sec-history.ts `known` | a filing dated D (EDGAR date, no time) is known at D's close; returns measured from D's close. 10-Qs accepted 16:00-17:30 ET leak | `filed < day` (or enter next session); universe is today's $100M list with no survivors-only caveat on model-sources |
| B3 | medium | stage B | scripts/backtest-squeeze-rebuilt.mjs | breakout and volume inputs at bar i, outcome "+25% above close[i]": the entry is the signal bar's own close; "passed" shown on squeeze-watch | measure from open[i+1] (m6's nextOpenOutcome) or state the same-close entry beside the verdict |
| B4 | medium | stage B | backtest-explosive4.mjs earnNext5/earnNext6to10 | the earnings calendar was downloaded in 2026 for past dates (actual report days), so "reports in 6-10 sessions" is partly hindsight; m9 says the earnings inputs "help" | caveat now; drop earnNext6to10 or use first-seen calendar snapshots |
| B5 | medium | stage B | data-quality / financials-fresh | "55 of 56 companies show an older quarter ... the readers ask again daily" while the Nasdaq figures reader has been paused since 2026-12-08 | say the reader is paused and since when |
| B6 | — | stage B | Data status | brief item 4: model health section | forward record vs history, calibration drift, inputs gone empty |
| O1 | low | tabs7/explosive owner | explosive-forward.ts stockSession | the cost tier reads day i's own volume while the entry is 9:35 | bars i-20..i-1 |
| O2 | low | swing owner | swing-rules.ts tradeAt / swing-grade judgeRow | windows counted in stored rows, not NYSE sessions: a halt shifts entry and exit | none when days[1] != nextSession(recDay) |
| O3 | low | learn1 (models) | scorecard | `halt` rows (980 written, 0 scored) are a log, not a record, yet listed as "grading" | list as bookkeeping |
| O4 | medium | bets5 | bet stance scoring | publish-to-score latency median 33.5 h (Data status flags 8 runs over 6 h) | — |
| O5 | medium | bets5 | Outside views on bets | late (15 h, rule 12 h) since 2026-12-14 15:01 UTC | — |
| O6 | low | sentiment owner | sentiment3.server.ts insiders part | a Form 4 filed on D after the close counts in D's record (filing date has no time) | read `sec_filings.accepted_at` when present |
