# audit16: data, formulas and edges (audit track round 5 of 20)

Read 2026-12-23 12:30Z, 12:38Z and 13:00Z through the site's read-only routes (deployed build with audit15 live), and
the two Watch runs of the lanes' windows (GitHub run logs, one view each). No model, registered test, pass bar or
verdict was changed; one amendment was appended to the register (a descriptive record's field fee, its own commit and
ledger row); no hold was lifted; jobs-mode was not touched; no outside host was asked from this Mac. Every test this
round ran with scripts/no-real-fetch.mjs loaded.

What the owner can now trust, in one sentence: the lanes no longer switch themselves off over Nasdaq's standing
refusal (an owner decision already written down), a lane's "skipped" and "hosts reached" now mean what they say, the
gaps list stops showing one-winner fields as locking in money when the exchanges' own fees leave nothing, health's
"waiting on us" counts every bet the grading queue owes a result, and no test in the repo can reach an outside host.

## Item 1: why the stocks lane failed, the fix, and the re-enable check

Evidence.
- Watch runs 51277872273 (07:38Z, slot 07:30) and 51283048414 (08:08Z, slot 08:00): `stocks 207`, the lane's answer
  `{"lane":"stocks","ran":true,"ok":false,"ms":59659}` and `ms 51391`; 207 is /api/jobs's answer for a lane run that
  is not ok, so the Watch's last step failed the run (a red run each window) and the health block read
  `lane stocks's last run failed`. The 600-character head of the answer the Watch prints shows only ok steps.
- /api/collect?only=db-audit at 12:30Z, collectorStats.failedBy (every failed step note of the last 7 days, lane runs
  included): grade earnings beat 342, cheap growth 340, growth any 338, analyst-insider 324, options flow 324, each
  "api.nasdaq.com refused (403) on 2026-12-08, not asked again"; then crowd 17 + 11, props 8 + 7, props-book 2,
  weather forward 1, props-gate 1, none of them in the stocks lane.
- jobs/lanes.ts: cheap growth, growth any, analyst insider and options flow are stocks-lane collecting steps (grade
  earnings beat is a grading step, on the single collector in the shadow week).

Cause. The lane runner judged its run by the collector's word rule alone (collector-budget.ts runState): any note with
"refused" or "stopped" fails the run. Since bug sweep 3 (2026-12-08) every other reader of those notes (health, the
daily check, the Record tab) separates a standing refusal, a host the owner has stopped asking, from a new failure
(splitFailures); the lane runner did not. So the stocks lane failed in every window it will ever run while api.nasdaq.com
stays refused, and the back-off rule switched the lanes off. Nothing in the stocks lane broke.

The bets lane: it listed "bets" as skipped for time in both windows while running 36 s and 102 s. The runner listed any
step whose note said "out of time" anywhere; the exchanges' run joins eleven parts, each with its own share of time
(bet media 15 s, strategy 25 s ...), and one part cut short by its own share made the whole step "skipped". The bets step
ran in both windows. Which part was cut short is not in the Watch's 600 characters; the lanes check below names it.

Fix (src/lib/jobs/lane-verdict.ts, run-lane.server.ts):
- laneVerdict: a step whose failed note names only a gated host (splitFailures) is "held", and makes the lane degraded,
  never failed; any new failure, or a thrown step, still fails the lane. A step's own row is judged the same way.
- "skipped" names only steps that did not run (planStep's words, a back-off, already run); a step that ran with a part
  cut short is listed as `cut short: bets (<part>)`. withSkips (`note like '%skipped:%'`) keeps its meaning.
- The lane's summary now reads e.g. `52 steps; none skipped; held by a standing refusal: cheap growth, growth any,
  analyst insider, options flow (api.nasdaq.com)`, and the collector_runs row adds one line saying the same.

Re-enable check for the integrator (all read-only, in the database window, with the cron secret):
1. After deploy: `GET /api/collect?only=lanes-check&windows=4` (lanes-check.server.ts: two selects on job_runs, no
   write). It replays the stored lane windows through today's rule. Expect `reEnable.ok: true` with text
   `no lane window would fail under today's rule; held by a standing refusal (degraded, not failed): cheap growth,
   growth any, analyst insider, options flow`; for each of 2026-12-23T08:00:00Z and 07:30:00Z, `stocks`:
   `stored.status "failed"`, `now.status "degraded"`, `now.fresh []`, `wouldBackOff false`; `bets`: `now.skipped []`,
   `now.cutShort [{ step: "bets", part: "<the part>" }]`. Any `wouldBackOff: true` names the lane, window and step: do
   not switch on.
2. Only then `/api/jobs?mode=lanes-on` (integrator's call; jobs-mode was not touched here).
3. After the next window: the Watch run is green (every lane 200 or 409, no 207); `/api/health?detail=1`
   `jobs.lanes[stocks].last.status` is "degraded" (not "failed") and `skipped: []`; `jobs.lanes[bets].week.withSkips`
   stops growing unless a step really did not run; `lanes-check` again `reEnable.ok: true` for the new window.
4. The back-off rule stays as it is: a lane whose last run FAILED. It now fires only on a new failure.

## The upgrades (12), by part, before and after

| # | Part | Upgrade | Before | After (evidence) |
|---|------|---------|--------|------------------|
| 1 | Edges | Lanes judge a standing refusal as held, not failed (item 1) | stocks lane failed 2 of 2 windows (207, Watch red, lanes switched off 08:34Z) on 4 steps held by api.nasdaq.com | lanes test on the stored notes of 12-23: degraded, held 4, fresh 0; a new failure, a thrown step or a refusal mixed with a new fault in one note still fail |
| 2 | Edges | Lanes check route (`only=lanes-check`) and the re-enable answer | the stored lane windows could be read only as a 600-character head in the Watch log; no route replayed them | replays job_runs rows; test: the 12-23 windows would not back off; a planted thrown step is named by lane, window and step |
| 3 | Data | A lane's "skipped" is a step that did not run; a part cut short by its own share is "cut short" | bets lane "skipped: bets" in both windows (withSkips 2 of 2) while the step ran 36 s and 102 s | test: the bets note with "bet outside skipped: out of time" ran: skipped [], cutShort bets (bet outside); a planStep skip is still skipped |
| 4 | Data | A lane step's hosts are its own requests (net-meter.ts ScopeTally in an AsyncLocalStorage) | 12:30Z health: "13 host(s) reached by a step that the lane map does not list", Kalshi 74 under "sec figures", 44 under "warm feeds", clob.polymarket.com 29: five lanes at once in one instance, counted by the instance's before/after | test: two steps at once on one meter each count only their own (3 and 2 requests, 1 refusal); a page's request is counted on the instance, in neither step |
| 5 | Data | Nine server-function files return their plain sentence and log the detail (signal, strip, rating, report-card, top-picks, plays, screener, value, picks) | 14 raw `error.message` returns left by audit15 for other rounds' builders | audit15's repo test now allows only the four status readers; 0 raw returns elsewhere |
| 6 | Grading | Health's "waiting on us" counts what the grading queue takes: tracked bets and the written best bets' legs | gradeBets took 9 sources; health counted 7 (no tracked_bets, no best-bet legs), the backlog route 8 and left tracked out of its health figure | test: a mark, a tracked bet and a best bet's two legs past close read 3 on Kalshi and 1 on Polymarket (was 1 and 0); the backlog agrees; a test fails if the three source lists differ |
| 7 | Grading | dayPathed: how much of the day the endpoint shapes cover | dayByPath read as a day's picture; its 15 shapes held 1,184 of 5,908 Kalshi requests at 12:30Z and 1,228 of 5,848 at 13:00Z | each exchange's figures carry dayPathed (every shape, not only 15); equal to `day` once it is a full day; test with a pre-shape process row: 3 of 12 |
| 8 | Formulas | Polymarket's fee at an exact half rounds up (legFee) | live value check 12:38Z: 6 of 4,000 quotes 1e-7 a share off (all Polymarket at a tie, e.g. 3.7c at 5%: page 0.0387815, SQL 0.0387816); 0 of 12 record cells off over 110,514 rows | a hair added before rounding, as Kalshi's rounding already takes one off; 0.0017816 a share on 100 contracts |
| 9 | Formulas | The gaps list's one-winner fields pay the exchanges' published fees (fieldFee) | stored list: Kalshi's rate unrounded, Polymarket free; live check: rates unrounded; ten 11c Kalshi bids showed 3.1c a set where the order fees (1c a leg) leave 0 | each leg a No at one less its bid at its own rate, Kalshi rounded up to the cent; register amendment 2026-12-23-audit16-gap-sightings-field-fee (descriptive record h10) |
| 10 | Formulas | Gap recompute route `only=audit1&family=gap` | the cross gap after fees had one computation (betGaps) and the board's another (pairBest) | cross net (1 contract), board pays (100) and field net by the site's functions and by plain SQL; counts fields shown paying under the old fee and now. Test: 4 pairs, 2 fields, 0 mismatches; a planted cent off named twice |
| 11 | Edges | The fetch guard's 50 known tests load the no-real-fetch preload as their first import; the known list is empty | 50 tests imported a reader with no fake network (audit15's list) | 397 tests in those 50 files pass with the guard on, and none printed a refused request; the list may never grow |
| 12 | Edges | Live checks of audit15's changes | not run (not deployed) | value 12:38Z (upgrade 8); dayByPath 12:30Z to 13:00Z: Kalshi orderbook 210 to 210 and candlesticks 110 to 110, so the outside record's reads that audit15 cut no longer add any; backlog 13:00Z: Polymarket 5 rows, all "latest close ahead", health 0, agrees |

## Each brief item's result

1. Stocks lane: cause found, fixed and testable from the stored rows (upgrades 1 to 3); re-enable check above.
2. Data: screener-every.server.ts is changed in sig2's worktree this round, so the placeholder rule there is left to
   sig2 (its diff does not mention placeholders yet: ranked first next round). Raw unavailable text: the nine other
   files done (upgrade 5); top-picks was tabs35's, merged before this round's first commit.
3. Grading: dayByPath is not a full day yet (upgrade 7); its largest named "other" shapes held still from 12:30Z to
   13:00Z, so no cut was made blind; tracked_bets aligned (upgrade 6).
4. Formulas: family=value run live (upgrade 8 fixes its only mismatches); the cross gap after fees recomputed both
   ways, and the field gap's fees fixed (upgrades 9, 10).
5. Edges: fetch guard list emptied (upgrade 11). The 12-23 daily copy read: see its section below.

## The 12-23 daily copy (read 14:00Z, /api/health/daily?stored=1, written 13:59Z, red)

- Crowd: "failed in 26 runs, stopped short in 6 runs in the last day"; the latest note is a pause, not a fault: "crowd
  100; partial: Kalshi is cooling off after a refusal; not read this run: Rates, Inflation, Jobs, Fuel, NBA, NFL".
  props-gate "failed: Kalshi is cooling off after a refusal" (2 runs); props-book failed 1, partial 5; props agree
  partial 5, all on the same cooling-off. So the crowd and props graders' failures today are Kalshi's own refusal
  pause (page answers: "Kalshi paused after a refusal at 10:37 UTC, until 10:52 UTC"), written in failure words. This
  is the next round's first data item (ledger.server.ts and the props files are weak2's this round): a cooling-off is
  a pause, the same as a standing refusal is a hold.
- The four Nasdaq steps read "held by a standing refusal in 54 runs" on the daily check, as they always did; the lane
  runner was the one reader that called them failures (item 1).
- Six single-collector runs ran out of time with 5.4 s left, skipping 20 steps whole (sec filings to verdict snapshot):
  the shadow-week single collector is over its budget about one run in nine while the lanes are off.

## Dry-run routes after deploy (read-only, in the database window, with the cron secret)

- `GET /api/collect?only=lanes-check&windows=4`: as in the re-enable check above.
- `GET /api/collect?only=audit1&family=gap`: `check.mismatches []`, `check.fields.mismatches []`; `check.pairs` the
  stored cross pairs (GAP_PAIRS_SQL, a few hundred), `check.gapped` those with a gap; `check.fields.shownPayingBefore`
  at least `check.fields.payingNow`, with up to 12 `examples` the old fee showed paying (the difference is what the
  amendment removes from the gap sightings).
- `GET /api/collect?only=audit1&family=value`: `check.quotes.mismatches []` (was 6 at a tie), `check.mismatches []`.
- `GET /api/jobs?bets=grading-backlog`: every `counts[].health.agrees` true; tracked bets and best-bet legs past their
  close appear as rows (records "tracked_bets", "best-bet"); `/api/health?detail=1` "waiting on us" may rise by them.
- `GET /api/health?detail=1`: `bets.picture.requests.kalshi.dayPathed` beside `day` (below it until a full day of
  shaped counts); `jobs.undeclaredHosts` keeps the 12-23 rows until they pass 7 days, and adds none from new lane runs
  unless a step really reaches an unlisted host.

## Owner questions (pending from earlier rounds, not acted on)

1. The weather forward record's hold (Open-Meteo 429): clear it or keep it paused?
2. api.nasdaq.com (refused since 2026-12-08): keep holding its five records or retire them? With upgrade 1 the lanes no
   longer fail over it either way.
3. A fresh register-wide false-discovery entry, to bring the edge page's family up to the register?

## Not verified

- Nothing here is deployed. The stocks lane's exact stored notes were read from db-audit's 7-day failure list, not from
  the lane's own job_runs rows (no route read them before lanes-check); which part of the bets step was cut short is
  unknown until lanes-check runs on the deployed site.
- Whether lanes share an instance on Vercel is inferred from the undeclared-host pattern (a bets-lane host under a
  stocks step); the scope fix is right either way.
- The field fee's effect on the live gaps list: the count is in family=gap after deploy.
- dayByPath growth from 12:30Z to 13:00Z (44 requests in the 15 shapes) is less than Kalshi's pace (about 245 an
  hour); dayPathed will say whether shapes go uncounted or only spread past the 15 listed.
- Tests: the 66 touched test files and every test that greps a changed file, with test-list, test-figures and the
  test-ledger tests, in batches of six, under the no-real-fetch preload: 526 tests pass with the clock ahead; normally two
  failed first (dataaudit9 grepped the cross figure's old place; test-list wanted the suite file), both fixed and those
  files then pass both ways (53 tests). The 50 fetch-guard files: 397 tests pass with the guard as their first import.
  narrow tsc on the 79 changed .ts files: exit 0 (after typing scripts/no-real-fetch.mjs, which the tests now import).
  No full typecheck, build or npm test on this Mac.

## Ranked next-round list, by part

Data
1. Screener every-stock placeholder closes (screener-every.server.ts) once sig2 hands it back.
2. The crowd step's "stopped: Kalshi did not answer" and "Kalshi could not be read for" notes (ledger.server.ts, weak2's
   file this round): when Kalshi is cooling off they are a pause, not a new failure; health went red on them 10:08Z to
   11:08Z (three red Watch runs).
3. After lanes-on: per-lane failures, hostLocks, withSkips against 190/341, and undeclaredHosts from new rows only.
Grading
1. Batch the outside record's Kalshi reads (/markets?tickers=A,B,... one request for its 10 questions instead of 10):
   /markets?tickers "other" is the largest collector shape left (167 at 13:00Z).
2. /series/* (93): readSeriesSources and readSeriesFees read the same document for overlapping series; one read could
   keep both.
3. Read dayByPath when dayPathed equals day.
Formulas
1. Run family=gap live; if the board (100 contracts) and the list (1 contract) should show one figure, decide which.
2. The field gap's "sets" (depth): cost the fee for the sets on offer, not one.
Edges
1. Crowd, props-gate, props-book: judge "Kalshi is cooling off after a refusal" as a pause, not a failure (26 + 2 + 1
   failed runs on 12-23), once weak2 hands ledger.server.ts back.
2. A test that every lane step's note words are judged the same by laneVerdict and splitFailures (one rule, two readers).

## Skipped as low value

- Changing the single collector's own ok flag for standing refusals (ledger.server.ts is weak2's file this round, and
  health, the daily check and the Record tab already read it right).
- Reordering the gap list's direction by after-fee value: at most one direction can have a gap, so it never differs.

## Changelog lines

- fix: The collector lanes no longer report a failure because Nasdaq refused the site on 12-08 (a standing refusal already decided); only a new failure stops them.
- fix: A lane now lists a step as skipped only when it did not run, and counts each step's outside requests on their own, so the health page's lane figures are true.
- fix: The gaps list no longer shows a one-winner question as locking in money when each exchange's own fee, rounded as the exchange rounds it, leaves nothing.
- fix: Polymarket's fee at an exact half-cent rounds up as the exchange's rule does.
- data: The health page's count of bets waiting on this site's grading now includes the bets a family member tracks and the best bets' legs, as the grading queue does.
- fix: Nine more pages show a plain sentence instead of a raw error when their data cannot be read.
- data: New read-only checks recompute the cross-exchange gap and the field gaps after fees two ways, and replay the lanes' stored runs for the re-enable decision.
