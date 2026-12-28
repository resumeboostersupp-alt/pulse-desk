# algo8: a fresher Weather forecast, and the way to our next verdicts

Learning engine, round 8 of 175. 2026-12-28. Built on algo7. No shown chance, pick or verdict changes. No new host.

Register entries, each before its script or code: `2026-12-28-algo8-weather-morning-write-history`,
`2026-12-28-algo8-shadow-looks-reading-rule`.

## In one line each: what you can now do or trust

- You can trust that a Weather chance made on the morning of the day would be better than the two we write now. It is not switched
  on, not even as a test: our own rule asked for 1,500 station-days and only 1,416 counted.
- You can trust the dates: the Weather test versions (from 2027-03-31) and the Props shape (2027-02-17) now have a judge that was
  walked from stored rows to verdict. Before this round nothing could have read them.
- Once the reader below is switched on, every Weather row says which forecast run it used and how old that run was.

## 1. The morning write

**A correction first.** The brief says 85% of our gap is forecast age. algo7's 85% is a share of the 4.5 points between our
stored chance and the chance a study rebuilds. It is not a share of our gap to the price. On the price, bp10 found that our overnight write
(about 9 hours fresher) was no better than the first: 0.1196 against 0.1199 on 1,076 contracts.

**What was measured.** The blend our chance uses has no archive by run that we may read: the maker's archive of single runs
disallows all robots, so it was not asked. NOAA's own blend is kept hour by hour in the public bucket the site already reads. So the
runs were compared on that forecast, with the bucket's time stamp as proof that each was out at the time of the write.

1,416 station-days, 2026-01-01 to 12-26, six high stations, the same made-up ladder for all three writes:

| Write | Run used | Usual miss | Brier a range |
|---|---|---|---|
| First, 15:36Z the day before | 14Z the day before | 2.31 F | 0.1283 |
| Overnight, 00:08Z | 23Z the day before | 2.17 F | 0.1247 |
| Morning, 08:00 station time | 12Z on the day | 1.96 F | 0.1195 |

| Comparison | Gain a range | t | Both halves | At all six stations |
|---|---|---|---|---|
| Morning over first | 0.0088 | 10.4 | yes | yes |
| Morning over overnight | 0.0052 | 7.2 | yes | yes |
| Overnight over first | 0.0036 | 6.7 | yes | yes |

**Our own blend, an estimate only.** Straight lines between algo7's ages on 1,392 of the same station-days: morning over first 0.0134 a
range, over overnight 0.0097. This is interpolated, not measured.

**The rule said no.** Four conditions were fixed before the run. Three hold. The fourth, 1,500 scored station-days, does not: 714
were left out because the 12Z file was stamped after 08:00 at the station. Boston, Washington and Miami kept 121 days each, against
about 350 at the others, and by the counts at most two of them after June. The entry says the conditions do not change after the first run, so no
forward version was registered or built. The shortfall says nothing against the idea; it says 08:00 is too early in the east.

**Against the expected answer:** the misses came out larger than expected (morning 1.96 F, expected 1.3 to 1.7) and both gains are just
under the expected ranges (0.010 to 0.025 and 0.006 to 0.016). The best spread of the morning run is 0.93 of the first write's, not the 0.70 to 0.90
expected, so algo7's 0.8677 would have been a little too sure.

**No look-ahead:** 300 of 300 units rebuilt from cut data were equal; all 300 changed when one more day was cut. The proof's
"closest file" line can only print 0 and means nothing; the check itself is made file by file.

**What this does not say:** that a morning chance beats the price. The price at 08:00 has read the same runs.

## 2. The age of the forecast, stored

Every new Weather row carries `runs` (for each of the three models, the run and its age in hours at the write), `runsSure`
(whether the run times were read after the forecast), and our own `centre` and `spread`, which were not stored before. Rows already
written are untouched, and no chance reads any of it.

- Source: the run times Open-Meteo publishes on api.open-meteo.com, which the board already reads. **3 requests every 2 hours, 36 a
  day**; the maker says these do not count toward its limits. A run counts as used 10 minutes after it is out, as the maker advises.
- Off until a dry read is clean. While off, a row says so.
- At the write a newer run can be missing from the list, so the night's block works the ages out again from the full list.
- Over the US the American model may be mixed with a finer hourly one for the first two days. That run is not recorded.

## 3. The judges that did not exist

`mode=algo8-looks` reads four entries and the family rule. Before a look's date, or under its count, it selects no settlement. When a
look is due it is read once and kept; later grades do not move it. The nightly step takes the look on the first night it is due.

Walked in an empty database on made-up rows, with an injected clock:

| Case | Result |
|---|---|
| Weather, planted gain, the night before | counts only; no statement reads a settlement |
| The same on 2027-03-31 | one look each, all three PASS, the family counts **one** finding |
| Grades turned over afterwards | the kept look stays |
| Weather, no gain | CONTINUE; the family confirms nothing |
| 2,520 of 3,000 contracts on the day | not read |
| Props shape, better than the refitted line but worse than our own chance | CONTINUE, as the entry asks |
| An entry that already passed | no further look opens (algo7's reader would have opened one) |

One wording could be read two ways: "the first row that carries a number". The rule used is the contract's first row, kept only if it
carries the numbers. The count under the other reading is printed beside it.

## 4. Props: what we do not know before kickoff

Nothing was scored on history this round. Each candidate is barred, already judged, or already in a forward test that a score would spoil.

| Information | Free source | Stored with a time? | Why not scored now |
|---|---|---|---|
| Inactives, 90 minutes before | none allowed: the league's page is barred by its terms | no, only the price at that hour | no source |
| Practice status | the injury report file | since bp9, as first read | the history file has no time of change, so it would look ahead |
| Injury status | the same | yes | in three running test versions |
| Snap share and depth chart moves | nflverse files | depth charts yes, snaps by a fixed lag | models11 tried both together, failed its first gate (t 1.43) and closed the idea for the season |
| Coach and beat reports on a player's role | headlines the site already reads | yes, since 12-07 | its forward entry is unjudged; a score would be a peek |
| Players dropped by fantasy managers | Sleeper | yes | in a forward test |
| Fantasy projections | Daily Fantasy Fuel | yes | in a forward test |
| Opponent, pace, rest, travel, venue | box scores | yes | algo5: 0 of 11 Props inputs passed |
| Every other rung of a player's ladder | our own board, no request | **no** | see below |

**The most useful gap is ours.** The board keeps one contract per player and stat: the one whose exchange price is nearest even
money. So every stored Props row was chosen by the price. That fits algo7's first explanation for "we say 0.31 and 0.54 happens". Storing our chance on
every listed rung would give rows the price did not choose. It is the top Props item below.

## 5. Weakness scan: only what is new since algo7

Newest night 2026-12-28, the one algo6 and algo7 read; the next is 00:30Z on 12-29. Read-only routes at 09:32Z.

| Weakness | Evidence | What this round does |
|---|---|---|
| Four forward entries had no judge | no code read them | written and walked |
| An entry that passed would have been opened again | algo7's reader never asked whether it had ended | fixed |
| The March Weather look depends on a switch | the joint version is silent until the rain and wind reader is on; 42 contracts a day, 3,000 needed | the night's notes give the pace. **Switch it on by about 2027-01-16**, or the look waits a day for each day lost |
| The new test versions had no rows yet | wx-joint-v1 0, props-shape-v1 0 at 09:32Z, just after release | look again after the next write |
| Our own centre was not on the row | the centre miss the entries ask for could not be reported | stored from now on |

Unchanged since algo7: the New York low ladder of 12-24 without a result; 0 of 36 unused inputs asked for; 14 proposals, all held by the skeptic.

## 6. Self notes and an honest milestone

The night's block now says, for each 2027 look, how many contracts it has, the count at this pace on the day, why the version is
most often silent, and how old the forecast behind our last Weather chances was.

**Milestone: nothing is proven.** No registered test version has been judged forward, and no chance of ours beats the price. This round's
pass is on history and on another forecast than ours. The first look is still 2027-01-08.

## Checks after deploy

Routes answer only in seconds 20 to 420 of each half hour and need the site's own key.

1. `mode=algo8-looks&dry=1`: `ok: true`; four entries, all `look: null`, `gate.open: false`; reasons "counts only until 2027-03-31" (three) and
   "counts only until 2027-02-17"; `family.looks` 0, `family.read` empty.
2. `mode=algo8-runs-dry&dry=1`: `ok: true`, `asked` 3, `answered` 3, run times within the last day. Only then `mode=algo8-runs-on`. If it says
   `refused`, leave it off and do not try again.
3. After the next Weather write (about 15:36Z or 00:08Z): `mode=algo8-check`, `weatherRows[0].centre` equals `rows`. Before the switch `why` names it;
   after the switch `aged` equals `rows` for the new writes.
4. After 00:30Z: `mode=algo8-check` lists the night, and the heartbeat note in `mode=algo2-check` reaches "algo8:" unless its 300 letters cut it.
5. `mode=algo7-looks&dry=1` still answers as algo7's own check says.
6. By 2027-01-16: `mode=algo6-air-dry&dry=1`, then `mode=algo6-air-on`, if not done yet.

On a look's day: save the answer of `mode=algo8-looks`, run `scripts/algo7-look.mjs` on it, and commit the row it prints on its own.

## Not verified

- Nothing here has run on the live store. The run-time files were read once each from CI, not through the new reader.
- What a morning run is worth for our own blend: estimated between two ages, not measured.
- Why our overnight write did not gain on our own rows while a fresher run gains 0.0036 on history. The stored ages should tell.
- That the bucket's time stamp is when the file first appeared. A later re-upload would only have left days out.
- The month in which the eastern stations' 12Z file began to miss 08:00 is worked out from the counts, not listed.

## Skipped, as too small to be worth it

- A second look at the morning write with a later hour in the east: the same days have now been seen.
- A row in the idea-kind count: the study tests another forecast, not a change to our chance.
- Any page change.

## Top 10 for algo9

1. The morning Weather write as a forward test on new days only, under a new entry, at an hour when the run is out at every station (09:30 in the
   east). Judge it against the price at that same hour. The history above is the reason, not the proof.
2. Our Props chance on every listed rung, not only the one the price picks. No request.
3. Both readers on (run times, rain and wind), and all three Weather versions speaking on the same rows.
4. The looks of 01-08, 01-13 and 01-20, with the row committed the same day.
5. Refit the Props line on Kalshi's own contracts due from 12-29 (from algo7).
6. When 30 days of run ages are stored: does our own chance get better with a fresher run? bp10 says no, this history says yes.
7. When each Props contract was first listed, against the player's snap trend (from algo7).
8. Week 18 apart in every Props study (from algo7).
9. The wider spread again, on stored days from 12-29, once 60 exist (from algo7).
10. A price-free chance of a quiet game (from algo7).

## Questions for the owner

None.

## Changelog lines

- model: We checked whether a Weather chance made on the morning of the day would be better than the ones we make now. On past days it was, but too few days counted under our own rule, so nothing changes yet.
- data: Weather records can now note which forecast run each chance used and how old it was. This starts once the new reader is switched on.
- fix: The 2027 results of our Weather and Props test versions now have a judge, tested from start to finish on made-up data. Each result will be read once, on its day.
