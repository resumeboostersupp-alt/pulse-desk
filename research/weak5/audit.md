# weak5: the weakness track, round 5 of 15 (2026-12-24)

Branch builder/weak5, rebased onto origin/main 30f7fa1f (sig4-a changelog). No registration this round (nothing here
writes a new scored record or changes how one is scored), so there is no weak5-a.

Reads, all from this Mac through the site's own read-only routes, each inside a database window (`date -u` checked
right before each call):
- 09:00Z: `/api/health?detail=1`, `/api/jobs?runs=failures`, `/api/bets14?mode=challengers&dry=1`,
  `/api/bets14?mode=stance-ticks&dry=1`.
- 09:30Z: `/api/health?detail=1` (snapshot asOf 09:10Z), `/api/bets14?mode=stance-ticks&dry=1`, `/api/jobs?runs=failures`.
- Live check 51545690688 (08:28Z, build 1a02e573 = weak4 deployed): its log and its own CI artifact (key shots, quiet
  sweep, report.json).
- GitHub: the failed runs since 12-21 (58), and `--log-failed` once for each of the 13 CI reds of 12-22/12-23.

## W1: the policy reports and the quiet view

Audited: the newest live check (08:28Z, build 1a02e573, the first with weak4's package.json fix deployed).
- **Policy reports: 0 of 49 pages.** Before (05:41Z, build c925f2c1): 49 of 49. weak4's sideEffects fix is confirmed
  in the served build; nothing left to trace.
- Quiet sweep: 49 of 49 clean. Key shots: 18 of 18 ok, quiet ones clean.
- The Weather key shot (tabs38) is not in this run: tabs38 merged after 1a02e573 (main e0239900). It should appear
  in the next live check.

No upgrade of mine here: the fix was weak4's, this is its proof.

Left: read the next live check for `weather-pick` and for the quiet sweep's "slow" wording (tabs38's second look).

## W2: story ticks

Read `/api/bets14?mode=stance-ticks&dry=1`:
- 09:00Z: Kalshi 70 of 100 places used; 400 story markets in 26 h (9 in their entry hour); 30 would be added (9 in
  the entry hour). Polymarket: 0 story markets.
- 09:30Z: the same, 3 in the entry hour.
- weak4's 06:00Z read: 66 in the entry hour for 30 places, so 36 waited.

How many story ticks were written per day cannot be counted from any deployed route: bet_ticks keeps pair '' for both
tracked and story markets, and no route counts them. Built below; first read after deploy.

**Upgrade 1 (data): an entry-hour story market with no two-sided quote yet goes first.**
- File: src/lib/weak3/stance-ticks.ts fillFreePlaces, and STANCE_MARKETS_SQL with a `ticked` flag.
- Why not "stance size": a bets14 unit is the first yes/no story of the market's day. Later stories add no unit, so
  ordering by story count or stance strength adds no coverage. A fast entry needs only the first two-sided quote. A
  market already quoted since its story gains nothing from another quote in its entry hour; an unquoted one loses its
  unit if it waits past the hour.
- Before (weak4's order): the newest stories first, quoted or not.
- After: inside the entry hour, unquoted first, then newest first. Past the entry hour the order is unchanged.
- Same requests, same places. The check is a store read on bet_ticks' primary key; no exchange is asked.
- Test: src/lib/weak5/story-order.test.ts. With two free places and three entry-hour markets (two already quoted),
  weak4 took the two quoted ones; now the unquoted one rides first. With no `ticked` known, weak4's order is kept
  exactly. The store read marks a market quoted only by a two-sided tick at or after its story (a tick before the
  story and a one-sided tick do not count).
- The dry note now says how many entry-hour markets are not yet quoted ("(9 in their entry hour, N of them not yet
  quoted)"). weak3's test was updated to the new words.

**Upgrade 2 (feature): `/api/bets14?mode=story-ticks&dry=1`, counts only.**
- File: src/lib/weak5/story-ticks.server.ts.
- Per UTC hour over the last 26 h, it gives story-market quotes stored with pair '', the runs, the most in one run, and
  the ceiling (runs × today's free places).
- It also gives how many story markets got a two-sided quote within an hour of their first story (the fast-entry
  coverage weak3 measured as 30 of 4,013).
- Behind the secret and the window; refuses without dry=1; writes nothing.
- Test: src/lib/weak5/story-ticks.test.ts (PGlite, clock-relative).
- Honest label: a tracked market that a story also named is counted as a story market.

Left: read the route after deploy, then compare entry coverage before and after upgrade 1 (hours before and after the
deploy, in the same read).

## W3: price-free challengers, Props inputs, the spelling map

`/api/bets14?mode=challengers&dry=1` at 09:00Z (counts only, no outcome read):

| challenger | rows | due days | first made | last made |
|---|---|---|---|---|
| weak3 Props | 50 | 5 | 07:07Z | 08:37Z |
| weak4 Props (oursInj) | 27 | 4 | 08:37Z | 08:37Z |
| weak4 Props, changed by the injury report | 1 | 1 | 08:37Z | 08:37Z |
| weak3 Weather, weak4 Weather, gas, rain | 0 | 0 | | |

Why Weather is 0 (traced, not a fault): a crowd row is keyed (kind, ticker, UTC day) and the first write of the day
wins (ledger.server.ts writeEstimates, `on conflict do nothing`).
- Every Weather ticker for 12-25/12-26 was written by the first run of 12-24 (about 00:10Z). That was before weak3's
  06:00Z start and before weak4's 08:26Z deploy.
- So the first Weather rows of both challengers are the first run of 12-25 (about 00:10Z). At that hour the stations'
  local standard time is 16:10 to 19:10, so weak4's "local hour ≥ 15" rule can speak.
- Gas needs a KXAAAGASW rung inside its horizon. Rain speaks only in a month's last 7 days, so 0 is expected for both.

Props season record (13 to 17.5 h old, weak4): no fresher copy is stored.
- The record is built once a day by nfl-season.yml (cron 11:17Z) and read as the newest "nfl-season" snapshot.
- The age is the build's cadence, not missing data. The record lacks a game only when that game ended between 11:17Z
  and a row's write (Thursday and Monday night games until the next 11:17Z build).
- A second daily build would ask that host more often, which this round may not do. Left as an owner question.

**Upgrade 3 (fix): one team-spelling module.**
- File: src/lib/team-spellings.ts. It replaces three copies: props.functions.ts, props-book-line.ts and
  weak4/props-injury.ts.
- Before: the copies had drifted. props-book-line.ts mapped both spellings of each pair; the other two mapped only
  the scoreboard's (JAX, WSH, LAR, LV).
- After: one list of pairs, with both lookups derived from it: `spellingsBoth` for the sportsbook matcher, and
  `spellingsOneWay` for the Props board and the frozen inj-props-v1.
- Every answer is the same as before, so no Props figure, registered test or challenger row changes. Test:
  src/lib/weak5/team-spellings.test.ts checks 13 abbreviations against the old literal maps, checks that no file keeps
  its own map, and that a returned list is a copy.

Left: whether the one-way lookup ever misses a team the scoreboard spells WAS, LA or LVR needs a read of the stored
season record. Making the Props board two-way would be a separate, measured change.

## W4: Pyth requests

Read: pyth.dourolabs.app, caller api:pyth-token only.

| health snapshot | last hour | last day |
|---|---|---|
| 09:00Z read | 23 (08:00 to 09:00Z) | 373 |
| 09:10Z (09:30 read) | 46 (08:00 to 09:10Z) | 396 |

- The weak4 shared token went live at 08:26Z. The 08:00 to 09:10Z hour holds the 08:28Z live check, so no day after
  the deploy has been read yet. Target under 150 a day: not reached, not yet judgeable.
- The count covers token mints and entitled-list reads together. Both run in the same route call, one each for a
  fresh instance.

Cause found:
- The live check's report.json lists `/api/pyth-token` on all 522 page loads, plus 4 in the service-worker run.
- The check holds every outside socket (smoke.mjs routeWebSocket), so every token minted for it is never used.
- 16 live checks ran from 12-23 09:00Z to 12-24 09:00Z, each 526 loads, 4 at once, over fresh deploy instances.
- weak4 saw the hourly count jump 16 → 35 → 54 right after the weak3 deploy and its live check.

**Upgrade 4 (fix): the live check sends the token route once a run.**
- Files: scripts/pyth-token-hold.mjs, wired in scripts/smoke.mjs.
- The first `/api/pyth-token` of a run goes to the site, so a broken route still shows. Every later one is answered in
  the browser with the route's own 204 ("no token": the page stays on Yahoo, as with no key set). The run log prints
  "Pyth token route: 1 request sent to the site, N answered in the browser".
- Before: 526 token requests a run. After: 1.
- Test: scripts/pyth-token-hold.test.mjs. 526 loads give 1 site request. Only the exact same-host path is held. It is
  wired before `route.continue()`, and the note is printed.

**Upgrade 5 (fix): the entitled feed list is shared through kv in the window, as the token is.**
- File: src/lib/pyth.server.ts entitledFeedIds / sharedEntitledStore, kv `pyth-entitled-feeds`, under the same
  PYTH_SHARED_TOKEN_ON.
- Before: three fresh instances read the list three times. After: once.
- A kept list over an hour old is read again. Outside the window the store is null and the database is never imported.
- Test: src/lib/weak5/pyth-entitled.test.ts.

Left: read pyth.dourolabs.app's day count a full day after this deploy. Outside the window a fresh visitor instance
still mints its own token; that is the floor with no store outside the window.

## W5: Watch reds and the Kalshi graders

Read:
- Watch reds: the last was 06:08Z 12-24, and every Watch run from 06:38Z to 08:44Z was green.
- `/api/jobs?runs=failures` at 09:00Z and 09:30Z: the newest new-reason failure is still 06:39:17Z ("crowd graded 0;
  stopped: Kalshi did not answer"). Since weak4's deploy (08:26Z): 0 Watch reds, 0 new failures.
- Thin evidence: about two collector runs, and the lanes have been off since 08:04Z. weak4's waits are not yet proven
  under a real cool-off.

**Upgrade 6 (fix): one shared grading wait for the Kalshi graders.**
- File: src/lib/kalshi-grade-pace.ts readSettlements, sharedGradeWait.
- A cool-off already stopped later graders at once (the pacer checks pausedFor). A full queue did not: each grader
  waited its own 8 s for a turn (hostTurn) and wrote its own partial. One crowded queue cost the full grade lane up to
  16 s more and read as two or three stops.
- Now the first grader on the real reader to meet a Kalshi wait in readSettlements notes it for 270 s, one run. The
  graders after it ask nothing and write "partial: Kalshi's queue was full, met by grade crowd this run, the rest wait
  for the next run".
- A fault (5xx, timeout) is never shared. A test's fake reader neither sets nor follows the note.
- Wired for grade props book and grade props agree.
- The crowd grader lives in ledger.server.ts, which audit18 changes. Its one-line opt-in is handed over separately:
  `~/.config/pulse-desk/patches/weak5-ledger-shared-wait.patch` (applies cleanly on main db41c4c0, which has
  audit18 merged; events.test.ts and crowd-wait.test.ts pass with it).
- Before: three readSettlements calls on a full queue made 3 asks. After: 1.
- Test: src/lib/weak5/shared-wait.test.ts.

**Upgrade 7 (feature): `/api/jobs?runs=graders`, read-only.**
- File: src/lib/weak5/grader-causes.ts.
- It sorts each Kalshi grader's notes over 48 h of runs into clean, wait, followed or fault, with the last fault and
  its time. It also counts the runs where two or more graders stopped, and how many of those read as one named wait.
- This is the Watch-reds-by-cause read that weak3's failures list (failed runs only) could not give.
- Test: src/lib/weak5/grader-causes.test.ts on the stored wordings, including the 35 pre-weak4 crowd stops' shape.

Left: apply the ledger patch after audit18 merges, then read runs=graders after a day.

## W6: red runs per day by cause; the 13 CI reds of 12-22/12-23

Failed runs (gh run list -s failure, created ≥ 12-21):

| day | CI | Live check | Watch | other | total |
|---|---|---|---|---|---|
| 12-21 | 13 | 2 | 0 | 1 (Accuracy check) | 16 |
| 12-22 | 9 | 2 | 1 | 0 | 12 |
| 12-23 | 4 | 5 | 12 | 0 | 21 |
| 12-24 to 09:00Z | 0 | 0 | 9 (last 06:08Z, all before weak4's deploy) | 0 | 9 |

The 13 CI reds of 12-22/12-23, each traced from its own failed log:
- **Type errors on builder branches: 7.**
  - pipeline12 (share-census.server.ts TS2345).
  - ratings4 (screener-audit.server.ts TS2339).
  - ratings5 (survivor.ts and test-ledger.ts).
  - tabs31 (tabs31.test.ts TICK_AGE, plus the accuracy2 suite).
  - outside1 (ladder.server.test.ts readonly).
  - outside3 (edge.test.ts, record.ts).
  - audit12 (feature-gate.test.ts TS2352).
  - Every one was the full typecheck; narrow-tsc (weak1) would have caught each, since each error is in a file the
    branch changed.
- **A new advisory: 3, plus outside1 once more.** GHSA-q747-mqgr-4gh7 (better-auth, high) was published on 12-22. It
  turned red main's push at 20:42Z, sentiment6, polish1, and outside1's safety job. It is excused since then, until
  2027-03-19.
- **Tests: 3.**
  - integrator 12-22 22:04Z: test-figures named outside1's results file before it merged.
  - sig2 12-23 12:47Z: formulas2's rowOf test.
  - integrator 12-23 13:10Z: the stance-variants "file is null" test, which was not state-aware; fixed on main since.

**Upgrade 8 (fix): the dependency audit warns 14 days before an excuse ends.**
- Files: scripts/dep-audit-lib.mjs WARN_DAYS and `ending`; dep-audit.mjs prints `::warning::`.
- All four excuses end on 2027-03-19. With no warning, that day every branch's CI goes red at once, the way one
  advisory did on 12-22.
- A warning, never a failure; expiry still fails as before.
- Test: scripts/dep-audit-lib.test.mjs. 15 days out: nothing. 14 days out: named, run passes. Last day: passes. The
  day after: fails.

Left: the 7 type-error reds are builders not running narrow-tsc before pushing. There is no repo-side way to make a
builder run it without a hook, which would write git config. Keep it in every brief.

## Checks

- Tests, in batches of 5, normally and with scripts/clock-ahead.mjs:
  - On main 30f7fa1f: 212 files, 86 batches, 2,600 passed, 0 failed. They cover every scripts/*.test.mjs (fetch-guard
    included), src/lib/weak5, every test that imports or greps a changed file, test-list, test-figures, the ledger
    tests, events.test.ts and jobs/lanes.test.ts.
  - Rebased onto main db41c4c0 (audit18 merged): the 70 touched and audit18 files again, 28 batches, 1,206 passed, 0
    failed.
  - With weak5-ledger-shared-wait.patch applied on db41c4c0: events.test.ts, crowd-wait and shared-wait pass (22),
    and the first two under the clock-ahead import too (17). The patch is not in this branch.
- narrow-tsc: exit 0 on 21 files. The Pyth hold helper was also typechecked alone: exit 0.
- No outside host was contacted except our own site's read-only routes and GitHub's API for our own runs. No request
  rate is raised anywhere: upgrades 1 and 6 change only which requests go out or skip them; upgrades 4 and 5 cut
  requests.

## Dry-run routes (for the integrator)

- `/api/bets14?mode=story-ticks&dry=1` (new): story quotes per hour against the ceiling, and entry-hour coverage.
- `/api/jobs?runs=graders` (new, read-only): the Kalshi graders by cause.
- `/api/bets14?mode=stance-ticks&dry=1`: now names how many entry-hour markets are not yet quoted.
- `/api/bets14?mode=challengers&dry=1`: after about 00:10Z 12-25, Weather rows should appear for both challengers.

## Owner questions

1. Props season record: a second daily build of the NFL season record after Thursday and Monday night games would
   close the gap where a game that just ended is missing for up to about 14 h. It asks the build's host one more time
   on those days. Yes or no?
2. The live check now answers the Pyth token route in the browser after its first request each run. A token route
   that fails only under load would no longer show in the check (it still shows on the first load and in health).
   Acceptable?

## Not verified

- Nothing of weak5 is deployed.
- Upgrade 1's coverage gain needs the story-ticks route's read after deploy.
- Upgrade 4's cut needs pyth.dourolabs.app's day count a day after deploy.
- Upgrade 6 is tested on fakes; a real full queue has not been observed this round.
- The weak4 waits under a real cool-off (no Kalshi wait since the deploy).
- The Weather challengers' first rows (expected at about 00:10Z 12-25).

## Skipped (low value this round)

- A second ordering key by stance strength or story count: it adds no bets14 unit (the unit is the first story of the
  day).
- A browser-side cache of the Pyth token: the mint happens per server instance, not per page, so it would not cut
  mints.

## Ranked next round

- W2:
  1. Read story-ticks after a day: entry coverage before and after upgrade 1.
  2. If coverage stays low, the exit window (24 to 48 h after entry) is beyond STANCE_TICK_HOURS = 26; count what it
     misses.
- W4:
  1. pyth.dourolabs.app day count a full day after weak5's deploy (target under 150).
- W5:
  1. Apply weak5-ledger-shared-wait.patch after audit18.
  2. Read runs=graders: waits versus faults, runs with one named cause.
- W3:
  1. Read the challengers at 00:30Z 12-25 (Weather rows).
  2. The one-way spelling lookup's misses in the stored season record.
- W1:
  1. The Weather key shot and the quiet sweep's slow-page wording in the next live check.
- W6:
  1. Red runs per day after weak4 and weak5, by cause.

## Changelog lines

- data: The exchange quotes that carry markets named in news stories now give their free places first to markets that have no two-sided price yet since the story, so more story trades get a starting price within the hour, with no extra requests.
- feature: A new read-only count shows how many story-market prices were stored each hour against the places available, and how many story markets got a price within an hour of their first story.
- fix: The site's daily page check no longer asks for a new live-price sign-in token on every one of its five hundred page loads; it asks once a run, since the check never opens the live price connection anyway.
- fix: The list of live price feeds the site may use is now shared across its servers during the database window, so a new server no longer asks the price service for it again.
- fix: When the exchange asks the site to wait while it settles past predictions, the steps that settle the next predictions now take that wait at once and say whose it was, instead of each waiting again.
- feature: A new read-only count shows each settling step's stops in the last two days by cause: a wait, a wait it followed, or a fault.
- fix: The check of the site's software packages now warns two weeks before an accepted exception ends, so it can be weighed again before every build starts failing on the same day.
- fix: The Props pages, the sportsbook comparison and the injury-news test version now read one shared list of team spellings instead of three copies that had drifted apart; every answer is unchanged.
