# algo7: the learning engine, round 7 of 175 (2026-12-28)

Focus: G1 (beat the price). Not advice: no orders, no sizing. No shown chance changes this round, and the engine still
only proposes.

The register goes 643 -> 647 (append-only, 0 removed lines). Four entries, all before any script or code and with the expected
answers written first: `2026-12-28-algo7-weather-base-gap-read`, `-weather-run-age-history`, `-props-line-refresh-history` and
`-weather-family-one-count`. **No test version was registered**: neither study met its own rule for one.

## In one line each: what you can now do or trust

- You know why our Weather chance differs from the study's: it is the forecast's age, not a fault.
- You know a fresher forecast is not a reason to narrow our Weather spread at the hours we write.
- You know the Props line is not stale, and that the "better" line from box scores is worse on the contracts Kalshi lists.
- Three overlapping Weather tests can no longer be read as three wins: one correction, one primary, one count.
- The two January looks will be read once, on the first night they are due, and never early. Before this round one could have
  been read again and again, and the other had no judge at all.

## 1. Why the rebuilt Weather chance is 4.9 points off the stored one

The same 1,113 contracts as algo6, price dropped, no outcome used. From 2026-12-14 three parts can be told apart.

| Part | First write (4.5 points) | Overnight write (2.7 points) | Expected share |
|---|---|---|---|
| the forecast | 3.8 (85%) | 2.5 (91%) | 50 to 70% |
| the station correction | 0.5 (12%) | 0.2 (6%) | 15 to 30% |
| the spread | 0.2 (4%) | 0.1 (3%) | 10 to 25% |
| rounding, range edges | 0 | 0 | 0 |
| station position | 0: the same figures in both | 0 | 0 |
| a day under way | 0: 17 such rows are left out | 0 | 0 |

- Before 12-14 only two parts can be told apart (5.0 points): centre 4.0, spread 1.0. The stored spread was 12% wider then.
- The first write reads an **older** forecast than the study does. On a scale where 0 is the study's day-before run and 1 is a
  run one day older, it sits at 0.45 (standard error 0.19); expected 0.3 to 0.6. Overnight it sits at 0.36 (0.23), expected
  about 0, too rough to tell.
- The correction agrees to 0.003 F overnight until 12-22 when rebuilt from the same readings. From 12-23 the site lacked new
  readings: overnight 0.12 F, of which 0.05 is left once the missing readings are taken out. At the first write 0.26 F of
  0.33 F is still unexplained; it is worth well under a point.
- 225 rows (in ladders with fewer than three ranges written together, or that do not solve back) are counted and left out of the parts.

**Should the spread be narrower when the run is fresh?** No, because at our writes it is never fresh. History, scored once on 478 days
after the fit:

| Age of the forecast at the hour it speaks about | Usual miss, highs and lows | Best spread against today's rule, highs and lows |
|---|---|---|
| about 3 hours (nobody holds it the day before) | 1.34 F, 1.60 F | 0.74, 0.90 |
| about 27 hours (what our spread is measured on) | 1.88 F, 1.86 F | 1, 1 |
| about 51 hours | 2.25 F, 2.32 F | 1.21, 1.36 |

Widening at 51 hours gains 0.088 a station-day (t 12.8, both halves; expected 0.01 to 0.04). Our first write is about 36 to 39
hours old for highs, so its spread should be 1.08 to 1.11 times **wider**; overnight and for the New York low, about right.

| Condition for a test version | Result | |
|---|---|---|
| gains at 51 hours, t 2 or more, both halves | t 12.8 | met |
| our first write differs by 5% or more | 7.6% | met |
| gains on our own stored first rows | **-0.00005 a range (t -0.1), 896 rows, 27 days** | **not met** |
| worth 0.0002 a range or more | 0.00028 | met |

So nothing goes forward. Honestly, 27 days cannot tell a gain of 0.0003 from none: this is "not shown on our rows", not "shown
to be wrong". The rule was fixed first and is kept.

No look-ahead, proved: 400 station-days were built again from files with every later reading and forecast removed; 400 equal
to the last digit. The control, a cut one day too deep, changed 399.

## 2. The Props line: not stale, but fitted on different players

Box scores, 28,102 lines, refitted before each of 33 weeks on finished games only:

| Line | Against | Gain a line | t | Weeks above 0 |
|---|---|---|---|---|
| refitted weekly | the site's line | 0.0056 | 9.6 | 32 of 33 |
| refitted weekly | a line refitted once | 0.00002 | 0.9 | 13 of 20 |

- **Not every week**: 2024 week 18, when teams rest players, lost 0.0034. Expected 28 or more weeks: met.
- **It hardly drifts.** What the site's own "50%" should be on box scores: 42%, 43%, 42%, 42% in 2023 to 2026. A line 27 weeks old
  loses 0.0001.
- **On Kalshi's own contracts the refitted line is worse**: 3,457 stored contracts on 13 days, Brier 0.2192 against our 0.2154
  (-0.0038, t -4.1), worse in all three stats. We say 38.9% and 42.1% happened; the refitted line says 36.5%.
- Why: the site's line was fitted on 2026-11-30 on Kalshi contracts. Listed players do better than the average player, so a line from all box scores
  pulls the wrong way. Nothing goes forward.

**What this means for `props-shape-v1` (algo6).** Its line was fitted on box scores too, and the line it is compared with
(`oursLine`) is the one that just lost. Beating `oursLine` alone would say little. Its entry also asks it to beat our shown
chance, and that is now the bar most likely to stop it. The entry is unchanged.

**What the 0.24 short-night share stands for.** Not short nights. With a wider grid the best share is 0.58 rushing, 0.50 receiving
yards, 0.32 receptions, and it stays high when real short nights (12% of games) are removed. Without them and without games with
nothing at all it still reaches the new edge, 0.60. It stands in for a curve that is wrong in its low half: ordinary quiet games. Read it as a shape
figure, never as a chance of a short night.

## 3. One family, one count: the Weather looks from 2027-03-31

`wx-width-v1`, `wx-models-v1` and `wx-joint-v1` use overlapping inputs on the same rows. The rule (`family-v1`), registered before any look:

- **Primary: `wx-joint-v1`.** It gets 0.020 of the one-sided 0.025; the other two share 0.005, or 0.025 once the primary is confirmed.
- The two others are corrected by flipping whole days at random, 20,000 times, so versions that move together are not
  punished as if they were separate.
- All are read on the rows where all three speak. Fewer than 3,000 such rows is no look, except on the last date.
- However many are confirmed, it is **one finding**. A version that passes only its own entry is worded "passed alone, not
  confirmed in the family".

Checked on made-up days: with no real gain, 10 of 400 whole programmes confirmed anything (2.5%, the level); the
correction is milder than counting versions. No existing entry changes. A reader of stored rows is still to be written, before 03-31.

## 4. Weakness scan: only what is new since algo6

The next engine night is 00:30Z on 12-29, so the newest night is the one algo6 read. New here (read-only routes, 08:31Z):

| Weakness | Evidence | What this round does |
|---|---|---|
| The late-news look (2027-01-08) could be peeked at | from its date on, the check joined settlements at every call, even under the 450 contracts the entry asks for | fixed: read once, kept, never under the count |
| The Questionable look (2027-01-13) had no judge | the check only counted rows | written, from the entry |
| A look's last bar could not be worked out before its verdict | the whole-register script takes an entry only after its verdict | a script works it out first and gives the row to commit |
| The late-news look will probably be short | 92 units on 2 due days, 450 needed by 01-08 | says so each night; a short look is not read |
| A whole New York low ladder is ungraded since 12-25 | 6 contracts, 12 rows; Kalshi shows them closed with no result, latest date 12-31 | nothing to fix here; look again after 12-31 |

**The dry run.** Both looks were walked on made-up rows in an empty database: stored rows, counts the day before, a short count
on the day, the look, a second call after grades were changed (the first reading stays), the whole-register bar, the row to commit, and the
ledger's word. The two ways to the whole-register figure agree. The nightly step now reads each look on the first night it is due, so nobody
picks the moment; the night's row says only that it was read.

## 5. Props rows where we say 0.31 and 0.54 happens

No fit was made on them. Best remaining explanations, most likely first:

| # | Explanation | What speaks for it | What would settle it |
|---|---|---|---|
| 1 | The group is chosen by the price, so it collects what the price knows and we do not | cut by our own chance alone, "20% to 40%" says 31% and 35% happens: a 4-point miss, not 23 | the same cut on any one new fact: does it empty this group? |
| 2 | His role changed after the games we average (a teammate out, a new starter) | models10: listed players do better than we say; it was the reason for the role tests | the looks of 01-13 and 01-27, and depth charts kept with the time they changed |
| 3 | News between our write and kickoff | our shown chance never moved at inactives (0 of 283 rows) | the look of 2027-01-08, or 01-15 |
| 4 | Kalshi lists a player because he is rising | listed players beat the average player (section 2) | the time each contract was first listed, against his snap trend |
| 5 | Fewer cases than it looks | 450 rows are 209 player-games of 124 players in 51 games | another 200 player-games, about four weeks |

Ruled out so far: 12 inputs, 4 shapes, and now the age of the line. A wrong line cannot do it either: the miss of the whole
band is 4 points. So this is **missing information, not a wrong curve**.

## 6. Self notes and an honest milestone

- Each night the engine now says how many graded contracts the next look has, how many it needs, and when a look waits to be recorded.
- The idea kinds count this round: reshaping our own chance is now 6 of 13 parts, all on history. The two new passes did not
  carry over to our own rows, so read that share as generous.

**Milestone: nothing is proven.** No registered test version has been judged forward, and no chance of ours beats the price. The
first look is 2027-01-08 and will probably be too small to count; the next is 01-13.

## Checks after deploy

All routes answer only inside the first minutes of each half hour (seconds 20 to 420) and need the site's own key.

1. `mode=algo7-looks&dry=1`: `ok: true`, two entries, `look: null` in both, `gate.open: false`, reasons "counts only until 2027-01-08" and "counts only until 2027-01-13".
2. `mode=bp9-check`: `lateNews.cell` null, note ends "no settlement is read here."
3. After 00:30Z: `mode=algo2-check` `trigger.heartbeat.value.note` ends with "algo7: late news in Props N of 450, Questionable teammate in Props N of 150".
4. On 2027-01-08 after 00:30Z: `mode=algo7-looks`. If the count is short, `gate.why` says so and `look` is null: right, not a fault. If
   a look is there, save the answer, run `scripts/algo7-look.mjs` on it, and commit the row it prints on its own.
5. The same on 2027-01-13.

## Not verified

- The new route and nightly block have not run on the live store; only on made-up rows.
- Whether the late-news count reaches 450 by 01-08; one full week of games is left.
- The age of a site write is worked out (hours to the usual hour, plus 8), not stored: no row holds the start time of the run it used.
- The remaining 0.26 F in the first write's correction.

Two faults, disclosed: the age study's first run stopped on its last line with nothing printed; one word was fixed. The Props
contract part first took rows due to 12-27 where the entry says 12-26: gain -0.0039 (t -4.2) before the cut, -0.0038 (t -4.1) after.
One table in `props-line.json` (`whoTheLineIsFittedOn`) is an extra not named in the entry; it decided nothing.

## Skipped, as too small to be worth it

- A test version of the wider spread: its own rule said no.
- A weekly Props refit job: it gains nothing over one refit, and that refit loses on contracts.
- Correcting the first write's last 0.26 F.
- Any page change: nothing here is judged.

## Top 10 for algo8

1. A later Weather write, on the morning of the day: the usual high misses by 1.9 F at 27 hours and 1.3 F at 3. A fresher forecast is worth more than any input so far.
   Test it against the price at that same hour.
2. Refit the Props line on Kalshi's own contracts, not box scores: we say 38.9% and 42.1% happens. Register it on contracts due from 12-29.
3. The reader that feeds the family rule from stored rows, dry-run before 2027-03-31.
4. Store the start time of the forecast run on each Weather row, so its age is known and not worked out.
5. The wider spread again on stored days from 12-29 only, once 60 exist: history says yes, our rows cannot tell yet.
6. When each Props contract was first listed, against the player's snap trend (explanation 4 above).
7. The looks of 01-08, 01-13 and 01-20, whatever they say, with the row committed the same day.
8. A price-free chance of a quiet game, now that the short-night share is known to stand for that.
9. Rain and wind reader: confirm all three Weather versions speak on the same rows, or the family has no common rows.
10. Week 18 apart in every Props study: teams rest players, and it was the only week the refit lost.

## Questions for the owner

None.

## Changelog lines

- model: We checked whether our Weather chances should be more certain when the forecast is fresh. At the hours we write them the forecast is never fresh, so nothing changes.
- model: We checked whether the Props model needs a weekly refit. It does not: a refit looked better on box scores but was worse on the bets Kalshi actually lists.
- model: Three overlapping Weather test versions will now be judged together and counted as one result, not three.
- fix: The first two scheduled results of our Props tests, in January, will now each be read once, on the day they are due, and not before enough bets have settled.
