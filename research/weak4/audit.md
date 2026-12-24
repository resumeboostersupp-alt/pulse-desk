# weak4: the weakness track, round 4 of 15 (2026-12-24)

Branch builder/weak4. Rebased onto origin/main a2d77d1b (sig3-a changelog, after weak3-a changelog c925f2c1).
Owner decisions of 2026-12-24 ("Yes on everything") are in scope. They are: EIA stays paused; Pyth shared token on;
our own gas forecast; story ticks on; our own rain forecast.

Reads, all from this Mac and all through the site's own read-only routes, each inside a database window:
- /api/health?detail=1 at 05:00Z and 06:00Z, and again at 06:30Z (the W4 re-read).
- /api/jobs?runs=failures at 06:00Z.
- /api/bets14?mode=stance-ticks&dry=1 at 06:00Z.
- The estimates rows after id 637860 (/api/jobs?backup=page), read at 06:00Z. This was after the registration commit.
- Live checks 51508659654 (04:23Z, build 4fbff2b3) and 51519890122 (05:41Z, build c925f2c1 = weak3 deployed): logs
  plus their own CI artifact.
- One curl of the served page bundle index-ON3mVFZl.js. This is our own site's static asset, read to trace W1.

## W1: the quiet view and the policy reports

Audited:
- Before (04:23Z, build 4fbff2b3, weak3 not deployed): 18 of 18 key shots ok. Quiet sweep 48 of 49 clean: the
  markets tab was blank because the board read was slower than the sweep's wait. The 12-23 14:20Z run was 49 of 49,
  so this looks transient. The eval report was on every page.
- After weak3 deployed (05:41Z, build c925f2c1):
  - Quiet sweep: "49 of 49 clean."
  - Quiet cookie: a single `set-cookie: pd_quiet=1` on `/?quiet=1` (curl -sI, one line).
  - Key shots: 18 of 18 ok.
  - "Policy reports: 49 of 49 pages (eval from index-ON3mVFZl.js ×49)." weak3 expected 0 of 49.

Upgrade 1 (fix): the zod jitless import is now kept in the bundle.
- Cause: package.json had `"sideEffects": false`. Vite therefore treated src/router.tsx's side-effect-only
  `import "@/lib/zod-jitless"` as removable.
- Proof: the served bundle contains zod's probe `c=!w_.jitless,l=c&&sg.value` but no `jitless:!0` anywhere. The
  config call never shipped.
- Fix: `"sideEffects": ["./src/lib/zod-jitless.ts"]`. Every other file stays side-effect free.
- Checked with Vite 8.3.4's own filter (`createFilter`, the same rule as vite/dist/node/chunks/node.js line 3256):
  zod-jitless.ts true; src/lib/odds.ts false; src/styles.css false. These are the same answers as before for
  everything but that file.
- Test: src/lib/weak4/zod-kept.test.ts.
- Not verified in a browser. Builders don't run vite build. The proof is the next sweep's "Policy reports: 0 of 49".

The Weather card in key shots: there is no Weather shot in the 18. tabs38 adds `weather-pick`
(scripts/key-shots-lib.mjs, on its branch, not merged). That file is left to tabs38.

Honestly left: the transient markets-tab blank (desk.tsx is shared with tabs38).

## W2: story ticks

Read /api/bets14?mode=stance-ticks&dry=1 at 06:00:12Z (weak3 deployed, switch off):
- Kalshi: 70 of 100 places are used by pairs and tracked markets. There were 400 story markets in the last 26 h
  (66 in their entry hour). **30 would be added (30 in their entry hour).**
- Polymarket: 70 of 100 places used; 0 story markets; 0 would be added.
- Requests per run: unchanged (one quote request per exchange).

Upgrade 2 (data): STANCE_TICKS_ON = true, with the dated note "owner 2026-12-24".
- Before: 30 of bets14's 4,013 stance units had a two-sided tick within 60 minutes. After: up to 30 story markets a
  run ride in the free Kalshi places.
- Tests (src/lib/weak3/stance-ticks.test.ts):
  - New: "on by default (no flag passed) quotes the story market in the same request count as off" asserts
    `seen.length === off.length`.
  - Kept: the flag-off path, and "on, with no pair and no tracked market: no request is made for story markets alone".

Upgrade 3 (fix, small): the strategy note no longer says ", 0 story markets in free places" when none rode along. It
keeps its old form, and bets-strategy.server.test.ts's pattern still holds.

Honestly left: the 66 story markets in their entry hour exceed the 30 free places, so 36 wait. Raising the places
would mean a second request, which is not allowed.

## W3: price-free challengers

Registered in their own commits before any of their rows exists. weak4-a has 2 commits:
- research/register.json and src/lib/test-ledger.ts appends.
- The frozen parameters in src/lib/weak4/challengers-params.ts.

Every entry has:
- its expected answer written first;
- whole-register BH (q = 0.05);
- CR1 t ≥ 2 clustered by due day;
- both halves of the due days above 0;
- forward rows only.

| id | version | frozen parameters | cell / benchmark | judged | expected answer |
|---|---|---|---|---|---|
| 2026-12-24-weak4-weather-observed-today-forward | wx-obs-v1 | w 0.4, METAR ≤ 90 min old and before the write, ≥ 10 reports, local standard hour ≥ 15, highs only | Weather rows with oursObs vs the price; ≥ 300 rows on ≥ 10 due days | 2027-02-15 | DID NOT PASS |
| 2026-12-24-weak4-props-injury-news-forward | inj-props-v1 | out 0.03, doubtful ×0.5, questionable ×0.92, teammate out ×1.12 each (cap 1.25, ≥ 3 games), changed if ≥ 0.005 | Props rows where oursInj differs; ≥ 150 rows on ≥ 6 due days | 2027-02-15 | TOO FEW TO TELL |
| 2026-12-24-weak4-gas-rbob-forward | gas-rbob-v1 | the frozen 2026-12-02-gas-weekly-3day fit unchanged, survey offset 0, RBOB ≤ 96 h old, anchor ≤ 8 days old | KXAAAGASW rows, oursGas vs baseGas (the same error table centred on the anchor); ≥ 100 rows on ≥ 15 due days | 2027-06-30 | TOO FEW TO TELL (if counted, DID NOT PASS) |
| 2026-12-24-weak4-rain-month-forward | rain-month-v1 | rest of month ~ Gamma(0.6, mean max(grid, 0.02 in)), speaks only with ≤ 7 days left | Climate rain rows, oursRain vs the price; ≥ 60 rows on ≥ 8 due days | 2027-06-30 | TOO FEW TO TELL (if counted, DID NOT PASS) |

Upgrades:
- **Upgrade 4 (model), Weather from today's observed temperatures.** src/lib/weak4/weather-obs.ts. The station
  correction moves 40% toward today's miss: the METAR running high so far, against today's ensemble. Tomorrow's
  chance uses the same spread.
  - No look-ahead: the METAR must be stamped before the write and be today's.
  - Before: nothing in our Weather chance used the day's observations.
- **Upgrade 5 (model), Props from stored injury news.** src/lib/weak4/props-injury.ts. It reads the stored weekly
  report (kv nfl-desk-core, used only when stored before the write) and the season record. It adds the log-odds
  shift of the scaled stat to our stored chance.
  - Before: the injury report never reached a Props chance.
- **Upgrade 6 (model), our own gas forecast.** src/lib/weak4/gas-rbob.ts. Both inputs are already stored: EIA's weekly
  retail figure (FRED GASREGW in the macro copy) and the RBOB future's week (kv feed:commod-prices).
  - Before: the gas model had been dark since 2026-12-06. Both of its inputs refuse the site.
  - The 12-24 Economy rows include 5 KXAAAGASW rungs for Dec 28. That is a 7-day horizon from the 12-21 figure, so
    the challenger can speak.
- **Upgrade 7 (model), our own rain forecast.** src/lib/weak4/rain-month.ts. Its inputs are the inches the rain card
  already reads at build: the stored climate reports and the grid.
  - What is missing: nothing stored covers rain beyond the grid's week (no rain normals for KLAX or KPVD). So it
    speaks only in a month's last 7 days. Nothing was fetched.
  - The Climate rain price rows keep being logged by weak3's no-temps build. oursRain rides beside them.
- **Upgrade 8 (data), the wiring.** All four are written into the crowd row's detail at its write, in
  ledger.server.ts collectCrowd:
  - Weather: oursObs.
  - Props: oursInj.
  - Economy gas rows: oursGas, baseGas, gasCentre, gasAnchor, gasAnchorDate, rbobWeek.
  - Climate rain: oursRain, rainSoFar, rainGrid, rainDaysLeft, through an optional BoardCard field set in
    market.functions.ts climateCards. No page shows it.

  Extra cost: two kv reads plus the stored macro copy, once a day. Zero outside requests.
- **Upgrade 9 (feature), a counts-only dry route:** `/api/bets14?mode=challengers&dry=1`.
  - It covers weak3's two challengers and weak4's four.
  - Fields: rows, due days, graded, past due, first and last made.
  - It selects no hit or outcome. It is checked behind the secret and the window, and refuses without dry=1.

Counted and re-read (rows after id 637860, read 06:00Z, after registration):
- weak3's two challengers: **0 forward rows**. Their window starts 2026-12-24T06:00Z and the next daily ledger is
  ~00:00Z 12-25.
- Input age of the 12-24 crowd rows (453 rows; median and max minutes from input stamp to the write):

  | group | rows | price | other inputs |
  |---|---|---|---|
  | Weather | 42 | 0.4 / 0.4 | forecast 60.4 / 60.4; station correction 300.4 / 300.4 |
  | Props | 337 | 0.4 / 3.5 | season record 782 / 1053 (13 to 17.5 h) |
  | Economy | 46 | 0.2 / 0.4 | |
  | NBA | 12 | 0.1 | |
  | NFL | 10 | 0.1 | |

  Prices are fresh. The Props season record is the stale input: it is the nightly copy.

Honestly left:
- Gas and rain will be thin: 5 rungs a week, and 2 stations for one week a month.
- The Props challenger has a duplicated name-spelling map (from props.functions.ts).

## W4: EIA paused, Pyth mints

Audited at 06:00Z (weak3 deployed ~05:40Z), last day:
- api.eia.gov: 55 asked / 55 refused. www.eia.gov: 56 / 40.
- Last hour: api.eia.gov 3/3, www.eia.gov 3/3. That hour straddles the deploy.
- Health's text did not yet carry "paused (owner 2026-12-24)".
- Gated calls are not counted as requests (net-meter.ts: meter.gated), so "0 sent" reads as 0 in lastHour once the
  deploy's hour has passed.
- Re-read at 06:30Z: the health snapshot was asOf 06:10Z. Its "lastHour" is the running clock hour plus the whole
  one before (05:00 to 06:10Z), so it still includes the minutes before the deploy. api.eia.gov and www.eia.gov were
  each 3 asked / 3 refused, unchanged, and the pause words did not appear. Not confirmed this round. The first clean
  read is a snapshot asOf after 07:00Z. If EIA is still asked then, weak3's pause is not reaching the callers. The
  callers named in health are tick 28, two page functions 17 and 3, collect 3, and the bets lane 2.
- Re-read at 07:00Z (snapshot asOf 06:41Z, so lastHour is 06:00 to 06:41Z, all after the deploy): api.eia.gov 0
  asked, www.eia.gov 0, ir.eia.gov 0. **EIA: 0 sent.** The words "paused (owner 2026-12-24)" still do not appear
  anywhere in /api/health?detail=1, and network.gated is empty. The pause works; health does not yet say so. Next
  round, W4 item 1.

Code: none. Owner decision 1 is "keep the key, EIA stays paused in code". OWNER_PAUSE_ON stays true.

Pyth:
- Before: 416 mints a day at 05:00Z (871 on 12-23). 419 a day at 06:00Z and 438 at 06:30Z. The hour count rose from
  16 to 35 to 54, from the weak3 deploy's new instances, each minting its own token.
- **Upgrade 10 (fix):** PYTH_SHARED_TOKEN_ON = true, with the dated note "owner 2026-12-24".
- Tests:
  - src/lib/weak3/pyth-shared.test.ts: "before (off)" now passes `shared: false` explicitly and still mints 3 tokens
    for 3 instances. The per-instance path stays proven with the flag off.
  - The default test now asserts true.
- Expected after deploy: in-window mints share one kv token, so the day count falls. Not verified until deployed.

## W5: Watch reds and the grader's label

Audited:
- /api/jobs?runs=failures at 06:00Z: 139 runs, 109 not ok. Failed steps:
  - crowd 45: 35 × "crowd graded 0; stopped: Kalshi did not answer", 10 × the writer's "Kalshi could not be read for…";
  - props agree grading 6, props-book grading 5, props-gate 4, props-book 1 (Bovada 503), weather forward 1.
- 20 Watch reds from 12-22 17:08Z to 12-24 04:08Z: 18 name only crowd, one props-gate + crowd, one crowd + props-book.
  Two more today (05Z, 06Z).

Upgrades:
- **Upgrade 11 (fix):** the crowd grader's stop now says what it was, in src/lib/weak4/crowd-wait.ts, used by
  gradeCrowd.
  - A cool-off, a full queue or a 429 is a WAIT: "crowd graded N; partial: Kalshi is cooling off after a refusal, the
    rest wait for the next run", which reads as degraded.
  - Any other stop still fails, now with Kalshi's message: "stopped: Kalshi did not answer (Upstream 503)".
  - Before: every stop was "failed" for a new reason, and the Watch went red.
  - Decision documented in the file: a pacer cool-off is a wait. The grader asks again next run and nothing is lost.
  - events.test.ts C3 now expects the 429 wording. The run still stops at the first refusal and settles nothing.
- **Upgrade 12 (fix):** props-gate's catch uses kalshiWaitReason/partialNote, as props agree and props-book already
  do.
  - Before: "props-gate failed: Kalshi is cooling off after a refusal" (4 in the week; the 12-23 20:08Z Watch red).
  - After: "props-gate partial: …".
  - audit17's branch separately reads the cooling-off words as a pause in noteState. The two agree.

Honestly left: the label "grade crowd" (not "crowd", the writer) needs collector-budget.ts stepOfNote. audit17
changes that file this round, so it was not touched. My draft change is reverted and listed for next round.

## W6: red runs per day by cause

Failure list, 200 runs back to 12-14:

| day | red runs | breakdown |
|---|---|---|
| 12-14 | 31 | |
| 12-15 | 3 | |
| 12-16 | 6 | |
| 12-17 | 7 | |
| 12-18 | 9 | |
| 12-19 | 36 | |
| 12-20 | 52 | |
| 12-21 | 16 | |
| 12-22 | 12 | Live check 2, CI 9, Watch 1 |
| 12-23 | 21 | Watch 12, Live check 5, CI 4 |
| 12-24 (to 06:20Z) | 9 | all Watch; all the crowd grader's Kalshi stop |

- Key-shot misses: 0 of 18 in both live checks.
- Quiet pages: 48 of 49 at 04:23Z (markets blank, transient); 49 of 49 at 05:41Z.

Upgrades 11 and 12 target the 12-24 Watch reds' only cause. Expected after deploy: Watch reds from Kalshi waits fall
to 0. A Kalshi 5xx or timeout still goes red, as it should. Not verified until deployed.

## Dry-run routes (for the integrator)

- `/api/bets14?mode=challengers&dry=1`: counts of all six challengers' forward rows (new).
- `/api/bets14?mode=stance-ticks&dry=1`: places and story markets. After this deploy `on` reads true.
- `/api/jobs?runs=failures`: after deploy, crowd waits should leave this list.

## Owner questions

1. Gas uses EIA's weekly retail figure as the anchor, with a survey offset of 0 because no stored AAA pairs exist to
   fit one. The questions settle on AAA's figure. Should the next round store a few AAA readings, if AAA ever answers?
   That would allow a measured offset as a new registration.
2. Rain only speaks in a month's last week because no rain normals are stored. Is a one-time read of NOAA's
   published normals for KLAX and KPVD acceptable? It is a new host, and needs the owner's yes.

## Not verified

- The zod fix in a browser. Proof: the next sweep's "Policy reports: 0 of 49".
- Pyth's day count falling, and Watch reds from Kalshi waits reaching 0. Both need the deploy.
- The four challengers' first forward rows. The daily ledger runs ~00:00Z after deploy; read via the challengers dry
  route.
- That the gas event's `when` maps to the settle date the fit expects (nyDay of the close). Checked on the Dec 28
  title only.

## Skipped (low value this round)

- Rewording the markets-tab sweep wait (shared file).
- A Fuel-group gas cell. The same KXAAAGASW rungs also appear under the Fuel card, which would double-count.

## Ranked next round

- W1:
  1. Read "Policy reports" after this deploy. If it is still not 0, trace with the bundle's line and column.
  2. The markets-tab blank in the quiet sweep: wait on the board's own ready mark.
- W2:
  1. Count story ticks written per day (bet_ticks with pair '') against the 30-place ceiling.
  2. Order the waiting 36 by stance size.
- W3:
  1. Read the challengers dry route daily. The first rows are due 12-25/12-26.
  2. Re-read Props season-record age (13 to 17 h) and whether a fresher copy is stored.
  3. Fold the duplicated spelling map into one module.
- W4:
  1. Health should say "paused (owner 2026-12-24)" for both EIA hosts (0 sent is confirmed; the words are absent).
  2. Pyth mints a day before/after (target: under 150).
- W5:
  1. "grade crowd" in stepOfNote once audit17 merges.
  2. One grading lane shared by the Kalshi graders, so a cool-off stops all of them once.
- W6:
  1. Red runs per day after deploy, by cause.
  2. CI reds on 12-22/23 (13) traced to their tests.

## Changelog lines

- fix: Pages should stop setting off the browser's security warning on every load: the setting that turns off a form library's code test was being dropped from the page bundle, and now ships.
- fix: When the exchange asks the site to wait, the step that settles past predictions now says it will continue on the next run instead of reporting a failure, so the daily health check stays green for a pause the site makes on purpose.
- fix: The same applies to the Props check against the exchange: a pause after a refusal is now reported as a wait, not a failure.
- data: Markets that news stories named are now quoted in the free places of the exchange requests the site already makes, about 30 a run, with no extra requests.
- data: The site's live crypto price feed now shares one access token across all its servers instead of minting one per server, so it asks the price service far less often.
- model: Our own Weather chance now has a test version that uses today's observed high so far, and our own Props chance a test version that reads the stored injury report; both are recorded on future rows only and neither uses the exchange price.
- model: Weekly gas price questions get our own forecast again, built from stored wholesale gasoline futures and the government's weekly pump price, recorded on future rows and tested against carrying last week's price forward.
- model: Monthly rain questions get our own chance in each month's last week, from the rain so far and the forecast grid, recorded on future rows and tested against the exchange price.
- feature: A new read-only count shows how many future rows each of the six test versions has collected, without looking at any result before its judge date.
