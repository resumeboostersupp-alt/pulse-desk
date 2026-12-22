# CI/CD audit, round 2 after cicd1 (2026-12-21)

Owner, 2026-12-21: "Do another ci/cd audit round after this one", "A good ci/dc pipeline ensures that I can get real time
data right", "We must ensure no staleness". (An earlier round also named cicd2 merged on 12-20; this is a new one.)

## What the owner can now trust

1. **A data job that saved nothing is red.** The Under $10 and Explosive saved copies, the every-stock price pass, the
   Screener's build and the nightly ratings ended green when the site answered "nothing stored".
2. **The missed-run alarm covers every timed data job.** Two weekly jobs could never set it off, and a stopped weekday job
   (macro) went quiet again each weekend.
3. **That alarm reads a fresher list**, stored at the start of each Watch run instead of after the collector.
4. **The weekly backup fails when the site lists nothing to back up**, instead of keeping an empty file.
5. **The nightly reconciliation writes only inside the database's window.**
6. **Each of these has a check** that fails CI when a workflow brings the fault back.

## 1. What changed since cicd1: do its fixes hold?

- **Live since 6ee0d183** (CI on main 12-21 11:46 UTC, before the US open). Every run read below from 12:00 UTC on 12-21
  ran this round's workflow files; runs before 11:46 ran cicd1's.
- **Missed-run alarm**: `actions.late` was `[]` at 12-21 09:04 and at 12-22 12:50 UTC, both correct: no job had missed a
  start (section 2). It has not yet had a real late job to report.
- **Time of day in the nightly run**: the first shifted night ran. GitHub started the 04:17 UTC schedule at 11:44, so
  the upkeep's catch-up at 04:34 (run 50973179781) counted as the nightly run, at +120.375 days. It passed, all four
  clock-ahead shards. The 11:44 schedule run passed too.
- **No silent steps**: the list in scripts/workflow-silent.test.mjs is unchanged and still passes on main.

- **Its guards against planted violations** (a scratch clone, never pushed). The test files that read workflows were run
  against each:

| Planted | cicd1's guards | Now |
|---|---|---|
| continue-on-error on a grader | caught | caught |
| a site curl whose code is not read | caught | caught |
| `node x \| tee log` without pipefail | **missed** | caught |
| `node x \|\| true` | **missed** | caught |
| `set +e` | **missed** | caught |
| a schedule changed, the alarm's table not rebuilt | caught | caught |
| a job with no timeout | caught | caught |
| an action not pinned by commit | caught | caught |
| a secret that is not set | **missed** | caught |
| a site call through `$base` | **missed** (backup.yml had one) | caught |
| HTTP 200 with `ok:false`, not looked at | **missed** (5 jobs had it) | caught |
| an artifact with no end date | **missed** (17 workflows had it) | caught |
| a job that writes and does not wait for the window | **missed** (reconcile.yml) | caught |

- A test that fails only from 12 to 14 UTC, run at about 09:20 UTC: passes at +120 days and fails at one of the eight
  nightly offsets (+120.125). The class is caught, on one night in eight. The first nightly run with a shifted hour
  (04:17 UTC) is on 12-22, so it has not been seen live.

## 2. The data jobs against schedule

Due starts are each job's own cron lines. A start is missed when no run began from 2 minutes before it until the next.
Read 12-21 09:10 to 12-22 12:40 UTC (gh run list; 1,000 runs on main, none failed but one, below).

- **0 missed starts for all 31 timed data jobs.** Half-hourly jobs (Watch, bets grading, verdicts, alerts, every stock,
  marketstack, filings, deals): 54 or 55 due, 55 to 59 begun, median 1.0 minute late, longest gap 0.5 h. Hourly
  sentiment: 27 due, 32 begun, gap 1 h. Daily jobs began 13 to 25 minutes late through the upkeep, as designed.
- **The first weekday under the clock (Monday 12-21):** the market-hours refresh had 98 due starts from 13:00 to 21:05
  UTC, and 100 runs (98 started by the clock, 2 by GitHub). The Watch's stored count says 99 runs that day, 99 succeeded.
  Macro: 13:05, the copy unchanged; an extra run at 21:16 stored a new one at 21:30. Under $10: 14:05 and 17:35, both
  "unchanged since the stored copy" (its lists come from the close). Explosive: 14:19, waited for the 14:30 window,
  unchanged. Each answered ok:true, so the new failure rule did not fire; it fires only on a copy that was not stored.
- **The new run-list job** (collect.yml run-list) stored its list in 18 of the 19 Watch runs read from 12:38 to 21:08 UTC,
  each between :08:31 and :08:53. The one refusal (409) came from an extra run started at 17:50, outside the window.
  Before the change, 9 of 32 were refused.
- **One failure**: Accuracy check 50787634282 (12-21 11:11): installing the browser failed because Microsoft's package
  server answered 403 to the runner. GitHub's runner, not the site; the next runs passed.
- **Site health at 12-22 12:50 UTC**: ok true, `actions.late` empty, clock green (both chains 15 minutes old). Red:
  Senate trades, 167 h old (held since the 12-15 refusal). Amber: crypto options (Deribit), 48 minutes old against a
  30-minute cadence.

- **Today, 12-22, to the first 12 minutes after the US open (read 14:42 UTC):** the market-hours refresh had 21 due
  starts from 13:00 and 21 runs, all green. The first 2 ran on build f121275b and the 19 from 13:11 on 7fd843dd, which
  went live in between. The Watch's run-list job stored its list at :08 or :38 in each of the three runs since 13:38.
  Stored prices were 5 minutes old, the Kalshi list 10. Amber: commodity prices, 48 minutes old against 30.
  `/api/health` answered ok false for data, not for the pipeline: the props-agree grading step failed in the collector's
  last run "for a new reason", the analyst-insider rows are 14 days old (limit 4), and Senate trades are held. These
  are for the data builders; this round did not change them.

### The Mac's outage (12-21 about 14:20 to 12-22 about 12:20 UTC)

This Mac slept for about 22 hours. **Nothing the site does runs on it, and nothing on the site stopped.** Runs kept
starting every hour on main, 25 to 46 an hour, with no failure: GitHub Actions' own schedules, the clock (rt-clock.yml,
whose two chains start each other on GitHub's machines), and the upkeep. Vercel served the site (it answered at 12:50 UTC with
every tab within its cadence but one); whether its own two cron collector runs ran was not read. The market-hours refresh
ran all of Monday's session, and the daily jobs (ratings, reconcile, health, sources) each began once, at their times. A commit reached main during the outage (f121275b, CI at 06:11 UTC 12-22),
so at least one integrator was not on this Mac.

What stopped was the work done from this Mac: builders, the integrator's ship.sh when run here, these audit reads, and
any hand check. None of them is in the data path, so no figure went stale for want of the Mac. The one way the site
could stop without anyone hearing is GitHub Actions itself stopping. The site's status pill would show it (the clock
item), but no alarm outside GitHub would send it (owner decision 4).

## 3. cicd1's open items

- **Six CI failures, 12-07 to 12-13: five causes found.**
  - 48184605154 and 48189530491 (12-08): the typecheck ran out of memory at about 2 GB. Nothing stated a limit; ci.yml now
    does (6 GB). How close today's typecheck comes was not measured.
  - 49039353875, 49136809571, 49145125946 (12-12, 12-13): the politeFetch timeout test let the process go idle and
    cancelled the next test, and a pm-edge test put two rows on one UTC day. Both fixed then, in c6b3faec.
  - 47900840734 (12-07): GitHub never started a job (startup_failure). Why was not established.
- **The collector run with 0.0 s left: narrowed, not closed.** It is not "no time before the first step": in that day's
  health log two steps were skipped with 12 s left and the later ones with 0.0 s, so earlier steps used the time. It
  ran between 12-19 17:52 and 12-20 07:32 UTC, around the time the tail run was added (12ed2995, 06:43 UTC), which now
  runs skipped steps. Which step was slow needs that run's collector_runs row, and no site route shows older rows.
  Since then: all 49 runs in the day to 12-21 09:00 finished, 95 in 100 within 164 s, and every tail log read had nothing
  left to catch up.
- **Page views that write outside the window**: still an owner decision (below).

## 4. What changed

1. **ok:false is a failure** (under-10-snapshot, explosive-snapshot, universe, learn1-ratings). A source's refusal that
   stops the every-stock read for the day stays a warning, so it does not send a mail every half hour. Seen live:
   learn1-ratings, 12-20 02:01, "SPY's stored closes are too few", green; the 04:04 run wrote.
2. **Missed-run alarm** (src/lib/missed-runs.ts): looks back 35 days when 4 days hold fewer than three starts. Weekly jobs
   turn late after about two weeks (proof-digest 335 h, repo-files 344 h). The upkeep's own stall rule still speaks sooner.
3. **The Watch's run list is its own job** (collect.yml). 9 of the 32 Watch logs read were refused (409). On 14 logs with
   timings, 10 landed inside the window; as its own job 12 would have (an estimate; the other two began too late).
4. **reconcile.yml waits for the window**; two runs on 12-20 wrote at :19 and :22.
5. **backup.yml judges its table list**, both its HTTP code and that it names at least one table.
6. **Artifacts**: 17 hand-run studies now keep theirs 90 days, stated in the file.
7. **Guards**: scripts/cicd2r2-guards.test.mjs, lostExitCodes in scripts/workflow-silent.mjs, `$base` in
   scripts/site-answers.test.mjs. Every exception carries its reason.

## 5. Other checks

- **Secrets**, by name: CRON_SECRET and BACKUP_PASSPHRASE are set. DATABASE_URL, VERCEL_TOKEN, VERCEL_ORG_ID,
  VERCEL_PROJECT_ID and SMOKE_FAMILY_COOKIE are named and not set: the by-hand feature-store backfill stops, the deploy
  guard cannot roll back, and the Live check does not load signed-in pages.
- **Caches**: 68, 5.39 GB, many of them per-branch copies. GitHub documents a 10 GB limit and removes the oldest, so no change.
- **Writes outside the window**, in 224 logs of 12-20 and 12-21: marketstack 34 of 34 (by design, its own tables),
  universe 1 (a late start), collect 3, reconcile 2 (fixed). Others answered 409 or stayed inside.
- **Senate trades**: held since the Senate site answered 403 on 12-15. The job is green because the hold is by design; only
  a person can clear it (owner decision).
- **CI time**: ci-check verdict on main pushes, from push to verdict: 372 s median over 17 runs
  before cicd1 went live (12-21 00:00 to 08:35), 420 s over 16 runs after (301 to 564 s). The 48 s more is not
  explained by these rounds: neither added a job before ci-check, and the waits for a runner were 7 to 180 s. More test
  files from that day's builders is the likely reason, not measured.

## 6. ship.sh proposals (the integrator's file, not edited here)

Done since cicd1: loops capped, the push checked, time limits, and (12-21, reported by the integrator) the script now
fails when any of 11 pages is not 200 and prints "live" only after that. Still open:

1. **Check the data as well as the page.** A tab answers 200 with its frame even when its data does not: add /api/health
   and one figure through /api/figures.
2. **Wait for this deploy's Live check** (head sha `$S`) and fail on red.
3. **Start a new data workflow only after "live"** (the NFL box scores failed because of this on 12-20).
4. **Thirty minutes later, ask whether data still flows**: collector age under 50 minutes and `actions.late` empty.
5. **Rollback**: on a failure, print the last good build and the two choices: Promote to Production in Vercel, or
   `git revert` and ship.

## 7. Owner decisions

1. Require ci-check and ci-safety on main (from cicd1; without it a failing commit can be deployed).
2. Make Vercel wait for CI (from cicd1).
3. The three Vercel keys, for the automatic rollback (from cicd1).
4. An alarm outside GitHub, by e-mail or push (from cicd1).
5. Page views writing feeds outside the database window: keep, or read the store only (from cicd1).
6. The Senate reader's hold: look at the Senate site and clear it, or leave it held.
7. A signed-in test cookie for the Live check, so pages behind sign-in are checked too.

## 8. Skipped as low value

- marketstack.yml's `ok` reads its note's words and answers false on "0 failed" in a pass that worked. Nothing acts on it.
- universe.yml does not wait for the window when it starts late: waiting would push a second pass past the window's end.
- About 14 workflows repeat the same call-and-judge lines. One shared action would touch every data job at once for no
  change in the data; the guards now hold the copies to one rule.
- More test shards: more jobs would wait for GitHub's runners (two of the 18 earlier runs waited 234 and 815 s).
- Study artifacts below 90 days: the results they hold may still be wanted.

## 9. Changelog lines (for the integrator)

- fix: "If a job that saves your figures runs but saves nothing, it is now marked as failed instead of passing quietly:
  the Under $10 and Explosive lists, every-stock prices, the Screener and the nightly ratings."
- fix: "The warning for a data job that has stopped now covers the weekly jobs too, and no longer goes quiet at weekends."

## 10. Checks

- The touched tests, run normally and with `NODE_OPTIONS="--import scripts/clock-ahead.mjs"`: scripts/cicd2r2-guards,
  site-answers, wait-db-window, missed-runs, workflow-silent, dependabot-config and cicd2-pipeline (47 tests); and all 31
  test files that read the workflows (238 tests). All passed.
- Every workflow parses as YAML, and each changed run block passes `bash -n`.
- Thirteen planted violations in a scratch clone (section 1). Each fails one guard. The clone was never pushed.
- CI on builder/cicd2-r2 (run 50769366561): green. Then merged and live as 6ee0d183.
- The diff searched for personal names and home-folder paths: none.
- Not verified: how close the typecheck comes to its new 6 GB limit; whether the missed-run alarm fires on a real late
  job (none was late); the weekly jobs' long lookback in production (the next weekly start is Sunday's).
