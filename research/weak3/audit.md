# weak3: the weakness track, round 3 of 15 (2026-12-23)

Owner: "Can we audit every weakness you just mentioned 10 times and upgrade this each time" (15 rounds). Round 3 starts
from research/weak2/audit.md's ranked list. Everything below was read on 2026-12-23 between 13:29Z and 14:40Z. The
database was read only inside the window (13:31Z, 14:00Z and 14:3xZ), only through read-only routes (/api/bets14 with
dry=1, /api/health?detail=1, /api/collect?only=db-audit). Run logs and artifacts came from GitHub (a few dozen API
calls, one `gh run view` per run). No refused host was asked, no request rate went up, no order or size was given,
and nothing was spent. No registration this round, so there is no weak3-a.

Order of value: W1 (one report on every page, and the quiet cookie still doubled) > W2 (the forward records start
tomorrow and could only come out TOO FEW TO TELL) > W5 (the 13:10Z CI red was a results-null test) > W3 (why Economy
grades so few rows) > W4 (owner switch; the mint fix is built but off) > W6.

## W1 Visibility

**Audited.** This is the first quiet sweep (live check 51338110528, 12:59Z, on eeb557b4; artifact in weak3-data, not
in the repo). **49 of 49 pages were clean in the quiet view.** No outside host, no socket, the note and the site-only
policy were on every page. The thinnest page was Desk at 819 characters in `main`, and the blank line is 200. All 18
key shots were photographed (weak2's first run: 16 of 18, both bet-panel shots missed). The check itself was red on
two records, `changelog@phone` and `@wide`. weak2's own changelog line has `"Infinity"` in quotation marks, and the
text rule read that as a broken number. tabs36 owns scripts/smoke-lib.mjs and has fixed it on its branch (366e02ce),
so I left that file alone. Each of the 49 quiet pages carried exactly one policy report: "Evaluating a string as
JavaScript violates ... 'unsafe-eval'". At 13:30Z I curled the deployed `?quiet=1` answer. It **still carried two
`set-cookie: pd_quiet=1` lines** after weak2's fix had deployed.

**Upgrades.**
1. *The eval report is traced and removed.* Source: zod v4's object schemas check whether eval is allowed when they
   are built (`allowsEval` in zod/v4/core/util.js calls `new F("")` inside a try). The page builds schemas at load
   (src/lib/preview-host-bridge.ts, imported by __root). zod's own comment says strict policies report the caught
   call. Fix: src/lib/zod-jitless.ts sets `config({ jitless: true })` and is the first import in src/router.tsx.
   Before: every page reported once (49 of 49). After: building and parsing a schema makes **0** Function-constructor
   calls. The positive control, without the import, makes at least 1. Both run in their own processes
   (src/lib/weak3/zod-jitless.test.ts). The first live sweep after deploy should say "Policy reports: 0 of 49 pages".
2. *One quiet cookie, root cause.* weak2 de-duplicated within one Headers object. The middleware
   (server/middleware/family-gate.ts) sets the cookie on the event's headers before the handler and again on the
   handler's own Response. h3 then merges the event's headers into that Response and *appends* set-cookie
   (h3 2.0.1-rc.22, dist/h3.mjs prepareResponse/mergeHeaders). That makes two Headers objects and two cookies.
   applyQuietView now takes the headers that will be merged in (`alsoSentWith`), and the middleware passes
   `event.res.headers`. Before: the test, using h3's merge rule, reproduces the deployed answer (2 cookies). After: 1
   cookie, 1 site-only policy, `private, no-store` (src/lib/weak3/quiet-cookie-merge.test.ts, 5 cases).
3. *The sweep names each report's source.* scripts/quiet-sweep.mjs keeps the console message's script and line with
   each report. The summary gains "Policy reports: N of 49 pages (eval from index-….js ×N; …)" (policyReports in
   scripts/quiet-sweep-lib.mjs). Old string records count as "(no location)". A report never makes a page dirty.
   Before: one untraced count per page. After: counts by kind and by script.

**Honestly left.** The zod fix is checked in Node only. The browser proof is the next sweep's "Policy reports" line.
If a report remains, the line names its script. The 49-page sweep found nothing to fix on any page. Every flag was
"clean", so the only W1 page fault this round was the changelog false alarm, which belongs to tabs36.

## W2 No edges

**Audited.** Why only 30 of 4,013 stance units have a two-sided tick within an hour. bet_ticks is written by a single
step, collectStrategy (src/lib/bets-strategy.server.ts), every 10 minutes. It quotes only the gap scanner's strict
pairs (at most PAIRS_PER_RUN = 60) and the day's tracked markets (TRACKED_PER_VENUE = 10). The markets the bet stories
name are never quoted, so a story market gets a tick only when it happens to be a pair or a tracked market. **This is
a coverage gap by construction, not a fault.** Each run already sends one quote request per exchange with room for
100 markets (Kalshi `tickers=`, Polymarket gamma `id=`, `.slice(0, 100)`), and at most 70 places are used. So at
least 30 places per exchange per run are free.

Maker-entry dry run (13:31Z, in the window): 7,320 stances, 4,013 units (Kalshi 3,912), 1,001 events; 30 units
(Kalshi 23) have a tick to post at within 60 minutes; **9 units (Kalshi 9) have any tape print in the 24 hours
after**. The bar needs 60 events in each half, so the maker history is bound to be TOO FEW TO TELL. **I did not
score it**, as the brief says. Fast-entry history was scored by the integrator: TOO FEW TO TELL (Kalshi 20 trades on
9 events).

**Upgrades.**
4. *The story markets ride in the free places of the existing quote requests* (src/lib/weak3/stance-ticks.ts, wired
   into collectStrategy). Markets in their entry hour go first, newest story first, then the rest of a 26-hour window.
   Pairs and tracked markets are never displaced, and closed markets are left out. Nothing is added to a request that
   would not be sent anyway. No trade tape is read for a story market (a tape costs one request per market). The
   switch is `STANCE_TICKS_ON = false`, which keeps today's behaviour; the integrator turns it on in a one-line commit.
   Before: a story market is quoted only by chance (30 of 4,013 units within an hour). After, switched on: a market
   named while places are free is quoted at the next run, at most 10 minutes later. The test checks it on a PGlite
   copy of the schema. Off, the story market is not quoted and the URLs are unchanged. On, it is in the same single
   Kalshi request (`tickers=KXTRACK-1,KXSTORY-1`), the run makes the same number of requests (`seen.length` equal to
   the off run's), no tape is asked for it, and it gets its tick with `pair = ''`. With no pair and no tracked market,
   no request is made for story markets alone (src/lib/weak3/stance-ticks.test.ts, 7 cases;
   src/lib/bets-strategy.server.test.ts still passes, 6 cases).
5. *A dry count before the switch.* `/api/bets14?mode=stance-ticks&dry=1` (window, secret, reads only; without dry=1
   it refuses). It says, per exchange, how many of the 100 places the pairs and tracked markets use, how many story
   markets are in the last 26 h (and how many are in their entry hour), and how many would be added.

Readers of bet_ticks that would see the extra rows: live-top's 70-minute bet movers (`src/lib/live-top.server.ts`
reads every tick) would list story markets that move. Mark-fill and forwardStatus read only markets with a tape, so
they are unchanged. bets14, fast-entry and maker-entry readers join on the story's own market, and the coverage is
the point. sentiment3/7 read ticks of the story markets, so they get more coverage. No registered pass bar changes.
The forward records (2026-12-24 to 2027-06-27) are where this counts.

**Honestly left.** The switch is off, so coverage changes only when the integrator turns it on. The maker forward
record still needs tape prints, and a tape per story market would add requests, so that stays out. No variant was
added, as the brief says.

## W3 Our bet chance worse than the price

**Audited.** (a) Weather input age and per-row priceAt: the first rows that carry them are written at the 2026-12-24
00:00Z daily ledger (priceAt deployed with weak2-b at about 12:59Z on 12-23), so there is nothing to re-read yet.
(b) **Why Economy grades so few rows.** I read the models8 estimates copy (04:38Z, 834 Economy crowd rows):
- **525 of 834 (63%) are not due yet.** The ledger writes a row a day for each contract that closes within 45 days
  (payrolls, CPI and PCE monthly), so most rows wait for their contract to close.
- Of the 309 graded rows, **249 (81%) have no `ours`**. Only a source or a site model speaks for a few series:
  KXCPI, KXPCECORE, KXCPIYOY and some Fed rows. Payrolls (153 rows), core CPI YoY (134), U3 (71), gas (69), GDP (56)
  and the Fed decision (31) are mostly without a chance of ours, so they cannot be compared with the price.
- A first-day count keeps one row per contract, and each contract is logged daily until it closes.
- **A data fault:** the site's own gas model (src/lib/econ-models.server.ts gasReads) spoke on KXAAAGASW only on
  12-03 to 12-05 (5 of 74 rows) and on no row since 12-06. Its two inputs are gone. AAA's page answers the server
  with a challenge, kept as a standing refusal in kv (src/lib/outside/gas-prices.ts loadAaa, `cf-mitigated`), and EIA's
  spot page is refused 50 of 71 times a day (health 14:00Z).
So Economy's low count is mostly by design (long-dated contracts, no source) plus one data fault (gas).

**Upgrade.** None in code. A lawful gas input is an owner decision (see W4 and the owner questions), and the
substitute has to be registered first. That is in the next-round list.

**Owner decisions 2026-12-24 ("our pick needs to be unique"; Weather: "Yes, our own").** Our pick stays our own on
every page and never switches to the price.
- *Weather undone* (registration 3ac4eea1 first: 2026-12-24-weak3-weather-pick-own-amendment, after ownerdec1's
  amendment, with its ledger row). src/lib/stack.ts: SAY.Weather back to b 1 with a dated note; PRICE_PICK is now empty,
  so the score panel says "our pick" again. The Weather card's "Our pick" is our forecast's range, outlined when it
  differs from the price's range, which stays beside it. It has one line: "Our pick is our own forecast; live it has
  been less accurate than the price (Brier 0.125 vs 0.101) - we are working to improve it". Each crowd row keeps the b
  it was written with, so the day of price-following picks still counts as shown (new pick-record test). Before: the
  pick was the price's range. After: our own (stack.test.ts, 3 tests rewritten).
- *Why our own pick trails the price* (registered first, expected answer written first:
  2026-12-24-weak3-pick-gap-why-read; scripts/weak3-pick-gap.mjs on the models8 and weak2 copies, no new read):
  - Props, 2,694 rows: ours Brier 0.2108 against 0.2046 (gap 0.0062, t 2.12). **Calibration is not the problem**:
    ours 0.0024, the price 0.0032, so we are a little better calibrated. **Resolution is**: 0.0353 against 0.0419. By
    stat, receptions trail most (0.0138, t 1.72), then rushing yards (0.0067) and receiving yards (0.0030).
  - Weather, 884 rows: 0.1255 against 0.1001 (gap 0.0255, t 4.30). Resolution is 0.0163 against 0.0389 and
    calibration 0.0028 against 0.0010, so **most of the gap is resolution here too**. Every station trails, and highs
    and lows alike.
  - Lead time could not be split: every props row was written more than 48 hours before the close and every weather row
    24 to 48 hours before, so "late news" cannot be told from "model" with these rows.
  - My written expectation was wrong in two places: I expected props to be worse calibrated and weather's gap to be
    mostly calibration.
- *Challengers, price-free, forward only* (registered 0488416a before any fit, expected answers first, BH over the
  whole register, judged 2027-02-15): Weather range chances raised to one power k and renormalised per station-day;
  Props recalibrated per stat with shrinkage. Fitted on the rows already read and frozen
  (src/lib/weak3/challengers-params.ts): **Weather k = 0.65** (it flattens; I expected sharpening, k 1.3 to 1.8) and
  Props receptions c = 0.68 (shrinks toward even; rushing 0.92, receiving 1.00). Neither reads the price (test greps the
  fit script). No held-out score: the held-out week was already seen, so only forward rows can judge them.

**Honestly left.** Props lag 0 needs graded rows from after 12-20. Re-read after 12-24 for weather and price age. The
challengers change no page until they pass and the owner agrees; the NFL regular season ends 2027-01-03, so the props
cell may stay TOO FEW TO TELL. Resolution is the real gap, and resolution needs inputs the price has and we do not
(late inactives, observed temperatures on the day). That is the next round's work.

## W4 Data coverage shrinking

**Audited.** The owner's answers on EIA and Pyth are still pending, so I took no action on either. Health at 14:00Z
(per day): pyth.dourolabs.app **871 token mints**, all from api:pyth-token (811 at 12:00Z). api.eia.gov 76 asked, 76
refused. www.eia.gov 71 asked, 50 refused. New this round: the gas model is dark (W3), because AAA's challenge is kept
as a refusal and the EIA spot page is refused.

**Upgrade.**
6. *One shared Pyth token, inside the window only* (src/lib/pyth.server.ts, `PYTH_SHARED_TOKEN_ON = false`, which
   keeps today's behaviour). One instance needs at most about 110 tokens a day (15 minutes each, replaced 2 minutes
   early). 871 means many instances each minting their own. With the switch on, an instance that has no token reads
   kv `pyth-browser-token` and mints only when that copy is within 2 minutes of expiry. **The kv copy is read and
   written only inside the database window**, so the route never wakes the database outside it (the 2026-12-05 quota
   lesson). Outside the window an instance mints as today. The kv value is the same short-lived token every visitor's
   page already receives, and the key is never stored. Before: 3 instances, 3 mints. After: 3 instances inside the
   window, 1 mint. A failing store is a miss, and outside the window the database is never imported
   (src/lib/weak3/pyth-shared.test.ts, 5 cases; src/lib/pyth.test.ts unchanged and passing). Reach, honestly: it can
   cut at most the in-window share (20 of every 60 minutes) of the extra mints. Unsetting `PYTH_DATA_KEY` (owner
   question) cuts all of them.

7. *EIA paused by the owner (2026-12-24), in code and reversibly* (src/lib/ingest/refused-hosts.ts OWNER_PAUSES,
   `OWNER_PAUSE_ON = true`). api.eia.gov and www.eia.gov are stopped at the one gate every server request passes
   (net-meter.ts meteredFetch, unchanged: it already asks gatedHost). They are not added to REFUSED_HOSTS, which weak2
   found breaks 5 tests. Health, the source watch, feed cadence and the connection check say **"paused (owner
   2026-12-24)"**, not refused or failed. ir.eia.gov (the storage report) is not paused. Before: about 147 EIA requests
   a day, 126 refused. After: 0 sent, each answered 403 x-pulse-gate inside the server (owner-1224.test.ts). To undo,
   set the switch to false. Vercel env untouched. All 65 test files that touch the gate, health, source watch, cadence,
   connections or EIA pass.
8. *Pyth unchanged* (owner): the shared kv token stays behind its flag (off).

**Honestly left.** The economy gas model stays dark (AAA challenged, EIA paused), so Economy gas has no chance of ours
until an allowed input is registered (owner question 3).

**Climate (owner 2026-12-24, src/lib/ledger.server.ts free).** The daily ledger writes Climate crowd rows again, but
only the monthly rain and global-temperature cards (`buildBoardRead({ climate: "no-temps" })`, about 10 requests a
run rather than ~60). Climate's temperature cards are the same Kalshi tickers (KXHIGH*, KXLOW*) the weather reader
already writes as Weather rows: the 11-29 to 12-01 Climate rows show it. Writing them again would duplicate those
subjects, so a temperature series is still skipped. The board page still builds every Climate card. Rain and global rows
carry no chance of ours (the site has none), so they record the price only.

## W5 Process slips

**Audited.**
- (d) *Red runs per day by cause* (gh, failures): 12-20: 52 (CI 36, Health alert 12, Live check 2, drill 1, NFL 1);
  12-21: 16 (CI 13, Live check 2, Accuracy 1); 12-22: 12 (CI 9, Live check 2, Watch 1); **12-23 to 13:10Z: 15 (Watch
  8, CI 4, Live check 3)**. Today's CI reds: audit12 and outside3 (typecheck, before 07:53Z), sig2 at 12:47Z (a
  formulas2 test, "Every stock rows (rowOf)"), and the integrator at 13:10Z (`until scored, the file is null ...` in
  scripts/stance-variants-results.test.mjs, normal and clock-ahead shards). The Live check red was the quoted
  "Infinity" (W1).
- (b) *Typecheck reds against narrow-tsc.* scripts/narrow-tsc.mjs landed on main at 07:53Z (93ed26ab). I read the
  failed steps of every CI red since 12-22 14:39Z (one `gh run view` each). 7 runs failed "Run npm run typecheck":
  pipeline12, ratings4, tabs31, ratings5, outside1, outside3, audit12. **All 7 came before narrow-tsc landed**, and the
  last one was audit12 at 04:21Z. Of the last 100 CI runs, the 76 from 12-22 20:54Z to 07:53Z had 6 failures (3
  typecheck, 2 dependency audit, 1 integrator test shard). The **24 runs since 07:53Z had 2 failures and 0 typecheck
  reds**: sig2's formulas2 test and the integrator's stance-variants test. That fits builders running the narrow
  typecheck. I could not tell who ran it: there is no trace of the hook on GitHub, and 24 runs over 6 hours is a short
  span.
- (a) *The Watch reds' crowd note* (read 2026-12-24 03:30Z, inside the window, through the read-only
  /api/collect?only=db-audit: the last 12 collector runs, folded with this round's freshFailures). I missed the 14:30Z
  window on 12-23 (the machine was slow, then the network dropped), so the 11:00Z run of 12-23 has left the 12-run
  list. Right now, 5 of the last 12 runs (01:40Z to 03:10Z) failed "for a new reason: crowd", and every note is
  **`crowd graded 0; stopped: Kalshi did not answer`**. One more failure at 01:40Z, `props-gate failed: Kalshi is
  cooling off after a refusal`, shows the cause: the site's own Kalshi pacer is cooling off after a refusal, and the
  crowd *grader* (gradeCrowd's settlement read) stops. It is not the daily ledger step collectCrowd. The label "crowd"
  comes from stepOfNote cutting "crowd graded …" at "graded", so health names the wrong step. The 7-day stats in the
  same answer: 352 of 356 runs not ok, 35 of them for a new reason, and 156 runs starved (43.8%).

**Upgrades.**
7. *A repo check that a test about a results file reads its state first* (src/lib/weak3/results-null-state.test.ts).
   It finds every results module (the 134 listed in results-files.ts plus every *-results.ts / results.ts under
   src/lib) and its exports. In each test that imports one, any `assert.equal(X, null)` / `strictEqual` / `deepEqual`
   / `assert.ok(X === null)` on an export is flagged unless one of the 8 lines before it tests the same export against
   null in an `if` or a ternary. **Before (on eeb557b4, the base I started from): it flagged
   scripts/stance-variants-results.test.mjs lines 25 and 26**, the exact assertions that turned the integrator's
   13:10Z CI red when the fast-entry score was written. After (on main with the integrator's 87d463a7): 0. Positive
   control: the pre-fix text is flagged twice, and three state-aware forms pass.
8. *Collector failure notes through a read-only route.* `/api/jobs?runs=failures` (jobs secret, reads only) lists the
   last 48 hours of collector runs stored not ok, each new failure with its step and note (standing refusals left out,
   by collector-budget.ts splitFailures), plus counts by step (src/lib/weak3/run-failures.ts, 2 tests). Before: the
   Watch log said "1 step failed ... crowd. The Record tab shows the notes", and the Record tab is family-locked.
   After: the note is one curl away for the integrator.
9. *weak3's tests run in CI* through scripts/weak3-suite.test.mjs (the child env drops NODE_TEST_CONTEXT).

## W6 Diminishing returns (reach)

| Upgrade | Reach |
|---|---|
| zod jitless | Every page load (49 of 49 quiet pages and every normal page carried the report); measured next sweep |
| Quiet cookie root cause | Every quiet answer through the middleware (cosmetic: browsers keep one) |
| Sweep report sources | Each live check: policy reports counted by kind and script instead of untraced |
| Story ticks (off) | When on: every bet-story market named while places are free, up to 30+ per exchange per run, with 0 added requests; the forward records from 12-24 |
| stance-ticks dry | One count before the switch |
| Shared Pyth token (off) | At most the in-window share of 871 mints a day; 0 database wake-ups outside the window |
| Results-null check | The class of red that cost the 13:10Z CI run (normal and clock-ahead), on every future scoring |
| runs=failures route | Every Watch red from now on can be explained without the locked page |

Re-measures (weak2's list): red runs on 12-23 were 15 by 13:10Z (12 by 11:08Z). Quiet pages were 49 of 49 clean (a
new measure; weak2 had 2 pages). Key-shot misses fell from 2 of 18 to 0 of 18.

Honest read: W1 found nothing broken on a page, and its two working faults (a report on every page and a doubled
cookie) are fixed at the root. W2's real lever is coverage, and it is built but off. W5 took a red-run class out
permanently. W3 and W4 are mostly owner switches this round.

## Dry-run routes (integrator, after deploy, inside the window :00-:09 / :30-:39)

- `curl -sI "https://pulse-desk-kappa-two.vercel.app/?quiet=1" | grep -ci "set-cookie: pd_quiet"` should print 1.
- `curl -sS -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/bets14?mode=stance-ticks&dry=1"`.
  Counts only: places used per exchange, story markets in 26 h, how many are in their entry hour, how many would be
  added. Then, if the counts are sane, turn `STANCE_TICKS_ON` to true in src/lib/weak3/stance-ticks.ts (one line, a
  code change; the collector's next strategy note shows ", N story markets in free places").
- `curl -sS -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/jobs?runs=failures"`.
  The last 48 hours of new collector failures with notes.
- The next live check's "Quiet view" summary should say "Policy reports: 0 of 49 pages". If not, the line names the
  script.
- Not to run: the maker-entry history (the dry count gives 9 units with a print, too few by construction).

## Owner questions

1. EIA: answered (paused in code, reversible). Do you want the `EIA_API_KEY` env name kept for a later retry? (No env
   change was made.)
2. Pyth: answered (unchanged; the shared token stays behind its flag). Turn the flag on after deploy?
3. Gas model: dark since 12-06 because AAA's page challenges the server and EIA's spot page is refused. Should a
   registered challenger use an allowed substitute (e.g. the stored RBOB gasoline future's week change instead of the
   EIA spot change, AAA's figure still being the settlement source), or leave Economy gas on the price?
4. Turning on the story-market ticks (no new request, more rows in bet_ticks, story markets can appear in the live
   movers list): yes after the dry count?
5. Climate rain and global rows carry only the price (no chance of ours). Keep logging them for the record, or build a
   rain model of ours first (registered as a challenger)?

## Not verified

- The Weather card's restored pick in a browser (stack and source tests only).
- The EIA pause on the deployed health page (unit tests through meteredFetch and the health text functions).
- The Climate rain and global rows in production: the first is written at the next daily ledger after deploy.

- The zod fix in a browser (Node test only). The next live sweep's "Policy reports" line is the proof.
- The single cookie on the deployed answer (Headers test with h3's merge rule copied; not the deployed server).
- Story ticks in production: off, and the dry route needs this branch deployed. The free places are ≥30 per exchange by
  the code's own caps, not by a read of a real run.
- The shared Pyth token against the real kv (off; fake store in tests).
- /api/jobs?runs=failures against the real table (fold tested on made-up rows).
- Three scripts tests (alarm-drills, health-alert, write-atomic) fail on this Mac only when NODE_OPTIONS names
  `./scripts/no-real-fetch.mjs` by a relative path, because their child processes run in another folder. They pass
  with an absolute path, normally and clock-ahead. All 148 scripts/*.test.mjs pass both ways (818 tests clock-ahead).

## Skipped as low value

- Scoring the maker-entry history: 9 units with a print, bound to be TOO FEW TO TELL. Counts are reported instead.
- Editing the smoke text rule for the quoted "Infinity": tabs36 owns the file and has fixed it.
- A trade tape for story markets: it would add one request per market, which is not allowed.
- A Watch workflow step that prints the failure note: the route needs the secret, and the Watch job reads the public
  answer. The integrator can curl it.

## Ranked next round

- **W1:** 1 read the next sweep's "Policy reports" line (expect 0 of 49) and trace any script it names; 2 a missed
  key-shot step should still photograph the page (tabs36's key-shots.mjs, after it merges); 3 phone width in the quiet
  sweep (49 more loads, at most once a day).
- **W2:** 1 read the stance-ticks dry count, and once the switch is on, the fast-entry forward tick coverage after 3
  days (units with a tick within 60 min, divided by units); 2 the maker forward record needs prints, so measure how many
  story markets are among the tracked ones; 3 still no new variants.
- **W3:** 1 resolution is the gap on both pages: give our own Weather pick the day's observed temperatures so far
  (stored METAR/climate reports, no new host) and register it as a price-free challenger; 2 give Props the injury and
  inactive news already stored (nfl-injury) and register it; 3 count the two forward challengers' rows after a week;
  4 re-read weather input age and priceAt from the 12-24 rows; 5 a gas challenger on an allowed input.
- **W4:** 1 read health after deploy: both EIA hosts "paused (owner 2026-12-24)", 0 sent; 2 if Pyth stays, turn on the shared token and measure mints a day
  inside against outside the window; 3 list allowed gas inputs (AAA settles; RBOB stored).
- **W5:** 1 the crowd grader's "Kalshi did not answer" stops behind the pacer's cool-off: label the step "grade crowd" and decide wait or failure (5 of 12 runs, 12-24 01:40Z to 03:10Z); read /api/jobs?runs=failures on each Watch red; 2 the formulas2 rowOf red on sig2 (12:47Z): flaky or
  real; 3 keep counting typecheck reds since narrow-tsc (0 in 24 runs so far).
- **W6:** re-measure red runs per day by cause, policy reports per sweep, story-tick coverage once on.

## Changelog lines

- fix: Pages no longer set off a browser security warning on every load (a form-checking library tested whether it could run generated code); the site's own page check will now show 0 such warnings instead of 1 per page.
- fix: Opening the site with ?quiet=1 now sets its quiet-view cookie once; the earlier fix missed a second copy added on the way out.
- feature: The automatic check of every page now counts the browser's security warnings and names the script behind each, so a new warning can be traced the day it appears.
- data: The exchange quotes the site already reads every ten minutes can now also carry the markets that news stories named (switched off until checked), so a test of trading on a story gets a price within minutes instead of by chance, with no extra requests to the exchanges.
- fix: A check now stops any test that assumes a result has not been scored yet from failing the moment the result is written.
- feature: Weather's "Our pick" is our own forecast again, outlined when it differs from the exchange price, which stays beside it; one line says plainly that live it has been less accurate than the price and that we are working on it.
- model: Two new versions of our own Props and Weather chances are now being tested on future rows, neither leaning on the exchange price; nothing on the page changes unless they prove better.
- data: The US Energy Information Administration's two hosts are paused by the owner, so the site no longer sends them requests they refuse; health now says "paused" for them instead of a failure.
- data: Monthly rain and global temperature contracts are recorded in the daily ledger again, at about a sixth of the old request cost.
