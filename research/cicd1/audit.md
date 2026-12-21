# CI/CD audit (cicd1, 2026-12-21)

Owner, 2026-12-21: "audit our Cicd pipelines and implement any fixes" and "A good ci/dc pipeline ensures that I can get
real time data right". Earlier rounds (cicd2 to cicd4, jobs1, rt2) already gave every workflow a timeout, a concurrency
group, least-privilege rights, actions pinned by commit, a clock that restarts dropped starts, and a sharded, cached CI.
This round audits what is left, with the data jobs first.

## What the owner can now trust

1. If a data job stops being started, the header's health pill and /api/health say which one, after three missed starts
   (about two hours for a half-hourly job), instead of its figures ageing with no reason shown.
2. The nightly test run also tries different hours of the day, so a test that only breaks in the evening is found by
   the nightly run instead of by a red run on main.
3. A workflow step that throws its answer away fails a test unless the reason is written down.

## 1. Inventory

research/cicd1/inventory.md: every workflow's triggers, schedule, writes, secret names, timeouts, concurrency group, job
rights, pinned actions, and its last 30 finished runs on main (pass rate, median minutes).
Totals: 64 workflows, 42 with a schedule (31 of them data jobs), 161 action uses all pinned by commit, 0 without a
timeout, concurrency group or rights block, 0 commit to the repository. The 22 others are started by an event (Post-deploy) or by hand (studies and
one-off builds). The table is read from the files by a script, so its "writes" column shows the routes and tools a file
names, not a trace of what it wrote. Secrets by name: CRON_SECRET, plus the ones the inventory lists per file; no secret value was read.

## 2. Failures and cancellations

### The latest 1,000 runs (12-20 14:36 to 12-21 06:53 UTC): 18 failures, 18 cancellations

Each failure's failed-step log was read. Cancellations were judged from the run that replaced each one, not from logs.

| Run | Where | Root cause | State |
|---|---|---|---|
| 50690921537 CI | main | `sources5.test.ts` CourtListener: the read index (now / 2 h) rotated which tickers it asked, so the test passed only at some hours; plus the BLS hand table under the +120-day clock (a known reminder, not a failure of the guard) | Test fixed on main; the class is now covered at night (fix 2) |
| 50692391778, 50691609980, 50693798989 CI | integrator, lists1, tabs19 | the same CourtListener test | same |
| 50665774605 CI | cicd4 (dispatch) | ux1's wall-clock budget under 8 files at once, and the network table's 60-day check at +120 days | cicd4's quiet lane; the table is a listed reminder |
| 50743398623, 50734655325, 50705298212, 50703017977, 50702168153 CI | tabs24, audit1, accuracy2 (3) | typecheck errors in the builder's own code (builders may not run a full local typecheck, so CI is the first check) | CI worked as intended |
| 50672773452, 50671555621 CI | pipeline4, screener4 | a new src test file not in package.json's "test" script | guard worked |
| 50675322817 CI | pipeline4 | a new workflow without a rights block and with unpinned actions | guard worked |
| 50683272063 CI | lists1 | a script naming a refused host | guard worked |
| 50678674625 CI | learn5 | a hand-rolled signed-number formatter | guard worked |
| 50721710287 CI | tabs22 | today-stall.test.ts reads the source of index.tsx for "three lanes", and the refactor moved it: a source-grepping guard, not a behaviour | listed for its owner (below) |
| 50679195578 NFL season box scores | main | the call landed at 21:00:07 UTC and the deploy in progress reported success at 21:00:46, so the older build, without this route, most likely answered the 400; the runs started at 21:01 succeeded | ship.sh proposal 5 |
| 50715714343 Live check | main | exploder/squeeze and exploder/breakout gave no answer for 45 s on both widths (navigation timeout, not "still loading", so cicd4's one retry did not apply); why is not known; the next Live check, 20 minutes later, was green | watch; a timed-out load could get the same retry |

Cancellations (18): 11 CI runs on builder branches, each superseded by a newer push of the same branch (cancel-in-progress
off main, by design); 6 Actions upkeep and 1 Live check, each replaced while waiting by a newer run of the same group
(GitHub keeps one waiting run per group). None lost work.

### Since 12-07 on main (older than the 1,000 runs)

- **79 failures from 12-09 to 12-12 (43 timed jobs, 36 CI runs): GitHub refused to start the jobs** ("recent account
  payments have failed or your spending limit needs to be increased"). Timed jobs: under-10 12, explosive-snapshot 8,
  collect 8, sources 4, health-daily 4, db-health 4, macro 3. None since 12-12.
- Database health (3 more, to 12-14): failed at "Read the audit and its verdict" (2) and the growth step (1).
- Daily health and Sources (3 more each, to 12-14): the job failed whenever the site had a finding; actionsgreen changed it.
- Health alert (60, last 12-20 07:01): cicd3's audit traces these to changes main did not have yet; none since.
- Live check (39 older): pages that failed to load; the Markets currency block and FX context come up most often in the
  lines kept (up to 8 a run, so not a full count).
- CI (6 older, 12-07 to 12-13): **causes not established.** The log filter kept the wrong lines, and the brief allows one
  log read per run. None of these commits is main's head now, and main's CI is green.

## 3. The data jobs: due, run, late

Due starts are each job's own cron lines (today's; a job added later counts from its first day). A start is missed when
no run began from 2 minutes before it until the next one. "Runs" counts every start of any kind, by hand included.

| Job | Schedule (UTC) | Since | 12-07 to 12-20 00:10: runs / due (missed starts, longest gap h) | 12-20 00:10 to 12-21 06:55, clock on: runs / due (missed, longest gap h) |
|---|---|---|---|---|
| accuracy-check.yml | `45 13-21 * * 1-5; 10 11 * * *` | 2026-12-14 | 36 / 51 (24, 15.9) | 3 / 1 (0, 11) |
| alerts-send.yml | `1,31 * * * *` | 2026-12-14 | 53 / 259 (202, 18.2) | 68 / 61 (0, 0.5) |
| bets-grade.yml | `2,32 * * * *` | 2026-12-14 | 54 / 277 (220, 10.2) | 69 / 61 (0, 0.5) |
| bets5-verdicts.yml | `5,35 * * * *` | 2026-12-14 | 39 / 251 (212, 18.5) | 72 / 61 (0, 0.5) |
| bets7-history.yml | `41 0,6,12,18 * * *` | 2026-12-20 | - | 11 / 5 (1, 6.2) |
| collect.yml | `7,37 * * * *` | 2026-12-07 | 54 / 625 (570, 19.5) | 69 / 61 (0, 0.5) |
| crypto-dev.yml | `1 0,6,12,18 * * *` | 2026-12-19 | 0 / 1 (1, 0.7) | 12 / 5 (0, 5.8) |
| db-health.yml | `50 13 * * *` | 2026-12-07 | 20 / 13 (0, 28.3) | 4 / 1 (0, 10.9) |
| explosive-snapshot.yml | `40 23 * * 1-5; 55 13 * * 1-5` | 2026-12-07 | 31 / 20 (5, 38.6) | 0 / 0 (0, 30.8) |
| filings-features.yml | `56,26 * * * *` | 2026-12-14 | 55 / 269 (210, 11.1) | 68 / 61 (0, 0.5) |
| health-daily.yml | `40 13 * * *` | 2026-12-07 | 20 / 13 (0, 28.2) | 3 / 1 (0, 13) |
| learn1-ratings.yml | `3 23 * * 1-5; 3 13 * * 2-6` | 2026-12-20 | - | 5 / 0 (0, 12.5) |
| learn2-laggards.yml | `33 23 * * 1-5; 33 13 * * 2-6` | 2026-12-20 | - | 4 / 0 (0, 12.5) |
| macro.yml | `40 12 * * 1-5` | 2026-12-07 | 16 / 10 (0, 42) | 1 / 0 (0, 19.9) |
| market-refresh.yml | `*/5 13-20 * * 1-5; 0,5 21 * * 1-5` | 2026-12-14 | 14 / 490 (480, 24.2) | 0 / 0 (0, 30.8) |
| marketstack.yml | `11,41 * * * *` | 2026-12-12 | 53 / 344 (291, 16.4) | 69 / 62 (0, 0.5) |
| media6-features.yml | `32 12 * * *; 2 13 * * *` | 2026-12-19 | 1 / 0 (0, 3.9) | 6 / 2 (0, 10.9) |
| nfl-season.yml | `17 11 * * *` | 2026-12-20 | - | 4 / 0 (0, 7.9) |
| proof-digest.yml | `2 22 * * 0; 2 23 * * 0` | 2026-12-14 | 1 / 0 (0, 128.6) | 7 / 2 (0, 12.5) |
| reconcile.yml | `33 6 * * *` | 2026-12-20 | - | 3 / 1 (0, 9.3) |
| repo-files.yml | `17 7 * * 1; 37 7 1 * *` | 2026-12-20 | - | 2 / 0 (0, 4) |
| screener-grade.yml | `3 13 * * *` | 2026-12-20 | - | 5 / 1 (0, 10.9) |
| senate-ptr.yml | `4 11 * * *` | 2026-12-14 | 11 / 5 (0, 21.9) | 5 / 1 (0, 10.9) |
| sentiment-score.yml | `48 * * * *` | 2026-12-14 | 49 / 138 (91, 9.3) | 38 / 31 (0, 1) |
| signals1-grade.yml | `3 22 * * *` | 2026-12-14 | 12 / 6 (0, 21.5) | 6 / 1 (0, 12.5) |
| smalldeals-backfill.yml | `1,31 * * * *` | 2026-12-14 | 55 / 281 (226, 16.1) | 66 / 61 (0, 0.5) |
| smalldeals-newsrooms.yml | `2,32 * * * *` | 2026-12-14 | 45 / 256 (208, 19.2) | 67 / 61 (0, 0.5) |
| sources.yml | `20 13 * * *` | 2026-12-07 | 20 / 13 (0, 28.1) | 3 / 1 (0, 13.1) |
| under-10-snapshot.yml | `15 22 * * 1-5; 45 13 * * 1-5; 15 17 * * 1-5` | 2026-12-07 | 39 / 30 (13, 39.2) | 0 / 0 (0, 30.8) |
| universe.yml | `1,31 * * * *` | 2026-12-14 | 49 / 256 (206, 19.2) | 66 / 61 (0, 0.5) |
| value1-grade.yml | `3 23 * * *` | 2026-12-19 | 2 / 1 (0, 3.3) | 6 / 1 (0, 10.6) |

- **Before the clock (to 12-20 00:10 UTC): GitHub started a small part of the due runs.** The Watch, which writes the
  collector's half-hour data, began 54 of 625; bet grading 54 of 277; every-stock 49 of 256; the market-hours refresh 14
  of 490. The longest gaps were 9 to 24 hours. (12-08 to 12-12 also lost starts to the billing refusal.)
- **Since the clock (rt-clock.yml, 12-20 00:10): 0 missed starts of any half-hourly or hourly data job, longest gap 30 to
  60 minutes.** The weekday market jobs (market-hours refresh every 5 minutes, saved copies, macro) have not had a weekday
  under the clock yet; Monday 12-21 13:00 UTC is their first.
- Ages at read time (/api/health?detail=1, 12-21 06:57 UTC): all 35 tabs within their cadence. Collector-fed figures were
  6 to 19 minutes old (Kalshi and Polymarket lists 17, stored prices 19, Fed path, crypto options and weather alerts 18,
  commodity prices 6); the 12-hour feeds up to 10.5 hours; close-built lists from Friday's close, as expected
  early on a Monday. The figures behind the clock's jobs are as fresh as their schedules allow.

### fresh1's two open items

1. **The collector run that ran out of time (0.0 s left): cause not found.** The run's own record is in the database, and
   none of the saved reads holds it. The collector's lanes are switched off (/api/health jobs.mode), so the lanes cannot
   explain it. A first fix here assumed they did; it was removed, because it would also have skipped the half hour's
   collector run after a brief failed lane check. Next step: read that day's collector_runs row (its `ms` and its first
   notes say whether the time went before the first step or in one long step).
2. **The 20:27 UTC stamp outside the database window: the Live check.** Run 50675641303's warm-up loaded
   commodities/overview at 20:27:33 UTC. A page view of a feed that is due reads it then and stores it, whatever the
   minute. To keep those writes inside the window, page views of collector-warmed feeds would have to read the store only.

## 4. What changed

1. **Missed-run alarm** (src/lib/missed-runs.ts, src/lib/workflow-schedules.ts, /api/health, site-health.ts). A timed data
   job that has missed its last three due starts (12 minutes of grace) is an amber item in the header's health pill and on
   /api/health (actions.late). It reads the run list the Watch stores. The Watch itself always looks on time in its own
   list, so it is judged by that list's age. The upkeep's stall rule still opens the GitHub issue. A builder who changes a
   schedule runs `node scripts/workflow-schedules.mjs --write`; scripts/missed-runs.test.mjs fails until they do.
2. **Time-of-day coverage for the time-bomb guard** (scripts/clock-ahead-offset.mjs, ci.yml). A whole-day offset keeps the
   hour, so the CourtListener test could fail under it only at the hours it failed for real (main, 22:50 UTC). The nightly run (or the
   upkeep's catch-up of it on main) now adds 3/8 of a day more each night, so eight nights cover every 3-hour slot.
   Pushes keep exactly 120 days, so a push's verdict never depends on the hour. A hand start takes any offset (input
   `clock_days`). The whole suite passed today at +120.375 days (about 16:15 UTC, US market hours) and +120.6875 days
   (about 23:45 UTC, after the close): runs 50748844016 and 50748847177, all eight clock-ahead shards, on this round's
   first commits. Test:
   scripts/clock-ahead-offset.test.mjs.
3. **No silent steps** (scripts/workflow-silent.test.mjs). continue-on-error, a curl whose failure is thrown away, and an
   HTTP answer nobody judges must each be on a list with a reason. Today's 13 cases are all warm-ups, reports with their
   own staleness alarm, or steps a later step judges. The test sees that a
   captured answer is used by something after it, not that the use is right.

## 5. CI time on main

| | Before (12 main pushes, 12-21 00:00 to 06:36) | After |
|---|---|---|
| ci-check verdict, median (range) | 365 s (318 to 425) | 509 s (one branch run, 50751638533; longest wait for a runner 7 s) |
| Slowest gate job, median | 348 s | 384 s |
| Whole run with clock-ahead, median | 381 s | not measured: clock-ahead does not run on a builder branch |

No speed-up this round: the dependency cache, sharding by measured time and 8 files at once are in place,
and no test file leaves a PGlite database open any more (the 10 s waits cicd4 found; checked by searching the files).

## 6. Proposals for ~/.config/pulse-desk/tools/ship.sh (not edited)

1. **An empty run id loops for ever.** If no CI run is found in 20 tries, `gh run view ""` fails and `st` never starts with
   "completed", so the `while :` never ends; the same happens while gh cannot reach GitHub. Exit when `$ID` is empty and
   cap the loop (45 minutes).
2. **Check the push landed**: after pushing main, compare `git ls-remote origin refs/heads/main` with `$S`.
3. **Fail on a page that is not 200** (it only prints the code), and give every curl `--max-time 30`.
4. **Wait for the deploy's own Live check** (the run whose head sha is `$S`) and fail on red, so "live" means "live and
   the pages load".
5. **Start data workflows only after "live"**: the NFL box scores run failed because it was started before its route was
   deployed. A `--dispatch <workflow>` flag that runs after the version check would close it.
6. **Thirty minutes after live, check the data still flows**: /api/health's collector age under 50 minutes and both clock
   chains alive, since a deploy that breaks the collector shows only at its next run.
scripts/ship.mjs (cicd4) already has 1, 2 (fast-forward only) and 3; moving to it would leave 4 to 6.

## 7. Owner decisions

1. **Require CI on main** (GitHub > Settings > Rules > Rulesets: main, required checks ci-check and ci-safety, block force
   pushes; GitHub lists no rule for main on 12-21). Until then a failing commit can reach main and Vercel deploys it. The health issue job:main-protected lists the
   steps.
2. **Vercel Deployment Checks**, or a deploy step after CI: today Vercel deploys main at the same moment CI starts.
3. **Vercel keys for the rollback** (VERCEL_TOKEN, VERCEL_ORG_ID, VERCEL_PROJECT_ID as repository secrets; none is
   set, read by name on 12-21): without them
   the deploy guard can judge a bad deploy but never roll it back.
4. **An alarm that does not live on GitHub**: when GitHub Actions stops, only the site's status pill shows it. An e-mail
   or push from the site's own Vercel cron would reach you; it needs an address or a push subscription from you.
5. **Page views that write outside the database window** (fresh1's 20:27 stamp): keep (fresher pages), or make the
   collector-warmed feeds store-only on page views (fewer database wake-ups).

No job needs moving off GitHub's scheduler to the site's cron: the clock keeps every half-hourly and hourly job on time.
If the clock ever stops, its own health item and the missed-run alarm above both show it.

## 8. Skipped as low value

- Retrying a page load that timed out in the Live check (one case in the window; the next run was green).
- Rewriting today-stall.test.ts to test behaviour instead of source text: it belongs to the Today page's owner.
- A workflow-level wait for the deploy (proposal 5 does it in one place).

## 9. Changelog lines (for the integrator; changelog.ts is formulas1's file this round)

Release 2026-12-21, "The site now says when one of its data jobs stops being run":
- fix: "If a job that keeps your figures fresh misses three of its scheduled starts in a row, the health mark at the top
  of the page now names the job and how long ago it last ran, so you can tell an old figure from a quiet market."
- fix: "Behind the scenes: the nightly test run now also checks different hours of the day, and a workflow step that
  throws its answer away now fails a check unless the reason is written down."

## 10. Checks

- Touched and guard tests, 72 of 72, at the real time and with the clock 0.375, 7.3, 120, 120.6875 and 400 days ahead.
- Full typecheck, build and tests on GitHub: run 50751638533 (d7464039, the code commits).
- Two of this round's own runs were red (50748813590, 50748844016): a type error in the first version of missed-runs.ts,
  fixed. 50748847177 was cancelled by hand once its clock-ahead shards had passed.
- Not verified: the alarm on the live site (it needs the deploy), and the first nightly run at a moved hour.
- Diff checked for names, e-mail addresses and local paths: none.
