# weak9: flaky-test cleanup (round 9 of 45, 2026-12-26)

Branch builder/weak9 on refs/remotes/origin/main (e2e11-b changelog, 4272b554; rebased before delivery). Test-only
change: one test file, same assertions. No registration, no migration, no schedule, no package.json or changelog.ts
edit, no file of bp6, bp7 or models9-r2. No database read; no outside host contacted.

## What is new since the last round on this subject

- The integrator's merge of algo1 at 18:49 local time on 12-26 failed on the ux1 replay test (3,031 ms against 3,000).
  It shipped anyway, because the integrator's pre-ship script passes over four known timing tests by name.
- The three fixes made earlier that day (audit25-b's host-lock gap at 06:25Z, audit26-b's four deploy-check tests at
  08:43Z, audit27-b's grading-queue tie at 17:56Z) had not been checked under load since they landed.
- The nightly flaky-test ledger in CI (run 51935977868, 10:40Z 12-26) read 200 runs and found 0 flaky tests. CI runs
  files that time themselves one at a time, after the rest (cicd4). So the timing failures happen only on this Mac,
  where builders run their related tests with many other jobs on the machine.
- A new check no round had run: every test in src/ and scripts/ that asserts a wall-clock budget, with its margin
  measured under load.

## 1. Tests that failed only on timing under load (the logs)

Every `✖` line in 1,775 logs (the ship and pre-ship logs, the integrator's merge logs, builders' run logs), with logs
written to show a test failing first left out:

| Test | Logs where it failed | Last failure | State now |
|---|---|---|---|
| src/lib/ux1.test.ts "stage B: ten years of daily closes replay in well under a second" | 20 logs, 12-22 to 12-26 (for example preship-models6-r.log at 4,382 ms, tabs44-data/normal.out at 9,817 ms, merge-algo1.out at 3,031 ms), plus about 20 builder reports that say "ux1 timing under load, passes alone" | 12-26 18:49 local (merge-algo1.out) | **Fixed here** |
| src/lib/jobs/host-lease.test.ts "the host's published gap holds across lanes (Coinbase: 250 ms between starts)", and the ownerdec1 suite that runs it | 7 logs ("starts 195 ms apart", models3-data/tests-r1/b-ah.ahead.log), and the suite in 6 | 12-26 01:09 local (preship-models6-r.log), 16 minutes before audit25-b's fix | Held: 0 failures in any later log, and 0 in this round's 30 runs |
| src/lib/audit18/audit18.test.ts "a run's host lock note names the step that held a shared host longest" | models1-data/tests-r1/b-aa.normal.log (", 0.3 s behind its own" added inside the brackets) | 12-24; fixed by bacce3a7 | Held: 0 in later logs and in this round's 30 runs |
| src/lib/bets-grade.test.ts "the grading queue: never asked first, then the longest ago" | audit25-b's report (load ~100; its log was overwritten); audit27 measured 2 of 12 normal and 1 of 12 clock-ahead on main | before audit27-b | Held: 0 in this round's 30 runs |
| src/lib/tabs7.test.ts short grading share, src/lib/bets.test.ts slow central-bank read (two of audit26-b's four) | named in the integrator's pre-ship allow-list | before audit26-b | Held: 0 in this round's 30 runs |

Not timing failures: "until scored, the file is null ..." (preship-fast.log, 168 ms, a renamed test) and "tabs25 suite"
(tabs44-data/normal.out, 232 ms, a source line tabs44 changed). Both were real failures that were fixed in their own
rounds.

## 2. The fix and its break-it

`src/lib/ux1.test.ts`: the replay's 3 s bar is now held on the replay's own CPU time (`process.cpuUsage()`, user +
system, this process) instead of `performance.now()`. The bar, the data and the other assertion are unchanged. The
wall time is still measured and printed beside the CPU time, so the file stays in CI's quiet lane (scripts/
test-shard.mjs's `measuresWallClock`; test-shard.test.mjs pins ux1 there).

Why this keeps the claim: the replay is pure synchronous code. On an idle machine its CPU time and wall time are the
same (0.75-0.95 s). On a loaded machine the wall time also counts other processes' turns on the CPU. In this round's
first runs (load averages 66-101) the test took 4.2-5.4 s of wall time against 0.75-0.85 s of the replay's own work. A
slower replay still spends more CPU, so it still fails the same bar.

Break-it: with 1.5 ms of extra CPU per replayed day added to `verdictPointAt`, the test fails with
`AssertionError: 4189 ms`. With the change reverted it passes (762-853 ms of CPU).

What the bar does not catch, now or before: smaller slowdowns. Dropping the 400-close tail, so each day re-reads the
whole history, costs about 1.3 s of CPU. Cleaning the benchmark again on every day costs about 1.35 s. Both pass the
3 s bar, as they did on an idle machine before this change. The bar catches about a 3.5x slowdown, the same as before.

## 3. Failures per run under load, before and after

The related set has 16 files: ux1, bets9, screen-all.server, jobs/host-lease, audit18, bets-grade, macro-extra,
short-interest.server, audit17/lane-guard, polite-fetch, bets, senate-trades.server, sig1, squeeze.server, tabs7 and
audit25. They ran with `--import scripts/no-real-fetch.mjs` (plus scripts/clock-ahead.mjs in the ahead mode), all
files at once by node's default concurrency, beside a CPU burner started for this round under nice and stopped by its
pid. Two other builders were running on the machine.

| Runs | Load average at start | Normal (fails per run) | Clock-ahead (fails per run) |
|---|---|---|---|
| Before (main's ux1), 8-thread burner | 66-101 | 1, 1, 1 (ux1) | 1, 1, 1 (ux1) |
| After, 8-thread burner | 182-219 | 0, 0, 0 | 0, 0, 0 |
| A/B in the same run (main's ux1 copied to an untracked ux1-orig.test.ts), tests at nice 0 | about 200 | 0, 0, 0 | 0, 0, 0 (old copy 1.6-1.8 s: this load did not slow the CPU enough) |
| A/B, tests and burner at the same nice | about 230 | 0, 0, 0 | 0, 0, 0 (old copy 1.7-2.1 s) |
| A/B, 24-thread burner, same nice | 173-251 | old copy failed 2 of 3, new 0 of 3 | old copy failed 3 of 3, new 0 of 3 |

In the last A/B the new test's own wall time was 3.2-3.6 s on every run, which would have failed the old bar 6 of 6.
Its CPU time was 0.80-0.84 s. Before: 6 failures in 6 runs. After: 0 in 24 runs (6 after runs plus 18 A/B runs),
while the old test failed in 5 of the 6 hardest A/B runs.

## 4. Wall-clock budgets that have not failed (new check)

Every test that asserts a wall-clock budget, with its margin measured under load:

| Test | Budget | Measured under load | Action |
|---|---|---|---|
| bets9.test.ts item 0, buildCards | 2,500 ms | 166 ms (load 250) | none: 15x margin |
| screen-all.server.test.ts kept copy, memory copy | 1,500 ms each | 12 ms (load 229) | none |
| short-interest.server.test.ts hanging answer | 4,000 ms | 3,004 ms both times | none: the 1 s margin is the code's own write reserve (`left - 1_000`), not a test budget. Watch it |
| host-lease.test.ts request still in flight | 2,000 ms | passed in 30 runs; whole test 8.7-9.7 s | none |
| audit17/lane-guard.test.ts runUntil, near its deadline | 1,000 / 5,000 ms | passed in 30 runs | none |
| macro-extra.test.ts reader that never answers | 2,000 ms | whole test 42-165 ms | none |
| polite-fetch.test.ts child process | 250-5,000 ms, 20,000 ms | passed in 30 runs | none |

audit18's held-longest order ("grade picks" 2 x 40 ms before "grade crowd" 1 x 40 ms) still depends on timers. It
has not failed in any log or in this round's runs. Making it independent of timers would mean changing `Date.now`,
which PGlite's `now()` also reads, so it is left for now.

## Checks

- The related set (16 files, 162 tests) normally and clock-ahead, 3 runs each, before and after, as above.
- narrow-tsc and the personal-information grep: see the hand-back report (run on the delivered head).

## For the integrator

The integrator's pre-ship script skips four timing tests by name: replay, short grading share, published gap, slow central-bank read.
All four are now fixed and held in this round's 30 runs. While that skip list stays, a real failure of any of the four
ships unseen. Proposal: remove the skip list once weak9 is on main. This is the integrator's tool, so it is not changed
here.

## Not verified

- CI on the delivered head: see the hand-back report.
- That E-cores give the same CPU time as P-cores: under the heaviest load the CPU time stayed at 0.76-0.85 s, so
  either the scheduler kept the test on fast cores or the difference is small.
- The four audit26 tests not in the related set: only the two in tabs7 and bets were run.

## Skipped (low value)

- bets9 and screen-all budgets on CPU time: 15x and 100x margins, and they never failed.
- A guard test against new wall-clock budgets: CI's quiet lane already keeps those files apart, and a new test file
  would need a package.json "test" edit, which every round's merge has to resolve.

## Next round (ranked)

1. Once weak9 is on main, remove the preship skip list, then read the first 5 integrator merges for any timing
   failure.
2. short-interest's 1 s write reserve under load: if it ever fails, read the measured split (setup, request, writes)
   before changing anything.
3. audit18's held-longest order: a virtual clock for the lease stats only, if it ever fails.

## Changelog lines

- fix: A deploy check on the chart's ten-year verdict replay no longer fails when the machine is busy. It now times the replay's own work, so a slower replay still fails it, but another program's load does not.
