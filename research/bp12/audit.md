# bp12 audit: beat the price, round 12 of 40 (2026-12-28): Weather and Climate gaps

Built on main b31e3eb7, rebased onto a4725187 (buys6). Script: `research/bp12/climate_trace.py`, figures in `climate-trace.json`. Code: `src/lib/bp12/`.
Registered at 03:44Z, alone in their commit, before the script, the code or any figure:
`2026-12-28-bp12-climate-gap-trace` (descriptive) and `2026-12-28-bp12-nbm-denver-philadelphia-input` (amendment).

**Short answer.** The Climate gap is not about climate. Its 30 rows are Weather's first temperature contracts, all written
on 29 November, and most of the gap is what you would expect if the price was simply right. Denver and Philadelphia were
silent because our own station list left them out; the site already held their bulletin, and they now read it. The
three-voice test speaks at the 00Z write and cannot at the morning one; bp10 already made it say why. The station
correction's repair is switched on and holds fresh days, but **no written row has used it yet**.

## What is new since bp11

- A live read in the 04:00Z window of 12-28 (from Actions, three counts-only routes): the first write with the bulletin.
- The first look at the 30 Climate rows one by one, and the first luck figure for them.
- Unchanged, not repeated: bp10's cells, its morning stand-ins for the three-voice test, bp11's cost of the outage.

## Item 1: the Climate gap (30 rows, 7 station-days, 2 due days)

Every row is a daily high or low (Austin, Miami, Los Angeles, Chicago, Boston, Washington, New York), first written
2026-11-29 at 19:12 to 19:21Z in a group then called Climate. Today's Climate cards (rain, global temperature) carry no
shown chance of ours, so **the line cannot grow from them**.

What we knew: the average of two forecast ensembles, blurred by a fixed 1.5 F, with no station correction (the correction
was committed 35 minutes later) and no reading from the station. Ours 0.1189, price 0.0640, gap +0.0548.

| Cause | Station-days | Rows | Share of the gap |
|---|---|---|---|
| **The day was already under way.** The price could see that day's readings; our chance could not | 3 (Austin, Miami, Los Angeles) | 14 | 60% |
| **Our day-ahead forecast.** Centre too low and range too wide; the corrected write six hours later was no closer | 3 (Chicago, Boston, Washington) | 12 | 51% |
| No gap: ours was closer | 1 (New York low) | 4 | -11% |
| The missing station correction, by itself | 0 | 0 | 0% |

| Station-day | Reading | Our centre / width | Price's centre / width | Gap (sum) | Gap at the next write |
|---|---|---|---|---|---|
| Austin, 29 Nov | 65 | 63.1 / 1.7 | 65.5 / 0.7 | +0.18 | |
| Miami, 29 Nov | 80 | 79.1 / 1.6 | 80.0 / 0.6 | +0.35 | |
| Los Angeles, 29 Nov | 73 | 72.2 / 2.7 | 71.9 / 0.8 | +0.45 | |
| Chicago, 30 Nov | 42 | 40.5 / 2.0 | 41.7 / 1.1 | +0.38 | +0.45 |
| Boston, 30 Nov | 59 | 58.8 / 2.4 | 59.3 / 1.5 | +0.23 | +0.34 |
| Washington, 30 Nov | 63 | 61.3 / 2.1 | 62.1 / 1.4 | +0.24 | +0.34 |
| New York low, 30 Nov | 44 | 41.7 / 1.9 | 44.5 / 1.1 | -0.18 | +0.19 |

- Our centre missed by 1.33 F, always on the cold side; the price's by 0.51 F. Here 68% of the gap is width and 30% centre,
  the reverse of Weather's main rows (15% and 86%): on a day under way the price's range is under 1 F wide.
- **The correction would not have helped.** At the next write (16 of the rows again, corrected) it warmed our forecast too
  far and all four station-days got worse. The committed autumn offsets, tried on five stations, score 0.1186 against 0.1063.
- **Luck.** If the price were exactly right, a gap of +0.0421 would be expected from how far apart the two were. The other
  +0.0127 is luck, under half a standard deviation (0.0272). So the rows fit "the price knew more" and say nothing finer.
- **The t of 3.82 is not evidence.** It rests on two days, so one degree of freedom: p 0.16. By station-day t is 2.9 on seven.

**Nothing registered from it.** The largest cause is already gone: days under way are not written any more. The second is
the Weather centre, which running tests cover. The rows stay as graded; the Track record line now says what they are.

Against the expected answer. Met: temperature rows, not climate; day under way largest (60%); p near 0.16; expected gap if
the price were right inside 0.03 to 0.06; nothing left to register. **Missed:** the missing correction was expected to
explain 1 to 3 station-days and explains none; the offsets were expected to help and did not; our miss was 1.3 F, not 2 or more.

## Item 2: Denver and Philadelphia

- **Not the bulletin, the parser or the station ids.** The research reader (sources round 4) has stored both from the same
  NOAA bulletin since 12-09: 208 values for KDEN and 202 for KPHL at 04:01Z.
- **Cause:** bp5's reader asks for its frozen list of seven stations. src7 added nine series on seven stations, two of them
  not on that list. At the 00Z write 30 of 54 rows spoke and all 24 silent ones were these two stations.
- **Fix:** on those two stations only, the same frozen rule reads the research copy the site already keeps every six hours,
  with that copy's own read time and all the rule's guards. No request is added, on any host. bp5's list, reader and entry
  are untouched, and no other station falls back to the research copy.
- It is an input amendment of src7's test: units are added before any look, forward only, and every look must also print
  the result without the two stations. The design's hash is unchanged.
- **Needed before 01-18?** The 300-unit floor should be met without them (30 speaking rows a write). They add about 24.

## Item 3: the three-voice test at the morning write

Silent by design: the forward log writes its voices from 17:00 UTC, after the 15Z write. bp10 found this, put the true reason on
the row, and tried two versions made of morning voices: neither helped on both halves, so none was registered. Those
inputs have not changed, so it was not tried again. New: it spoke on **42 of 42** rows at the 12-28 00Z write, as did the
bulletin test, its first rows ever. The new words can first appear at the 12-28 15Z write; the rows read carry the old ones.

## Item 4: the station correction, first count

Read 04:01Z 12-28, switch on since 23:31:37Z 12-27. All nine stations: 21 days held, newest 12-26 (before the switch: 16 or
17 days to 12-21 or 12-22; Denver and Philadelphia 11 days to 12-16).

**Rows written with it: 0.** All 96 rows of 12-28 (42 Weather, 54 more-stations) carry no day count, because the board keeps a
correction for up to six hours and that write still used one kept from before bp11. This is how the code is meant to work,
not a fault. The first write that can use it is 15Z on 12-28. No accuracy was read.

`mode=bp12-check` gives the registered report's first count: first rows since the switch with and without an ACIS day, graded and
waiting, and how many carry each amended test's chance. Counts only.

## Upgrades

1. **The Climate line is explained.** Before: a second group that seemed to trail the price at t 3.8. After: 30 first-day
   temperature rows on two days. The owner can stop treating Climate as a gap of its own.
2. **Denver and Philadelphia can speak.** Before: 24 of 54 rows a write silent. After: all nine series, so that test fills
   almost twice as fast.
3. **The correction's repair can be followed** by one counts route, instead of being assumed live.

Three, not ten. Skipped as low value: a new three-voice version (bp10's stand-ins failed); storing the copy's name on each
row (the station says it); re-scoring or moving the 30 rows (graded as written).

## Weakness found, not changed

The weekly scorecard calls a group "the price closer" from two due days and |t| of 2. With two days that t needs to be about 12.7 for
p 0.05. The rule is registered (`2026-12-27-sig17-weekly-scorecard-read`), so a stricter floor needs its own entry.

## Milestone

**No registered challenger beats our current chance yet; none has been judged.** Weather +0.0225 (1,099 rows, 28 days) and Props are
unchanged since bp10: no new grades were read. First reads: 01-08 (bp9), 01-13 (props-role-q-v1), 01-18 (src7's stations).

## Ranked next round

1. After the 12-28 15Z write: `mode=bp12-check`; rows with an ACIS day, Denver and Philadelphia speaking.
2. A new scorecard version whose reading uses the t's own degrees of freedom (registered first, expected answer first).
3. bp9's first look on 01-08; src7's on 01-18, with and without Denver and Philadelphia.
4. nbm-centre-v1's silent rows by reason after one full week.

## After the deploy

No migration, no switch. In a database window:

1. `GET /api/jobs?mode=src7-wx-more-dry&dry=1`. Expect `nbmKept.stations` 7, `research.on: true`, `research.stations` KDEN and KPHL,
   `nbmWhy` without "no bulletin block for the station", `withNbm` equal to `wouldWrite`.
2. After the first 15Z or 00Z write on the new build, `GET /api/jobs?mode=bp12-check`. Expect KDEN and KPHL with `spoke` equal to
   `rows` for that write, `lookAhead` 0, `oldestCycleHours` under 36; `copies.equal` equal to `copies.pairs` (0 pairs is fine when
   the two copies hold different cycles); `correction.firstRows` with a "with ACIS" line from the 12-28 15Z write on, `fewestDays` 20
   or 21. A "not stamped" line of the 00Z rows is expected and stays. If only "not stamped" lines exist after a 15Z write, the
   repair is not reaching the rows: tell the bp track.
3. The Track record tab's Climate line ends "...a few days cannot prove a gap."

## Checks

- `src/lib/bp12/bp12.test.ts` (8 tests, via `scripts/bp12-suite.test.mjs`). Eight break-its, each caught.
- The full tests, typecheck and build run in Actions on this branch. eslint is clean on the files changed.
- No feed parser changed: a trial merge with e2e14 passes its `parser-versions.test.ts` with no bump.
- The personal-information grep: 0 hits. No weather host was asked, and nothing was read from the database except the three
  counts routes above. No migration, dependency, workflow, package.json or changelog.ts edit.

## Not verified

- A real Denver or Philadelphia chance, and that the two copies agree: both print after the deploy.
- The new silence words on a real morning row, and a row that used an ACIS day: the first can come at 15Z on 12-28.
- Which ensemble run the 30 rows used, and whether a tighter width would have helped: not stored, not tried.
- The centres and widths come from 4 to 6 stored ranges a station-day; ranges with a wide quote were never written.

## Owner questions

None.

## Changelog lines

- data: We traced the Climate group's gap to the market: all 30 settled rows are temperature bets from our first day, 29 November, 14 of them written when the day was already under way. The Track record page now says so.
- data: Denver and Philadelphia now get the National Blend of Models version of our temperature chance in the hidden test record, from a bulletin the site already reads. Nothing on the Weather page changes.
