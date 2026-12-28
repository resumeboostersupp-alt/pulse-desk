# algo10: looking back at rounds 1 to 9 of the learning engine (2026-12-28)

Not advice. No shown chance, test version, register entry or stored record changes in this round. This round adds no
register entry (664 on this branch, 667 in the combined release that carries algo9).

## The answer

**Nine rounds have not made one forecast on the site better.** No chance a visitor sees has changed, no test version of ours has
been judged on new days, and the price still beats us on Weather (1,099 contracts, 28 days, t 4.8) and Props (3,803 contracts,
17 days, t 2.9). What the rounds did build is a way to find out: records that write every day, and rules fixed before the results.

Three things to act on:

1. **Eight tests are due and nothing can judge them.** The first is **2027-01-18**, the next **01-20**. Section 3.
2. **We run too many tests on the same few days.** With about 790 tries counted together, one test alone needs a result about
   3.5 to 3.8 standard errors above zero. Most of our February tests will not get there even if the idea is right. Section 2.
3. **The nightly step is now a third faster** and asks the database 53 times instead of 98, with every record unchanged. Section 4.

What the owner can now do: open one route and see every look due in 2027 by date, how many rows it has, and whether anything is
ready to read it.

## 1. The ten questions

**1. What is different for a visitor?** On the forecasts: nothing. Beside them: contracts Kalshi cancels now close as void instead of
waiting for ever (12-27), the health page shows when the engine last ran (12-27), and the changelog lines. No page, chance or pick came from the engine.

**2. How many entries, and how many judged?** 33. On new days: **0 judged**. Ten are forward tests or records that wait for a date, the
others describe a nightly read or a study on past days. The past-day studies are history only and prove nothing.

**3. Which ideas that passed on history now write?**

| Idea | Writes now? | Why not |
|---|---|---|
| Weather: less sure when the models disagree; which model stands apart | not yet at 12-28 11:30Z | the code is live and its check counted 0 rows; the next daily write should be the first |
| Weather: everything together | no | needs the rain and wind reader, which is off. Owner switch, by about 2027-01-16 |
| Props: room for a short night | not yet at 12-28 11:30Z | same as the first line |
| Weather: a morning write | no | algo9 is not on the live site yet |

**4. Was the engine's own search worth it?** It made 14 proposals. Ten or more repeated a correction the learning rule already tests, none passed the
skeptic, none was registered. Since algo4 it skips repeats: 41 of 45 ideas were skipped on 12-28 and 4 tried, with nothing found. It costs little
(the whole scan took 1.5 s), so it can stay, but it has run dry on this history. **Do not build more search.**

**5. Which faults would have given a wrong verdict?** This is the best thing the rounds did.

| Fault | Round | Would it have been seen otherwise? |
|---|---|---|
| A January look could have been read again and again until it passed | algo7 | unlikely |
| Five tests had no judge | algo7, algo8 | only on the day |
| A test that had passed would have opened again | algo8 | unlikely |
| 166 cancelled contracts were stuck and never graded | algo1, algo2 | perhaps, by the health page |
| Two test versions were missing from the list of sealed results | algo4 | unlikely |
| Three test versions had gone silent | algo1 | only on the judge date |
| **Eight more tests have no judge** | this round | only on the day |

**6. How many versions judge the same Weather contracts?** Ten: eight fields on the daily Weather rows, and two records that reuse the same contracts
(settlement day, morning). If ten useless versions were each read at the usual 2.5% level and were unrelated, at least one would pass by luck 22% of the time.
They are related, so the true figure is lower. The register-wide step brings it down much further. algo7's family rule covers only three of the ten.

**7. Which looks fall in 2027, and is someone there?** 203 looks of 177 open entries on 29 dates; 137 of them fall on just two days, 06-30 and
12-31. The next ones are in section 3. Only three routes read looks by themselves, for 8 entries.

**8. What do the rounds add to the store?** One nightly row (roughly 100 KB, judged from the dry answers), 14 track rows, 2 weight rows, one blend for each new contract,
the later prices of Props contracts (56 rows on 12-27), and, once algo9 is live, about 36 morning rows (25 KB) and 80 to 150 KB of nearby Props lines on a busy day.
The nearby Props lines are the largest and **no test reads them yet**.

**9. Which expected answers were wrong?** Mostly too hopeful about the engine, too gloomy about studies on past days.

| Expected | Got |
|---|---|
| The market moves toward our chance when we are right (history) | Weather 53%, Props 31%: a coin, and the wrong way |
| 35 to 70% of missing closing prices could be bounded | 15 of 2,074 |
| 8 to 20 search tries left after skipping repeats | 5 |
| At most 1 of algo6's shapes passes | 4 did, on history |
| A better Props line on box scores helps on Kalshi's contracts | it loses there (t -4.1) |
| A wider Weather spread shows on our own rows | it does not (t -0.1, 27 days) |

The lesson: **a gain on past weather or box scores has twice failed to show on the contracts we actually list.** From now on only our own stored rows decide.

**10. New information, more days or fewer tests?** **Fewer tests.** Days come by themselves. New information is the best use of a round that
builds something, but each new test makes every other one harder to pass.

### Round by round

| Round | A visitor sees | Judged test it feeds | Cost | Verdict |
|---|---|---|---|---|
| 1 engine, weak cells, silent writers | nothing | none | one row a night; 978 lines | **Keep** the silence watch and gap table. No more search |
| 2 nightly step, learning rule, voids | void contracts close | learning rule, 02-20 | 457 lines | **Keep**; the rule has no judge |
| 3 closing price, skeptic, edge labels | nothing | two, from 01-20 | 767 lines | **Simplify** (done). Closing price: stop after its last look |
| 4 closing price again, ranges, skip repeats | nothing | two, from 01-30 | 56 rows a day; 625 lines | **Simplify** (done). Second closing-price test overlaps the first |
| 5 which inputs help | nothing | two Weather versions, from 03-31 | 604 lines | **Keep** the finding: Weather 4 of 10, Props 0 of 11 |
| 6 all together, short nights | nothing | two, from 02-17 | 7 requests every 6 h when on; 627 lines | **Keep** the joint version as the one to back |
| 7 one family, January looks | nothing | makes two readable | 400 lines | **Keep**: the best value of the nine |
| 8 later looks, morning study | nothing | makes five readable | 36 requests a day when on; 508 lines | **Keep** the looks; the run-age reader is optional |
| 9 morning write, nearby lines | nothing | two, from 03-31 | about 175 KB on a busy day; 397 lines | **Keep** the morning write; nearby lines need a reader by March |

## 2. What is too much

### How strong a test must be

Whether a test can answer depends on its days, not its rows. "Weak" is the size left in algo6's joint Weather idea after an honest correction for choosing its
inputs on the same days (t 3.7 over 465 days). "Strong" is the uncorrected size (t 8.3).

| Days of results | Weak idea: passes alone / with the whole register counted | Strong idea: same |
|---|---|---|
| 20 (Props to February) | 11% / under 1% | 39% / 4% |
| 48 (Weather to mid February) | 21% / 1% | 75% / 20% |
| 93 (to 03-31) | 36% / 3% | 96% / 58% |
| 184 (to 06-30) | 62% / 12% | near 100% / 96% |
| 368 (to 12-31) | 90% / 41% | near 100% / near 100% |

These are rough: "alone" is a bar of 2 standard errors, "whole register" a bar of 3.5, and every day is taken as separate.

### Every forward test and record the engine's rounds started, or watch

Power is the table above unless the entry worked out its own.

| Test version or record | Entry (2026-) | First look | Can it answer in 2027? | Proposal |
|---|---|---|---|---|
| **Weather** | | | | |
| everything together | 12-28-algo6-weather-joint-forward | 03-31 | yes, about even | **back this one** |
| less sure when models disagree | 12-28-algo5-weather-width-forward | 03-31 | unlikely (its own entry says so) | overlaps the joint one; stop at 06-30 if the joint one leads |
| which model stands apart | 12-28-algo5-weather-which-model-forward | 03-31 | unlikely (same) | same |
| morning write | 12-28-algo9-weather-morning-forward | 03-31 | yes: 87% by June at half the past gain | **back this one** |
| morning write after fees | 12-28-algo9-weather-morning-after-fees-forward | 03-31 | 75% by December at 2 cents a share | keep |
| first write after fees | 12-28-bp13-weather-after-fees-forward | 03-31 | yes | keep; no judge |
| NOAA blend as centre | 12-26-bp5-weather-nbm-centre-forward | 03-15 | unlikely | overlaps the more-stations test |
| the same at nine more stations | 12-27-src7-weather-more-stations-nbm-forward | 01-18 | possible (expects a pass) | keep; no judge |
| Weather Service blend | 12-24-models1-weather-nws-blend-forward | 02-15 | unlikely | overlaps the NOAA one; stop after its look |
| three voices | 12-25-models3-weather-voices-ensemble-forward | 02-28 | unlikely | overlaps both; stop after its look |
| today's reading so far | 12-24-weak4-weather-observed-today-forward | 02-15 | unlikely | the morning write carries it; stop after its look |
| settlement-day hours | 12-26-bp4-weather-settlement-day-forward | 03-01 | possible | keep; 150 rows a day |
| uncorrected chance | 12-14-weather-correction-cli-forward | 04-07 | possible | keep; it checks a rule in use |
| sharper chance | 12-24-weak3-weather-sharpened-forward | 02-15 | unlikely | the learning rule holds the same idea; stop after its look |
| 80% range | 12-27-algo4-conformal-weather-coverage-forward | 03-03 | yes (expects a pass) | keep; no judge |
| closing price, Weather | 12-27-algo3-clv-leads-weather-forward | 01-20 | possible | stop after 03-03; no judge |
| **Props** | | | | |
| room for a short night | 12-28-algo6-props-shape-forward | 02-17 | unlikely before 2028 | keep; the last look is 2028-02-16 |
| after fees | 12-28-bp13-props-after-fees-forward | 02-17 | no (32% at best by 2028) | keep, it is the money question; no judge |
| injury report, three versions | 12-24-weak4-props-injury-news, 12-25-models5-props-injury-team-week, 12-25-models3-props-injury-late | 02-15 | very unlikely | the first stopped writing on 12-27; count the three as one idea; stop all after the look |
| role news, Questionable teammate | 12-26-bp2-props-role, 12-27-bp8-props-role-questionable | 02-16, 01-13 | very unlikely, unlikely | overlap each other |
| late news worth | 12-27-bp9-props-late-news-worth | 01-08 | possible | keep |
| sportsbook line, two versions; game count | 12-26-bp3-props-book, -book-v2, -count | 02-16 | very unlikely | the two books are one idea; stop the second |
| recalibrated by stat | 12-24-weak3-props-stat-recalibrated | 02-15 | very unlikely | the learning rule holds the same idea; stop after its look |
| closing price, two versions | 12-27-algo3-clv-leads-props, 12-27-algo4-clv-v2-props-last-price | 01-27, 01-30 | unlikely: 20 to 45 days in all | stop both at 02-24 |
| nearby lines | 12-28-algo9-props-rungs-record | none | a record: nothing to pass | give it a test by March or stop it |
| **Both, and others** | | | | |
| learning rule | 12-27-algo2-learning-rule-forward | 02-20 | very unlikely (its entry expects no) | stop after its look; no judge |
| rain month, two versions | 12-24-weak4-rain-month, 12-24-weak7-rain-month-normals | 06-30 | **first: no**, it stopped on 12-25. Second: about 12 due days for 8 needed | close the first as too few |
| gasoline | 12-24-weak4-gas-rbob | 06-30 | unlikely | keep, 2 rows a day |
| world temperature, two versions | 12-26-models9-gtemp-ytd, 12-27-models10-gtemp-rule-line | 2029 | **no** | keep, almost free |
| stock BUY lists | buys1, buys7, buys8 | 2028 to 2031 | **no** | not the engine's; it only checks they still write |

**Cannot answer in 2027:** the first rain version, both world-temperature versions, the stock lists, the outside-figure Weather gate and `sig-01` (bp13 found no
row can be written), and in practice Props after fees and Props short nights.

**Proposed to stop at their next look, once the owner agrees:** 16 of the lines above: seven Weather, seven Props, the learning rule and the first rain version. Weather would go from
sixteen questions to nine. Nothing was stopped here and no frozen entry was touched.

## 3. The calendar

`GET /api/jobs?mode=algo10-calendar` (cron secret, inside the database window, read only, optional `&year=2028`). Dates and counts come out of the register's
own words when the route is asked. For each look it gives the date, days left, rows needed, rows so far, the chance the rows are there in time, and `readBy`:
the route that will read it, or nothing.

It gives no chance, and says why, when there are under 5 days of rows, when football stops before the date, or when it has no counter for that entry's rows.

| Next looks | What | Asks for | Can something read it? |
|---|---|---|---|
| 01-08 | late news in Props | 450 | yes |
| 01-13 | Questionable teammate | 150 | yes |
| 01-15 | late news, second | 900 | yes |
| **01-18** | **nine more Weather stations** | 300 | **no judge** |
| **01-20** | **closing price, Weather** | 120 station-days | **worked out in code, but nothing calls it** |
| **01-27** | **closing price, Props** | 25 stat-days | **same** |
| 01-28 | Questionable, second | 230 | yes |
| **01-30** | **closing price, second version** | 22 stat-days | **same** |
| 02-15 and 02-16 | 15 older test versions | 150 to 2,000 | no route; not traced one by one |
| **02-17** | short night (yes), **Props after fees** | 1,500 and 500 | **no judge for the second** |
| **02-20** | **learning rule** | 400 and 600 | **no judge** |
| **03-03** | **80% range** | 200 station-days | **worked out in code, but nothing calls it** |
| **03-31** | joint, width, which model, morning (yes), **Weather after fees** | 800 to 3,000 | **no judge for the last** |

**How it was checked against the register:** all sequential looks of 2027 and 2028 are there with their own dates and rows. Every one of the 24 entries in the engine's
hand-made list has a look, 18 or more on exactly the same date and none later than the list allows. No entry whose judging words name a 2027 date is lost: three could not be placed
and are printed under `unread`. A test fails if anyone types a date into the calendar's code.

**Limits.** If a later entry changes an older one's date, the calendar still shows the old date. For most stock and older bets entries it has no row counter. A null `readBy`
means no engine route reads the look; some older tests are scored by a script or their own collector step.

## 4. What was simplified

| | Before | After |
|---|---|---|
| Database questions, a night | 98 | **53** |
| Database questions, each later ask that night (about 45 a day) | 10 | **3** |
| Time of the night, average of nine (three runs of three nights) | 3.9 s | **2.5 s** |

Measured in Actions, both versions in turn on one machine, with the same made-up store (16,176 rows, 5,420 contracts, 14 proposals) and an in-memory
database. The live database answers over a network, so its times will differ. Repeat with `research/algo10/night-bench.ts`.

- The board was read four times a night and is now read once. The first rows' time stamps and labels were two reads and are one.
- Each block asked twice whether it was already stored. The night's row is now read once, and the write itself refuses a second copy.
- 14 separate writes for the track record and 14 for the skeptic are one each. Four counts for the later looks are two reads.
- The search for missing inputs looks each game and player up once instead of once a contract.
- **No longer worked out every night:** three figures about rows from before 12-28. Those rows are closed, the answers are in algo3's and algo4's audits, and no judge reads them.
  They remain in `algo3-dry` and `algo4-dry`. Nights already stored keep theirs.
- Removed: one unused function, one unused option and two stray files at the top of the repository.

**Proof that no record changed.** The old and new code ran on the same store for three nights and every stored value was compared: scan, track record, proposals,
skeptic verdicts, rule weights, notes and the forecast rows. The only differences are those three figures and the notes that quoted them. A test in the repository also compares the shared night with each block run
alone. No made-up contract carried a learning-rule blend, so that table was empty in both; its code was not touched.

**Looked unused, but is not:** three functions that only tests call are the judges of the closing-price and range tests. Deleting them as dead code would have removed the judges.

## 5. Plan for rounds 11 to 20

Ranked by how likely each is to bring a real gain or stop a wrong one.

1. **Judges first (round 11, before 01-18).** The eight above, each read once and kept, walked on made-up data. Without this the first answers of the year are lost or read by hand.
2. **Commit each January look on its day (11, 12)** and say the result plainly, most likely "not yet".
3. **Stop the 16 versions, with the owner's yes (12).** One entry that names each and its last look. Cheapest way to make the others easier to pass.
4. **Back two Weather ideas (13).** Morning write and everything together. Check rows, silence and time of write weekly. Add nothing beside them until 03-31.
5. **A family with many independent games (14 to 16).** bp13's proposal: men's college basketball, about 3,200 more games by April, a ready public forecast without a price in it. It would
   pass a good forecast about 76% of the time at 3,000 games. Terms of use and team names come first. **The likeliest new gain**, and it loses about 230 games each week we wait.
6. **Props: decide what the nearby lines are for (17).** One test on our own stored lines, or stop storing them.
7. **Which kinds of contract does the price get wrong? (18)** On our own stored rows only, one question written first.
8. **Read the February results together (19),** and drop what failed.
9. **Look back again (20).** If still nothing has been judged better on new days, the engine's slots go to other work. The focus file's own rule says so at 15 rounds.

**What we should stop trying**

- Reshaping our own Weather or Props chance on this history: 14 proposals, 41 of 45 later ideas were repeats.
- More unused Props inputs from box scores: 0 of 11 helped.
- Closing price as a guide: a coin on Weather, the wrong way on Props.
- Studies on past weather or box scores as a reason to start a test.
- New test versions on the same Weather contracts.
- Hoping a better chance makes a BUY by itself: nothing on the board acts on our own chance today (bp13).

**Kinds of upgrade that moved a judged score:** none yet. **Kinds that have never passed, even on history:** correcting the price (0 of 6), more of the same history (0 of 1), new Props inputs (0 of 12).

## After-deploy checks

This branch needs algo9 on the site first. All inside the database window, with the cron secret.

1. `mode=algo10-calendar`: `ok` true, `registerEntries` equals the register's count, `summary.looks` about 200, `unread` 3 or fewer. The first look is 2027-01-08 with `readBy` `algo7-looks`.
   The 01-18 look shows `readBy` null until round 11. Rows so far are numbers for Weather and Props entries.
2. The next night after 00:30Z, `mode=algo2-check`: the heartbeat is that night's, and its note has no "failed".
3. `mode=algo1-check`: one more night, `trackRecord` still 14. `mode=algo3-check`: `proposalsBySkeptic` still adds to 14, `nightsWithBlock` has the new night.
4. `mode=algo4-check`: the new night has a `q80` and `calDays`. This is what the 03-03 test reads.
5. `mode=algo5-check`: the new block's `ms` is below 2,738 (12-28's figure).
6. `mode=algo3-dry` and `mode=algo4-dry` still show `clv.history`, `censor` and `replay`.

## Not verified

- Nothing here has run on the live database. The night's live time is not known.
- The calendar's row counts have not been read on live rows, nor how long that count takes there.
- Whether the 15 older test versions due 02-15 and 02-16 have a scoring script. No engine route reads them; round 11 should trace each.
- Live figures are from 12-28 11:30Z, when algo8 and algo9 were not yet on the site (two of 24 reads were refused for that reason).
- The strength table is a rule of thumb, not each test's own power.

## Skipped as low value

A page for the calendar (the route is enough); merging the nine folders into one (a large change with no gain); two small unused helpers that tests still use.

## Questions for the owner

1. May round 12 stop the 16 versions of section 2 at their next look? Default: no change until you say yes.
2. The rain and wind reader must be on by about 2027-01-16, or the best Weather idea stays silent.

## Changelog lines

- model: We looked back at nine rounds of work on our forecasts. None has yet made a chance you see here better, and the market price still beats ours on Weather and player props. The first results on new days are due in January.
- fix: The nightly check of our forecasts now does the same work with about half the database reads. No stored forecast or result changed.
