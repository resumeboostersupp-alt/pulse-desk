# audit27: data, formulas and grading (audit track round 16 of 40, 2026-12-26)

Focus G2 and G4 (briefs/focus-1225.md), with the Weather trace also feeding G1 (the Weather rows are the inputs of the
Weather Brier gap). Base refs/remotes/origin/main 2dd85d96 (sig15-a changelog).

Ranked by value before building:
1. Item 1 (G2): a deploy-check test of the grading queue failed at random. Every red run blocks a ship and e-mails the
   owner; the grading code it guards is what grades the first buy records. Highest value, smallest change.
2. Item 3 (G4, G1): the Weather pipeline had never been traced. Its rows are what the Weather score (ours 0.1228 against
   the price 0.1006) is made of, so a formula or grading slip there would make G1's gap wrong.
3. Item 2 (G2): the full-day reads of audit23's settle cross-check and the caller tallies (read 14:01Z and 16:30Z).
4. Item 4 (G4): the two-missed spell rule's first 24 hours: due about 09:10Z on 12-27, after this round.

## Live readouts

Every read was inside a database window, `date -u` taken right before each call; read-only routes only.

| Read | When (UTC) | What it said | Reading |
|---|---|---|---|
| `/api/collect?show=crowd&limit=500` (the newest 500 crowd rows) | 13:30:28 | 500 rows: Props 382, Weather 42, Economy 33, NBA 17, NFL 8, others 18. The 42 Weather rows are all from the 00:08:34Z write of 12-26: 7 cities x 6 ranges, station day 2026-12-26, every one `correctedBy: cli-store`, board read 00:08:21.895Z, forecast read 23:38:45Z, station record read 20:12:19Z (Boston and Miami 20:53:32Z). None graded yet. | Item 3 (A), partial: the newest write only (see upgrade 2). |
| the same rows, re-derived by `src/lib/audit27/weather-trace.ts` on this Mac | 13:31 | 7 city-day groups, 0 labels unread, 0 groups too thin. oursRaw: **42 of 42 agree**, largest miss 2e-13. ours: **42 of 42 agree**, largest miss 4e-16. Each label against its ticker: "X° or above" is T(X-1), "X° or below" T(X+1), "A° to B°" B(A+0.5), so the label reading is Kalshi's own strike. Each ladder's six chances add to 1. Solved inputs, e.g. New York Central Park low: ensemble 31.53 °F, centre 34.30 °F (shift +2.77), spread 2.36; Chicago Midway high: ensemble and centre near 41-42 °F while the written prices sit near 45-46 °F. | The written chances are exactly the stated formula (one normal curve per city-day, ranges reaching half a degree past their ends, spread 2.5 for the raw chance). G1's gap is a centre that is wrong, not a formula fault. |
| `/api/collect?only=reconcile&read=1` (nightly figure check, run 07:00:46Z for 12-24) | 13:30:58 | `tab-weather`: **compared 56, apart 0** ("our centre and each contract's chance, worked out again from the forecast and its spread", half a point of chance). | The board's shown chances against its own shown centre and spread already check nightly. Not checked anywhere before this round: the centre, shift and spread against the kept forecast and station record, the written rows, and their grades (upgrade 2). |
| `/api/health?detail=1`, Kalshi requests (rolling 24 h) | 14:01:07 | day 8,033 (dayPathed 8,033). **dayByCaller, a full day** (the window 14:01Z 12-25 to 14:01Z 12-26 lies wholly after audit22's deploy): props book `/markets?event_ticker&status` 585, `/events?series_ticker&status` 144, `/markets?tickers` 21; Weather board `/markets?tickers` 89, `/markets?event_ticker&status` 82, `/events?series_ticker&status` 78; props gate candlesticks 100, `/events?series_ticker&cursor` 20, `/events?series_ticker&status` 12, 5 other shapes 15. refusedDay 5, last refusal **08:33:28.729Z** on api.elections.kalshi.com; refusedByPath `/markets?event_ticker&status` 4, `/events?series_ticker&status` 1; **refusedByCaller []**. Polymarket refusedDay 0. | Item 2. The Weather board asks the per-event shape 82 times against 89 batched reads in a full day (audit26's 07:00Z read: 66 against 69): its batch still carries about half its event reads. The 08:33Z refusal came after audit25's deploy (06:25Z 12-26), on a shape both the props book and the Weather board ask, and refusedByCaller still named no one. That led to upgrade 3: no named caller's refusal could ever be counted. |
| `/api/collect?only=audit23&step=rules` | 14:30:19 | the two-missed rule's start: gaps 2026-12-26T09:09:27Z, related 09:10:23Z, transitionMs 0. byRule gaps cross under the rule: 6 spells, 0 seen once, median 179.8 min (too few to word). | Item 4, partial (5 h 20 min of the 24 h). |
| `/api/bets14?mode=e2e7-spells&since=2026-12-26` | 14:30:20 | 27 checks since 23:39:39Z, median 30 min apart, 3 gaps over 50 min, 6 thin. The rule's cross row: **6 spells, ends open 5, ended 1, restarted-missed 0, restarted-skipped 0**, joined 6 = raw 6, bridgedOutage 0; ladder 1 spell, open. The related source: no spell under the rule. The audit22 rule's row (the same day's checks before 09:09Z): 73 spells, restarted-missed 42. | Against the registered answer for the first 24 h: (a) holds so far (0 restarts, joined = raw); (b) 6 spells in 5 h 20 min, on course for the 15 to 60 range; (c) too few to judge; (d) 0 bridged; (e) related 0. Not a verdict: the 24 h end at 09:09Z on 12-27. |
| `/api/collect?only=audit23&step=settle` (**a full day**) | 16:30:34 | tally since 2026-12-25T16:03:18Z, last run 2026-12-26T16:03:31Z, **runs 122**. Kalshi settled 6,034: value agree 6,034, status agree 6,034. Polymarket settled 1,978: exact agree 1,978, **status agree 12, status no field 1,966**. Recheck Kalshi 620 same, Polymarket 816 same, **flipped 0**. Last run's free places Kalshi 51, Polymarket 27. Verdicts 36,158 rows, 36,158 same, **differ 0**; Best bets 14 of 14 same; storedVoids Polymarket exchange-void 94 only; examples []. | Item 2, G2: over a full day of grading (122 runs), every stored outcome agrees with what the exchanges say, no recheck of a result stored a day earlier came back different, and every graded BUY verdict and Best bets row grades the same again. Against audit26's 07:00Z read (76 runs): Polymarket replies with a resolution status rose from 1 to 12, all agreeing. Nothing to fix. |
| `/api/health?detail=1`, Kalshi | 16:30:39 | day 8,092; refusedDay 4, last refusal still 08:33:28.729Z; refusedByPath `/markets?event_ticker&status` 3, `/events?series_ticker&status` 1; refusedByCaller []. Weather board `/markets?tickers` 93, `/events?series_ticker&status` 81, `/markets?event_ticker&status` 76. | No new refusal since 08:33Z; refusedByCaller stays [] until upgrade 3 deploys (and then until the next refusal). |
| `/api/bets14?mode=e2e7-spells&since=2026-12-26` | 16:31:19 | 31 checks; the rule's cross row: **7 spells, 0 seen once, ends open 3, ended 4, restarted-missed 0, restarted-skipped 0**, joined 7 = raw 7, median 210.1 min (too few), bridgedOutage 0; ladder 1 open; related none. | Item 4 at 7 h 21 min of 24 h: (a) holds; (b) 7 spells (on course for 15 to 60); (c) too few; (d) 0; (e) 0. |

## Upgrades

### 1. Grading (G2): the grading queue's deploy-check test no longer fails at random

- Before: `src/lib/bets-grade.test.ts` "the grading queue: never asked first, then the longest ago ..." failed 2 of 12
  runs normally and 1 of 12 under the clock-ahead runner on main, alone, at a load average near 2.5 (preship failed on it
  on 12-26 and in audit25). Cause, read from the rows it wrote: K-OLDASK and K-PEND-DUE were both marked closed
  `hoursAgo(50)`; when the two calls fell in the same millisecond (one probe run in three) the closes tied and the
  queue took K-PEND-DUE first; with the two closes made equal on purpose the test failed 8 of 8.
- After (test only): K-OLDASK closes `hoursAgo(60)`, ten hours older. Same assertions. 0 of 30 normal and 0 of 30
  clock-ahead runs failed. With the rule broken it still fails: queue places for waiting bets set to 0, or the waiting
  bets' oldest-first order reversed, each fails on `tickers=K-NEVER` (research/audit27/failing-first.log).
- What the owner can trust: a red deploy check on the grading queue now means the queue is wrong, not that two test
  timestamps collided.

### 2. Data and formulas (G4, G1 inputs): the Weather pipeline traced end to end

The pipeline, each step re-derived from its stated definition:
- Inputs (weather.functions.ts readCity): the three-model forecast (GFS, ECMWF, ICON daily high or low over the
  station's standard-time day, only when all three answer); the station's misses = official reading minus the
  three-model day-ahead blend of hourly values, finished standard-time days only, 21 days back; shift = their mean
  (at least 7 days), spread = their sample standard deviation, at least 1 °F.
- Centre = ensemble + shift. Each range's chance = bucketChance(range, [centre], spread): a normal curve, a range
  reaching half a degree past its whole-degree ends (a reading rounds to the nearest degree). oursRaw uses the ensemble
  and the fixed 2.5 °F. Checked by hand: "X° or above" (greater, floor X-1) is T >= X-0.5; "X° or below" (less, cap
  X+1) is T < X+0.5; "A° to B°" is A-0.5 to B+0.5; phi is Abramowitz-Stegun 26.2.17 (phi(0) = 0.5000).
- Price (rangeQuote): the mid of a quote ten cents wide or less; a wider one is marked loose and never written for
  grading.
- Write (ledger.server.ts): only station days not yet begun, only tight quotes, each row with ours, oursRaw, label,
  the input read times and the board's read time.
- Grade (gradeCrowd, crowdSettlement): Kalshi's own result; the settled reading kept as outcome.value.
- Score (ledger-sql.ts crowdPaired): mean squared miss of the price and of ours over every graded row, Climate rows
  counted as Weather, one row per contract per write day.

New: `GET /api/collect?only=audit27&step=weather[&days=30]` (src/lib/audit27/weather-trace{,.server}.ts; read-only,
database window only; register 2026-12-26-audit27-weather-trace, entered before any live row was read). It checks
(A) every written row of the window against one ensemble, centre and spread solved from its own city-day group, and
one shift and spread across a city's days in one write; (B) every graded row's hit against strikeHolds(range, settled
reading); (C) the Record page's Weather pair recomputed from the rows, and over each contract's last write; (D) the
stored board against its kept forecast and station record where their read times match. Beside the registered checks
(descriptive, not registered) it reports the settled reading against our centre, the raw ensemble and the centre the
written prices imply, each city-day's last write, which re-derives G1's "1.72 °F against 1.28 °F" from the rows.
- Before: no route read the written Weather rows (the `show` route's newest 500 crowd rows held 42 of them, all one
  write), nothing checked the rows' grades against the settled reading, and the nightly figure check never compared
  the centre with the kept inputs.
- After: live by hand on the newest write, 42 of 42 rows re-derive exactly (largest miss 2e-13). (B), (C) and (D) need
  the deploy (below).
- What the owner can trust: the Weather chances are the formula they claim to be; whether the grades and the Record
  page's Weather score agree with the rows can be read in one call after the deploy.

### 3. Data (G4): a Kalshi refusal of a named caller's request is counted by its caller

- Before: the Weather board, the props book and the props gate all ask Kalshi through `kalshi()` in
  src/lib/odds.functions.ts. It counted the request by caller (`hostTurn(url, 8000, share, caller)`) but wrote down a
  refusal with `noteRefused(url, status, retryAfter, share)`, without the caller. audit25's `refusedByCaller` was wired
  only into bets-guard's own `send()`, which none of the three callers uses, and its test sent its request through
  `getJson`. So `refusedByCaller` could never name a caller: live at 14:01Z, a refusal at 08:33Z on
  `/markets?event_ticker&status` (asked by the props book 585 times and the Weather board 82 times that day) and
  `refusedByCaller []`.
- After: `noteRefused(url, status, retryAfter, share, Date.now(), caller)`. The new test refuses a Weather board
  request and an untagged one through `kalshi()`: refusedByPath 2, refusedByCaller the Weather board's 1. It fails first
  on main (`+ []`). Sent counts, shapes and refusedDay are unchanged.
- What the owner can trust: after the deploy, the health page names which of the three callers Kalshi refused, the
  question audit22 to audit26 have each left open.

## Registrations

- `2026-12-26-audit27-weather-trace` (audit27-a.mbox, alone in its commit with its test-ledger row, before the code and
  before any live row was read): descriptive check, no bar on a forecast; expected answer in the entry. Upgrades 1 and
  3 need no entry (a test-only fix and a count that changes no record).

## Checks

- Related tests (scripts/related-tests.mjs, 485 files, every importer's test of odds.functions.ts, collect.ts,
  test-ledger.ts and bets-grade.test.ts, and the always-run tests), batches of 12 under nice: normally 3,234 passed,
  0 failed; clock-ahead 3,234 passed, 0 failed.
- The audit27 suite (7 tests) normally and clock-ahead; audit22, audit25 tests 21/0 after the odds.functions.ts change;
  scripts/fetch-guard.test.mjs passing.
- narrow-tsc: exit 0 (7 files). Secret and key-shaped string scan: 0. The personal-information grep: 0 hits.
- CI on builder/audit27: run 51954941068 (65f091c6) success; run 51958931380 (e6f4ed77) success.
- No migration, no dependency, no workflow, no schedule, no package.json or changelog.ts edit; no file of models9-r2
  (market.functions.ts, src/lib/models9/*) or sig16 (sec-filings.server.ts, src/lib/sig15/*); no price chart file.

## Dry-run routes (for the integrator after the deploy; all read-only, database window only)

- `/api/collect?only=audit27&step=weather` (default 30 days). Should print `ok: true`, and:
  - `ledger`: `rows` about 40 to 85 a write day since the window start, `unparsed` 0, `oursRaw.agree` = `oursRaw.judged`
    and `ours.agree` = `ours.judged` (largest misses under 0.0005), `cityDays.compared` 0 or small (one station day a
    city is written on most writes), `misses` [];
    `centreMiss`: `ours.meanAbs` near 1.7 °F and `price.meanAbs` near 1.3 °F (G1's figures), the signed means printed.
  - `grading`: `disagree` 0, `withValue` most of `decided`.
  - `score`: `all` within a few rows of `shown` for Weather (shown also counts Climate and older rows);
    `lastWrite.ours` above `lastWrite.crowd`.
  - `board`: `rows.agree` = `rows.shown`, `rows.labelAgree` = `rows.shown`, `correction.agree` = `correction.compared`,
    `forecast.agree` = `forecast.compared`; the `skipped` lists name cities whose kept copy is newer than the board.
  - Outside a window: 409 `outside the database window`. `step` other than weather: 400.
- `/api/health?detail=1` after the next Kalshi refusal: `bets.picture.requests.kalshi.refusedByCaller` lists a named
  caller when the refused request was the Weather board's, the props book's or the props gate's; each n at most its
  shape's refusedByPath n.
- `/api/bets14?mode=e2e7-spells&since=2026-12-26` after 09:10Z on 12-27: the e2e8 rule's cross row for the first 24 h
  (registered answer: 0 restarted, 15 to 60 spells, under a third seen once, median 60 min or more, bridged under 5%,
  related under 5 a day).

## Owner questions

None this round (0).

## Not verified

- (B), (C), (D) of the Weather trace and (A) beyond the newest write: need the route deployed (the `show` route reads
  only the newest 500 crowd rows; no graded Weather row was among them).
- refusedByCaller with a real refusal: needs the deploy and then a refusal of a named caller.
- The e2e8 rule's full first 24 h (due 09:09Z on 12-27; read at 5 h 20 min only).
- The integrator's own preship on the merged head.

## Skipped (low value)

- A Weather "basis" check (the correction learned on hourly maxima, applied to the forecast's daily maximum): it needs
  requests to Open-Meteo from this Mac; the route's centreMiss (signed) answers whether the centre is biased from
  stored rows instead.
- Recounting dayByPath shapes again: read once above, full day; no change proposed.

## Ranked next-round list

1. Grading (G2): after the deploy, `only=audit27&step=weather`: graded Weather rows against their settled readings and
   the Record page's Weather pair from the rows; any disagreement is a grading fault on the G1 inputs.
2. Model input (G1): `centreMiss` signed: if our centre misses one way on most settled days, register a forward version
   whose shift is measured on the same basis as the forecast it corrects (expected answer first).
3. Data (G4): `refusedByCaller` after the next Kalshi refusal: whether the props book's or the Weather board's per-event
   reads are what Kalshi refuses, then whether the Weather board's batch (89 batched against 82 per-event reads a day)
   can carry more of its reads.
4. Data (G4): the e2e8 rule's first 24 h at 09:10Z on 12-27 against its registered answer.
5. Grading (G2): the Best buys first grade after the 12-30 close (12-31 13:03Z) and Picks month-end 01-04.

## Changelog lines

- fix: A deploy-check test of the bets grading queue no longer fails about one run in seven: two of its test markets could close in the same millisecond. It checks the same rule as before.
- data: Every written Weather chance can now be traced back to one forecast centre and one spread per city and day, its grade to the settled temperature, and the Weather score on the Record page to its rows; the newest write's 42 rows matched their formula exactly.
- fix: The health page can now say which of the Weather board, the props book or the props gate Kalshi refused; until now every such refusal was counted without its caller.
