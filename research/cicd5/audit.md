# cicd5: pipelines that keep working (2026-12-29)

## 1. No red code live, without a ruleset

Measured first: GitHub's rules on main are `[]`; the comment in ci.yml said a ruleset existed. All
45 commits whose CI went red on a push to main in December carry Vercel's own "success": every one was built. The build now begins with `scripts/release-gate.mjs`, which asks GitHub (no key) for
`ci-check` and `ci-safety` on the exact commit and stops before anything is built or migrated unless both are green.

| Case | What happens |
|---|---|
| Normal release: green on the release branch, main's own second run going | goes on at once, 2 reads |
| Either check red | stops at once |
| Red, a re-run going | waits for the re-run |
| Checks still running | waits, asking every 2 minutes, up to 25 (Vercel ends a build at 45) |
| No CI on the commit at all | stops after 6 minutes |
| GitHub slow or down | 3 tries, then the release tool's mark, then waits; stops at 25 minutes |
| GitHub's hourly limit for the build's shared address | not asked again before the time GitHub names; the mark lets a good release on; without one it stops |
| Hand re-deploy of an old good build | goes on if its newest finished verdict is green; stops if a later run on it went red |
| Vercel's Promote of an old build | builds nothing, so the gate never runs |
| Emergency | a dated line with a reason in the commit's own message; public for good, one commit, one day |

The mark is the ref `refs/ci-green/<commit>`, pushed by the release tool after it has read CI green, and read over git,
which the hourly limit does not count. It matters: the site's own GitHub reader was refused on 3 of 5 days in December
because Vercel's addresses are shared (scripts/health-alert-ack.json, sources:crypto-dev-refusals).

Checked against GitHub itself on 2026-12-29 (expected answer written first, all as expected): 671ad695 passes with 2
reads; d461a9f8, green twice and then red in the nightly run, is refused; e2c44f7a, green and then skipped by a nightly
run, passes. A mark was pushed, read without a key, let the gate through while its reads were refused, started no
workflow and no deploy, and was deleted. `/api/version` now also says how the live build was let through.

Not covered: a folder uploaded by hand with Vercel's own command-line tool can name a commit its files differ from.

## 1b. The 45 red commits of December, by cause

| Cause | Commits | Pages or data broken for visitors | The new gate |
|---|---|---|---|
| CI never started (the account's billing; 12-09 00:04 to 12-12 22:53 UTC) | 36 | not known: no stored check | stops all 36: no check on the commit |
| A test failed: the study register or ledger (a3cd6b0e, 51bcb982, 12-02) | 2 | not known | stops both |
| A test failed: polite fetching, quota lines, edge tables (0efc4e2d, aaf08c9a, e3774520, 12-12 and 12-13) | 3 | not known | stops all 3 |
| A test failed at that hour of the day: CourtListener (a6f63f52, 12-20) | 1 | no: its Live check passed | stops it |
| The typecheck ran out of memory (12-08) | 2 | not known | stops both |
| The dependency audit (378446e3, 12-22) | 1 | no: its Live check passed | stops it |

All 45 were built, and all 45 would now be stopped: 9 for a red check, 36 because nothing had checked them. "Not known"
is plain: Live check results are stored only from 12-14, so 43 of the 45 have none. None is known to have broken a page.

## 2. A release without the Mac (built, switched off)

`.github/workflows/release.yml` and `scripts/release-lib.mjs`. Off while `autoRelease` in `scripts/release-switch.json` is
false. When on: the integrator pushes to `builder/integrator`; CI goes green; a job moves main to exactly that commit,
waits until the site serves it, asks for eleven pages, and keeps the result for the Health alert (`release:last`).

What changed in the tests that forbid workflow pushes, and why it is still safe:

| Test | Before | Now |
|---|---|---|
| workflows-no-commit: "no workflow runs git commit or git push" | no exception | release.yml alone, and a new test pins its only two git writes, word for word, none forced |
| workflows-no-commit: "only allowlisted workflows ask for write access" | branch-cleanup | also release.yml, which may say `contents: write` once |
| cicd2-pipeline: write rights by workflow | only branch-cleanup may write the repository | also release.yml `contents`, `actions`; page-alarm.yml `actions` |

- **Who can start it**: only the end of a CI run. GitHub always runs main's own copy of such a job. The rules refuse
  forks, pull requests, hand starts, other branches and an older commit of the branch.
- **What holds the write right**: one job with two git pushes and no script, no package and no secret.
- **Forward only**: git refuses anything else, and the job checks first that main is an ancestor.
- **One at a time; twice is safe**: one group; when main is already there only the pages are checked.
- **Red on main holds it**, unless the commit says `Mends-Red: <run id>`.
- **It never releases a change to a workflow file**: GitHub does not let a job's own token push one. Those still go by hand.
- **To turn it on**: set the switch to true in a release. No setting, no secret. If a ruleset is ever added to main, it
  must let GitHub Actions past, or this job's push is refused.
- **Risk to weigh**: whoever can push to `builder/integrator` can then release. Today the same people can push to main.
- A push made by a job starts no CI on main, so the nightly run is main's own check then.

## 3. Undo

The alarm after a bad deploy came from the Live check, about 20 minutes after the deploy (median of 124 runs since 12-23;
longest 37). `.github/workflows/page-alarm.yml` (switched off: `pageAlarm`) asks for eleven pages as soon as Vercel says the
commit is deployed, twice a minute apart, and starts the Health alert, whose issue then holds the exact undo: the
deployment to Promote, then the revert command. A source that is down is never a page error: its page answers and says so.

The previous build runs on the new database: `src/lib/undo-schema.test.ts` applies every migration since 0261 one at a time
to a real database and compares what the build before used: no column gone, retyped or newly required, no new rule on an
old table. Also shown once with a real old build: the one from just before migration 0357 (12-26), on the database with all
migrations to 0367, passes 1,486 of its 1,487 database tests (233 files). The one failure is the date mistake of 12-29,
which has nothing to do with the database.

**Automatic undo, a design only.** The older guard (`scripts/deploy-guard.mjs`) would already roll back by itself if the
three Vercel secrets were added to GitHub. They are not, so it opens an issue. Risks to settle before adding them:

1. A false alarm undoes a good release. Ask twice, from two places, and act only on Today or three pages.
2. After a rollback Vercel stops putting releases live by itself; the next good one must be promoted, or fixes never arrive.
3. The token can do anything in the project, not only undo.
4. Two undos in a row could walk back past a needed fix: one a day at most, never past the last commit whose Live check passed.
5. Rows the bad build wrote stay. An undo mends pages, not data.

## 4. The calendar

The time-bomb job looks 120 days ahead: one date. On 12-29 a test failed because it looked two sessions back over the
12-24 early close, which a date 120 days ahead cannot show. A new CI job, `clock-walk`, on main only (nightly, and after
each release), runs the 191 test files that read the clock on coming dates:

- the 52 light files on each of the next 10 days and, over a week of nights, on every holiday, early close, month end and
  clock change of the coming year, with the day before, the day after and the next three sessions (113 days);
- the 139 files that open their own database on four dates a night: 2, 6 and 10 days ahead, and one special day. So every
  date meets every test three times, at three hours of the day, before it comes. The special days take about four months.

Why not all of them on every date: expected 60 to 120 seconds a date, measured 513 and 750 on the busy Mac, nearly all
of it databases starting. The job starts no new date after an hour, and says what it left.

Proved: the test that failed on 12-29, in its old form, passes on 2027-11-23 and fails on 2027-11-30, two sessions after
2027's early close. All 191 files pass on 2026-12-31 (evening) and 2027-01-04, and the light
ones on each evening from 12-31 to 2027-01-06.
Not proved: the job itself has never run on GitHub, so its time there is not known.

## 5. A red run is seen

How long main stayed red in December, from the first red run to the next green one of the same kind:

| Since | Hours red | How it was seen |
|---|---|---|
| 12-07 to 12-13 | up to 143 | billing: CI did not start for four days |
| 12-20 | 0.6 | mended at once |
| 12-22 | 0.8 | mended at once |
| 12-29 04:34 | 13.2 | the issue came 2.5 hours later without the test's name; no release was held |

Over December: 358 red runs, 219 on main (Health alert 49, CI 47, Live check 47, Watch 22, others 54) and 139 on branches.

Two rules hid the last one: a green nightly run, which skips the release's tests, counted as CI's recovery; and a job
counted as failing only after three reds in a row. Now each kind of check keeps its own newest verdict on main
(`scripts/ci-red-lib.mjs`). A red CI run on main starts the upkeep and then the Health alert at once, the issue names the
test, and each new red run adds a comment (an e-mail). `scripts/ci-red.mjs` exits 1 while main is red; the release tool's
patch and the switched-off release job both hold on it.

Alarms that cry wolf (times opened and closed in December):

| Alarm | Times | What was done |
|---|---|---|
| Watch: 22 red runs (8 billing, 9 the site's own health, 5 one step of a lane) | | the last two kinds now warn: the Health alert has the same item already. No answer, or any other code, still fails |
| A job that failed once and is well again | | amber once it has succeeded on main, unless 3 failures in 24 hours |
| sources:exchange-refusals | 15 | not changed: a health file another builder is editing |
| universe-impossible, universe-step | 13, 11 | not looked into: data checks |
| live-check, bets:kalshi-grading, page-answer-age | 11 each | not looked into one by one |
| ms-div-dates, f-scan-returns, check:steps | 9, 7, 7 | not changed |
| Three acknowledgements that ran out (oecd-sdmx 12-21, coindesk twice 12-20) | | they wait on the owner's decision written in scripts/health-alert-ack.json |

## 6. Network

Dropped connections are rare: 1 of 80 failed job runs since 12-13, and 1 of 224 release logs, the one that cost a night.
`scripts/net-retry.mjs` tries a dropped connection twice more (3 s, 15 s), never an answer: not a refusal, a limit or a
server error. A change is tried again only when it never left. Used by the upkeep, the issue steps, the deploy guard,
post-deploy, ci-red and the release job; the Health alert's own read of the site has the same rule. The replacement text
for the three release tools went to the integrator. Left alone on purpose: 35 workflows that call the site once with curl;
many start long jobs that a second try could start twice, and the clock starts a missed one again anyway. npm has its own
retries.

## 7. Tidy

Removed, each with its verdict stored in the test ledger or its results file, no schedule, and nothing but comments
naming it: buys1, 3, 4, 5, 11, 13; learn2, learn3, learn3-c, learn3-repair, learn5, learn6, learn8; ratings5, ratings6;
models6, models8; catboll; sentiment-eval, sentiment-asset-eval, sentiment5-flows (21 files; git keeps them, and their
scripts stay). Kept because something is open or in doubt: buys2 and buys10 (quality and value not run yet), learn1-model
and learn1-challenger (entries not run), learn2-freeze (makes the model a running forward test uses), models7,
models9 and filings-score (entries not run), and the hand-run tools backfill-store, catalysts5-study, media6-eval,
ratings5-survivor, revgrowth-history.

Backup restore drill: its one failure (12-20 07:09 UTC) was a mistake in the workflow file on a trial branch, mended in the
next run. Last proven restore: run 50673044045, 2026-12-20 20:01 UTC, on main. Next: 01-03. Weekly backups all succeed.

## 8. Flaky tests

None. Over the last 200 CI runs (12-27 16:44 to 12-29 18:22 UTC) no test failed and then passed on the same commit in the
same kind of job. A test that depends on the date is not flaky by that measure; item 4 is for those.

## Changelog lines

(Item 1's line went out with cicd5-a1 on 2026-12-29.)

- fix: When one of the site's own checks fails, the alarm now comes within minutes and says which test failed; one failed overnight on December 29 and waited 13 hours.
- fix: Every night the site's tests now also run on coming dates, holidays, early closes, month ends and clock changes, so a mistake that would only appear on such a date is found before it.

## Not verified

- The nightly calendar job, the instant alarm after a red run, and the Watch's new rule run on main only: first seen there.
- The release job and the page alarm have only been tested as rules, never run. Not known: whether Vercel builds a push
  made by GitHub's own job as it builds today's.
- `/api/version` has said `"gate":"checks"` since 8e1f263a: the build gate of item 1 ran for real and let a good commit on.
  A refusal has been tested against GitHub's real answers, never in a Vercel build.
