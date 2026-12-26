# audit28: data, formulas and grading audit, round 17 of 40 (2026-12-26; focus G2, G4)

Brief: audit what bp4 (54ddd1c5) and bp5 (c7942874) shipped, with a test that fails on each defect fixed; e2e8's
two-missed spell rule after its first 24 hours (not reachable this run, below); re-grade 30 graded rows by hand from
their stored outcome source. Same rules as audit21. No order, no sizing, no advice.

## What is new since audit27 (owner rule 12-26 evening: every round adds something new)

- New deploys: bp4 (54ddd1c5: wx-sday-v1 rows, the btc15 Kalshi quote, the btc step in the bets lane, Climate whys) and
  bp5 (c7942874: nbm-centre-v1, off; Economy reasons). Their first live rows (19:38Z-21:08Z 12-26) are new data; both
  upgrades below come from them.
- New check: re-grading graded rows from Kalshi's stored settled value against the contract's own label. audit23's
  settle cross-check compared our stored result with the exchange's result (the same field); no round re-derived the
  result from the value.
- Skipped as unchanged since audit27: the Weather board trace (audit27 step=weather; no Weather writer change since),
  audit23 settle and dayByCaller full-day reads (no grader change since). The NBM reader is bp6's this round.
- Nothing here is a proven gain: the two amended records are judged on 2027-02-15 and 2027-03-01.

## Live readouts (read-only routes, cron secret, inside the windows; the clock checked before every call)

| Read | When (UTC) | Finding |
|---|---|---|
| `/api/jobs?mode=bp4-check` | 21:30:10 | Settlement-day rows for 12-26: hour 13 18 rows / 3 stations, 14 30 / 5, 15 30 / 5, 16 18 / 3; silent "a low station" 3 (New York). btc15 rows of 12-26: 44, of which 4 asked Kalshi (every write since the 19:30Z deploy), 4 quoted, 4 "up" questions, 4 within 120 s, 32 earlier results carried; btcWhy empty. Climate rows of 12-26: 10, why 0 (all written before the deploy; the next daily write is 00:08Z). |
| `/api/jobs?mode=bp5-check` | 21:30:24 | Weather writes 12-26 00Z and 16Z: 42 rows each; wx-nws-v1 0 and 42; wx-ens-v1 0 and 0 (00Z "board read after the write", 16Z "no nbm figure stored"); nbm-centre-v1 off ("off until the dry read and mode=bp5-nbm-on", nothing kept). Economy: every row so far "(written before bp5: no reason stored)" (the next write is 00:08Z). |
| estimates pages after id 747208 (backup route) | 21:30:33 | 1 page, 2,006 rows; kept on the way in only wx-sday, btc15 (no chance, side or outcome) and Climate, Economy and Weather crowd rows, with hit, outcome and graded_at dropped: 99 wx-sday, 15 btc15, 43 crowd. |
| aviationweather.gov, the site's own METAR request for the seven board stations, once from this machine | 21:31:51 | 200, 213 reports, 30 per station, newest 20:51-20:54Z, temperatures in tenths of a degree C (so the running high in F is not a whole-degree-C artefact). |
| The bp1 export of `estimates` (12-26 14:00Z, kept in the shared scratchpad) | offline | Item 3's rows (below) and the btc15 rows per day before the lane move. |

## Upgrades

### 1. The crowd grader's and the btc quote's Kalshi requests are counted by caller, and a refusal of either is written down as on every other Kalshi path (G2, G4)

What the owner can now trust: when Kalshi refuses the request that grades every crowd row, or bp4's new Bitcoin quote,
the health page counts it (by request shape and by caller), the site waits as long as Kalshi asks, and the day's count
of Bitcoin quote requests can be read to confirm bp4's registered "one request per write".

- Before (main c7942874): ledger.server.ts getJson, the collector's own reader, took its turn in the shared Kalshi queue
  with no caller and, on a 429 or 403, called `noteRefusal(host)`: a fixed 15-minute pause, Kalshi's Retry-After
  ignored, and no count, so `refusedByPath`, `refusedByCaller` and `refusedDay` never held a refusal of the crowd grader
  (`grade crowd`) or of the btc quote (`btc 1 (...)`), and `dayByCaller` could not count either. audit27 fixed the same
  gap for odds.functions.ts kalshi() only.
- After: Kalshi URLs go through src/lib/audit28/kalshi-json.ts (same queue, same 8 s turn wait, same timeout, same error
  words the graders' notes already read), which writes a refusal with bets-guard `noteRefused` (the host's pause for
  what Kalshi asks in Retry-After, else the cooling-off time, as every other Kalshi path does; the shape; the caller).
  exchange-pacer.ts CALLERS gains `grade crowd` and `btc quote`; collectBtc and gradeCrowd name themselves.
- Evidence: src/lib/audit28/audit28.test.ts (1): a 200 by `grade crowd` and a 429 with Retry-After 120 by `btc quote`
  give dayByCaller both callers, refusedByCaller `btc quote` 1, refusedByPath 1, refusedDay 1, a pause of 120 s, and
  nothing sent while paused; a source test that both callers pass through it and no uncounted refusal is left.
  Fails on main (research/audit28/failing-first.log). Break-it: the old `noteRefusal(host)` back, or the turn taken
  without the caller, each fails a test.
- Disclosed: a refusal by these two now pauses for Kalshi's own Retry-After (at least 30 s) instead of always 15
  minutes. That is the site's existing rule on every other Kalshi path (bets-guard send, odds.functions kalshi).

### 2. The settlement-day and observed-today Weather records stop using a stale airport reading (G4; registered first)

What the owner can now trust: the two Weather records that read the airport's running high (bp4's settlement day and
weak4's observed today) only speak on a reading whose newest report is under 90 minutes old; a fetch that came back
hours behind makes them silent and say so, instead of writing a morning high as the afternoon's.

- Before: both versions checked only the stored read's stamp (kv `at`, when the warm step last got an answer). The read
  stamped 19:34:07Z on 12-26 held reports only to 13:5xZ for every station: Austin 8 reports, running high 42.1 F from
  its 06:53Z report; Boston and Washington 9 reports, 36 F. The next read (20:08:31Z) held 14-15 reports to 19:5xZ
  (Austin 72 F, Boston 46, Washington 50). So the first settlement-day write after bp4's deploy (19:38Z) wrote five
  station-hours with a high five to six hours old: Austin and Chicago Midway at 13 (two of the three registered 13:00
  primary units of the day) and Boston, Washington and Miami at 14. The read stamped 15:33:30Z held reports 100-103
  minutes old as well. Weather crowd rows' obs trail (models4) shows the same lag: reads 75-78 minutes behind at the
  12-26 00:08Z write (wx-obs-v1 spoke on 36 rows; still under the limit) and 107-138 minutes at the 16Z write.
- After (register 2026-12-26-audit28-metar-newest-report-age, audit28-a, before the code): each version also requires
  its station's newest report in the read (MetarRead.latestAt) to be at most its own maxObsAgeMin (90, unchanged)
  before the write, else silent with "METAR reports too old"; every written row stores obsLatestAt. Nothing else moves.
- Evidence: audit28.test.ts (2): the live Austin case is silent with that reason at its 13:00 hour; 89 minutes speaks
  and 91 does not; a missing latestAt is too old; on a fresh read every chance is exactly the old rule's and the row
  stores obsLatestAt; wx-obs-v1 the same at a crowd write; storedMetar passes latestAt through to both writers. Fails on
  main; break-it: dropping either check fails a test. bp4's and weak4's own fixtures gain a latestAt (13 and 30 minutes
  old); their tests pass unchanged otherwise.

## Grading: 30 graded rows re-graded by hand from their stored outcome source (brief item 3; G2)

Source: the bp1 export of `estimates` (12-26 14:00Z). Every crowd row is graded from Kalshi's settled market; its
outcome keeps Kalshi's `result` and `expiration_value`. Sample: 10 Props, 10 Weather, 10 Economy rows (seed 20261226,
five hits and five misses each), each re-graded from the stored value against the contract's own label:

| id | group | contract | label | stored value | Kalshi result | hit | by hand | |
|---|---|---|---|---|---|---|---|---|
| 233455 | Props | KXNFLREC-26DEC07DALSEA-DALJWILLIAMS33-3 | Javonte Williams 3+ rec | 3 receptions | yes | yes | 3 vs 3+: yes | agree |
| 151118 | Props | KXNFLREC-26DEC06LACTB-TBEEGBUKA2-4 | Emeka Egbuka 4+ rec | At least 4 receptions | yes | yes | at least 4 vs 4+: yes | agree |
| 476909 | Props | KXNFLRECYDS-26DEC21NEKC-NERSTEVENSON38-30 | Rhamondre Stevenson 30+ recyds | 43 receiving yards | yes | yes | 43 vs 30+: yes | agree |
| 355770 | Props | KXNFLREC-26DEC13DENNYJ-NYJMTAYLOR85-3 | Mason Taylor 3+ rec | At least 3 receptions | yes | yes | at least 3 vs 3+: yes | agree |
| 474020 | Props | KXNFLRECYDS-26DEC17SFLAC-SFMEVANS5-50 | Mike Evans 50+ recyds | 106 receiving yards | yes | yes | 106 vs 50+: yes | agree |
| 60988 | Props | KXNFLRECYDS-26DEC06GBNO-GBTKRAFT85-40 | Tucker Kraft 40+ recyds | 17 receiving yards | no | no | 17 vs 40+: no | agree |
| 248481 | Props | KXNFLRSHYDS-26DEC10MINNE-NETDEVITO16-15 | Tommy DeVito 15+ rush | 3 rushing yards | no | no | 3 vs 15+: no | agree |
| 98074 | Props | KXNFLRSHYDS-26DEC06CINCLE-CINJBURROW9-10 | Joe Burrow 10+ rush | 0 rushing yards | no | no | 0 vs 10+: no | agree |
| 420912 | Props | KXNFLRECYDS-26DEC20DALLAR-LARTHIGBEE89-40 | Tyler Higbee 40+ recyds | 4 receiving yards | no | no | 4 vs 40+: no | agree |
| 33287 | Props | KXNFLRECYDS-26DEC06CARMIN-MINJMASON27-10 | Jordan Mason 10+ recyds | 0 receiving yards | no | no | 0 vs 10+: no | agree |
| 595457 | Weather | KXHIGHLAX-26DEC22-B61.5 | 61° to 62° | 61.00 | yes | yes | 61 in 61-62: yes | agree |
| 433501 | Weather | KXHIGHAUS-26DEC17-B61.5 | 61° to 62° | 62.00 | yes | yes | 62 in 61-62: yes | agree |
| 397744 | Weather | KXHIGHTDC-26DEC15-B66.5 | 66° to 67° | 66.00 | yes | yes | 66 in 66-67: yes | agree |
| 413406 | Weather | KXLOWTNYC-26DEC16-B37.5 | 37° to 38° | 37.00 | yes | yes | 37 in 37-38: yes | agree |
| 3093 | Weather | KXHIGHCHI-26NOV30-B41.5 | 41° to 42° | 42.00 | yes | yes | 42 in 41-42: yes | agree |
| 695566 | Weather | KXLOWTNYC-26DEC25-B33.5 | 33° to 34° | 35.00 | no | no | 35 in 33-34: no | agree |
| 311186 | Weather | KXHIGHLAX-26DEC12-B69.5 | 69° to 70° | 68.00 | no | no | 68 in 69-70: no | agree |
| 473992 | Weather | KXHIGHLAX-26DEC18-B79.5 | 79° to 80° | 76.00 | no | no | 76 in 79-80: no | agree |
| 420815 | Weather | KXHIGHTDC-26DEC16-B44.5 | 44° to 45° | 46.00 | no | no | 46 in 44-45: no | agree |
| 45438 | Weather | KXHIGHLAX-26DEC03-T72 | 73° or above | 70.00 | no | no | 70 >= 73: no | agree |
| 3077 | Economy | KXCPIYOY-26NOV-T3.6 | Above 3.6% | 3.7 | yes | yes | 3.7 > 3.6: yes | agree |
| 400809 | Economy | KXAAAGASW-26DEC21-3.2800 | Above 3.2800 | 3.3403 | yes | yes | 3.3403 > 3.28: yes | agree |
| 27989 | Economy | KXFEDDECISION-26DEC-H25 | Hike 25bps | Hike 25bps | yes | yes | the outcome named: yes | agree |
| 3086 | Economy | KXPCECORE-26NOV-T0.0 | Above 0.0% | 0.2 | yes | yes | 0.2 > 0: yes | agree |
| 268597 | Economy | KXPCECORE-26NOV-T0.0 | Above 0.0% | 0.2 | yes | yes | 0.2 > 0: yes | agree |
| 27978 | Economy | KXU3-26NOV-T4.3 | Above 4.3% | 4.0% | no | no | 4.0 > 4.3: no | agree |
| 11553 | Economy | KXAAAGASW-26DEC07-3.4800 | Above 3.4800 | 3.4789 | no | no | 3.4789 > 3.48: no | agree |
| 3466 | Economy | KXAAAGASW-26DEC07-3.5200 | Above 3.5200 | 3.4789 | no | no | 3.4789 > 3.52: no | agree |
| 28006 | Economy | KXCPI-26NOV-T-0.1 | Above -0.1% | -0.1 | no | no | -0.1 > -0.1: no (strict, an edge) | agree |
| 11568 | Economy | KXCPIYOY-26NOV-T3.9 | Above 3.9% | 3.7 | no | no | 3.7 > 3.9: no | agree |

**30 of 30 agree; no defect.** The same rule run over every graded row of the three groups in the export:
hit equals Kalshi's result on 11,182 of 11,182; re-derived from the stored value and the label, Props 7,739 of 7,739
(867 carry no number: "receptions", "receiving_yards", or the yes side's own words "At least N receptions", all graded
yes), Weather 2,142 of 2,142, Economy 434 of 434 (the "Above" ladders, payrolls and the Fed decision); Props rows whose
ticker is also graded by another record (props-book, props-agree, props-gate) agree on 4,869 of 4,869. No row was
re-scored. Not registered: run directly as a readout (no verdict, no bar).

## What else was checked in bp4 and bp5 (no change needed)

- wx-sday-v1's formula against its definition: rangeBounds equals events.ts bucketChance's bounds for all five strike
  types; F(x) = 0 below the observed high and Phi above it; oursRef = bucketChance(strike, [ensemble + shift], spread)
  is exactly the card's own `ours` (weather.functions.ts), so the reference is the card's chance. Live: all 96 written
  rows of 12-26 re-derive from their stored strike, obsHigh, centre and spread (largest miss 0.00014, from the centre and
  spread stored to three decimals), and oursRef equals the board's own `ours` on every row (largest difference 0).
- Hours: the Eastern stations wrote hour 14 at 19:38Z and 16 at 21:08Z, Central 13 at 19:38Z, Los Angeles 13 at 21:08Z;
  the local-standard-hour sign is right. The settlement day is on the board in the afternoon (no "today not on the
  board" silence).
- RECORD_ONLY_KINDS holds wx-sday (health-daily, model-health and the scorecard read it), so its never-graded rows are
  not "overdue"; the health cadence (30 h) fits the longest gap between writes (about 21 h).
- The btc step's lane move: the four btc15 rows since the deploy were written 408-409 s before their window's end, the
  same as before the move (median 407 s since 12-23); each quote was read 0.0-0.3 s before its row; earlier results 8 a
  row. Kalshi's strike differs from our window line by 1 to 25 dollars on the four rows (different price references; the
  registered comparison takes the exchange's own result, so it is reported, not a defect).
- bp5: nbm-centre-v1 maps the bulletin's 00 UTC high to the previous date and the 12 UTC low to the same date, as the
  card's climate day needs; econOursWhy's reasons cover every case of econ-pick.ts ourPick (a row's own chance is
  `byTicker[ticker]`, so a row with one never gets a reason); Climate rows get a why only when `ours` is null.
- The bp5 reader (bp6's) and the e2e11 trace were not touched.

## e2e8's two-missed spell rule after 24 hours (brief item 2)

Not read: its first 24 hours end about 09:10Z 12-27, after this run. Route and expected answer in "Check routes".

## Registration (audit28-a, alone in its commit with its test-ledger row, before the code)

- **2026-12-26-audit28-metar-newest-report-age**: input amendment of wx-sday-v1 and wx-obs-v1, forward only. Expected,
  written first: (a) on a fresh read every row is identical plus obsLatestAt (exact); (b) "METAR reports too old" on 0%
  to 15% of settlement-day station-hours over the first 7 days, wx-obs-v1's speaking share at 00:08Z down under 15
  points; (c) obsLatestAt within 60 minutes of obsAt on at least 80% of written wx-sday rows. The five stale units of
  12-26 stay as written and are reported beside each judge result.

## Check routes (inside a window, cron secret)

1. `/api/jobs?mode=bp4-check` after the deploy and the next afternoon: `sdaySilent` may show "METAR reports too old"
   (expected 0 to a few station-hours a week); `sday` rows otherwise as today (6 per station-hour).
2. The health detail (`/api/health?detail=1`) Kalshi block after a day: `dayByCaller` lists `btc quote` with about 48
   requests a day on `/markets?series_ticker...` and `grade crowd` on the settlement lists; after any refusal of either,
   `refusedByCaller` names it.
3. e2e8 (after about 09:10Z 12-27): `/api/jobs?mode=e2e7-spells` with the rule's start, `step=rules`: the new rule's own
   row for source gaps, kind cross, 0 "restarted-missed"/"restarted-skipped", joined = raw; 15-60 spells, under a third
   seen once; median 60 minutes or more; under 5% bridging more than 90 minutes; related under 5 a day.
4. `/api/jobs?mode=bp5-check` and `mode=bp4-check` after the 12-27 00:08Z write: Economy rows with a named reason on
   every row; Climate rows with `why` on every row without ours.

## Owner questions

None needed.

## Not verified

- Nothing of this round ran on the deployed server yet.
- Why the 19:34Z answer was six hours behind (the source, a cache in front of it, or the request) is not known; the fix
  does not depend on it. One current answer from this machine was fresh.
- e2e8's 24-hour reading; the Economy and Climate reasons on a post-deploy write (both after this run).
- The 867 Props rows with no number in their stored value were checked only against Kalshi's result and other records.

## Ranked next round

1. e2e8's 24-hour reading (item 2 here) and bp4/bp5-check after the 12-27 00:08Z write.
2. A week of "METAR reports too old": if it fires often, find the source's lag (one read of the stored section's
   triedAt/at against latestAt per run) before any version change.
3. Re-grade 30 Best-buy and Picks rows by hand the day each first grades (12-30 close, 01-04).
4. wx-sday-v1's first-run-stands rule loses a station-hour to any transient silence; a registered v2 could take the
   first run with a fresh read in the hour (expected answer first) if (2) shows many.

Deliberately skipped as low value: taking the settlement-day write time after the METAR read (a race of milliseconds);
counting the other untagged Kalshi callers (no record depends on them).

## Changelog lines

- fix: When Kalshi turns down the request that grades the bet cards, or the new Bitcoin quote, the health page now counts it under that name and the site waits only as long as Kalshi asks.
- data: The settlement-day and observed-today Weather records now ignore an airport reading whose newest report is over 90 minutes old; on 12-26 a fetch six hours behind had given five station-hours a morning high.
- data: Re-graded 30 bet-card results by hand from Kalshi's own settled values, and all 11,182 graded Props, Weather and Economy rows by rule: no grade disagrees.
