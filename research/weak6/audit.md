# weak6: the weakness track, round 6 of 15 (2026-12-24)

Branch builder/weak6 on origin/main 48167bbd (weak5 and its crowd-grader opt-in; weak5 deployed by 11:03Z). No registration this round:
nothing here writes a new scored record or changes how one is scored, so there is no weak6-a.

Reads, from this Mac through the site's own read-only routes, each inside a database window (`date -u` checked right
before each call):
- 10:37Z (build 40808991, before weak5): `/api/health?detail=1`, `/api/jobs?runs=failures`,
  `/api/bets14?mode=stance-ticks&dry=1`, `/api/bets14?mode=challengers&dry=1`, `/api/collect?only=lanes-check&windows=6`.
- 11:00Z: `/api/collect?only=lanes-check&windows=6&since=2026-12-24T10:02:00Z&takeovers=7`, `/api/jobs?runs=failures`.
- 11:03Z (weak5 deployed): `/api/bets14?mode=story-ticks&dry=1`, `/api/jobs?runs=graders`,
  `/api/bets14?mode=stance-ticks&dry=1`, `/api/health?detail=1`.
- 11:30Z: `/api/bets14?mode=story-ticks&dry=1`, `/api/bets14?mode=stance-ticks&dry=1`.
- CI for this branch: run 51573585054, success.
- Live checks 51561026746 (10:14Z, build db41c4c0) and 51565764111 (10:43Z, build 40808991): their CI artifacts.
- GitHub: failed runs since 12-23 12:00Z, every run since 06:30Z by workflow, and `--log-failed` once for the one red.

## W1: the weather-pick shot and the "slow" wording

Audited: the two newest live checks.
- 51561026746 (db41c4c0): key shots 20 of 20, the weather-pick shot drawn at both widths (Miami's card: crowd pick
  85-86°F at 71%, our pick 83-84°F at 36%, "Pick with the better record" naming the crowd's). Quiet sweep 49 of 49
  clean. Policy reports 0 of 49.
- 51565764111 (40808991, tabs39): quiet sweep 48 of 49. The one problem is the Markets tab, worded as tabs38 meant:
  "slow in the quiet view: 157 characters in main at first, 9364 after 4 s". That page's data settles after 6.0 to
  6.1 s in the performance table too, so the wording tells a slow page from a blank one as designed.

No upgrade of mine: both items read as intended, and the page files are tabs40's this round.

Left: the Markets tab's 6 s settle (a page change, tabs' lane).

## W2: story ticks after weak5's order change

Read `/api/bets14?mode=story-ticks&dry=1` at 11:03Z (weak5 deployed):
- Story-market quotes per run: 3 a run on 12-23, 1 a run 00Z-07Z on 12-24, then 27 to 31 a run from 08Z (stance ticks
  turned on at about 08:26Z). Ceiling 1,410 in 47 runs at 30 free places a run; 235 written.
- Fast-entry coverage (two-sided quote within an hour of the first story), per story hour: before 08Z 0 or 1 a
  hour (e.g. 23Z: 0 of 126; 05Z: 0 of 54); 08Z: 8 of 9; 09Z: 3 of 3. Whole window: 14 of 529.
- weak5's order itself (entry-hour unquoted first) has had no full hour since its deploy yet; 10Z and later are not
  counted until an hour has passed.

`/api/bets14?mode=stance-ticks&dry=1`: 10:37Z "400 story markets (88 in their entry hour)"; 11:04Z "400 story markets
(93 in their entry hour, 63 of them not yet quoted); 30 would be added (30 in their entry hour)". Polymarket 0, and the
story-ticks read has no Polymarket story market at all in 26 h.

11:30Z re-read (weak5 deployed about 30 minutes):
- story-ticks: the 10Z story hour has 28 of 82 story markets quoted within the hour (34%), against 0 or 1 an hour
  before 08Z. Whole window: 42 of 611 (it was 14 of 529 at 11:03Z).
- stance-ticks: "400 story markets (5 in their entry hour, 0 of them not yet quoted); 30 would be added (5 in their
  entry hour)". So 25 places that run went to the rest of the window, newest first, quoted or not. Upgrade 2 below
  gives those places to exits due and to markets still without a quote.

Two faults found in the candidate list:
- The 400 was the cap, not the count. One `limit 400` covered both venues. The story-ticks read counts 529 Kalshi
  story markets in the 26 h, so the newest-first cap cut the oldest 129: exactly the markets 24 to 26 h on, the only
  ones that can be due an exit quote.
- With 88 to 93 markets in their entry hour and 30 places, weak5's order gave every place to the entry hour, quoted or
  not. A market already quoted gains nothing from another quote until its exit is due; a market due its exit
  (bets14's exit is the first two-sided quote from 24 h after entry) or still without any quote (bets14 enters up to
  24 h after the story) never rode.

**Upgrade 1 (data): each venue reads its own newest 1,000 story markets.**
- File: src/lib/weak3/stance-ticks.ts STANCE_MARKETS_SQL (row_number per venue), STORY_MARKETS_PER_VENUE.
- Before: one cap of 400 for both venues: 400 Kalshi, and a Polymarket story market read only if newer than Kalshi's
  400th. After: up to 1,000 a venue; today's 529 Kalshi all read.
- Cost: two index reads of bet_ticks per row; no request to any host.
- Test: src/lib/weak6/story-cap.test.ts. On the same in-memory Postgres, weak5's SQL (kept in the test) reads 400
  Kalshi and 0 Polymarket; the new one reads 1,000 and 3, and every one of the old 400.

**Upgrade 2 (data): free places go by what each market needs.**
- Files: src/lib/weak3/stance-ticks.ts needOf, fillFreePlaces; STANCE_MARKETS_SQL's new `exit_quoted` flag (a two-sided
  tick from 24 h after the story); stance-ticks.server.ts reads it.
- Order now: (0) entry hour, no quote since the story; (1) quoted, 24 h or more on, no quote yet from 24 h after the
  story, oldest first; (2) under 24 h, no quote since the story; (3) the rest, entry hour first, newest first.
- Before (weak5): entry hour first, quoted or not; the rest newest first. After: a market already quoted and not due
  an exit waits for those.
- Same requests and places; a reader without the flags keeps weak4's order exactly.
- Tests: story-cap.test.ts. With four places and eight candidates, weak5's sort (copied into the test) gives
  ENTRY-NONE, ENTRY-QUOTED, HOLD-QUOTED, LATE-NONE (no exit rides, a quoted market takes a place); the new order gives
  ENTRY-NONE, EXIT-DUE-OLD, EXIT-DUE-NEW, LATE-NONE. The store read flags an exit only from a two-sided tick 24 h after
  the story. weak5's story-order test now expects the late unquoted market first (its old expectation is noted beside
  it).
- Honest label: the exit flag times from the story, not from the entry quote. A tick between story+24 h and
  entry+24 h counts as the exit there but not in bets14's scorer. The window still ends at 26 h, so exits past it rely
  on the daily marks (bets.server.ts markBets: the 3,000 most-traded open bets a venue, once a day).

**Upgrade 3 (feature): the stance-ticks dry note gives the real count and the places by need.**
- When the cap cut the list: "the newest 400 of 529 story markets". Plus "N due an exit quote; added by need: a entry,
  b exit, c late entry, d already quoted". The old words stay when nothing was cut and the flags are unknown, so
  weak3's and weak5's note tests pass unchanged.

Left: read stance-ticks and story-ticks after this deploy; the "added by need" line says whether exits now ride. Count
how many exits the 26 h window misses that the daily marks do not cover.

## W3: Weather challengers, the spelling question

`/api/bets14?mode=challengers&dry=1` at 10:37Z, counts only:

| challenger | rows | due days | last made |
|---|---|---|---|
| weak3 Props | 60 | 5 | 10:08Z |
| weak4 Props (oursInj) | 35 | 4 | 10:08Z |
| weak4 Props, changed by the injury report | 1 | 1 | 08:37Z |
| weak3 Weather, weak4 Weather, gas, rain | 0 | 0 | |

Weather 0 is expected until the first run of 12-25 (about 00:10Z), as weak5 traced. Not readable this round.

Seen in health: "Weather forecast readers: paused itself 26 hours ago (until a person clears it)" (kv
weather-forward-refusals). It holds the weather forward record and the NFL weather reader. It does not hold the board's
three-model blend that the Weather challengers read (the weather-pick shot shows a fresh 12-24 blend). audit17 built
its clear route under the owner's yes. Lifting holds is the integrator's call, so it is listed, not touched.

The spelling question (weak5): does the Props board's one-way lookup miss a team the scoreboard spells WAS, LA or LVR?
- The scoreboard side is the nflverse schedule (nfl-slate.ts seasonAbbr) and the season record
  (scripts/nfl-season-lib.mjs seasonTeam). Both pass every team through the same map, LA to LAR and WAS to WSH.
  nflverse writes the Raiders LV and the Jaguars JAX.
- So every scoreboard spelling that has a second form comes out as JAX, WSH, LAR or LV: the four keys the one-way
  lookup knows. WAS, LA, LVR and JAC never come out.
- The committed season file (data/nfl-2026.json) holds the same 32 codes.
- Answer: 0 of 32 teams miss.

**Upgrade 4 (fix): a guard that keeps it 0.**
- File: src/lib/weak6/team-spellings-guard.test.ts. It checks three things:
  - the schedule and the season builder spell all 32 nflverse codes alike;
  - no paired spelling comes out without its second form;
  - the committed season file holds only codes the scoreboard side writes.
- Before: three maps (two seasonAbbr copies and team-spellings.ts) agreed only by accident, and nothing would catch a
  drift that silently dropped a game from the Props board. After: a drift fails this test.

Left: the first Weather challenger rows (after 00:10Z 12-25).

## W4: Pyth, and a new pause

Pyth (pyth.dourolabs.app, caller api:pyth-token only):

| read | last hour | last day |
|---|---|---|
| 10:36Z (before weak5) | 52 | 443 |
| 11:04Z (weak5 just deployed) | 44 | 458 |

weak5's live-check hold and shared feed list went live at about 11:00Z, so no day after it can be read yet. Target under
150 a day: not judgeable this round. The 10:43Z live check (build 40808991) was the last one without the hold.

New loss today: www.nasdaqtrader.com paused itself at 06:07Z ("answered with a web page"). It had 45 requests and 1
failure in the day. It feeds the listings (symbol directory) and halts steps, and every stocks lane since says
"stopped short: listings ..., halts ...". It is not on the refused-hosts list.
- What is lost: new halts and listing changes since 06:07Z. The stored directory and stored halts stay on screen.
- Lawful replacement: none already stored for halts; the listing directory keeps its last copy. A new host would need
  the owner.
- Whether to clear the pause (it may have been a maintenance page) is the integrator's call; I did not touch it.

No upgrade this round.

Left: the Pyth day count a full day after 11:00Z; the nasdaqtrader pause.

## W5: the Kalshi graders

`/api/jobs?runs=graders` at 11:04Z (48 h, 151 runs), the baseline weak5's route gives:

| grader | clean | waits | followed | faults |
|---|---|---|---|---|
| grade crowd | 68 | 0 | 0 | 37 (last 06:39Z 12-24) |
| grade props book | 84 | 16 | 0 | 0 |
| grade props agree | 88 | 16 | 0 | 1 (12-22) |
| props gate | 8 | 0 | 0 | 0 |

- 16 runs had two or more graders stopped on Kalshi; 0 of them were named as one wait (all before weak5).
- `/api/jobs?runs=failures`: the newest new-reason failure is still 06:39:17Z (crowd), at both 10:36Z and 11:00Z.
- The crowd grader's opt-in reached main at 48167bbd after this read, so the crowd's first shared waits come with
  the next deploy.

No upgrade: there is nothing to change until a day of runs under the shared wait has been read.

Left: read runs=graders after a day with the crowd opt-in deployed. "followed" should appear, and "named as one wait"
should cover the multi-stop runs.

## W6: red runs by cause; lane notes

Failed runs since weak4's deploy:
- 9 Watch reds on 12-24, the last at 06:08Z, all before weak4's deploy.
- Since 06:30Z: 210 runs in 17 workflows, 1 red. CI 23 runs, 1 failed; Watch 9, Live check 12 (6 skipped), Bets
  grading 9, all green.
- The one red: CI on builder/audit18, 08:49Z. src/lib/data-status/registry.test.ts ("every table a migration creates
  is a dataset or a named bookkeeping table"). The test reads migrations/ by listing the folder, so no test named the
  new migration 0353, and the builder did not run it. audit18 fixed it in ffc56b06.

Lanes, back on since 10:02Z (`lanes-check since=10:02Z`, 11:00Z):
- reEnable ok: "no lane window would fail under today's rule"; no new lease takeover (7 on record, all from the
  stopped 05:00Z run).
- 10:00Z and 10:30Z windows:
  - bets degraded, 32 s and 93 s: bet news cut short by its share of time; nfl role news stopped (news.google.com
    paused since 12-22, a 429).
  - feeds degraded, 44 s and 39 s: EIA paused; market-wide feeds partial.
  - stocks degraded, 82 s and 81 s: nasdaqtrader paused since 06:07Z, marketstack paused.
  - grade ok (4 s, 3 s); house ok.
- Nothing failed. Every degraded note names a pause or a share of time.

**Upgrade 5 (fix): a finder for the tests a branch must run.**
- Files: scripts/related-tests-lib.mjs, scripts/related-tests.mjs; scripts/hooks/pre-push prints the count.
- `node scripts/related-tests.mjs [--why]` lists, for each changed file, the tests that:
  - name it (path, file name or import stem);
  - list its folder (a readdir or glob of a path ending in that folder);
  - one hop further, the tests of the source files that import it.
  It adds the always-run tests the briefs name (test-list, test-figures, the ledger tests, scripts/*.test.mjs).
- Before: builders picked "every test that greps or imports a file you change" from memory, and audit18 missed the
  one that lists a folder. After, replayed on audit18's commit 21e2518c (19 files): the finder lists
  data-status/registry.test.ts (118 direct, 292 with the one hop).
- On this branch it also found weak5/story-ticks.test.ts, bets-strategy.server.test.ts and the bets14 tests, which
  read stance-ticks.ts only through an importer.
- Test: scripts/related-tests-lib.test.mjs (8 cases, the audit18 shape included). It reads git and files only; it runs
  no test and asks no host.

Left: the 7 type-error reds of 12-22/12-23 still depend on builders running narrow-tsc. The hook is opt-in, since it
writes git config.

## Checks

- Tests, in batches of 5, normally and with scripts/clock-ahead.mjs (absolute import paths): 184 files (the finder's
  list, the importers' tests, every scripts/*.test.mjs with fetch-guard, test-list, test-figures, the ledger tests).
  Normal: 37 batches, 993 passed, 0 failed. Clock ahead: 37 batches, 993 passed, 0 failed.
- narrow-tsc: exit 0 on the five changed TypeScript files.
- No outside host was contacted except our own site's read-only routes and GitHub's API for our own runs. No request
  rate is raised: upgrades 1 to 3 change only which already-sent places carry which markets, and add database reads.

## Dry-run routes (for the integrator)

- `/api/bets14?mode=stance-ticks&dry=1`: now "the newest N of M story markets" when cut, and "added by need: entry,
  exit, late entry, already quoted".
- `/api/bets14?mode=story-ticks&dry=1` (weak5): entry coverage per hour, to compare the hours after this deploy.
- `/api/jobs?runs=graders` (weak5): after a day with the crowd opt-in.
- `/api/bets14?mode=challengers&dry=1`: after about 00:30Z 12-25, the first Weather rows.

## Owner questions

1. nasdaqtrader paused itself at 06:07Z on one web-page answer, so halts and listing changes stop until someone clears
   it. Clear it once to see whether the page was maintenance (stop again on the next refusal, as now)? Yes or no.
2. weak5's two questions stand: the second daily NFL season build, and the Pyth live-check hold.

## Not verified

- Nothing of weak6 is deployed. Upgrades 1 and 2 need the stance-ticks note after deploy ("added by need") and the
  story-ticks coverage over the hours after it.
- Whether the exits that now ride become graded exits in bets14's forward record (its scorer times the exit from the
  entry quote).
- weak5's order and Pyth cut: no full hour or day since its deploy.
- The Weather challengers' first rows.

## Skipped (low value this round)

- Widening the story window past 26 h to cover the whole 24-48 h exit window: with 30 places a run it would add more
  waiting markets than places; the daily marks already cover the most-traded ones. Measure first (next round).
- A browser-side Pyth token cache: mints are per server instance; wait for the day count.

## Ranked next round

- W2:
  1. stance-ticks "added by need" and story-ticks coverage after this deploy.
  2. Count the exits past 26 h that the daily marks miss.
- W4:
  1. The Pyth day count a day after 11:00Z 12-24 (target under 150).
  2. The nasdaqtrader pause (owner question 1).
- W5:
  1. runs=graders a day after the crowd opt-in deploys.
- W3:
  1. The Weather challengers' first rows (after 00:30Z 12-25).
  2. The weather forward hold (audit17's clear route).
- W6:
  1. Red runs per day by cause after weak5 and weak6.
  2. Whether builders use related-tests (any red from a test it would have listed).
- W1:
  1. The Markets tab's 6 s settle in the quiet sweep (tabs' lane).

## Changelog lines

- data: The exchange quotes that carry markets named in news stories now read each exchange's own newest story markets, up to a thousand, instead of one list of four hundred shared by both, so the markets a day old that are due their closing price are no longer left out.
- data: The free places in those quotes now go first to markets that still need a price for a recorded trade: a starting price in the first hour, a closing price a day on, or a starting price within the day. Markets already priced and not yet due wait their turn, with no extra requests.
- feature: The read-only count of story-market places now gives the true number of story markets when the list was cut, and how many places went to starting prices, closing prices and markets already priced.
- fix: A test now checks that the NFL schedule, the season record and the Props board spell all 32 teams alike, so a spelling drift can no longer drop a game from the Props board without anyone noticing.
- fix: A new helper lists the tests a change must run before it is pushed, including tests that read a whole folder and tests that reach the changed file through another file, so a check like the one that failed one build today is no longer missed.
