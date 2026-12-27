# bp11 audit: beat the price, round 11 of 40 (2026-12-27), focus G1: Weather's temperature centre

Built on 57555262, rebased onto main e0f59935 (bp10-a changelog). Script: `research/bp11/age_read.py`, figures in `age-read.json`. Code: `src/lib/bp11/`.
Registered at 21:38Z, alone in their commit, before any figure or code:
`2026-12-27-bp11-weather-correction-age-read` (descriptive) and `2026-12-27-bp11-weather-correction-acis-input` (amendment).

**Short answer.** The station correction has lost its newest days since 12-22. That has cost no accuracy we can measure:
it moves our centre by 0.1 F on average. The repair is built and **off**. It keeps the correction from ageing further and
from going silent; it is not expected to close the gap to the price. The overnight write does read newer forecasts, and
the correction it reads is the same one. In the later half its moves told us nothing about the final reading. No fault was
found there, and no new centre input was registered, because running tests already cover the ones we hold.

## What is new since bp10

- ACIS days are now stored (since 19:38Z 12-27), after a dry compare of 107 of 107 highs and lows equal.
- Every row's forecast and correction read times (stored since 12-23) had not been read by any round.
- The first look at the outage's cost, and at what an overnight move of our centre is worth.
- The NBM bulletin was read for the first time (21:09Z 12-27, 19Z cycle, all 7 stations; `mode=bp5-check`, 22:01Z). No row
  has used it yet (0 of 42 on 12-27); the 00Z write of 12-28 is the first that can.
- Unchanged, not repeated: width, average-miss, momentum and persistence fixes; the two writes' Brier (bp10).

## Item 1: the ageing correction

**How old.** `mode=e2e12-check`, 21:35Z: six stations' newest climate report is 12-21, Austin's 12-22. NOAA's daily
summaries fill a missing day only 10 to 11 days later (Denver and Philadelphia live on them alone: 20 days, newest 12-16).

| Write day | Days held of 21, six stations | Austin | If NOAA's summaries stopped too |
|---|---|---|---|
| 12-22 | 21 | 21 | 21 / 21 |
| 12-27 | 16 | 17 | 16 / 17 |
| 12-31 | 12 | 13 | 12 / 13 |
| from 01-02 | 11, all 11 or more days old | 11 | 10 / 11 |
| 01-06 (Austin 01-07) | 11 | 11 | **under 7: silent** |

So it drifts rather than going silent. Under 7 days the shown chance falls back to the raw model average.

**Who reads it.** The shown Weather chance ("Our pick"), the bets card's forecast-error line, and these registered versions:

| Version | Uses | When the correction is missing |
|---|---|---|
| shown chance (`2026-12-14-weather-correction-cli-forward`) | shift and width | falls back to the raw average; the entry leaves out and counts such units |
| wx-nws-v1, wx-obs-v1, wx-sday-v1 | shift and width | silent |
| wx-ens-v1, nbm-centre-v1 | width only | silent |
| the more-stations record (src7) | shift and width, Denver and Philadelphia included | raw average; nbm-centre-v1 silent |
| sig-01 | the shown chance itself | as the shown chance |
| wx-fwd-shift-v1 | not this store: its own settled readings | not affected |

No entry says what to do with an **old** correction, only with a missing one.

**Has it cost accuracy?** Stored rows only, 4 climate days since the stop: too few for a verdict.

| | Rows / days | Ours | Price | Gap (95% interval) | Our centre's miss / the price's |
|---|---|---|---|---|---|
| climate days before 12-23 | 938 / 24 | 0.1234 | 0.1011 | +0.0223 (+0.0117 to +0.0329), t 4.1 | 1.71 / 1.25 F |
| 12-23 to 12-26 | 161 / 4 | 0.1097 | 0.0858 | +0.0239 (+0.0092 to +0.0386), t 3.2 | 1.82 / 1.05 F |

The gap is the same size. The fresh correction was then rebuilt on the 17 station-days it would have changed: it moves the
centre by 0.10 F on average, 0.25 F at most, and scores **0.0011 worse** a row (102 rows, 3 days; our miss 0.03 F larger).
The t of -7.6 is not evidence: it comes from three days. The rebuild is approximate. It uses our own stored centre of each
day in place of the day-ahead average; the dry route makes the exact one. It agrees with bp10: leaning on recent misses
does not help.

## Item 2: fed again, as a data repair

**Is this a repair or a new version?** A repair, by how the register treated earlier ones: the quarterback input
(`2026-12-20-nfl2-qb-starter-from-play-by-play`) and the rain month (`2026-12-27-e2e12-climate-store-acis-feed`) were input
amendments, registered first, forward only, with bars, dates and written rows untouched. Same formula, same kind of
reading, equal on every day compared. ACIS is also the source the correction was first judged and passed on (12-02).

- Behind kv `climate-acis-correction`, **off**. On: the climate report where stored, else ACIS, else NOAA's summary.
- An ACIS day counts only when read 12 hours or more after it ended at the station, so an evening's preliminary figure
  never enters. The day-before write (15-16Z) therefore holds the days to two days before the write; the 00Z one adds a day
  once the feed's evening read is in.
- `mode=bp11-correction-dry` compares ACIS with the reports on each station's own high or low, and prints the correction
  both ways. Bar: 99% equal, at least 10 days at each of the seven stations.
- Every Weather row now stores `correctionDays` {n, cli, acis, ncei, newest}, on or off. Until today no row said how old its
  correction was: the stamp showed only when it was read, so it looked fresh throughout the outage.
- api.weather.gov stays refused to the store. No new host.

## Item 3: why nothing is gained overnight

From stored stamps (46 day-before and 30 overnight station writes since 12-23; 28 station-days hold both):

| What is read | Day-before write (15-18Z) | Overnight write (00Z, 02Z) |
|---|---|---|
| three-model forecast, hours old at the write | median 0.5, at most 1.0 | median 1.0, at most 1.0 |
| station correction, hours since read | median 1.6, at most 6.0 | median 3.9, at most 5.0 |
| finished days behind the correction | the same ones: none has arrived since 12-22 | the same |
| today's station readings | none (only the challengers read them) | none |

The forecast was read again on 28 of 28 station-days, about 8 hours later. So the write uses what Open-Meteo served within
the hour. **Which model run that was is not stored**, so "the newest run" is shown by read time only.

What the overnight move is worth (167 station-days, 27 days). Slope: 1 = the whole move was information, 0 = none.

| | Our centre moves | Slope (all) | Earlier half | Later half | Miss, first to second write |
|---|---|---|---|---|---|
| ours | 0.66 F | 0.48 (se 0.20) | 0.83 (0.30) | **-0.10 (0.26)** | 1.69 to 1.67 F (t 0.3) |
| price | 0.35 F | 0.77 (0.30) | 1.18 (0.40) | 0.51 (0.39) | 1.21 to 1.17 F (t 1.4) |

Our centre moves twice as far as the price's and half of it is noise. In the later half all of it was. This is newer
input carrying little, not a stale one. Nothing was changed.

After the registered read, one unregistered look (disclosed; nothing chosen from it): by station the slope runs from -2.0
(Miami) to 1.6 (Midway) on 20 to 25 days each. A half-and-half mean of the two writes' centres misses by 1.65 F against
1.67 F, and 1.72 against 1.79 F in the later half. That is an average of our own stored centres, a kind bp10 dropped.

## Item 4: a new centre input

**Nothing registered.** Each input we hold is under test for the centre: NBM's station median (nbm-centre-v1, 03-15; more
stations, first look 01-18), the Weather Service's figure (wx-nws-v1, 02-15), three voices (wx-ens-v1, 02-28), station-shifted
voices (03-31), today's miss (wx-obs-v1, 02-15). Another would split the same rows and raise every test's bar.

## Against the expected answer

Met: no measurable cost, move under 0.4 F, d inside 0.003; no silence on 12-28, 11 held days in January, 01-06 without the
summaries; forecast at most about an hour old; same finished days; no station reading; our move 0.5 to 1.0 F with a slope of
0.3 to 0.7 overall; the price's nearer 1. **Missed:** the later half's slope (-0.10) was not foreseen, and the rebuild's t
is over 2 (against the fresh correction, on three days).

## Milestone

**No registered challenger beats our current chance yet; none has been judged.** Weather: 1,099 rows, 28 due days, 0.1214
against 0.0988, gap +0.0225, t 4.81 (unchanged since bp10: no new grades). Props and Climate: unchanged since bp10. First
reads: 2027-01-08 (bp9), 01-13 (props-role-q-v1), 01-18 (src7's stations), 02-15 (shown stations).

## Upgrades

1. **The correction can be kept fresh** (off until the dry read). Before: its newest day is 12-21 and it would settle at 11
   old days. After the switch: 20 or 21 days. The owner can trust that the outage no longer eats into it.
2. **Every row says how old its correction is.** Before: hidden for five days. After: the count and newest day on each row.
3. **The outage's cost is bounded.** 0.1 F, no measurable loss. The owner can trust that rows since 12-22 are not spoiled.
4. **The overnight puzzle is answered as far as stored data goes:** newer forecasts, little information.

Four, not ten. Skipped as low value: storing each model's run time (three more requests a refresh; no decision waits on
it); any fix built on overnight moves; a page change.

## Re-ranked weaknesses (G1 first)

1. **Weather centre:** 1.72 F against 1.23 F. Waits for judged new inputs.
2. **Props at the scored row** (bp9, models10): most of its gap is there before late news, in rows with 3 to 6 past games.
3. **Our overnight forecast move is noisy** (re-ranked, now measured): slope 0.48, and -0.10 in the later half.
4. **Climate** (30 rows, 2 days): gap +0.0548; its rain and global-temperature tests are new and far from a read.
5. **NBM may be no better than ours** (bp10's stand-in).
6. **The station correction's age:** repaired once switched on; low cost either way.

## Ranked next round

1. nbm-centre-v1's first mornings (counts only), then src7's stations before 01-18.
2. props-role-q-v1's touched share before its 01-13 look; bp9's first look on 01-08.
3. Climate's gap: trace the 30 rows (which series, which inputs) before any idea.
4. Only if 3 persists at 60 days: test, registered first, whether the overnight write should lean on the earlier one.

## After the deploy

In a database window, `date -u` before each call. No migration.

1. `GET /api/jobs?mode=bp11-correction-dry`. Expect `clean: true`, `pairs` 100 to 110 with `equal` the same, `switchOn: false`.
   Per page station: `now.days` n 16 (Austin 17), newest 12-21 (12-22); `withAcis.days` n 20 or 21, newest 12-26 or later;
   `centreMoveF` within 0.5. Denver and Philadelphia: agree.days 0 (they hold no report). A `correction.error` = Open-Meteo
   did not answer: read again in a later window.
2. If clean: `mode=bp11-correction-on` (`switch.on: true`). If not: leave it off and keep the print.
3. `mode=bp11-correction-check` after the next 15Z or 00Z write that is at least 6 hours later: `held[].now` newest within two
   days, n 20 or 21; the day's `rows` all `stamped`, `withAcis` above 0. Before the switch: stamped, `withAcis` 0.

The learning engine lists `correctionDays` as a newly added field for one night. That is expected.

## Checks

- `src/lib/bp11/bp11.test.ts` (8 tests, via `scripts/bp11-suite.test.mjs`). Ten break-its, each caught: the 12-hour rule, today
  counted, the 10-day floor, 6 days enough, the switch ignored, NOAA before ACIS, ACIS before the report, asking on after a
  refusal, the row's field dropped, the kept copy's counts dropped.
- Related tests: 169 files, 1,628 passed and 0 failed on the normal clock, and the same 120 days ahead.
- narrow-tsc exit 0, eslint exit 0. The personal-information grep: 0 hits. No refused host was asked.
- No migration, dependency, workflow, package.json or changelog.ts edit. No chance changes until the switch.

## Not verified

- The exact correction both ways (prints on the dry route), and the live switch.
- ACIS at Denver and Philadelphia against climate reports: the store has none to compare.
- Which model run each write used.
- That the repair changes accuracy: not claimed; expected under 0.002 either way.

## Owner questions

None that block. The switch follows the owner's standing rule of 12-27 (another free source after a refusal) once the dry
read is clean. It does move the shown Weather chance slightly, forward only.

## Changelog lines

- data: Our Weather forecast's station correction can again use each station's newest official highs and lows, from the NOAA regional climate centers (ACIS), while the Weather Service's own report feed is refused. It stays off until its comparison with the stored reports passes.
- data: Every Weather forecast row now records how many days its station correction used, where they came from and the newest one, so an ageing correction shows at once.
- data: We checked whether the missing days had hurt our Weather chance: on the four days settled so far the gap to the market is the same size as before, and the correction would have moved our forecast by about 0.1 degrees.
