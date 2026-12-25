# weak8: the weakness track, round 8 of 35 (2026-12-25)

Branch builder/weak8 on origin/main 68521cd7 (audit21 merged; the deployed build at 04:00Z was 458e0c57, which holds
weak7). No registration this round: nothing here scores, or changes the rule of, a registered record (weak8-a is not
delivered).

Reads, from this Mac through the site's own read-only routes, inside the 04:00Z database window (`date -u` checked by
the read script right before each call, 04:00:31Z to 04:00:48Z): `/api/version`, `/api/health?detail=1`,
`/api/bets14?mode=challengers&dry=1`, `/api/jobs?runs=graders`, `/api/bets14?mode=stance-ticks&dry=1`,
`/api/bets14?mode=story-ticks&dry=1`, `/api/jobs?runs=failures`, `/api/bets14?mode=rain-normals` (dry). The builder
was stopped by the app from about 00:55Z to 03:46Z, so the 01:00Z read the brief named became the 04:00Z read; it
covers the same full day.
GitHub, our own repository only: failed runs since 12-24 16:50Z, the 06:31Z nfl-season run's log, the Live check run list (40 runs), the live-check
artifact of run 51689189383 (00:03Z 12-25, build 7464dc05), the Watch red's log (51706910559), the nfl-season run list.
No outside host was contacted from this Mac. No NOAA, Pyth or exchange request was made.

## W1: slow pages (the Markets settle, reach syncWatch)

Live check 51689189383: 522 loads, 0 failing; data settled at the 95th percentile 3.8 s (budget 4.0 s); 19 loads over
the data budget. Slowest: options/sentiment 9.9 s wide and 9.5 s phone, live/now 5.4 s, kalshi/markets 5.3 s; Markets:
markets:stock 4.6 s, markets:coin 4.3 s, markets:fund 4.0 s, markets 4.1 s.

Finding: `reach syncWatch` is not slow. It is src/components/watch-sync.tsx's first sync, started on a 3 s timer after
every page load; it answered in 0.0 to 0.1 s on every listed load (3.5 s to 3.6 s, 3.7 s to 3.7 s, 4.3 s to 4.3 s ...).
It draws nothing. The live check's settle is the page's own calm (tabs12), so syncWatch never held a settle: it was
listed among "the last three requests to finish" on every slow load only because it fires at 3 s. weak7's lead for the
tabs lane (syncWatch as the Markets pages' last call) was this artefact. The real waits on the same rows: options/
sentiment's loadSentimentDashboardView (1.0 s to 9.3 s), kalshi/markets' mispriced loadWrongBoard (0.7 s to 4.6 s),
markets:stock's drivers loadDriversForStock (2.1 s to 3.8 s), live/now's /api/quotes.

**Upgrade 1 (fix): the settle report shows background timer calls apart.**
- File: scripts/smoke-lib.mjs (BACKGROUND_FNS, waitSummary, the report's table).
- A load's "Waited for" now lists its three latest real requests; reach syncWatch is shown after them as "background,
  draws nothing: ...", so a slow one would still be seen. Today's "last request" count skips it.
- Before (the shape of options/sentiment@wide): gauges 1.0 s to 9.3 s; syncWatch 3.7 s; props 1.5 s. After: gauges;
  props; scan; then the syncWatch line apart. On a Today load whose last request was syncWatch, lastOnToday named
  syncWatch; now it names the real one.
- Test: scripts/smoke-lib.test.mjs (a new weak8 case; the tabs12 case updated: syncWatch alone gives no "waited" entry
  and its own background line). Fails on main (3 failures in a copy of the test against main's smoke-lib.mjs: the two
  cases, plus one that needs repo files beside the copy).

#418 hydration (markets:coin@phone): not seen again. The last 40 live checks have one failure, 51602712569 at 14:16Z
12-24 (the one weak7 read). Nothing to fix.

Not fixed: options/sentiment's 9 to 10 s (src/lib/sentiment-gauges.server.ts reads eight feeds at once; one of them is
slow on a cold read). Next round: time each feed on the deployed build (they are read through their own caches).

## W2: story markets' quotes after weak7's deploy

04:00Z stance-ticks: "kalshi: 69 of 100 places used by pairs and tracked markets; 386 story markets in the last 26 h
(5 in their entry hour, 0 of them not yet quoted); 31 would be added (0 in their entry hour); 0 due an exit quote;
added by need: 0 entry, 0 exit, 31 late entry, 0 already quoted; 119 came back without a two-sided quote before (31 of
them added again)". Polymarket: 0 story markets.

04:00Z story-ticks (last 26 h): 619 story-market quotes in 48 runs (at most 32 in one run; ceiling 1,488); 145 of 381
story markets quoted two-sided within an hour of their first story. weak7's 16:00Z read: 53 of 560. Per hour:
- 22Z and 23Z 12-24: 28 and 32 a run at most (34 and 44 ticks an hour, 22 and 37 two-sided).
- 00Z to 03Z 12-25 (Christmas night, few new stories): 10, 8, 5, 5 a run at most; 20, 9, 5, 8 ticks an hour.
- Entry hours since 22Z: every story market quoted within its hour (17 of 17, 27 of 27, 6 of 6, 7 of 7, 2 of 2).
- Exits (tick store, last 50 h): 223 entered, 4 due, 2 with one; 0 due past the 26 h window. Most entries are under
  24 h old (coverage began 08Z 12-24), so the exits read is early; read it again after 12Z 12-25.

What that shows: the places did spread (145 of 381 against 53 of 560), and the entry hour is covered. But at 04:00Z
every one of the 31 free places went to a market that had come back without a two-sided quote before, and the night's
runs stored 5 to 10 story quotes. weak7 only ordered by the count of misses, so a market that had closed kept coming
back every few runs.

**Upgrade 2 (data): a story market that came back closed or settled gives its place up for good.**
- Files: src/lib/weak3/stance-ticks.ts (missWhyOf, gaveUp, nextMisses' reason, fillFreePlaces), stance-ticks.server.ts,
  src/lib/bets-strategy.server.ts (keeps each answered market as the exchange gave it).
- From the same answer the step already gets (no new request, no new host): ended (Kalshi closed, determined,
  disputed, amended, finalized, settled; Polymarket closed), not open, one-sided, or absent. Ended stays ended. A
  market absent from three answers in a row is given up too. Not open and one-sided keep weak7's order.
- Before (simulation: 50 late-entry markets, 25 closed, 31 places): weak7 gives the open markets 15, 16, 15, 16, 15,
  16 places a run. After: 15, 22, 25, 25, 25, 25 (every open market every run from the third).
- On the step with a fake Kalshi answer: the record keeps [1, ended], [1, one-sided], [1, absent], [1, not open]; the
  next run's one request leaves the closed market out and keeps the other three.
- Test: src/lib/weak8/story-places.test.ts (fails on main: the new exports are absent). weak7's tests pass unchanged
  (its two-element entries are kept when no reason is given).

**Upgrade 3 (feature): the dry note says why.**
- When the step has recorded reasons, the stance-ticks note adds "(last answer: N closed or settled, N not yet open,
  N one-sided, N not in the answer; N given up for good)". Said only when there are any, so older words stay.

## W3: challengers after the normals were stored

04:00Z challengers (counts only, no outcome read):

| challenger | rows | first made | last made |
|---|---|---|---|
| weak3 Weather | 82 | 15:38Z 12-24 | 02:38Z |
| weak3 Props | 622 | 07:07Z 12-24 | 03:38Z |
| weak4 Weather | 36 | 00:08Z | 00:08Z |
| weak4 Props | 576 | 08:37Z 12-24 | 03:38Z |
| weak4 Props, changed by the injury report | 16 | | 00:08Z |
| weak4 Gas | 1 | 00:08Z | 00:08Z |
| weak4 Rain (v1) | 0 | | |
| weak7 Rain (v2) | 4 | 00:08Z | 00:08Z |
| weak7 Rain, early (more than 7 days left) | 4 | 00:08Z | 00:08Z |
| models1 Weather | 28 | 00:08Z | 00:08Z |

- weak4 Weather's first rows came at 00:08Z, as weak7 expected.
- Rain normals stored (dry read): KLAX "LOS ANGELES INTL AP, CA US", 365 days, December 2.23 in, January 2.86 in;
  KPVD "PROVIDENCE T F GREEN AP, RI US", 365 days, December 4.65 in, January 3.96 in. Inside weak7's expected ranges.
  `wouldAsk: 0`.
- v2 spoke at the first rain build after the normals (4 rows), and all 4 are in its judged cell (more than 7 days
  left). v1 stays silent: at 00:08Z 12-25 the last day counted was 12-23, so 8 days were left (weak4 rain-month.ts
  daysLeft) and v1 speaks only with 7 or fewer. It should speak from the 12-26 00:08Z build.
- Gas 1 row with AAA refused and EIA paused: the row is weak4's own (counted only).
Nothing to fix.

## W4: Pyth

04:00Z health, pyth.dourolabs.app (caller api:pyth-token only): 383 requests in the last day, 2 in the last hour.
pyth-lazer-0.dourolabs.app: 6 of 6 refused in the day (house lane 3, sources 2, one page function 1). Health: "Pyth Pro
has refused requests for 11 days. It last answered 2026-12-14 11:43 UTC." The target (under 150 a day) is not met.

Is the stream refused too? What can be shown from here:
- The stream is on the refused host itself (src/lib/pyth-feeds.ts PYTH_STREAM_URL wss://pyth-lazer-0.dourolabs.app/
  v1/stream).
- 2026-12-19's check (scripts/health-alert-ack.json, sources:pyth-pro) found the key's entitled feed list empty and
  latest_price answering 429.
- A browser given an empty feed list subscribes to nothing: src/lib/stream-client.ts sets pythAllowed to the list,
  pythFeed then returns null for every row, and the lane goes idle without opening the socket. So while the list stays
  empty no stream is opened at all, and every token minted is unused.
- Not shown: today's entitled list (reading it asks Pyth; not done), and no server record of browser socket outcomes
  exists.
- Why 383 and not under 150: the shared token (weak3) and list (weak5) are kept in kv only inside the database window;
  outside it every fresh server instance mints its own and reads the list (two requests). The live check sends one
  real token request a run (weak5).

**Upgrade 4 (fix, off): no browser token minted while the key may read no feed.**
- Files: src/lib/pyth.server.ts (PYTH_MINT_ONLY_ENTITLED, browserSignIn), src/routes/api/pyth-token.ts.
- Off (the default, today's behaviour): the token and the list asked together.
- On: the list first; a list known to be empty answers 204 without minting (the page stays on Yahoo, as with no key);
  an unknown list or one with feeds mints as today. A renewed plan shows within the hour (the list is kept an hour).
- Expected cut, if on: one request instead of two per fresh instance outside the window, so about half of the 383.
- Test: src/lib/weak8/pyth-mint.test.ts (off asks both; on with [] asks the list only; [1, 2] and null mint).
- Nothing about Pyth changed: the flag ships off. Owner question below.

## W5: the Kalshi graders a day after 48167bbd

04:00Z `/api/jobs?runs=graders` (48 h, 311 runs):

| grader | clean | waits | followed | faults |
|---|---|---|---|---|
| grade crowd | 76 | 0 | 0 | 27 (last 06:39Z 12-24) |
| grade props book | 88 | 15 | 0 | 0 |
| grade props agree | 88 | 15 | 0 | 0 |
| props gate | 8 | 0 | 0 | 0 |

- No new crowd fault in the 21 h since 06:39Z 12-24 (weak7: 36 in 48 h; now 27 as the window rolls past them).
- 15 runs with two or more graders stopped, 0 named as one wait: all before weak5's deploy (weak7 counted 16).
- "followed" 0: the 02:09Z run met a Kalshi cool-off ("props-book partial: Kalshi is cooling off") but its crowd note
  says "no grading run to wait for", so nothing was there to follow.
Nothing to fix.

## W6: red runs by cause (12-24 16:50Z to 12-25 04:10Z)

Two failed runs on GitHub in 11 h:
- Watch 02:08Z (51706910559): the bets lane answered 207. Its stored failures (runs=failures) were exactly two
  steps: "gaps not checked: Kalshi refused a request a short while ago and is not asked again until that has cooled off,
  so the figures below are the stored ones." and the strategy step's "related check: 0 locked (Kalshi refused the live
  check; Kalshi refused the check of the fields' outcome lists)". Both are the exchange's pause (bets.server.ts: the
  guard's cool-off, and a refusal the guard then honours), the same class audit17, audit19 and audit20 cleared clause by
  clause. Replayed through main's laneVerdict: "failed", fresh = gaps, strategy.
- CI 21:12Z on builder/integrator: audit18's host-lock test (src/lib/audit18/audit18.test.ts "a run's host lock note
  names the step that held a shared host longest"), an integrator branch run; audit's lane.

Corpus (the brief's corpus-first rule): every failed-note shape in the 48 h failures read, 31 notes in 4 shapes:
grade crowd "stopped: Kalshi did not answer" 27; strategy's related check 2; gaps not checked 1; host lock 1 ("1 stale
lease let go of a stopped run, not a takeover": routine by its own words, but "stopped" is a failure word).

**Upgrade 5 (fix): the gap check's and the related check's refusal clauses read as the pause they are.**
- File: src/lib/collector-budget.ts (GUARD_COOLED, CHECK_REFUSED in pauseWords), with Polymarket's spellings.
- Before: the 02:08Z bets lane replays "failed" (Watch red, owner emailed). After: "degraded", fresh empty; with the
  crowd's "did not answer" added it still fails. Any other failure word in the same note still fails it; "Kalshi
  refused the order" still fails.

**Upgrade 6 (fix): the host lock's stale-lease note reads as routine.**
- Same file (STALE_LEASE). Before: noteState "failed". After: "ok".
- Test (both): src/lib/weak8/pause-notes.test.ts, on the corpus word for word.

04:31Z `/api/collect?only=lanes-check&windows=8` (reads only): re-enable "the back-off rule would still fire: bets
2026-12-25T02:00:00Z (bets) [bets: an exchange refused a request]". The failed step was "bets" (the exchanges' run, its
parts joined, the gap check and the strategy step among them); every other window of the 8 replays ok or degraded.

**Upgrade 7 (fix): the back-off line names a real failure, never a pause.**
- File: src/lib/jobs/lane-verdict.ts failedClause: the note goes through pauseWords before it is split, as noteState
  reads it. Before: the 02:00Z window was named by audit19's own pause clause ("an exchange refused a request": split
  from its "; ", it no longer matched audit19's pattern). After: with upgrade 5 the window replays degraded; a note
  with a real failure names that clause ("trades failed: timeout").
- Test: src/lib/weak8/pause-notes.test.ts (the bets step's joined note); audit21's failedClause tests pass unchanged.

## Item 6: the first Friday 06:17Z NFL build (weak7's item B)

Run 51740091088 (nfl-season.yml), started by the upkeep at 06:31:27Z 12-25 (GitHub's own 06:17Z start had not come):
"the extra early build"; "2026 season: 225 finished games through week 16 (newest kickoff 2026-12-25T01:15:00.000Z);
14 new, 0 changed, 0 kept from the last build; 0 finished without player rows yet"; the store answered HTTP 200
`{"ok":true,"stored":true,"why":"stored","savedAt":"2026-12-25T06:31:41.633Z"}`. Green, no warning. So Thursday
night's game (kickoff 01:15Z) is in the season record from 06:31Z, about five hours before the daily build's usual
11:35Z. Christmas did not delay nflverse's early run. Nothing to fix.

## Checks

- Tests: node scripts/related-tests.mjs listed 375 files (direct, one hop, the always-run list: test-list,
  test-figures, the test-ledger tests, scripts/*.test.mjs), 75 batches of 5, NODE_OPTIONS with
  scripts/no-real-fetch.mjs (absolute paths).
  - Normal: 2,480 passed, 0 failed.
  - Clock ahead (scripts/clock-ahead.mjs): 2,479 passed, 1 failed: src/lib/ux1.test.ts "stage B: ten years of daily
    closes replay in well under a second" took 3.3 s at a machine load of about 30. It passed alone (18 of 18). A
    timing test under load in a file this branch does not touch.
  - After the last two commits (lane-verdict, the test's types) and after the rebase onto 1702bdbd: 10 files (the
    weak8 tests, audit21, collector-budget, lanes, test-list, weak8-suite, fetch-guard, smoke-lib), 86 passed, 0
    failed, normally and clock ahead; then weak8-suite, test-list, smoke-lib and weak7's story-exit, 44 passed.
- narrow-tsc on the 10 changed TypeScript files: exit 0 (one earlier exit 2 on the story-places test's expected
  tuples, narrowed by assert.deepEqual; fixed).
- CI for the branch: run 51731426773, success.
- fetch-guard passes. No outside host was contacted from this Mac except our own site's routes and GitHub's API.

## Dry-run routes (for the integrator)

- `/api/bets14?mode=stance-ticks&dry=1`: after the first strategy runs on this build, the kalshi clause ends "... came
  back without a two-sided quote before (N of them added again) (last answer: a closed or settled, b not yet open, c
  one-sided, d not in the answer; e given up for good)". Until a run records reasons the note reads as today. Expect e
  to grow and the "added again" share to fall.
- `/api/bets14?mode=story-ticks&dry=1`: story quotes per run should rise toward the free places (31) when stories flow
  again, with the same one request a run.
- `/api/collect?only=lanes-check&windows=8` (cron secret, reads only): while the 02:00Z 12-25 bets window is among the
  windows read, it should replay `now.status: "degraded"` with `fresh: []`, and reEnable should no longer name it
  ("the back-off rule would still fire: bets 2026-12-25T02:00:00Z" goes).
- `/api/pyth-token` (same-origin): unchanged while PYTH_MINT_ONLY_ENTITLED is false.

## Owner questions

1. Pyth (evidence above): turn on PYTH_MINT_ONLY_ENTITLED? It changes nothing a visitor sees while Pyth gives the key
   no feed (no stream is opened either way) and cuts about half of the 383 Pyth requests a day; it mints again within
   the hour of a renewed plan. The standing question (renew or upgrade the plan, or drop the source) is unchanged.

## Not verified

- Upgrades 2, 3, 5, 6 on the deployed site.
- Today's Pyth entitled list (reading it asks Pyth).
- Kalshi's statuses in the tickers answer for closed markets: the reasons follow Kalshi's documented status words; if
  closed markets are left out of the answer instead, they give up as "absent" after three answers.
- The exits read: too early (4 due).

## Skipped (low value this round)

- A browser beacon of Pyth socket outcomes: the empty entitled list already says no socket is opened; a beacon would
  need a database write outside the window.
- Rewording host-lease.server.ts's note instead of the reader: the stored notes would still read failed on replay.

## Next round (ranked)

1. W2: stance-ticks' new reason clause after the deploy (how many ended, given up); story quotes per run; the exits
   read after 12Z (entries from 08Z 12-24 come due).
2. W1: options/sentiment's 9 to 10 s settle: time each of loadSentimentDashboard's eight feeds on the deployed build.
3. W3: rain v1's first rows from the 12-26 00:08Z build; v2's early cell.
4. W4: the owner's answer on PYTH_MINT_ONLY_ENTITLED; the day count after it.
5. W6: Watch reds after upgrade 5; any new failed-note shape added to the corpus test.
6. W5: graders "followed" once a Kalshi stop meets a grading run.

## Changelog lines

- fix: The live check's slow-page report no longer names the watchlist sync, a background call that draws nothing, as what a page waited for, so slow pages point at their real slow request.
- data: A story market that the exchange reports closed or settled stops taking one of the free quote places, so the places go to markets that can still be quoted.
- feature: The read-only story-market count now says why markets came back without a two-sided quote: closed, not yet open, one-sided or missing from the answer.
- fix: A collector run where Kalshi was cooling off after a refusal is now counted as cut short rather than failed, so the Watch no longer goes red on the exchange's own pause.
- fix: The shared-host lock's note about letting go of an ended run's lock is no longer read as a failure.
- fix: When a collector window does fail, the lanes check now names the clause that really failed, never an exchange's pause.
