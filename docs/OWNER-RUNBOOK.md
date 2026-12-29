# Owner runbook: keeping Pulse Desk running on its own

This page is for running the site with no Claude session. Everything below runs by itself. You only need to act
when GitHub emails you about an **issue** or a **failed run**.

- Site: https://pulse-desk-kappa-two.vercel.app
- Health check (plain JSON, open it in a browser): https://pulse-desk-kappa-two.vercel.app/api/health
- Scheduled jobs: https://github.com/resumeboostersupp-alt/pulse-desk/actions
- Alerts as issues: https://github.com/resumeboostersupp-alt/pulse-desk/issues?q=label%3Ahealth-alert

## If the site breaks: three things to do

1. **Roll back on Vercel.** Vercel dashboard, the pulse-desk project, Deployments. Find the last deployment marked
   Ready that worked, open its menu (three dots) and choose **Promote to Production** (older Vercel screens call
   it "Instant Rollback"). The site is back on the old code in about a minute. Nothing in the database is lost.
2. **Turn the scheduled jobs back on.** In Actions, any job showing "This scheduled workflow is disabled" needs its
   **Enable workflow** button pressed. GitHub turns off every timed job in a public repository after 60 days with no
   activity in it (GitHub's documentation does not say what counts as activity, and it may email you a warning
   first). A commit to the repository (even a one-word edit of this file on
   github.com) also counts as activity.
3. **Read /api/health.** `"ok": true` means the collector, prices, scan, ranking and both exchange lists are fresh.
   Anything with `"level": "red"` (or `"broken"` under `bets`) says in its own words what is wrong.

## What runs, and when (times are UTC)

| What | When | What it does |
|---|---|---|
| Clock (rt-clock.yml) | always: two jobs of up to 6 hours each, each starting its own next run | Nudges the collector at :07 and :37 and starts any half-hourly or hourly job GitHub forgot, a minute after its time, while the write window is open |
| Watch (collect.yml) | :07 and :37 every hour | The main collector: prices, bets lists, grading, feeds, records |
| Vercel cron /api/collect | 12:15 and 21:45 daily | The same collector, started by Vercel: keeps collecting if GitHub Actions stops |
| Actions upkeep | every 15 minutes | Restarts any scheduled job GitHub forgot to start; turns disabled jobs back on; reports stalls |
| Health alert | every 2 hours at :50 | Reads /api/health; opens one GitHub issue per red item and closes it when fixed |
| Post-deploy | after every deploy of main | Starts the deploy's new or changed jobs once, then the health alert and upkeep |
| Live check | after every deploy, and 14:20 | Loads every page of the live site and reports broken ones |
| Bets grading | :02 and :32 | Grades closed Kalshi and Polymarket bets |
| Crypto developer activity | 00:01, 06:01, 12:01, 18:01 | Reads every coin's GitHub repositories with the job's own token and stores them in the next write window |
| Bet stance scoring | :48 hourly | Scores new headlines against open bets (a free model on GitHub's machines) |
| Every stock, marketstack, deals backfill, newsrooms, alerts | every half hour | Their own lists, inside the database's write window |
| Market-hours refresh | every 5 min, 13:00 to 21:05 weekdays | Fresh prices during US trading hours |
| Daily health, Sources, Database health | 13:20 to 13:50 daily | Daily checks the health alert reads |
| Snapshots (Under $10, Explosive, Macro) | weekdays | Saved copies of those boards, kept in the database |
| Backup (encrypted) | Sundays 06:03 | An encrypted copy of the database |
| Backup restore drill | the 3rd of each month, 07:41 | Restores the newest backup into a throwaway database on GitHub's machine (never the live one) and checks every row came back |
| CI | every push; nightly 04:17 (time-bomb guard only) | Typecheck, build, tests in four parallel parts, safety checks; the nightly run re-runs the tests 120 days ahead |
| Flaky-test ledger | 03:53 daily | Lists tests that failed and then passed on the same commit over the last 200 CI runs; opens one `flaky-test` issue when a test does that 3 or more times in 7 days |
| Branch clean-up | Mondays 06:41 | Deletes `builder/*` branches whose work is already in main and that had no commit for 7 days (never `builder/integrator`, never one with an open pull request); the run summary lists each with its tip, so any can be pushed back |
| Dependabot | Mondays 07:00 | Opens at most one pull request per group: build tools, the site's other packages, development tools, GitHub Actions. Each is judged by CI; an integrator merges the safe ones |

Jobs touch the database only in its **write window** (the first ten minutes of each half hour), so a job started at
another time waits or says "outside the write window". That is normal.

## What each alert means

GitHub emails you when the Health alert **opens an issue** (it is assigned to you). Each issue says what is wrong and
what to do; it is updated while the problem lasts and **closes itself** six hours after it is fixed. One issue per
problem, never one per run.

| Issue key starts with | Means | Usually |
|---|---|---|
| `unreachable` | The site did not answer | Vercel is down or the last deploy broke: roll back (step 1 above) |
| `check:` | A core part is stale (collector, prices, scan, ranking, exchange lists) | Check Actions for a failing Watch run; Vercel's cron keeps collecting twice a day meanwhile |
| `stall:` | A scheduled job has not run for over twice its schedule (and at least 6 hours) | Open it in Actions; press Enable workflow if it is disabled |
| `actions:failed:` | A GitHub job failed on main: a run in the last 24 hours, its last 3 runs, no success for twice its schedule, or a weekly/monthly job's latest run (the backup, the restore drill) | Open the newest run from the issue, read the red step; the issue closes 6 hours after the job succeeds again. One issue per job |
| `job:main-protected` | main does not require the checks ci-check and ci-safety, so a commit whose tests fail can still go live | Add the ruleset ("Main must require CI" below); the issue closes by itself |
| `job:github-silent` | GitHub Actions has said nothing for 3 hours (or the Health alert has not run for 6) | Shown on the site's Health pill only: while Actions is silent no issue can be opened. See "Jobs stopped" |
| `job:clock` | Neither clock chain has reported for an hour | See "The clock" below |
| `fresh:` | A tab's figure is behind its usual refresh while its market is open | Data status names the source; often a source refusing for a while |
| `hand:` | A hand-kept table is due for re-reading | See "Hand-kept tables" below |
| `job:actions-upkeep` | The upkeep itself has stopped | Same as above, for Actions upkeep |
| `bets:` | Kalshi or Polymarket lists, grading or the outside record are behind | Often an exchange refusing for a while; it resumes by itself |
| `daily:` / `sources:` | A data source refused the site or a figure looks wrong | A refusal pauses that source by itself and it is asked again on its schedule |
| `database` | Size or health of the database | See "Storage" below |
| `live-check` | A page of the live site failed to load | Roll back if it is a main page. A page that was only slow to wake up after a deploy (still loading at 15 s, loaded on its one retry) is listed in the report as "slow on first load (cold start)" with both times and does not fail the check; the same page there run after run is slow, not cold |
| `slo:` | A service level (Data status, Service levels) spent its 30-day error budget or is burning it fast | `slo:load` slow pages, `slo:errors` failing pages (the live check's runs say which), `slo:fresh` stale tabs (Data status says which) |

The **deploy guard** keeps an issue of its own (label `deploy-guard`). After a deploy of main, when pages the build
before drew no longer load, show "Something went wrong", never start or come up blank (on Today, or on three pages or
more), and are still broken when loaded again two minutes later, it rolls production back to the previous deployment
and says so in the issue. Vercel then holds new deploys off the live site until one is promoted; the guard promotes the
next deploy of main by itself and judges it the same way. Without the three Vercel secrets below it rolls nothing
back: the issue says what broke, and step 1 above is yours to do.

The **flaky-test** issue (label `flaky-test`) names tests that failed and then passed on the same commit 3 or more
times in a week. Nothing is broken on the site, but such a test can turn any CI run red (each red run e-mails you);
hand it to a builder to fix. Close the issue when fixed.

The **alerts-waiting** issue (label `alerts-waiting`) is not a problem: it gets a comment when family alerts were sent
at once. Close it after reading; the next release opens a new one.

If an alert waits on a decision of yours (for example a source that needs a paid key), add its key to
`scripts/health-alert-ack.json` with a reason and an expiry date; the issue then closes and comes back after the date.

## Jobs stopped

If the Health pill on the site is red with "GitHub Actions has been silent", or the issues stop although jobs fail:
open https://github.com/resumeboostersupp-alt/pulse-desk/actions. If it says Actions or a workflow is disabled,
enable it (Settings, Actions, General, or the workflow's Enable workflow button); check https://www.githubstatus.com
for an outage; then press Run workflow on Actions upkeep and on Health alert. The Vercel cron keeps collecting twice a
day meanwhile.

## Main must require CI

GitHub can refuse a commit on main until its checks pass; that needs the repository owner's account. GitHub, the
repository, Settings, Rules, Rulesets, New ruleset, New branch ruleset: name it "main", Enforcement status Active, no
bypass list, Target branches: Include default branch. Tick **Require status checks to pass**, Add checks: `ci-check`
and `ci-safety` (source GitHub Actions). Tick **Block force pushes** and **Restrict deletions**. Create. The Health
alert reads these rules every two hours and keeps the `job:main-protected` issue open until they are there.
For Vercel to wait for the same checks before a deploy goes live: Vercel, the project, Settings, Deployment Checks,
add `ci-check` and `ci-safety`.

## A build was refused

Every production build first asks GitHub whether `ci-check` and `ci-safety` are green on its commit, and stops before
building or changing the database when they are not. The live site stays as it was. The Vercel build log says why, on
the line that starts `[release-gate] BUILD REFUSED`.

- **FAILED**: mend the test and release again. If the failure was chance, GitHub, Actions, the CI run, Re-run failed
  jobs; when it is green, Vercel, the deployment, Redeploy.
- **no CI has run**: GitHub, Actions, CI, Run workflow on main; then Redeploy.
- **GitHub refused the read** or **could not be read**: wait an hour, then Redeploy.
- **To go back to an earlier build**: Vercel, Deployments, the good one, Promote. It builds nothing, so it is never refused.
- **Emergency, checks or not**: push a commit to main whose message holds a line of its own,
  `Release-Without-Checks: 2026-12-29 the reason in a few words`, with today's date. It works for that commit on that
  day, stays in the public history, and `/api/version` says `emergency` with the reason while that build is live.

## Undo a release

For a page that is broken for visitors, not for a source that is down (those pages say so themselves and recover alone).

1. **Promote first.** Vercel, the project, Deployments, the last good one, its "..." menu, Promote to Production. It
   builds nothing, so the release gate cannot refuse it, and it works the same when that commit's checks turned red
   later (a nightly run can fail on a date, long after the release). The site is back within about a minute.
2. **Leave the database alone.** Migrations only ever add, and the build before runs on the newer database
   (`src/lib/undo-schema.test.ts` checks every migration since 0261).
3. **Take the change out of main**, or the next release brings it back: revert the bad commits on top of main, put the
   migration files back if the revert removed any (`git checkout <bad commit> -- migrations`), and release that commit
   as usual. It is a new commit with its own checks, so an old red verdict does not matter.
4. **Only if step 1 is impossible** (Vercel no longer keeps that deployment) and the good commit has a later red
   verdict: a Redeploy of it is refused. Push a commit to main holding the good code, whose message has the line
   `Release-Without-Checks: <today's date> going back to <good commit>, red only since <what failed>`. The date must be
   today's, in UTC.
5. After a Promote, Vercel stops putting new releases live by itself: Promote the next good one by hand once.

`scripts/deploy-guard.mjs` can do step 1 by itself, but only if the Vercel token secrets are ever added to GitHub; they
are not. Until then it opens an issue.

## Main is red

The issue `actions:failed:ci` names the test and links the run. Main counts as red until the same kind of check passes on
main again: a green nightly run does not clear a red from the release's own tests, because it does not run them.

- `node scripts/ci-red.mjs` says what is red now.
- A test that fails only on a coming date ("the tests on a coming date") is a warning ahead of time: the site is not
  broken today. Mend the test, or the code, before that date.
- A release that mends it is the only one to let through; every other waits.

## What heals by itself

- A half-hourly or hourly job GitHub forgets to start is started by the clock a minute after its time; any other job
  by the upkeep within about 15 minutes.
- The clock's two chains restart each other within about 2 minutes; if both stop, its schedule (:23 and :53) and the
  upkeep start them again. The Health alert opens the issue `job:clock` when neither has reported for an hour.
- A disabled job is turned back on by the upkeep while the upkeep still runs.
- A source that refuses the site (HTTP 403, 418, 429, 451) is paused for a day, then asked again on its schedule.
- A run that was cut off leaves no lock behind for long: every lock has an expiry (minutes) and the next run takes over.
- Bets grading has its own job; if it stops, the collector grades instead after 65 minutes.
- Crypto developer activity has its own job; if it has not stored a full pass for 48 hours, the collector reads GitHub
  again on its own (slowly, without a key) until the job is back.
- Marketstack stops itself at 97,000 requests in a month and spreads its requests over the month.

## The clock

GitHub's scheduler starts timed jobs late or not at all (in the 20 days to 2026-12-19 the Watch started inside the
database's write window in 14 of about 960 half hours), so two long-running jobs keep time instead: "Clock a" and
"Clock b" in GitHub Actions, each running up to about 5 hours 50 minutes and starting its own next run. If the issue
`job:clock` opens: open the Clock workflow in GitHub Actions, press Enable workflow if it is disabled, then "Run
workflow" with the chain left empty (it starts whichever chain is missing). Nothing else is needed: the collector keeps
running on GitHub's own schedule and Vercel's two daily crons meanwhile, only less often.

## Renewals and expiries

Names only; the values live in Vercel (Project, Settings, Environment Variables) and GitHub (Settings, Secrets).

| Name | Where | Lapses |
|---|---|---|
| `MARKETSTACK_API_KEY` | Vercel | With the Marketstack plan: renews monthly; the date is on marketstack.com, Dashboard |
| `TIINGO_API_TOKEN` | Vercel | With the Tiingo plan (free plans do not lapse) |
| `THE_ODDS_API_KEY`, `FINNHUB_API_KEY`, `ALPHA_VANTAGE_API_KEY`, `FRED_API_KEY`, `EIA_API_KEY`, `BLS_API_KEY`, `BEA_API_KEY`, other `*_API_KEY` | Vercel | Free keys: no expiry date; a provider may retire an unused key |
| `KALSHI_KEY_ID`, `KALSHI_PRIVATE_KEY` | Vercel | No expiry set by this site; check Kalshi's account page if Kalshi starts refusing |
| `DATABASE_URL` | Vercel, GitHub | Does not expire; changes only if you reset the Neon password |
| `CRON_SECRET` | Vercel, GitHub | Never expires; must be the same in both places |
| `BACKUP_PASSPHRASE` | GitHub | Never expires; keep your own copy, without it a backup cannot be opened |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Vercel | Never expire (browser push alerts) |
| GitHub's job token | GitHub | Made fresh for every run; nothing to renew |
| `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | GitHub (to add) | Only for the deploy guard's automatic rollback. The token is made at vercel.com, Account Settings, Tokens: give it the project's scope and an expiry, and put that date here; the two ids are in the project's Settings, General |
| Domain | Vercel | The site uses its free vercel.app address: nothing to renew |
| Vercel and Neon plans | their dashboards | Billing renews monthly; if a card fails the site stops |

## Storage

The database grows every day, mostly from the SEC filing lists (a one-time 12-month backfill for the small-company
deals tab, which stops growing when every company is read), bets history and records. /api/health's `database` block
shows its size and growth each day. Old data is kept on purpose (the records are the site's value). If Neon warns
that the plan's storage is nearly full, the choice is to raise the plan or to ask for cold rows to be moved; nothing
deletes data by itself.

## Hand-kept tables

Two tables are typed in by hand from official pages. Their tests fail on purpose when they need re-reading, which
stops new releases (the running site is not affected):

| Table | Where | Re-read by |
|---|---|---|
| US economic release dates (CPI, jobs, PPI) | `src/lib/catalysts.ts`, `BLS_TABLE` | 2027-03-13 (it ends 2027-05-12; extend it from BLS's release schedule) |
| Crypto network upgrades | `src/lib/coin-catalysts.ts`, `TABLE_CHECKED` | 2027-02-04 (60 days after it was last checked) |

### Sources round 5 keys (2026-12-20) — each is free; save in Vercel, no redeploy wording needed beyond the usual
| Env name | Sign up | What turns on |
|---|---|---|
| OPENFIGI_API_KEY | https://www.openfigi.com/api (free account, API key page) | Optional: OpenFIGI already runs without a key; a key checks 300 left-out symbols a run instead of 30 |
| NASA_FIRMS_MAP_KEY | https://firms.modaps.eosdis.nasa.gov/api/map_key/ (email only) | Satellite fire detections on the Hazards block, every 3 hours |
| OPENAQ_API_KEY | https://explore.openaq.org/register | PM2.5 near each followed city on the Hazards block, every 3 hours |
| COURTLISTENER_API_TOKEN | https://www.courtlistener.com/sign-in/ then Profile › API token | New federal dockets naming followed companies, Catalysts › Just happened, every 2 hours (24 of its 125 requests a day) |
| ETHERSCAN_API_KEY | https://etherscan.io/apis (free account, then API Keys; free plan, personal and research use) | Ethereum gas (safe, standard, fast), supply and the day's burn every 30 minutes, and the last day's USDT and USDC mints and burns on Ethereum every 3 hours: Crypto tab › More data and the ETH coin page (136 of its 100,000 requests a day). Off again if SITE_NONCOMMERCIAL=0 |
Not built (no key worth saving): NCEI_CDO_TOKEN (same data already read keyless), AIRNOW_API_KEY (OpenAQ carries it),
DELPHI_EPIDATA_KEY (API serves nothing after 2026-09-22). ETHERSCAN_API_KEY was on this list until the owner's answer
of 2026-12-20 ("this is for personal use so please add").
