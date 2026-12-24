# weak7: the weakness track, round 7 of 15 (2026-12-24 to 12-25)

Branch builder/weak7 on origin/main 73397874 (weak6 deployed: build 73397874 served at 16:00Z). Owner items A and B
(yes 2026-12-24) first; C (AAA, refused 403 since 12-05) has nothing to build and nothing was asked of it.

One registration this round (weak7-a): `2026-12-24-weak7-rain-month-normals-forward` (rain-month-v2), entered with its
expected answer, and its frozen parameters, before any v2 code, any v2 row or any NOAA normal existed.

Reads, from this Mac through the site's own read-only routes, each inside a database window (`date -u` checked right
before each call):
- 16:00Z: `/api/version`, `/api/bets14?mode=stance-ticks&dry=1`, `/api/bets14?mode=story-ticks&dry=1`.
- 16:30Z: `/api/bets14?mode=challengers&dry=1`, `/api/jobs?runs=graders`, `/api/health?detail=1`,
  `/api/bets14?mode=stance-ticks&dry=1`.
- No read after 16:30Z: the coordinator asked for the hand-back at 20:55Z, before the 01:00Z 12-25 full-day reads the
  brief set. Those reads (Pyth day, graders, first Weather/rain rows) are left to the integrator and the next round.
- GitHub, for our own repository only: failed runs since 12-23 12:00Z, every run since 11:38Z by workflow,
  `--log-failed` for the reds, the nfl-season runs' logs (counts lines), the live-check artifact of run 51618769092
  (15:51Z, build 73397874), and CI for this branch.
- GitHub, two public metadata reads for item B (no file fetched): the nflverse-data `stats_player` and `pbp` release
  assets' upload times, and the nflverse-pbp repository's run list for 12-21 to 12-23.
- No NOAA request was made from this Mac, and no NOAA documentation page was opened.

## Item A: NOAA rain normals and rain-month-v2

**The host and file (named before building).**
- Host: `www.ncei.noaa.gov`. It is not new to the site: the Weather page's temperature normals already read it
  (src/lib/outside/nbm-normals.ts normalsUrl, 10 requests and 0 refusals in the day at 16:30Z, cache hit rate 0.95).
- File: the normals service `/access/services/data/v1`, dataset `normals-daily-1991-2020`, placeholder year 2010,
  data type `MTD-PRCP-NORMAL` (the month-to-date normal rain, inches), one request per station:
  - KLAX, GHCN `USW00023174` (the id the temperature normals already use);
  - KPVD (Providence, T.F. Green), GHCN `USW00014765`.
- Exact URLs:
  - `https://www.ncei.noaa.gov/access/services/data/v1?dataset=normals-daily-1991-2020&stations=USW00023174&startDate=2010-01-01&endDate=2010-12-31&dataTypes=MTD-PRCP-NORMAL&format=json&units=standard&includeStationName=true`
  - the same with `stations=USW00014765`.

**Upgrade 1 (data): the one-time store route.**
- `/api/bets14?mode=rain-normals` (cron secret, database window; src/lib/weak7/rain-normals.server.ts).
  - Dry (the default) asks no host. It prints the host, the data type, both URLs, what is stored, whether NOAA is
    paused, and `wouldAsk`.
  - `write=1` asks NOAA once per station not yet stored, one after the other. It keeps a station only when the answer
    is a year of that station's rows (360 days or more) and the name NOAA gives contains `LOS ANGELES INTL AP` or
    `PROVIDENCE`. It stores kv `rain-normals`.
  - Once both are stored it never asks again (the 1991-2020 normals do not change).
  - A 403 or 429 stops at once and pauses NOAA reads for a day, here and for the temperature normals (kv
    weather-normals pausedAt). A pause written by either reader is honoured by both. Never retried around a refusal.
- Before: nothing the site stored covered a month's rain past the forecast grid's week. After: both stations' daily
  normals stored once, two requests in all.
- Test: src/lib/weak7/rain-v2.test.ts (fake NOAA answers, in-memory Postgres): dry asks 0; write asks 2 and stores;
  a second write asks 0; a 429 stops after 1 and pauses both keys; a temperature-page pause is honoured (0 asked); a
  wrong name or a short year is not stored.

**Upgrade 2 (model, registered): rain-month-v2.**
- File: src/lib/weak7/rain-month-v2.ts, frozen figures in src/lib/weak7/rain-v2-params.ts.
- Rest of the month ~ Gamma(k, mean = max(grid + normal, 0.02 inches)).
  - grid: the Weather Service grid's rain to its last day or the month's end (as v1).
  - normal: NOAA's normal rain for the month's days after both the grid's last day and the last day counted.
  - k = 0.6 (grid + normal)^2 / (grid^2 + normal^2): the sum of two independent Gamma(0.6) parts, matched by mean and
    variance (0.6 when either part is 0).
- With the grid reaching the month's end, normal is 0 and v2's chance equals v1's exactly (tested on three cases).
- Written beside v1 in each rain crowd row: oursRain2, rainNormal, rainGridLast, rainShape2, rainDaysLeft. They ride in
  card.rain's own entries, so ledger.server.ts (audit20's file this round) is not touched. A contract v1 is silent on
  keeps `oursRain: null` exactly as before.
- remainingInches now also returns the grid's last day (the UTC start date of its last rain slot).
- Before: v1 speaks only with 7 days or fewer left, so a month's first three weeks had no price-free chance at all.
  After: v2 speaks all month once the normals are stored.
- Judged cell (registered): rows with more than 7 days left, where v1 is silent. Expected answer: TOO FEW TO TELL;
  if counted, DID NOT PASS.
- The challengers count route adds `weak7Rain` and `weak7RainEarly` (counts only, no outcome).
- weak4's rain-month-v1 file, figures and register entry are unchanged (a test pins v1's figures and that v1 imports
  nothing of weak7).

Honest labels:
- The grid's last day is taken from its last rain slot's UTC date; a slot runs up to six hours past it.
- The normals are 30-year means: in a wet or dry year they are off by design. The shape 0.6 for the normal part is set
  a priori, not fitted.
- NOAA's answer format for MTD-PRCP-NORMAL was not seen from this Mac (no NOAA request was made). The parser follows the
  temperature reader's format (STATION, DATE "2010-MM-DD", NAME, the data type as a column). If the answer differs, the
  write stores nothing and says why; the integrator's run is what tells.

## Item B: a second NFL season build after Thursday and Monday night games

Evidence:
- nflverse's own run list: "Update PBP Related Data" at 10:00Z every day, and at 05:30Z on 12-21 and 12-22 (after the
  Sunday and Monday night games), 01:00Z on 12-21. The 12-24 release assets were uploaded at 10:01Z to 10:02Z.
- Our builds (the upkeep starts the 11:17Z build at about 11:34Z; GitHub's own scheduled start comes 6 to 9 h late, at
  17:54Z to 20:16Z). The 12-22 11:35Z build had Monday's game (newest kickoff 12-22 01:15Z, 0 finished without player
  rows), about 7 h after it ended.

**Upgrade 3 (data): `17 6 * * 2,5`, a second build at 06:17Z on Tuesdays and Fridays.**
- File: .github/workflows/nfl-season.yml, in its own commit; src/lib/workflow-schedules.ts regenerated.
- The upkeep starts it at about 06:29Z if GitHub has not, and it waits for the 06:30Z write window.
- Same host, the same four files, one more build on those two days only.
- The extra build never turns the run red:
  - a build stop there is `::warning::the extra early build stopped; the daily 11:17Z build will try`, exit 0;
  - a store answer other than 200 there is a `::warning::`;
  - the daily build is judged as before (exit 1 on a build stop or a non-200, 409 a warning).
  - Which build it is: a start before 10:00Z.
- Before: a Monday or Thursday night game was missing from the season record from about 04:30Z until about 11:35Z.
  After: from about 06:30Z, when nflverse's 05:30Z run has it. If nflverse is late, the extra build stores nothing new
  ("unchanged") and the daily build stands.

## W1: the Markets tab's 6 s settle (report only; the tabs builder owns the files)

Live check 51618769092 (15:51Z, build 73397874):
- Quiet sweep 49 of 49 clean; policy reports 0 of 49; key shots 20 of 20.
- Data-settle budget misses (4.0 s):
  | page | settled | last server calls |
  |---|---|---|
  | markets:fund | 8.1 to 8.6 s | reach syncWatch 6.9 to 7.2 s, squeeze/options chain, scanSetups |
  | markets:coin | 6.0 to 6.2 s | asset-context loadAssetContextView 3.7 s to 5.6 s, reach syncWatch 4.0 to 4.9 s |
  | markets:stock | 5.2 to 6.2 s | reach syncWatch 3.9 to 4.2 s, signals loadSignalsToday, /api/quotes |
  | markets@wide | 5.0 s | reach syncWatch 4.1 s, options chain, scanSetups |
- `reach syncWatch` is among the last calls to answer on every slow Markets page. That is the lead for the tabs builder.

No upgrade: page files are the tabs lane's.

## W2: story ticks after weak6, and exits

Reads (weak6 deployed):
- 16:00Z stance-ticks: "556 story markets in the last 26 h (0 in their entry hour, 0 of them not yet quoted); 30
  would be added; 0 due an exit quote; added by need: 0 entry, 0 exit, 30 late entry, 0 already quoted".
- 16:30Z: the same, with 561 story markets and 1 in its entry hour.
- 16:00Z story-ticks, entry coverage per story hour (quoted two-sided within an hour / story markets):
  - before 08Z 12-24: 0 or 1 an hour (23Z: 0 of 129; 05Z: 0 of 56);
  - 08Z 8 of 9; 09Z 3 of 3; 10Z 28 of 82; 12Z 3 of 3; 14Z 6 of 6; 15Z 3 of 3.
  - Whole window: 53 of 560 (weak6's 11:30Z read: 42 of 611).
- Story-market quotes per run: 27 to 31 a run from 08Z to 13Z, then 25 at most in the 14Z hour (21 of 31 two-sided) and
  8 at most in the 15Z hour (4 of 13 two-sided).

What that shows:
- The entry hour is covered now: every story hour since 12Z has every market quoted within its hour. The flow of new
  stories slowed on Christmas Eve, so there were few.
- Every free place went to "late entry" markets: under 24 h old with no two-sided quote since their story. The quotes
  stored per run fell from about 30 to 8. Only markets the exchange returns as active or open get a tick
  (bets-strategy.server.ts). So most of those 30 places went to markets that came back closed, not yet open, or
  one-sided.
- With the newest first and nothing remembered between runs, the same markets took the same places every ten minutes,
  and the older unquoted ones never rode.
- weak6's exit flag was timed from the story, while bets14's exit is the first two-sided quote from 24 h after the
  entry. And every market left the list 26 h after its story, so an entry made late had its exit left to the daily
  marks.

**Upgrade 4 (data): exits timed from the entry, kept until 26 h after it.**
- Files: src/lib/weak3/stance-ticks.ts (STANCE_MARKETS_SQL, needOf, inWindow), stance-ticks.server.ts.
- The read now finds each market's entry (its first two-sided quote since its newest story). The exit flag reads from
  24 h after that entry.
- Stories up to 50 h old are read. A market is kept when its story is in the 26 h window or its entry is.
- Before: a market whose entry came 20 h after its story was called due 4 h after the entry, and dropped from the list
  6 h after it. After: due 24 h after the entry, and kept until 26 h after it.
- A reader without the entry time keeps weak6's rule, so weak6's and weak5's tests pass unchanged.
- Test: src/lib/weak7/story-exit.test.ts.
  - Three markets: weak6 keeps 1 of 3 in the window and calls all 3 due. Now all 3 are in the window and only the one
    whose entry is 25 h old is due.
  - The store read on in-memory Postgres gives the entry's age and the exit flag from the entry.

**Upgrade 5 (data): a market that keeps coming back without a two-sided quote gives its place up.**
- Files: stance-ticks.ts (nextMisses, the sort); bets-strategy.server.ts writes kv `stance-ticks-misses` (one write a
  run, only when story markets rode and the request was answered); stance-ticks.server.ts reads it.
- Within a need, fewer misses ride first. A two-sided answer clears a market's misses; entries not asked for 50 h are
  dropped.
- Before: 40 unquoted markets, 30 places, the newest 30 never answer: weak6 asks the same 30 every run, and the other
  10 never ride. After: run 2 asks the 10 first.
- A request with no answer (paused, out of time, an error) counts no miss (tested with a 500).
- Same requests, same places, same hosts. One kv read and one kv write a run.

**Upgrade 6 (feature): the dry notes say both.**
- stance-ticks: "N past 26 h kept for an exit from their entry" and "N came back without a two-sided quote before (n of
  them added again)", only when there are any. The "N story markets in the last 26 h" figure counts only the 26 h ones.
- story-ticks adds exits for the last 50 h, per venue: entered; due an exit; with one; how many due exits fall past the
  26 h story window; and how many of those have one. This is the count weak6 asked for. Test on in-memory Postgres:
  4 entered, 3 due, 2 with one, 2 past the window, 1 of them with one.

Not changed: Polymarket has 0 story markets in 26 h (no Polymarket stance row in the window). So its 30 free places carry
nothing. Why the stance scorer has no Polymarket rows is outside this round's files.

Left: read stance-ticks and story-ticks after this deploy. "came back without a two-sided quote" and the per-run quote
count should show the places spreading; the exits line should show how many past-window exits the tick store now has.

## W3: challengers

16:30Z `/api/bets14?mode=challengers&dry=1` (counts only):

| challenger | rows | due days | first made | last made |
|---|---|---|---|---|
| weak3 Weather | 38 | 1 | 15:38Z | 16:08Z |
| weak3 Props | 78 | 5 | 07:07Z | 16:08Z |
| weak4 Props (oursInj) | 52 | 4 | 08:37Z | 16:08Z |
| weak4 Props, changed by the injury report | 2 | 1 | 08:37Z | 14:08Z |
| weak4 Weather, gas, rain | 0 | 0 | | |

- weak3 Weather's first rows came at 15:38Z, earlier than weak5 traced (a new ticker day's first write).
- weak4 Weather 0 is its local-hour rule (15:38Z is 10:38 in New York). First rows expected about 00:10Z 12-25.
- Rain v1 0 is expected: through 12-23, 8 days are left. It speaks from the first build that counts 12-24.
- Gas 0: AAA is refused (item C) and EIA is paused (owner 12-24).
- Not read: the 00:30Z 12-25 rows (hand-back came first).

## W4: Pyth

16:30Z `/api/health?detail=1`, pyth.dourolabs.app (caller api:pyth-token only): last hour 9, last day 328. That compares
with 44 to 52 an hour and 443 to 458 a day before weak5 (weak6's reads).
- At 9 an hour a day would be about 216, still over the 150 target. The 328 includes the morning before 11:00Z.
- The full-day read after 11:00Z 12-25 is not done (hand-back first).
- Seen: Pyth Pro's REST host (pyth-lazer-0.dourolabs.app) refused 5 of 5 in the day, and health says Pyth Pro has
  refused for 10 days (last answer 12-14 11:43Z). So the 328 tokens a day may feed a stream that is refused too.
  No key shot shows a Pyth socket (the live check holds it, by weak5's design, so that is not proof).
- Owner decisions on Pyth are pending; nothing changed.

## W5: the Kalshi graders

16:30Z `/api/jobs?runs=graders` (48 h, 206 runs):

| grader | clean | waits | followed | faults |
|---|---|---|---|---|
| grade crowd | 70 | 0 | 0 | 36 (last 06:39Z 12-24) |
| grade props book | 86 | 16 | 0 | 0 |
| grade props agree | 90 | 16 | 0 | 0 |
| props gate | 8 | 0 | 0 | 0 |

- 16 runs with two or more stops, 0 named as one wait. All 16 are before weak5. No new crowd fault since 06:39Z.
- No Kalshi stop has happened since the crowd's opt-in deployed, so "followed" cannot show yet.
- The full day after 48167bbd is not read (hand-back first).

## W6: red runs by cause

Failed runs (GitHub), 12-23 12:00Z to 16:51Z 12-24:
- 12-23: Live check 3 (12:59Z, 13:34Z, 13:58Z; 2 failing loads each), CI 2 (builder/sig2, builder/integrator); Watch
  reds at 17:08Z, 17:38Z, 19:38Z and 20:08Z.
- 12-24 before weak4's deploy: Watch reds at 00:08Z, 01:50Z, 02:08Z, 02:38Z, 03:08Z, 03:38Z, 04:08Z, 05:08Z and
  06:08Z (weak6 read these).
- 12-24 08:49Z: CI on builder/audit18 (the folder-listing test; weak6's finder now lists it).
- 12-24 since 11:00Z (300 runs from 11:38Z, in 39 workflows):
  - Watch 11:38Z. The bets lane answered HTTP 207 and the Watch takes only 200 or 409. The lane's note was "left for
    later (exchange refused)" from the outside marks, read as failed. audit20 fixes that reading this round (its
    commit "the outside marks' 'left for later (exchange refused)' reads as the exchange's pause"), in files that are
    audit20's.
  - Live check 14:16Z. One failing load: markets:coin@phone, page error "Minified React error #418", an HTML text
    mismatch at hydration. The next 9 live checks were green. A one-off, so far, on one page and one width.
- Local only (not CI): one batch of my clock-ahead run failed once, in src/lib/jobs/host-lease.test.ts ("starts 143 ms
  apart"), at a machine load of about 70. It passed alone. That is a timing test under load; the file is audit20's.

No upgrade this round. Both causes are in other lanes' files (audit20's lane verdict, the coin page).


## Checks

- Tests, in batches of 5, normally and with scripts/clock-ahead.mjs (absolute import paths), NODE_OPTIONS with
  scripts/no-real-fetch.mjs:
  - Item B alone: 192 files (the finder's list), 39 batches. Normal: 1,070 passed, 0 failed. Clock ahead: 1,068
    passed, 2 failed. The two were test-list (fixed when weak7-suite listed the new file) and host-lease (timing under
    load; passed alone).
  - The whole branch before the exits count: 455 files (the finder's list), 91 batches. Normal: 3,271 passed, 0
    failed. Clock ahead: 3,271 passed, 0 failed.
  - After the last two commits: 12 files, 3 batches, 85 passed, 0 failed, both modes.
- After the rebase onto dfd25842 (models1, sig7, audit20, e2e1 merged): 51 files (the tests naming each changed file, the ledger and list tests, fetch-guard, weak7-suite), 11 batches, 370 passed, 0 failed, normally and clock ahead. CI on the rebased head: see the hand-back report.
- narrow-tsc: exit 0 (all changed TypeScript files; one earlier exit 2 on the test's union type, fixed).
- CI for the branch: run 51628694667, success.
- fetch-guard passes. No outside host was contacted from this Mac except our own site's routes and GitHub's API.

## Dry-run routes (for the integrator)

- `/api/bets14?mode=rain-normals` (dry): should print `ok: true, dry: true, asked: 0, wouldAsk: 2`, host
  www.ncei.noaa.gov, dataType MTD-PRCP-NORMAL, both stations with `stored: false` and their URLs, `paused: null`, and
  the note "Dry: nothing asked. With write=1 inside the window, one request each for KLAX and KPVD."
- `/api/bets14?mode=rain-normals&write=1` (once, inside a window): should print `ok: true, asked: 2, stored: 2`, each
  station with `days` 365 or 366, a NOAA name containing LOS ANGELES INTL AP / PROVIDENCE, and `monthTotals`. Expect,
  from memory of the published 1991-2020 normals (ranges, not figures to trust): KLAX December about 2.0 to 2.5
  inches and January about 2.5 to 3.2; KPVD December about 4.0 to 4.8 and January about 3.4 to 4.2. KLAX's June to
  August under 0.1 each. A second call: `asked: 0`,
  "Both stations already stored; nothing asked."
- `/api/bets14?mode=challengers&dry=1`: after the first rain board build with normals stored, `weak7Rain.rows` > 0. In
  December's last week also `weak4Rain.rows` > 0. `weak7RainEarly` fills from January 1.
- `/api/bets14?mode=stance-ticks&dry=1` and `/api/bets14?mode=story-ticks&dry=1`: the new clauses above.

## Owner questions

None new. Standing: weak6's nasdaqtrader question (audit20 built its clear route under the owner's yes).

## Not verified

- NOAA's real answer to MTD-PRCP-NORMAL (format, units, the names): only the integrator's write shows it.
- v2's first rows: they need the normals stored and a rain board build.
- The 06:17Z NFL build: first due Friday 12-25 06:17Z after the deploy; nflverse may run at a different time on a
  holiday.
- Upgrades 4 to 6 on the deployed site.

## Skipped (low value this round)

- C (AAA): refused since 12-05; never asked again.
- A Saturday NFL extra build (weeks 16 to 18 have Saturday games): the owner's yes named Thursday and Monday only.
- Widening the stance-ticks places past 30 or asking Polymarket for story markets: no Polymarket story market exists.

## Next round (ranked)

1. The full-day reads this round could not do (after 01:00Z / 11:00Z 12-25): Pyth day count; runs=graders;
   challengers (weak4 Weather, rain v1, v2 once the normals are stored).
2. Run `/api/bets14?mode=rain-normals` dry, then `write=1` once; check names and month totals; then the first v2 rows.
3. W2 after deploy: stance-ticks ("came back without a two-sided quote", places spread) and story-ticks (quotes a run
   back near 30; the exits line).
4. W4: if Pyth Pro's stream is refused like its REST host, minting 300+ tokens a day buys nothing. Put that to the
   owner with the live-check evidence.
5. W6: the React #418 hydration error on markets:coin@phone, if it recurs (the tabs builder's files).
6. W1: reach syncWatch as the last call on the slow Markets pages (the tabs lane).

## Changelog lines

- data: The site now has a one-time route that stores NOAA's 30-year normal rain for Los Angeles airport and Providence, so the monthly rain questions can be read against a normal month and not only the next week's forecast.
- model: A second version of our own monthly rain chance adds the normal rain for the days past the forecast, so it can give a price-free chance before a month's last week; the first version is unchanged and the new one is judged on its own record.
- data: The NFL season record is now built a second time early on Tuesday and Friday mornings, so a Monday or Thursday night game reaches the Props board about five hours sooner.
- data: The story-market quotes now time a recorded trade's closing price from its entry, as the trade record does, and keep the market listed until that closing price is due, so late entries no longer lose their closing quote.
- data: A story market that keeps coming back from the exchange without a two-sided quote now gives its place to the next market, so the free places stop going to the same closed or one-sided markets every ten minutes.
- feature: The read-only story-market counts now say how many recorded entries have their closing quote, inside and past the one-day window, and how many places went to markets that came back empty before.
