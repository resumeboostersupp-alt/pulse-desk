# bp10 audit: beat the price, round 10 of 40 (2026-12-27), focus G1: Weather

Built on main dec5269b, rebased onto b4efb4b4 (e2e12) before the first push. Scripts: `research/bp10/gap_cells.py` (figures in `gap-cells.json`),
`research/bp10/ens2_proxy.py`. Code: `src/lib/models3/weather-ens.ts` (one reason's words), `src/lib/algo2/silence.ts`
(one word). Register: `2026-12-27-bp10-weather-gap-cells-read` (descriptive), alone in its commit at 19:13Z with its cuts,
halves and expected answer, before any of them was computed.

**Short answer.** The Weather gap is our centre: 86% of it, against 15% for our width. It sits at every write, station
and lead, in both halves, and mostly one range away from our centre. No station is a stable culprit. Our miss changes sign
between the halves, so no fixed correction can remove it: four price-free fixes failed on the later half. No new
challenger is registered.

## What is new since bp9

- 42 graded Weather first rows (1,057 to 1,099) and sig17's live weekly scorecard.
- First comparison of the two daily writes on the same contracts, first named-then-confirmed cells, first split of the
  gap into centre and width.
- The first retrospective of this track.
- Unchanged and not repeated: Props (no new cut), the NBM reader (bp9's fix is not live), bp7, bp8 and bp9 checks.

No live route was called this round. The rows are the stored export models10 read in the 19:00Z window. They
reproduce the 18:30Z scorecard exactly: 1,099 rows, 28 due days, 0.1214 against 0.0988, gap +0.0225, t 4.81.

## Item 1: where the gap lives

Gap = our miss score minus the price's (above 0: the price was closer). t is clustered by due day. The earlier half is
due days 11-30 to 12-13 (518 rows), the later half 12-14 to 12-27 (581 rows). A cell is **named** on the earlier half
(60 rows, 8 days, t 2, gap share 1.5 times its row share) and **confirmed** on the later one (t 2, 1.25 times).

### The two writes, on the same 1,076 contracts

| Write | Ours | Price | Gap | t | Earlier / later half |
|---|---|---|---|---|---|
| day before, from 14Z (nearly all 15-16Z) | 0.1199 | 0.0980 | +0.0219 | 4.71 | +0.0196 / +0.0241 |
| about 00Z on the day | 0.1196 | 0.0949 | +0.0247 | 5.90 | +0.0179 / +0.0309 |

Overnight our chance gained 0.0003 (t 0.1) and the price 0.0030 (t 1.7). In the later half the gap grew by 0.0068
overnight (t 2.3), because ours got worse (-0.0032, t -1.3). A fresher model run has not made our chance better. The cause
is not known.

### Cells

| Cell | Rows | Gap (t) | Share of rows / gap | Earlier / later half | Verdict |
|---|---|---|---|---|---|
| **range 0-2 F from our centre** | 357 | +0.0357 (4.9) | 32% / 52% | +0.0365 / +0.0350 | **named, confirmed** |
| of which the colder side | 178 | +0.0452 (5.9) | 16% / 32% | +0.0451 / +0.0453 | **named, confirmed** |
| range holding our centre | 181 | +0.0320 (2.6) | 16% / 23% | +0.0206 / +0.0420 | not named (t 1.0) |
| 2-4 F away | 310 | +0.0142 (2.2) | 28% / 18% | +0.0146 / +0.0139 | not named |
| over 4 F away | 241 | +0.0050 (1.4) | 22% / 5% | +0.0005 / +0.0089 | not named |
| six highs / the New York low | 948 / 151 | +0.0221 / +0.0250 | 86/85%, 14/15% | alike | not named |
| Austin | 162 | +0.0195 (1.8) | 15% / 13% | +0.0336 / +0.0064 | named, **not confirmed** |
| Chicago Midway | 144 | +0.0287 (2.0) | 13% / 17% | +0.0105 / +0.0416 | not named |
| Miami | 164 | +0.0300 (2.1) | 15% / 20% | +0.0260 / +0.0338 | not named |
| 37, 38, 39, 40+ hours left | 415, 258, 189, 237 | +0.0257, +0.0170, +0.0217, +0.0237 | | | none named |
| price 0.40-0.60 | 141 | +0.0523 (3.0) | 13% / 30% | +0.0464 / +0.0578 | not named (t 1.7) |
| price 0.60 and up | 29 | +0.1837 (3.7) | 3% / 22% | +0.2279 / +0.1479 | too few |
| centres under 1 F apart | 598 | +0.0089 (3.1) | 54% / 22% | +0.0073 / +0.0105 | not named |
| centres 2 F or more apart | 185 | | 17% / 45% | | thin in the earlier half |

The colder side is no usable lead. We said 0.251 and 0.236 there (earlier, later half); it happened 0.193 and 0.221. The
range on the warmer side went the other way in the earlier half and level in the later one. The loss there comes from
missing in both directions, not from one lean. The gap is also lumpy: 10 of 187 station-days hold 36% of it, 20 hold 60%.

### Centre or width?

171 station-days (1,026 rows). A Normal was fitted to our stored ranges and to the price's, then centres and widths swapped.

| | All | Earlier | Later |
|---|---|---|---|
| Gap | +0.0239 | +0.0213 | +0.0262 |
| **from the centre** | **86%** | 91% | 82% |
| from the width | 15% | 13% | 17% |
| the rest | -1% | -4% | +1% |
| our centre's miss / the price's (F) | 1.72 / 1.23 | 1.64 / 1.27 | 1.80 / 1.18 |
| our centre's signed miss (F, + = we ran cold) | +0.02 | +0.49 (t 1.5) | -0.40 (t -1.5) |
| our width / the price's (F) | 1.95 / 1.50 | 2.06 / 1.46 | 1.85 / 1.53 |

Our width is honest for our centre: 1.95 F stated against a 2.23 F root-mean-square miss. The price's smaller width is
earned by its better centre.

### Four price-free fixes, chosen on the earlier half and scored on the later

| Fix | Chosen | Earlier half | Later half | |
|---|---|---|---|---|
| multiply our width | 1.1 | +0.0002 | -0.0005 (t -0.8) | no |
| add each station's average miss | | +0.0042 | **-0.0043** (t -1.4) | no |
| add a share of the last 3, 5 or 7 misses | 7 days, 0.25 | -0.0016 | -0.0015 (t -1.9) | no |
| lean toward or away from the last reading | away, 0.1 | +0.0010 | **-0.0085** (t -2.2) | no |

(+ = a lower miss score.) Our recent misses do not predict the next one.

### Against the expected answer

Met: the two writes alike (1.13 times); highs and low alike; no station confirmed; hours left names nothing; ranges within
2 F hold 75% of the gap on 49% of rows; centre 86%, width 15%; both misses in range; all four fixes fail. **Missed:** the
range holding our centre was expected to be the confirmed cell, its neighbours were; prices of 0.40 and up hold 51% of the
gap but fail the naming rule; station-days 2 F or more apart hold 45%, not 80%.

### What already covers each cell

| Cell | Registered tests (judge date) |
|---|---|
| centre, day-before write | wx-nws-v1 (02-15), wx-obs-v1 today's miss (02-15), nbm-centre-v1 (03-15), the same rule on more stations (src7, first look 01-18) |
| centre, 00Z write | wx-ens-v1 (02-28) |
| the correction itself | 2026-12-14-weather-correction-cli-forward (04-07) |
| width and shape | weak3 k 0.65 (02-15), s4-nbm-percentiles, the learning rule (02-20) |
| single voices | weather-forward-nbm, wx-fwd-shift-v1 (03-31), sig-01, s4-extra-forecasts |
| settlement day | wx-sday-v1 (03-01), sig-13, s4-observed |
| closing price | algo3 CLV Weather (first look 01-20) |

The confirmed cell is the centre miss seen from one range away, and every centre test covers it. Item 3's condition, a
stable cell no entry covers, is not met. **Nothing registered.**

## Item 2: the morning write

wx-ens-v1 needs three voices the forward log writes from 17:00 UTC, after the 15-16Z write. It can never speak there.

**Choice: correct the reason, do not register wx-ens-v2.** Two versions made only of voices at hand in the morning were
tried on 134 station-days (due 12-04 to 12-23) that models1 and models3 had already read, with the forward log's 17Z
figures standing in for the voices:

| Centre | Miss (F) | Gain over ours | Earlier / later half |
|---|---|---|---|
| ours | 1.72 | | |
| mean of NBM and NWS | 1.83 | -0.0047 (t -1.0) | -0.0109 / +0.0014 |
| mean of NBM, NWS and ours | 1.70 | +0.0005 (t 0.2) | -0.0051 / +0.0059 |
| NBM alone | 1.97 | -0.0106 (t -2.0) | -0.0168 / -0.0046 |

The stand-ins are an hour or two newer than the rows, which flatters them, and they still show nothing. A test expected to
fail would only make every other test's bar harder. **Warning for nbm-centre-v1:** its centre is a different NBM product
(the station bulletin's median), so this is not its result, but Open-Meteo's NBM figure was worse than ours here.

The row now says "no nbm figure stored yet (by design: the forward log writes this day's voices from 17:00 UTC the day
before, after this write)". From 17:00 UTC on, a missing voice keeps the old words, since that is a fault. The engine's
silence watch reads "by design" as information, not a flag, when at least 80% of the silent rows say so. No chance, rule,
parameter or register entry changes. Rows already written keep their words.

## Item 4: retrospective of bp1 to bp9

**Which upgrades moved a judged score: none.** No bp entry has reached its judge date, and none may touch a shown chance
before it passes. The Weather gap went from +0.0232 (bp1) to +0.0225 now and Props from +0.0085 to +0.0091. Neither is
the track's doing: only new rows moved them.

| Round | What it built | State |
|---|---|---|
| bp1, bp2 | the diagnosis; the scoreboard route; props-role-v1 | role: 02-16 or later |
| bp3 | props-book-v1 and v2, props-count | 02-16 or later |
| bp4 | wx-sday-v1; the exchange's Bitcoin quote on each window | 03-01; at 500 paired windows |
| bp5, bp6 | nbm-centre-v1 and its reader | 03-15; no row spoken yet |
| bp7 | the sequential design; writes after news | a method and a store |
| bp8 | props-role-q-v1 | first look 01-13 |
| bp9 | NBM reader fix; what late news is worth | first look 01-08 |

The register does hold judged tests of these kinds of idea from other tracks:

| Kind | Judged | Result |
|---|---|---|
| Station facts in the Weather centre | weather-bias-correction | **passed** (t 7.7 and 7.5) against the uncorrected forecast; it still lost to the price |
| Recalibrating our own chance | m5 weather layer (t 0.7), models8 recalibrated picks (t 0.4), models8 Bitcoin (t -1.3), learn5 | 0 of 4 |
| Pulling our chance toward the price | models8 pooled | did not pass (t 1.96) |
| Correcting an exchange's price | likelier side, better-than-price, polymarket-shrink, cheap yes, archive search, longshot fills | 0 of 6 (taking the bookmaker's cut out of odds, devig-method, passed by a very small margin) |
| A model from free box scores | nfl-game-model | did not pass |

**The one kind that has moved a judged score of our own bet chance is new information about the thing being settled.**
Reshaping the chance we already hold never has.

**Dropped by this track from now on:**
1. Recalibrating, sharpening or widening our own chance (0 of 4 judged; width fails again here).
2. Corrections from our own recent misses on Weather (station average, momentum, persistence; models6's voice weights).
3. New averages of the same stored Weather voices (models3, models6 and this round).
4. Any correction of the price or blend toward it, already barred as "ours".
5. Counting a read-only route or a reworded reason as progress on G1. They are upkeep, this round's fix included.

**Kept:** inputs we do not yet hold, read before the write (roles, sportsbook lines, station bulletins, same-day readings),
each with checkpoints where allowed.

The owner's stop rule (no judged gain in 15 rounds once tests start being judged) has not started for this track. Its
first look is 2027-01-08.

## Milestone

**No registered challenger beats our current chance yet.** None has been judged.

| Group | Ours | Price | Gap | t | First read |
|---|---|---|---|---|---|
| Props (3,644 rows, 16 days) | 0.2183 | 0.2091 | +0.0091 | 2.70 | 2027-01-13 (props-role-q-v1) |
| Weather (1,099 rows, 28 days) | 0.1214 | 0.0988 | +0.0225 | 4.81 | 2027-01-18 (src7's stations); shown stations 02-15 |
| Climate (30 rows, 2 days) | 0.1189 | 0.0640 | +0.0548 | 3.82 | none |

Props and Climate are sig18's 18:30Z read.

## Upgrades

1. **The Weather gap has an address.** Before: "our centre is off". After: 86% centre, 15% width, the same at both writes, no
   station to blame. The owner can now trust that width or per-station tuning will not close it.
2. **Four cheap fixes are ruled out on held-out days.** Before: untried on our own centre. After: none gains. The owner can
   now trust that rounds will not be spent on them.
3. **A silent challenger says why.** Before: "no nbm figure stored", which algo2 read as waiting for a switch. After: the
   true, by-design cause, and no false flag. The owner can now trust the engine's list of silent tests on this one.
4. **The track says what it drops.** Before: nine rounds with no review. After: the table above.

Four, not ten: nothing else was new. Skipped as low value: wx-ens-v2 (item 2); a live route for these cells (the script
reruns on any export); a chart.

## Re-ranked weaknesses (G1 first)

1. **Weather centre**: no free fix left in stored data; only new inputs count (NBM bulletin, today's readings).
2. **Props at the scored row** (bp9): about five sixths of that gap is there before later news.
3. **Our Weather chance does not improve overnight** (new): the price does. Cause unknown.
4. **The station correction is ageing** (e2e12): its climate reports stop at 12-21, and older days fill in 10-11 days late.
5. **NBM may be no better than ours** (new, from a stand-in).
6. Props role blindness; Questionable starters; proof is slow (unchanged).

## Ranked next round

1. The first two NBM mornings (`mode=bp5-check`): seven stations, voices spoken. Counts only.
2. Once e2e12's ACIS dry read is clean: register the correction on fresh ACIS readings, expected answer first.
3. Why the 00Z write gains nothing: compare the forecast and correction read times of the two writes, from stored times only.
4. props-role-q-v1's touched share after the full week, before its 01-13 look.
5. bp9's first look on 2027-01-08, if it has 450 units.

## After the deploy

No migration, switch or new route. In a window, `GET /api/jobs?mode=bp5-check`: from the first 15-16Z write on the new
build, the silent reasons for ens read "no nbm figure stored yet (by design: ...)" on about 42 rows. Rows from the 00Z write
speak, or give the old words if a voice is really missing. If the morning rows still say only "no nbm figure stored", the
build is not live or the write came after 17:00 UTC.

## Checks

- `src/lib/bp10/bp10.test.ts` (5 tests, via `scripts/bp10-suite.test.mjs`). Two failed on the old code and pass now.
- Six break-its, each caught: always by design; 17:00 itself counted as early; the wrong day; the climate day not passed;
  the watch not reading "by design"; the centre's mean changed.
- Related tests: 146 files, 1,424 passed and 0 failed on the normal clock, and the same with the clock 120 days ahead.
- narrow-tsc exit 0, eslint exit 0. The personal-information grep: 0 hits. No refused or outside host was asked.
- No migration, dependency, workflow, package.json or changelog.ts edit; no shown chance touched.

## Not verified

- The new words on a real row: they appear at the first morning write after the deploy.
- The halves are not fresh data. "Confirmed" means stable across two halves already seen in total, not proven forward.
- The first run of the script used 1,115 rows, because it missed that 16 contracts were first written as Climate rows. It was
  corrected to the scoreboard's rule before any figure above was written. No verdict changed except Austin, which became
  named in the earlier half.
- The centre and width split assumes Normal shapes. They fit our ranges to 0.009 and the price's to 0.021 per range.
- Whether the ageing correction has already cost anything: not measured.

## Owner questions

None.

## Changelog lines

- data: We traced why our Weather chance trails the market on 1,099 settled lines: 86% of the gap is our temperature forecast being off, not how wide a range we allow. Four simple fixes were tried on held-out days and none helped, so our chance is unchanged.
- fix: The three-voice Weather test now says why it is silent at the morning write (its forecasts are written later, at 17:00 UTC) instead of "no figure stored".
