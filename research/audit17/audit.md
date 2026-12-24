# audit17: data, formulas and edges (audit track round 6 of 20)

Read 2026-12-24 05:00Z and 05:30Z through the site's read-only routes (deployed build: audit16 and tabs37 live, lanes
switched on again at 04:31:15Z by the integrator, and off again by its back-off rule at 05:34Z: item 1). No model, registered test, pass bar or verdict was changed, and no
register entry was added or amended (nothing here changes what a record writes or how it is scored). No hold was
lifted from this Mac; jobs-mode was not touched; no outside host was asked. Every test ran with
scripts/no-real-fetch.mjs loaded.

What the owner can now trust, in one sentence: the weather forward record can be run again with one dry-run-first
route, the Nasdaq records read "held" in amber wherever the Record tab and the Catalysts tab show them, a grader that
met an exchange's own refusal pause no longer turns the daily check red, the health page's lane figures can be read
for the windows since the lanes went on, the outside record asks Kalshi once a run instead of once a question, and a
one-winner field's figure is the one the depth on offer would really leave; and a collector lane now ends inside
the host's time limit with every hold on a shared source let go, with a re-enable check that says no on any new
takeover.

## Item 1 (coordinator, 05:34Z 12-24): why the lanes went off again, and the fix

The integrator's back-off rule switched the lanes off at 05:34Z after the 05:00Z window: one lease takeover (the
rule: a takeover means off) and the bets lane stopped by the host. Read from stored rows only (`/api/health?detail=1`
and `/api/collect?only=lanes-check&windows=6` at 05:30Z, in the window); no write, jobs-mode untouched.

What the rows say
- Every lane of the 05:00Z window was started by the watch at 05:08:10.74-.75Z (the holders' own stamps:
  `lane bets watch@1798088890750-...`, `lane stocks watch@1798088890751-...`, `lane feeds watch@1798088890742-...`).
- The bets lane: its `bets` step read the exchanges from 05:08:42Z (`bets.picture.refresh.lastTriedAt`), stored at
  05:09:03Z, checked the gaps at 05:09:15Z; its last shared-host request was 05:10:20Z (api.hyperliquid.xyz, holder the
  bets lane); before that raw.githubusercontent.com 05:10:03Z and data.cdc.gov 05:10:10Z. Then nothing on any shared host
  for the 170 s until the function limit (300 s from 05:08:10, so about 05:13:10Z). The lane's deadline was 270 s
  (05:12:40Z): a step after the exchanges' run went past it and was never left, so the lane never wrote its row (still
  "claimed", lease run out: "stopped by the host"). Which step it was is not in any deployed route (lanes-check leaves
  claimed step rows out); the new lanes check names it and gives each step's start (below).
- The takeover: host_lease query1.finance.yahoo.com, takeovers 1, timeouts 3, holder now `lane stocks watch@...751`,
  last start 05:09:21Z, the latest start on that host. A takeover is counted by the taker, so it happened at or before
  05:09:21Z, nearly four minutes before the bets lane was stopped: it was not the stopped lane's lease. Some run's Yahoo
  lease ran its 30 s out before its release was written (the release is one more database write after the abort, which
  had 3 s), while three other runs waited on it: feeds 2 and stocks 1 "not sent: no turn in time" (the 45 s wait), the 3
  timeouts. Whose lease it was is not stored (host_lease keeps the latest holder only); from this round each lane's note
  names a takeover and whose lease it took.
- So the window had two faults: a lane with no hard stop under the function limit, and a lease margin too thin for the
  release under four lanes' load. A stopped lane would also leave every lease it held to run out under the others.

The fix (tests: src/lib/audit17/lane-guard.test.ts, 7, PGlite with migration 0352 and the real request meter)
1. A lane leaves a step still running at its deadline plus 5 s (275 s, 25 s under the 300 s limit): it writes the step
   "degraded" ("out of time, left running at the lane's deadline so the lane could finish and release its leases"),
   names the steps not reached as skipped for time, writes its own row and leaves (jobs/lane-guard.ts runUntil,
   run-lane.server.ts). Test: a step longer than the wait is reported late within the wait; one that throws is its own
   result.
2. No lease longer than the run has left: each lease is min(30 s, time left + margin), so its request is aborted by the
   run's deadline; with under a second left the request is not sent (host-lease.server.ts leaseFor). Test: a request
   at a 1.5 s deadline is cut at it, not at the lease, and the next lane takes the lease with no takeover.
3. A run's end aborts its shared-host requests still in flight and lets every lease it holds go
   (`releaseAllLeases`), however it ended. Test: a step left running has its request aborted and its lease released.
4. The abort margin is 8 s (was 3 s): a request may run 22 s of its 30 s lease, and the release has 8 s to land.
5. A takeover names whose lease it took (`tryLeaseFrom`), and the lane's note carries it ("1 lease taken over
   unreleased (query1.finance.yahoo.com from lane bets watch@...)"). Test on a row left unreleased and run out.

The re-enable check, which now replays takeovers
`GET /api/collect?only=lanes-check&windows=6&since=<deploy time of this patch>&takeovers=1` (read-only, window):
- a window whose note names a takeover answers no (`wouldBackOff: true`, "a lease taken over: <host> from <holder>");
- a window the host stopped answers no unless it ran before `since`; before it, it is named "stopped by the host
  before the lane guard, which now ends a lane inside the limit and lets its leases go";
- `leases`: host_lease's takeover and timeout counts (they never reset). More takeovers than `takeovers=` (the count
  last read: 1 at 05:34Z) answers no; with no `takeovers=`, any takeover answers no;
- a stopped window shows `stopped.timeline`: each step's start (seconds after the lane), length and status, so the step
  the 05:00Z bets lane was stopped in is named (`"stopped by the host"`).
What it should print now, after deploy, lanes still off: `reEnable.ok true`, text "no lane window would fail under
today's rule; held by a standing refusal (degraded, not failed): analyst insider, cheap growth, growth any, options
flow; stopped by the host before the lane guard, which now ends a lane inside the limit and lets its leases go: bets
2026-12-24T05:00:00Z in <step>; no new lease takeover (1 on record)"; `leases.takeovers 1`, `timeouts 3`. Without
`since=` it answers no on the 05:00Z bets window, and without `takeovers=` on the one takeover: both by design. After
the lanes go on again, the same call with `takeovers=1` answers no on any new takeover.

## Owner decisions of 2026-12-24, carried out

### 1. Weather forward record: run again (the clear route)

The hold is kv `weather-forward-refusals` (weather-forward.server.ts: a 403, 429 or non-JSON page from api.weather.gov
or api.open-meteo.com writes the host there, "until someone clears it by hand"). Read 05:01Z: the daily copy's
`pause-weather-forward-refusals` is red, "paused itself 26 hours ago (until a person clears it)"; db-audit's last
failed note for the step: `weather forward 2026-12-23: 12 rows (STOPPED api.open-meteo.com refused (429); ...)`.

Route (src/routes/api/collect.ts, src/lib/audit17/weather-forward-clear{,.server}.ts): cron secret, database window
only (409 outside it), dry unless `dry=0`, `&host=` clears one host. The route is on /api/collect, not /api/jobs:
src/routes/api/jobs.ts is changed by weak3 this round. The stop-on-refusal rule is unchanged (a new refusal after the
clear writes the host down again and holds the record); the clear is appended to kv `weather-forward-refusals:cleared`.
The same kv row also holds the NFL weather reader off api.open-meteo.com (nfl-data.server.ts), so the clear frees both.

- `GET /api/collect?only=weather-forward-clear&dry=1` should print
  `{"ok":true,"dry":true,"key":"weather-forward-refusals","storedAt":"<ISO>","wrote":false,"holds":[{"host":"api.open-meteo.com","since":"<ISO>","status":429,...}],"clear":[the same],"after":{},"text":"clears api.open-meteo.com (held since <YYYY-MM-DD HH:MM> UTC, status 429); the record asks that host again at its next run (write 17:00-19:00 UTC, settle after the day), and a new refusal holds it again"}`.
  If `holds` also names api.weather.gov, both are cleared unless `&host=api.open-meteo.com` is given.
- `GET /api/collect?only=weather-forward-clear&dry=0` (the integrator's write) prints the same with `"dry":false,"wrote":true`.
- A second `dry=1` then prints `"holds":[],"clear":[]`, text `nothing is held: the weather forward record is not paused by a refusal`.
- After 17:00Z: the collector's note reads `weather forward <date>: N rows` without STOPPED; the daily copy's
  `pause-weather-forward-refusals` item is gone (or green) at its next write.

### 2. Nasdaq records: keep holding, shown as held everywhere

Read 05:01Z (daily copy, written 19:4xZ 12-23): the daily check's five Nasdaq steps and eight Nasdaq kinds were
already amber with the refusal named. Not held: (a) the Record tab's scorecard read earnings-beat and revgrowth-est as
"not grading" (red pill) or "grading" (green); (b) the Catalysts tab's sources line called Nasdaq's calendars "retired
by rule" (grey); (c) the daily check's three Nasdaq pauses (`pause-analyst-insider-refusal`, `pause-cheap-growth-refusal`,
`pause-catalysts-refusal`) read GREEN "retired by rule", and the source watch's line the same.

Done here (upgrade 9): one list of the Nasdaq kinds and one sentence (src/lib/audit17/nasdaq-held.ts,
`held: api.nasdaq.com refused since 12-08`), pinned by test to health-daily's KIND_SOURCE_HOST. The Record tab's
scorecard gives those records the state "held", an amber pill (new Pill tone `warn`), with the line "Held, not failed:
api.nasdaq.com refused this site on 2026-12-08 ... the owner chose on 2026-12-24 to keep its records held (not retired)";
the headline counts them apart ("2 are held because their source refused the site (api.nasdaq.com)"). The Catalysts
tab's Nasdaq line reads the same words in amber.

Not done here, and why: (c) is health-daily.ts pauseItem and source-watch.ts, both changed by weak3 this round (its
owner pause for EIA). The change is ready for the round after weak3 merges: in pauseItem, a gated pause whose hosts are
all api.nasdaq.com returns `{ level: "amber", text: "<source>: held: api.nasdaq.com refused since 12-08 (owner 2026-12-24: keep holding) ..." }`
instead of the green "retired by rule"; the same words in source-watch.ts line 372. Ranked first in the next-round list.

Display after deploy: Record tab, "Not grading, held, behind or stopped": earnings-beat (and every other Nasdaq kind
the scorecard lists) with an amber `held: api.nasdaq.com refused since 12-08` pill; Catalysts, Calendar sources:
"Nasdaq calendars ... HELD: API.NASDAQ.COM REFUSED SINCE 12-08" in amber; the lanes keep "held by a standing refusal".

## The upgrades (15), by part, before and after

| # | Part | Upgrade | Before | After (evidence) |
|---|------|---------|--------|------------------|
| 1 | Data | A grader that met an exchange's cooling-off pause is a step cut short, not a failure (collector-budget.ts noteState, read by splitFailures, laneVerdict, health and the daily check alike) | db-audit 05:00Z, 7 days' failed notes: props agree 8, props-book grading 7, props-gate 4 = 19 "failed: Kalshi is cooling off after a refusal"; daily copy: `step-props-gate` RED "failed in 3 runs" | the 19 stored notes read "degraded" (stopped short); a pause beside a new fault in one note still fails; "crowd graded 0; stopped: Kalshi did not answer" (36) and "Kalshi could not be read for" (11) stay failures (the writer does not say whether Kalshi was cooling off: next round) |
| 2 | Data | The lanes' figures since they went on (jobs-health: `sinceOn`; the undeclared-host warning from those windows only) | health 05:00Z: stocks `week.failed 2` (both 12-23, the old rule), bets `withSkips 2` (12-23, the old "skipped"), "13 host(s) reached by a step that the lane map does not list" (40 rows, 7 days, most before audit16's per-step count) | `jobs.sinceOn: { at, lanes[{runs, failed, killed, withSkips}], undeclaredHosts }` from rows started since mode.at; the warning names hosts since then only; test: the 12-23 counts no longer raise it, a new undeclared host does, lanes off keeps the 7-day rows |
| 3 | Data | Lanes readout from the rows after 04:31Z (below) | not read since lanes-on | 04:30Z and 05:00Z windows read: no lane failed, none skipped, no takeover or timeout; reEnable ok |
| 4 | Grading | The outside record reads its Kalshi questions in one batched request (60 tickers a request) | one GET /markets?tickers=... per question, 10 a run: `/markets?tickers` "other" 167 at 13:00Z 12-23, the largest collector shape left | `detailTickers` (one select) then `readKalshiBatch`; each question's markets from the batch; a question not fully answered asks alone as before; note adds "Kalshi N questions in M batched requests"; test: 130 tickers in 3 requests, a ticker never asked falls back |
| 5 | Grading | A series document read for its settlement sources gives its fee too (readSeriesFees takes readSeriesSources' documents first) | the two steps sent the same GET /series/{ticker} for overlapping series (93 /series/* requests in the day, audit16) | `seriesFeesDue`: documents in hand whose stored fee is missing or a week old are costed with no request; test pins the week rule and the wiring |
| 6 | Formulas | family=gap run live (05:00Z) | not run | 137 stored cross pairs, 47 gapped, 0 mismatches (list net and board pays); 33 fields, 0 mismatches; 3 fields shown paying under the old fee, 0 now (Australian Open 2027 +1.3c to -2.0c, PDC Darts +2.8c to -0.9c, NBA 2027 +2.2c to -2.3c, all Polymarket) |
| 7 | Formulas | The gap check counts pairs whose list figure (1 contract) and board figure (100) disagree (`check.sizes`) | no figure to decide "one figure or two" on | `sizes: { listPays, boardPays, disagree, examples }`; test: a 2c gap at 50c pays on 100 contracts and not on one; read after deploy (owner question 2) |
| 8 | Formulas | A one-winner field is costed at the sets on offer (`fieldAtSets`: each leg one order of that many) | the live check charged a one-contract order a leg (Kalshi's round-up of up to 1c a leg) while it showed "N sets on offer" | ten 11c Kalshi bids: one set leaves 0 (eaten by fees), 250 sets 3.12c a set, $7.80 on all of them; the gaps list shows the at-sets figure where the depth is known and says when one set alone is eaten |
| 9 | Edges | The Nasdaq records read "held" in amber on the Record tab and the Catalysts tab (owner decision 2) | Record: earnings-beat "not grading" (red), revgrowth-est "grading" (green); Catalysts: "retired by rule" | `held: api.nasdaq.com refused since 12-08`, amber, one list pinned to health-daily's; insights-b's stored-row test: both held, headline counts them apart |
| 10 | Edges | The weather forward clear route (owner decision 1) | the hold could be cleared only by a hand-written SQL statement | dry-first, window-only route; test: dry reads one row and writes nothing, the write keeps unknown keys and logs what it cleared, the stop rule's code is unchanged |
| 12 | Edges | The lanes check names a window the host stopped, and the step it stopped in (`stopped: { byHost, inSteps }`, named in reEnable's text) | 05:30Z: the 05:00Z bets window was "stopped by the host" (lane row still claimed, lease run out; health amber, `week.killed 1`) and a Yahoo lease was taken over once (3 timeouts); lanes-check replayed it as a plain "degraded" with no step and answered reEnable ok with no word of it | the replay reads each claimed row's lease (`lease_until <= now()`); test on that window's shape: `stopped { byHost: true, inSteps: ["bets"] }`, text "stopped by the host before it finished (not a failure under the back-off rule): bets 2026-12-24T05:00:00Z in bets"; the back-off rule is unchanged |
| 13 | Edges | Item 1: a lane ends inside the function limit (a step still running at 275 s is left; the lane writes its row and leaves) | the 05:00Z bets lane ran from 05:08:10Z to the host's limit, its row left "claimed" (stopped by the host); the lanes went off at 05:34Z | jobs/lane-guard.ts runUntil, LANE_STEP_GRACE_MS 5 s (25 s left under 300 s); test: the late step is left in the wait, a thrown one is its own result |
| 14 | Edges | Item 1: no lease outlives its run: each lease at most the run's time left, every lease released at the run's end, the abort margin 8 s (was 3) | one Yahoo lease ran out before its release (1 takeover, 3 requests not sent at 05:09Z) | leaseFor, releaseAllLeases, the scope's stop signal; tests on PGlite: a request at a 1.5 s deadline is cut at it and the next lane takes the lease with no takeover; a step left running has its request aborted and its lease let go |
| 15 | Edges | Item 1: the re-enable check replays lease takeovers (each lane names a takeover and whose lease it took; `leases` from host_lease against `takeovers=`; a stopped window answers no unless before `since=`; `stopped.timeline` per step) | reEnable answered ok at 05:30Z over the stopped window and the takeover | tests: a window naming a takeover answers no; the stopped window no, then yes with `since`; 1 takeover on record answers no without a baseline, yes with `takeovers=1`, no at 2 |
| 11 | Edges | One rule, two readers: a test that laneVerdict and splitFailures judge every stored note the same way | no test tied the two readers | the 14 notes of db-audit's failedBy and the daily copy, each judged by both: fresh, held and pause agree |

## Lanes readout (rows after 04:31Z 12-24)

From `/api/collect?only=lanes-check&windows=12` and `/api/health?detail=1` at 05:00Z (the 04:30Z window) and 05:30Z
(the 05:00Z window). See "05:30Z read" below for the second window.

04:30Z window (the first after lanes-on), stored lane rows:
- stocks: degraded, 94.5 s, 57 steps, none skipped, held by a standing refusal: cheap growth, growth any, analyst
  insider, options flow (api.nasdaq.com); 26 shared-host requests, waited 0.3 s (longest 0.1 s). Replayed: degraded,
  fresh [], wouldBackOff false.
- bets: degraded, 43.2 s, none skipped, cut short: bets (bet news); 18 shared-host requests, waited 0.7 s.
- feeds: degraded, 20.5 s, none skipped, nothing held or cut short (a step's own note degraded; the lane summary
  does not name it); 70 shared-host requests, waited 3.1 s (longest 1.6 s).
- grade: ok, 5.0 s (21 grading steps on the single collector, shadow week); 55 shared-host requests, waited 16.7 s
  (longest 1.2 s): the lane that waits most on the host lock.
- house: ok, 4.6 s, no shared-host request.
- reEnable: ok, "no lane window would fail under today's rule; held by a standing refusal (degraded, not failed):
  analyst insider, cheap growth, growth any, options flow".
- hostLocks (cumulative since 12-23 07:37Z): 31 rows, 538 requests, 0 takeovers, 0 timeouts; query1.finance.yahoo.com
  234 requests, max wait 1.25 s; api.exchange.coinbase.com 106, max wait 1.58 s.
- Per-lane week (7 days, includes 12-23): stocks failed 2 (both 12-23 windows, the old rule), bets withSkips 2 (12-23,
  the old "skipped"); since lanes-on: 0 failed, 0 with skips. withSkips against the 190/341 single-collector baseline:
  0 of 1 window since on.
- undeclaredHosts (7 days): 40 rows, 13 hosts (sec figures: Yahoo 92, Kalshi 74, Coinbase 42, Manifold 41; warm
  feeds: Kalshi 44 ...). Whether any of these come from rows after 04:31Z cannot be read by today's routes; upgrade 2
  reads it after deploy.
- Shadow week: 3 windows compared, 0 would skip a grading step, since 2026-12-23T07:30Z; not ready to switch.

05:00Z window (read 05:30Z):
- bets: STOPPED BY THE HOST. The lane row is still "claimed" with its lease run out (health: "lane bets's last run was
  stopped by the host", `week.killed 1`); no lane note. Which step it stopped in is not in today's lanes-check answer
  (claimed step rows are left out); upgrade 12 names it after deploy. The 12-23 bets step ran 36 s and 102 s; the lane's
  function limit is the integrator's to read.
- stocks: degraded, 103.2 s, none skipped, the same four held; 28 shared-host requests, waited 1.2 s, "1 not sent: no
  turn in time".
- feeds: degraded, 39.6 s, none skipped; 86 shared-host requests, waited 3.9 s, "2 not sent: no turn in time".
- grade: ok, 6.2 s; 55 shared-host requests, waited 16.5 s (longest 1.3 s).
- house: ok, 12.9 s.
- hostLocks: 34 rows, 722 requests, 1 takeover, 3 timeouts, all on query1.finance.yahoo.com (holder now lane stocks;
  the takeover was at or before 05:09:21Z, before the bets lane was stopped: see item 1).
- health jobs: amber, "lane bets's last run was stopped by the host; a shared host's lease ran out under a request 1
  time (two lanes may have overlapped); 13 host(s) reached by a step that the lane map does not list for it".
- reEnable (lanes-check, 4 windows): ok, the same held text; the stopped window was not mentioned (upgrade 12).
- Since lanes-on (2 windows): 0 failed, 0 with skips, 1 stopped by the host (bets 05:00Z), 1 lease takeover.

## Dry-run routes after deploy (read-only unless named, database window, cron secret)

- `GET /api/collect?only=weather-forward-clear&dry=1`: as in decision 1. The write (`dry=0`) is the integrator's.
- `GET /api/collect?only=audit1&family=gap`: as at 05:00Z (`mismatches []`, fields `payingNow 0`), plus
  `check.sizes: { listPays, boardPays, disagree, examples }` (expect boardPays >= listPays, as 100 contracts pay
  Kalshi's round-up once).
- `GET /api/health?detail=1`: `jobs.sinceOn.at` "2026-12-24T04:31:15.095Z", `jobs.sinceOn.lanes[stocks].failed 0`,
  `withSkips` 0 for every lane unless a step really did not run; `jobs.sinceOn.undeclaredHosts` the hosts reached since
  lanes-on only (the 13-host warning should drop to the hosts still reached; any left is a real map gap).
- `GET /api/health/daily` at its next write: `step-props-gate`, `step-props-agree`, `step-props-book` amber "stopped
  short" when their only note is Kalshi's cooling-off pause (red before); `step-crowd` still red while "Kalshi did not
  answer" notes come.
- The outside step's note (db-audit `collectorStats` or the run notes): `outside: asked about N questions ...; Kalshi
  K questions in M batched requests` with M at most ceil(tickers/60), usually 1; `/api/health?detail=1`
  `bets.picture.requests.kalshi.dayByPath["/markets?tickers"]` grows about 1 a run from the outside record instead of
  10.
- `GET /api/collect?only=lanes-check&windows=6&since=<deploy time>&takeovers=1`: as in item 1. A window the host stopped
  carries `stopped: { byHost: true, inSteps: [...], timeline: [...] }` (expect bets 2026-12-24T05:00:00Z, inSteps the
  step that was running); `leases: { takeovers: 1, timeouts: 3, baseline: 1, guardSince, hosts }`.
- Record tab and Catalysts tab on the deployed site: the Nasdaq lines in amber with the held words.

## Owner questions

1. The daily check's three Nasdaq pauses still read green "retired by rule" (health-daily.ts pauseItem, weak3's file this
   round). With your "keep holding", they should read amber "held". Confirm the amber (a held source is then amber in
   the daily check every day until api.nasdaq.com is cleared), or keep them green as a decided, quiet note.
2. The gaps list's cross figure is a one-contract order (Kalshi rounds each leg's fee up to the cent), the board's a
   100-contract order. Show one figure everywhere (which size?), or keep both with the size named? `check.sizes` says
   how many pairs flip after deploy.
3. A fresh register-wide false-discovery entry for the edge page's family (pending from audit15).

## Not verified

- Nothing here is deployed. The clear route's answer, `sinceOn`, the batched read's request count, the at-sets field
  figure and `check.sizes` are tested on made-up rows and the stored notes only.
- The kv row's exact hold (time, status, whether api.weather.gov is in it) is inferred from the daily copy and the
  step's failed note; the dry run prints it.
- The cooling-off rule changes how the collector judges its own run (ok rather than failed when the pause is the only
  failure); the run's stored `ok` for those runs changes from the next run on, which makes health's failed-run count
  fall: intended, but not observed.
- readKalshiBatch's request loop is not exercised by a test (bet-detail.server.ts imports the site's aliases); its pure
  half and the wiring are.
- The /series/* saving depends on how often the two steps' due lists overlap; dayByPath after a day will say.
- Item 1: which bets-lane step ran past the deadline at 05:00Z, and whose Yahoo lease was taken over, are not in any
  deployed route; the cause of the takeover (a release later than the lease) is inferred from the counts and times, not
  observed. The lane guard is tested on PGlite and a fake host, not on Vercel; a step left running keeps running until
  the function ends (its non-shared-host requests are not aborted), but its leases are released and the lane's row is
  written.
- Tests: see the hand-back report for the batch results.

## Ranked next-round list, by part

Edges (first)
0. After deploy, read the 05:00Z bets window's `stopped.timeline` and fix the step that ran past 270 s at its own
   deadline (the lane guard now leaves it, but the step's later work in that window is lost).
0b. host_lease keeps only the latest holder: a per-takeover row (who took whose lease, when) would make the next one
   readable without a lane note (an additive migration).

Data
1. The crowd grader's "stopped: Kalshi did not answer" (36 in 7 days) and the crowd step's "Kalshi could not be read
   for" (11): ledger.server.ts (weak3's this round) should say when the stop was the cooling-off pause, so the reader
   rule of upgrade 1 can apply; daily `step-crowd` is red on them.
2. Read `jobs.sinceOn.undeclaredHosts` after deploy: any host left is a real lane-map gap (jobs/lanes.ts).
3. The feeds lane's 04:30Z window was degraded with nothing named in its summary: name the degraded step in the lane note.
Grading
1. Read dayByPath for `/markets?tickers` and `/series/*` a day after deploy; cut the next largest named Kalshi shape.
2. The grade lane waits most on the host lock (16.7 s of 55 requests in one window): check which grader holds Yahoo.
Formulas
1. Decide the one-figure question (owner question 2) from `check.sizes`.
2. The cross pairs' live walk (`walk.pairs`, `walk.profit`) uses depth: check its fees are at the walked size, as the field now is.
Edges
1. The daily check's and the source watch's Nasdaq pauses: amber "held" (health-daily.ts pauseItem, source-watch.ts),
   once weak3 is merged; owner question 1.
2. A test across every page reader of a gated host (connections, feed cadence, source watch, daily, Record, Catalysts)
   that each says "held" for api.nasdaq.com.

## Skipped as low value

- A second clear route on /api/jobs: jobs.ts is weak3's this round, and /api/collect already carries the other
  window-only checks the integrator runs.
- Batching the bets grader's Kalshi reads further: it already asks 60 tickers a request (kalshi-grade-pace.ts).

## Changelog lines

- fix: A collector lane now finishes inside the host's time limit and always lets its hold on a shared source go, so one slow step can no longer leave other lanes waiting on a source until its hold runs out.
- fix: The lanes check now replays every source hold that one lane took over from another, and says no to switching the lanes back on while any is new.

- fix: The lanes check now names a collector lane the host stopped before it finished, and the step it stopped in, with each step's start, instead of reading it as a plain slow run.
- fix: The weather forward record can be started again: a new owner-only check shows exactly which refused host holds it before anything is cleared, and a later refusal still stops it as before.
- fix: The Nasdaq-fed records now read "held: api.nasdaq.com refused since 12-08" in amber on the Record and Catalysts tabs, as the owner decided, instead of "not grading" in red or "retired".
- fix: A grader that met an exchange's own pause after a refusal is now shown as stopped short, not failed, so the daily check no longer turns red on the site's own rule working.
- data: The health page shows the collector lanes' runs, failures, skips and unexpected hosts since the lanes were last switched on, so the fixes of 12-23 can be judged on new runs alone.
- data: The outside-sources record asks Kalshi for all of a run's questions in one request instead of one each, and a Kalshi series' fee is taken from the page already read for its rules, so fewer requests reach the exchange.
- fix: A one-winner question's figure on the gaps list is now costed at the number of sets on offer, so it shows what the depth there would really leave after fees.
- data: The gap check now counts the pairs whose one-contract and hundred-contract figures disagree, for the decision on which to show.
