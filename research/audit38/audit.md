# audit38: the judge of the weather blend's percentiles, and the swing list's second bar

2027-01-01. No judge was run on live rows, no outcome of an open test was read, no register entry was added, and no bar, date or verdict changed. All tests use made-up rows. No live page or host was called from here. No migration, no new rows kept.

## 1. First: two things the owner should know about the percentile test

Both are about `2026-12-08-s4-nbm-percentiles`, due 2027-06-30. Both can be put right only by a new entry, and only before its figures are read.

**As things stand it will end as too few to tell.** It marks by the Weather Service's own climate report. That reader has been refused since 2026-12-22, and nothing newer is stored. A second official record of the same station readings (ACIS) is stored every day, and agreed with the reports on 156 of 156 days in the check of 2026-12-30. The judge can take it, tested, but that is switched off in the code (`ACIS_COUNTS`), because the entry names the report. Until then its counts say how many days ACIS would fill.

**Even with enough days it will most likely end as void, whether the percentiles are better or not.** The entry's own check gives each station another station's percentiles, moved to its own middle, and calls the test void if those also differ from the plain curve. They mostly will, since stations have like spreads. On 40 made-up half-years of each kind, seven stations a day:

| What is true in the made-up days | Passes | Void | Does not pass | Mean t |
|---|---|---|---|---|
| The percentiles know which days lean warm or cold | 0 | 40 | 0 | 8.5 |
| The plain figure is a degree off | 28 | 12 | 0 | 6.6 |
| The plain spread is a degree too narrow | 0 | 40 | 0 | 12.7 |
| The same middle and spread; only the curve's shape differs | 0 | 40 | 0 | 3.0 |
| The plain figure is right and the percentiles a degree off | 0 | 38 | 2 | -3.8 |

These stations were drawn alike, which is the hardest case for the check. Real stations differ more, so the true share is not known. A twin entry with the same rule and without that check, or with it only printed, would answer the question.

## 2. The judge (item 2)

`src/lib/audit38/percentiles.ts` (two programs) and `percentiles-judge.server.ts`, read by `mode=looks` on 2027-06-30. Days to 2027-06-27, from the first day both halves are kept. Before the day it reads counts only: whether a day has a report, never what it said. It never reads a price.

Where the entry leaves room, fixed now:

- **Ranges**: the exchange's own, built from the names of its questions. Seven of the nine stations have one; LaGuardia and O'Hare have none. Both open ends must be there. One missing range between two others is filled in, since ranges touch. Otherwise the day is left out and counted, whatever its reading.
- **Gain**: summed over all of a day's ranges, each chance held between 1% and 99%, as in the sister tests. The settled range alone is printed beside.
- **Percentiles**: the newest copy known by 20:30 UTC the day before. Baseline: `baselineOf`, as the amendment fixed it.
- **Family of six**: a sister test already read with enough rows brings its p; the others count as 1.
- **Order of verdicts**: too few, then void, then the bars.

Printed with no verdict: the 13 UTC days alone, the days by hour, each station, Chicago Midway alone and the rest without it, the lows, how often the reading fell in the 10 to 90 band, and the gain against our own corrected forecast.

Proven on: 80 made-up records where the two programs agree; a day worked by hand; a half-year of 1,239 station-days that comes back from the store unchanged; later copies after 20:30 ignored; a planted mistake and a dropped day, where nothing is kept.

## 3. The swing list's second bar (item 3)

`2026-12-14-m9-sw2-ensemble-vol-companion` asks whether the list also beats stocks that swing as much. It was owed before its parent's first judging, about March 2027. `companion.ts` (two programs) and `companion-judge.server.ts`.

- It waits for the verdict of `2026-12-12-sw2-ensemble-forward-v2`. A pass opens it that night, on the sessions that verdict was given on. If the number of sessions is not the parent's, nothing is kept.
- Any other verdict ends it with no figure worked out.
- The Swing tab shows its answer under the second record, in the entry's words.

Proven on: 60 made-up records where the two programs agree; a session worked by hand; a list that only swings more, which passes the parent and fails here; a list better at the same size, which passes both.

## 4. Tests nobody judges: 27 before, 25 after

The other four whose rows others write were read row by row. None can be judged as written. The list in `src/lib/algo11/judges.ts` now says why:

| Entry | What is missing |
|---|---|
| sig-07 report moves against options | For reports after the close, the implied move of the report's own day. The row also does not say before the open or after the close |
| sig-08 long shots by category | Slopes fitted on 2024, which is closed to tests |
| sig-23 coin options against the exchange | The price at the same minute (it may be half an hour old), the kind of level, and the options' expiry |
| swing scores against implied | A "likely group". The rows it names hold four chances and a stage, no such group; only the rebuilt score, another model, has one |

Writing a judge would have meant choosing these things after rows exist.

## 5. The saved answers (item 1)

Read 2027-01-01 about 02:31 UTC; counts only, no look open.

- **Writing**: coin drivers 1,537 units; commodity calls 16 sessions; news tests 13, 6 and 27; media features 10,674; indicator 17,177; the shrunk chance 9 sessions; gas 7; rain 5; cflmi 18; the two yearly temperature tests 1 each; the sixth media reading 6,459, of which 237 graded.
- **0, as expected**: `2026-12-21-signals1-best-buys-formula-challenger`. Its record waits for a list first written for the session of 2027-01-04.
- **Not answered**: two answers came back empty. One is the unusual-options test, which its own record judges. The other looks like a mistyped name.
- **Not in the saved files**: see steps 1 to 4 below.

No judge was found to count 0 where its record should write.

## 6. Exact steps for later

Minutes :00-:09 or :30-:39 UTC for every call.

1. **Now.** `/api/jobs?mode=looks&dry=1&id=2026-12-24-weak4-rain-month-forward`. Expect units above 0.
2. **Now.** The same with each of the five ids in research/audit37/audit.md section 3. Units of 0 for h2 or h8 = a fault.
3. **Now.** `/api/jobs?mode=algo10-calendar` and the price check, as research/audit36/audit.md section 5 steps 2 and 3; and the eight of audit35's nine not yet read.
4. **After release.** `...&id=2026-12-08-s4-nbm-percentiles`. The note gives the station-days with the percentiles, with the blend's own figure, with all ranges, with a report, and those ACIS would fill. The blend's own figure at 0 a day after release of audit37 = a fault; this also answers audit37's step 2.
5. **After release.** `...&id=2026-12-14-m9-sw2-ensemble-vol-companion`. Expect "still running".
6. **After 2027-01-05.** The formula challenger again. Still 0 once its first list is 20 sessions old = a fault.
7. **2027-06-30.** `mode=looks&id=2026-12-08-s4-nbm-percentiles`; save the answer and commit the row.

## 7. Not verified

- The live site after this change; no new judge has read a live row.
- How many days hold all ranges: read from the code that stores them, not counted.
- The true share of void answers on real days (section 1).
- The whole type check and the whole test run here; the build check does those.

## 8. Owner decisions

1. Let ACIS stand in for the refused climate reports in the percentile test? New entry, before any figure is read. Without it the test ends as too few.
2. Add a twin of the percentile test without the check that voids it? New entry.
3. sig-07, sig-23 and swing scores: a new entry each to store or name what is missing, or let them run out as too few. sig-08 can only run out while 2024 is closed.
4. Still open from audit37: writers for sig-05, 06 and 16; reading the props, weather trend or BUY map before 2028.

## 9. Skipped

- Item 4: waits for about 2027-01-12.
- Item 5 (c) and (d): not approved.
- Judges for sig-07, 08, 23 and swing scores: section 4.

## Overlap

kpm193 reads our chances against prices for the bet records. Nothing here reads a price, and its folder was not touched. sig-23, if ever judged, would use the same coin rows.

## Changelog lines

- model: Next June, one final answer will say whether the US weather blend's detailed chances beat a simple bell curve for the day's high.
- model: If our swing list passes its test, you will also see whether it beat stocks that swing just as much, so a win from bigger swings alone is not mistaken for skill.
