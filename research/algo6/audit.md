# algo6: the learning engine, round 6 of 175 (2026-12-28)

Focus: G1 (beat the price). Not advice: no orders, no sizing. No shown chance changes this round, and the engine still
only proposes.

The register goes 633 -> 640 (append-only, 0 removed lines). Before any script or code:
`2026-12-28-algo6-weather-joint-history`, `-weather-ranges-history`, `-props-shape-history`, `-stock-watch-two-read`,
`-idea-kinds-read`. After those studies were scored once, and before the code of either shadow: `-weather-joint-forward`,
`-props-shape-forward`. The order can be checked on branch `builder/algo6`; `builder/algo6b` is the same work on the released algo5, and its patches put all registrations first.

## In one line each: what you can now do or trust

- Weather has one joint test version that uses four forecast inputs together, recorded in the background, with its looks fixed.
- You know algo5's two Weather versions also gain on ranges shaped like Kalshi's, not only on the study's own score.
- Props has a test version with a differently shaped curve, the first Props idea in this engine to pass on later games.
- Every night the engine names a stock record that stops writing its fastest-growers list, or a company in four of the
  records whose stored figures cannot be right.
- The engine keeps which kinds of idea have passed when judged.

## 1. Weakness scan (read-only routes, 06:36Z and 07:00Z 12-28): only what is new since algo5

| Weakness | Evidence | What this round does |
|---|---|---|
| The engine's own proposals go nowhere | 14 made on 2 nights, all 14 held by the skeptic; track record "too few since" for all 14; 0 registered, 0 judged | says so every night (section 6) |
| The Weather versions in shadow could not be compared on what is traded | the census scored whole degrees, the price is on ranges | section 3 |
| A stock record can rest on figures that cannot be right | audit29 found one company by hand | section 5 |
| buys7's record was watched by nobody | algo5's list was frozen at seven | section 5 |
| The new closing-price record has no row yet | `algo4-check`: 0 contracts written, starts 12-30 | nothing to do before then |

Unchanged since algo5: the search repeats itself, Props sits far under the price, Weather trails most a day and a half out,
the rain challenger is silent while its host refuses.

## 2. One joint Weather chance

Fitted and scored on 2024-04 to 2025-08 only, each month scored by a fit that left it out: 9,324 station-days, 9 stations.
No price read. Gain = lower log loss a station-day.

| Model | Gain | t | First, second half | Mean miss |
|---|---|---|---|---|
| the site's rule | 0 | | | 1.87 F |
| how far the models disagree, alone | 0.0075 | 3.7 | 0.004, 0.011 | 1.87 F |
| which model stands apart, alone | 0.0054 | 2.7 | 0.002, 0.009 | 1.85 F |
| all four, no station part | 0.0274 | 6.0 | 0.020, 0.034 | 1.83 F |
| all four, each station alone | 0.0479 | 8.3 | 0.049, 0.047 | 1.79 F |
| **all four, stations pooled** | **0.0503** | **8.9** | 0.049, 0.051 | 1.78 F |

Expected +0.020 to +0.040 at t 3 to 6: **better than expected**. Expected each single input at +0.010 to +0.020: both came
out lower. Pooling added 0.0024 over each station alone (t 2.8), inside the expected 0.002 to 0.010.

| Station | Which model alone | t | Joint, pooled | t | Joint: highs, lows |
|---|---|---|---|---|---|
| New York | +0.0233 | 4.7 | +0.0690 | 3.9 | -0.011, +0.149 |
| Philadelphia | +0.0004 | 0.1 | +0.0485 | 3.7 | +0.050, +0.047 |
| **Miami** | **-0.0135** | **-4.1** | **+0.0192** | **1.6** | -0.002, +0.040 |
| **Chicago Midway** | **-0.0130** | **-2.3** | **+0.0249** | **2.6** | +0.015, +0.035 |
| Austin | +0.0079 | 1.5 | +0.0418 | 3.2 | +0.032, +0.051 |
| Boston | +0.0030 | 0.5 | +0.1000 | 5.8 | +0.068, +0.132 |
| Washington | +0.0047 | 0.8 | +0.0499 | 3.7 | +0.066, +0.034 |
| Los Angeles | +0.0358 | 4.5 | +0.0842 | 5.2 | +0.171, -0.003 |
| Denver | -0.0004 | -0.1 | +0.0148 | 1.6 | +0.019, +0.011 |

Miami and Midway still lose from "which model" alone in this fit. In the joint model neither loses overall; the site's Miami
card is a high, where the joint gain is about nothing (-0.002).

**How clean is this?** The parameters never saw the month they were scored on, but the four inputs were chosen by algo5 on
2025-09 to 2026-12-13. The pooling strength was also picked on these held-out scores (every pair is in `joint.json`), so the
figure is a little flattered. Days after 2026-12-13 were only counted: 13 exist (12-14 to 12-26). If half the gain is real, t reaches 2
after about **105 clean days at even odds (late March 2027)** or **212 days for an 80% chance (mid July 2027)**. So nothing is
judged now; the forward entry is what judges it.

**The forward version, `wx-joint-v1`.** Looks on 2027-03-31, 06-30, 09-30 and 12-31, the same as algo5's two. It needs GFS
rain and wind, which the site did not read: a separate reader asks one request a station every six hours of a host the board
already uses. It is **off** until a dry read is clean, and until then every row says so. Known differences from the history are
in the entry: rain and wind are averaged over all readable days, the day ahead uses the newest run, and a missing input
silences the row.

## 3. From the study's score to Kalshi's ranges

History: 465 days (2025-09 to 2026-12-13), 3,254 ladder-days on the seven cards, six ranges each, middles placed as Kalshi's
stored ladders sit around our centre. No price read. The base Brier score is 0.1215 a range.

| Version | Brier gain a range | t | First, second half | Survives? | Expected z at the last look: same gain, half |
|---|---|---|---|---|---|
| disagreement (`wx-width-v1`) | 0.0005 | 3.3 | 0.0006, 0.0004 | yes | 2.9, 1.4 |
| which model (`wx-models-v1`) | 0.0015 | 6.6 | 0.0017, 0.0013 | yes | 5.9, 3.0 |
| joint | 0.0041 | 8.3 | 0.0047, 0.0036 | NOT CLEAN: its inputs were chosen on these days | 7.4, 3.7 |

By card, "which model" gains at Los Angeles (0.0056), New York (0.0029) and Washington (0.0019); Miami (-0.0001) and Boston
(-0.0002) get nothing. Disagreement gains most at Austin and Washington and loses slightly at New York (-0.0003).

**On our own stored ranges** (1,113 graded contracts, 27 days, price field dropped on reading): disagreement +0.0009 (t 1.6),
which model -0.0005 (t -0.9). Both are noise, as expected. One caution: the rebuilt base is not our stored chance. It differs
by 4.9 points on average and by more than 5 points on 30% of contracts, because the study uses the day-before run and the
station's official readings, while the site reads the newest run.

## 4. Props: the shape, not the inputs

Box scores only. Fitted on 2023 and 2024, scored once on 11,706 player games of 2025 (weeks 6 to 18) and 2026 (weeks 6 to 12).
No week of the blinded exam and no price was read.

| Against the site's formula with a refitted line | Gain a line | t | 2025, 2026 |
|---|---|---|---|
| S1 a skewed curve | 0.0023 | 6.2 | 0.0016, 0.0037 |
| S2 a wider curve | 0.0017 | 6.4 | 0.0018, 0.0015 |
| **S3 skewed, with room for a short night** | **0.0031** | **8.1** | 0.0025, 0.0045 |
| S4 all of it | 0.0026 | 6.5 | 0.0020, 0.0040 |

**The expected answer was wrong**: at most one of four was expected to pass, and all four did (Holm p under 0.0001). They are variants
of one idea, so read it as one finding. S3 gains in rushing, receiving yards and receptions. Refitting the line alone is worth
more than any shape (0.0056, t 10), as expected.

What the box scores show (later seasons, 11,706 player games):
- Real results spread 5% to 13% wider than the curve says, and are strongly skewed to the right.
- Receptions: a zero happens 25.6% of the time; the curve says 16.7%, a count curve 20.3%.
- About 10% of games are short nights (under half his usual snaps). They hold 23% to 27% of the very low results, and on them
  we say 18 points too much. On all other nights the average error is 0.4 points. We cannot know a short night in advance.
- The shape error in one line: we are 5 to 8 points too low on rungs under half his average, and 3 to 4 too high on rungs over twice it.
- Blowouts matter for rushing: 6 points too low for the winner, 7 too high for the loser. Known only afterwards.

**Two cautions.** The fitted short-night share is 0.24 for all three stats, the edge of its grid, against about 10% seen: it
stands in for low results of every cause. And this does not explain the rows where we say 0.31 and 0.54 happens: Kalshi's rung
nearest even money is where shape matters least.

**The forward version, `props-shape-v1`**, needs no request. It is judged against the same formula with only its line refitted,
and must also beat the shown chance. Looks: 2027-02-17, 2027-11-17, final 2028-02-16. It speaks only when the same games give
the stored chance back.

## 5. Stock records

- `buys7-accel-list` joins the watch: a list is due every five sessions from 2026-12-28, and is called silent 30 hours after
  the close it was due on. First looks: 2029-12-31 and 2031-06-30.
- Four records (the fastest growers, best buys, opportunities, value score) are checked each night for figures that cannot be right in the
  stored SEC copy: earning more than it sells in all of four quarters, newest revenue at zero, or newest revenue under a
  tenth of both comparisons. A flag names the company and **never changes a list**.
- algo5's frozen seven and audit29's own guard are untouched.

## 6. Has any proposal been judged, and which kinds of idea pass?

No proposal of the engine has been judged: 14 made, 0 cleared the skeptic, 0 registered. Builders' tests of a change to our own
bet chance, all on history, none forward:

| Kind | Passed | Detail |
|---|---|---|
| new information | 6 of 24 | Weather 6 of 12, Props 0 of 12 |
| reshaping our own chance | 4 of 8 | all four are this round's Props shapes, variants of one idea; 0 of 4 before |
| more of the same history | 0 of 1 | |
| correcting the price | 0 of 6 | |

**Milestone, honestly: nothing is proven.** No registered challenger of our chance has been judged forward, and no chance of
ours beats the price. The first sequential looks are 2027-01-08 and 01-13.

## Checks after deploy

All routes answer only inside the first minutes of each half hour (seconds 20 to 420) and need the site's own key.

1. `mode=algo6-dry`: `wrote: false`; four lines under `inputs`; `list.flags` empty; `proposals.judged` 0.
2. `mode=algo6-air-dry&dry=1` once: `ok: true`, `answered: 7`, each station with at least 2 days ahead and `pastDays` 21. On
   `refused`, stop and leave it off.
3. If clean, `mode=algo6-air-on`. After the next feeds step, new Weather rows carry `oursJoint`.
4. After the next crowd write, `mode=algo6-check`: under `shadows`, `wx-joint-v1` has rows (all "reader off" before step 3) and
   `props-shape-v1` has rows; "the season record no longer gives the stored chance" should be rare.
5. After 00:30Z: `nightsWithBlock` has the night. After 23:03Z on 12-28, `list.written` is 1.

## Not verified

- The new reader has never asked its host from the site; only stand-in answers were tested. The history study read the same
  variables from the same host.
- The nightly block, both shadows and the routes have not run on the live store.
- How many companies the new check flags on real records (expected 0 to 2 of buys7's ten).
- That rain and wind of the newest run behave like the day-before runs the model was fitted on.

One fault, disclosed: the stored-range scorer stopped on a time format before it had scored anything; the parser was fixed and
the rules were not touched.

## Skipped, as too small to be worth it

- A second Props shadow (S1 or S4): the same idea, and the rule allowed one.
- Adding the four Weather inputs to the learning rule: needs a new rule version, and there are no forward rows yet.
- More Props inputs: 0 of 12 have passed.
- Colouring or listing the shadows on a page: nothing is judged.

## Top 10 for algo7

1. Switch the rain and wind reader on after its dry read, and confirm all three Weather versions speak on the same rows.
2. Why the rebuilt Weather base differs from our stored chance by 4.9 points: newest run against day-before run. If the newest run
   needs a smaller spread, that is a bigger lever than any input.
3. Props: the refitted line alone gains 0.0056 on later seasons. Compare it with the recalibration entry already registered.
4. Props rows where we say 0.31 and 0.54 happens: test the choice of rung and the player pool, since inputs and shape are ruled out.
5. A price-free chance of a short night (snap trend, age, depth), because 18 points of error sit there.
6. The first nights of the impossible-figures check: is each flag right?
7. Rushing after a blowout: is the winner's margin foreseeable without a price?
8. The first closing-price rows after 2026-12-30.
9. Highs and lows apart in the joint model: New York's highs and Los Angeles's lows do not gain.
10. An engine search that proposes new information, not new shapes of the price: its 14 proposals all failed the skeptic.

## Questions for the owner

None. Switching on the new reader is a deploy step with its own dry read.

## Changelog lines

- model: A new Weather test version uses four forecast signals together, including rain and wind. It did better on past readings and is now set up to be recorded in the background. The chances shown do not change.
- model: A new Props test version allows for quiet nights and rare big games. It did better on later box scores and is now recorded in the background. The chances shown do not change.
- model: Each night the engine now checks four stock lists for companies whose stored figures cannot be right, and names them.
- model: The engine now watches the ten fastest growers list too, and flags it if it stops writing.
