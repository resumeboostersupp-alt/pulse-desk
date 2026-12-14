# betsnext hand-back: stages A and B (2026-12-14)

Patch: patches/betsnext-ab.patch (7 commits on refs/remotes/origin/main c0dfff7e; branch betsnext, pushed as
builder/betsnext). Plan (part 1): research/betsnext-plan.md.

## Stage A: grading and the backlog (back end)
Causes found in the code (plan section 3): grading had a 12 s share of the bets step and was skipped when the step ran
short (177 skips a week, actionsgreen); the queue was random per venue (300 a run), with no memory of what was asked; what
the exchange said about an unsettled market (open / pending) was thrown away, so health could not tell "we have not
asked" from "the exchange has not settled"; health counted the wait from the written close, not the live one.

Built:
- Grading's own job: `runBetsGradeJob` (bets.server.ts) behind `/api/jobs?mode=bets-grade`, called by the new workflow
  `.github/workflows/bets-grade.yml` at :02 and :32, up to 3 calls of 50 s, stopping at :06 (Watch starts :07). Only in
  the DB write window; steps aside when the collector's own grade-run claim is under 3 min old; one call at a time
  (lease `bets-grade-lease`); sets `grade-run` so the collector waits; stamps kv `bets-grade-job`.
- The collector's grade step runs only when the job has not graded for 65 min (fallback; note "graded by the grading job").
- Migration **0109_bet_grade_checks** (additive): per bet, last ask time, what the exchange said (yes/no/void/open/pending/
  missing/failed), its live close, ask count. Queue: never-asked first, then the longest ago; pending waits 1 h, "still
  trading" 6 h (RECHECK_HOURS). Rows older than 210 days deleted by the pass itself.
- Health: `waitingOnUs` (never asked though due for over an hour, or not re-asked within an hour of its recheck time),
  `waitingOnExchange` (asked in time, exchange has not settled), `oldestOnUsHours`. The grading finding is a watch when
  any bet waits on us; broken past 15 days on us; the exchange's own wait is said apart, never a fault. Older pictures
  without these fields are judged as before. Bets status shows the split row. The wait now uses the live close.
- Lanes: NOT switched on (recommendation in the plan): grading no longer needs them; they stay off until the shared
  quotes job is confirmed (one reader per host). Integrator decision.
- Polymarket "6,005 still listed": already left off every list and the board (they filter on a future close); actionsgreen
  re-worded the health line. No change here.

## Stage B: betsread2 list and display fixes
- Flat day path grey: `pathTone` (bet-value.ts) judges on the shown cents (6.7¢ to 6.7¢ was green from 0.0669 to 0.0671).
- Kalshi shared-city team labels spelled out for display only (`spellCities`, teams.ts): "Los Angeles C" -> "Los Angeles
  Clippers" (NBA) / "Los Angeles Chargers" (NFL), "New York G/J/Y/M/R/I", "Chicago C/WS", "Los Angeles A/D/L/R", by the
  league in the event id. Applied in the question lists, the board/events (readStored, eventView) and the drawer. The
  stored text, match keys and the media matcher keep Kalshi's spelling.
- Matcher version 6 (relevance.ts), registered first as **2026-12-14-bet-media-forward-v6** (register.json append-only,
  test-ledger row): another sport named outright and not the question's own (volleyball "Final Four" on the men's
  college basketball title), an award push or "called out by" story on a title question, an unnamed "Cup final" on a
  league title, a school's students; country-leader questions ("Venezuela leader end of 2026?", "Iran leader ...") now
  read stories (an outcome named + a leadership word); a rate decision > 35 days out reads stories naming its month up
  to 60 days before ("Fed Decision in January?").
  Numbers (IN SAMPLE: v6 was written from set b): set b kept 247 -> 238, relevant kept 226 -> 226, 0 relevant dropped,
  precision 0.915 -> 0.950; set a 137 -> 136 (0 relevant dropped); 1,216-pair labelled set, 300 live pairs: unchanged;
  version 4's recall set 46 -> 44 kept, 42 relevant unchanged. A fresh labelled set after deploy is owed.
  NOT changed: the one-day / one-week price windows. Set b's labeller calls a story 4 days before a one-day question's
  day wrong; the older labelled set (betsmedia-eval.json) calls the same stories relevant (v6 tried it and dropped 16
  labelled-relevant pairs there, recall 0.727 -> 0.686). One labelling standard is owed before that rule moves.
- Settlement sentence for one-exchange bets: bet_rules is written for every bet traded in the last day (was: matched
  bets only), rewritten only when the rule changed; the board reads it for the rows shown (page + lead lists, one
  query) and an opened card says "How it settles: <first sentence of the exchange's rule>" (`settleSentence`).
- Changelog entry (2026-12-14, "Kalshi and Polymarket: bets graded on their own schedule ...").

## Checks (real exit codes)
- node --test explicit lists: bets-grade (7), betsnext-b (6), bet-media/* (61), bets-health, bets, collector-budget,
  collector-starving, jobs/lanes, best-bets.server, bets-board(.server), bet-value(.server), test-ledger, changelog:
  all pass, 0 fail.
- Failing-first logs: research/betsnext-data/stage-a-failing-first.log (5 of 6 failed before), stage-b-failing-first.log,
  stage-b-v6-failing-first.log, stage-b-rules-failing-first.log.
- Local tsc (nice, alone on the machine, 6 GB heap): exit 0 after the rebase onto main 57b3b23f.
- After the rebase: 150 tests in the bets lists, registry, test-ledger and actions-upkeep/ci-workflow script tests: 0 fail.
- GitHub CI on builder/betsnext: the run on fdfe4031 failed on one test (data registry: bet_grade_checks had no row);
  fixed by naming it in OPS_TABLES. Result of the rerun: see the report.

## Not verified
- Nothing on the deployed site (bet tabs are never opened on a local server). Grading throughput after the job runs,
  the health split on live data, bet_rules growth, the card sentence and spelled names on screen.

## Integrator, on the deployed server
1. Migration 0109 is applied by the build's migrator (scripts/migrate.mjs) on the deploy that carries it; renumber
   only if another patch took 0109. The grading query joins bet_grade_checks, so the code must not run against a database
   without it (a failed migration fails the build, so this holds on Vercel).
2. After deploy: dispatch "Bets grading" once at :02-:05 or :32-:35 UTC (or wait); its summary lists each call's note
   ("bets graded N of M closed ..."). Repeat checks: /api/health bets.findings kalshi-grading / polymarket-grading
   ("No Kalshi bet waits on this site's grading; ... N closed bets wait on Kalshi to settle"). Target: waiting on us 0.
3. actionsgreen's actions-upkeep.yml reads every workflow's cron lines, so bets-grade.yml is covered with no list to edit.
   Its restarts come 12+ minutes late (:14, :44), outside the write window, so a restarted run makes no call and says so;
   the collector's grade step takes over after 65 minutes without the job.
4. After a day: `select count(*), pg_size_pretty(pg_total_relation_size('bet_rules')) from bet_rules` (expected tens of
   thousands of rows, ~400 characters each) and `select verdict, count(*) from bet_grade_checks group by 1`.
5. After 1-2 days of v6 runs: label a fresh popular set (the betsread method) for v6's out-of-sample precision.

## Owner decisions
- None required. Lanes stay off (recommendation; integrator's call).

## Not done (next stages, in order; plan section 5)
C: one card + drawer layout across venues; drawer chart with volume bars and news markers (after builder/charts'
bet chart merges); liquidity (dollars within 2¢ of the best price) from the books the drawer reads; phone layout pass.
D: cross-venue match precision (hand-label 100 matched pairs, bar registered first); mood-vs-price gap once sentiment4
ships; calibration by category already exists as the Events record cells (band x subject, N, 95% bounds, "not a tested
edge"). E: faster refresh of the 200 most traded via Actions.

# Stage C/D round (2026-12-14, branch builder/betsnext-c, on builder/integrator 1b5e24d8 + the A/B commits)

## Done
- Drawer (bet-detail): "What moved it" line above the month chart (bet-moves.ts whatMoved: the biggest UTC-day move and
  the stored catalysts whose reaction day is that day; timing words only, never cause). A `mood` slot beside it for
  sentiment4's MoodLine (comment at the History call site).
- Drawer: Kalshi daily candle volume as bars under the line (candleVolumes; `history[].v`); Polymarket says it has none.
- Money within 2 cents of the best price (bets-board.ts nearDollars + nearSentence): board opened market (Kalshi and
  Polymarket, from the books already read) and drawer (Polymarket book already read; Kalshi: one orderbook request for
  the leading outcome, read at open beside the candles). A refusal of these extras no longer turns the live quotes into
  "refused" (kept as a refusal only).
- Decision page: "Our record by subject and price" table (bet-value.ts subjectGrid) from the record cells already worked
  out; descriptive; names the registered favourite-longshot bands test under it.
- Registered before any draw: 2026-12-14-cross-venue-match-precision (append-only, 15 lines; test-ledger row "running").
- Changelog entry.

## Found already built (not rebuilt)
- Calibration by subject and band from our own graded record (recordCells) and its forward test
  (2026-12-08-favourite-longshot-bands-forward); cross-venue gaps after both fees (crossGap, best-bets lock-ins,
  lead-lag test); news/event markers on the drawer chart (charts2 catalysts); depth charts and settlement sources on the
  board; played Kalshi games sorted last; Polymarket past-end markets excluded from lists; per-row stored-at stamps.

## Checks
- node --test (betsnext-c 6, betsnext-b, bets-grade, bets-board(.server), bet-value(.server), test-ledger, registry,
  chart-catalysts, bet-media/*): 150 pass 0 fail. Failing-first: research/betsnext-data/stage-c-failing-first.log.
- Local tsc alone under nice (6 GB heap): exit 0. CI run 49223928125 on 1a23ed08 (builder/betsnext-c): success.

## Not done (next)
- One card layout across the board rows, event cards and lists: three components, also edited by sentiment4 and charts.
- Stage E faster refresh / tick capture: adds requests to both exchanges; deferred until A-C are live, as planned.
- Drawing and labelling the 100 match pairs (needs the deployed database).
