# algo9: a Weather chance written on the morning of the day, and Props rungs the price did not pick

Learning engine, round 9 of 175. 2026-12-28. Built on algo8. No shown chance, pick or verdict changes. No new host and no
extra request.

Register entries, each before its script or code: `2026-12-28-algo9-overnight-write-why-read`,
`2026-12-28-algo9-weather-morning-forward`, `2026-12-28-algo9-weather-morning-after-fees-forward`,
`2026-12-28-algo9-props-rungs-record`.

## In one line each: what you can now do or trust

- You will be able to learn whether a Weather chance made on the morning of the day is better than ours, and whether it makes money
  after fees at the price of that same hour. The first look is 2027-03-31.
- You can trust that nothing in our stored rows shows our overnight Weather write to be broken. There are too few days to say more.
- A fair test of our Props chances becomes possible, because each row now also keeps contracts the price did not choose.

## 1. Why did our overnight write not gain?

The one read the entry allows, on rows already graded (due through 12-27), with the price left out:

| On the same contracts | Contracts | Days | Gain a range over the first write | t | 95% range |
|---|---|---|---|---|---|
| Our overnight write | 1,091 | 27 | -0.0003 | -0.1 | -0.0059 to 0.0053 |
| NOAA's blend, its own two runs | 910 | 26 | 0.0025 | 1.7 | -0.0006 to 0.0056 |
| NOAA's gain less ours | 910 | 26 | 0.0031 | 1.4 | -0.0015 to 0.0077 |
| Our three models, 27 hours old against 51 | 1,091 | 27 | 0.0068 | 1.9 | -0.0006 to 0.0143 |

**The answer, by the rules fixed before the read:** too few rows (A holds), and these days show no clear gain for NOAA either
(B holds). The test for a fault of ours (C) does not hold. The 0.0036 a range that algo8 saw on a year of history sits inside our
own range, and so does zero.

What else the read says:

- The overnight forecast was not a stale copy. On the 19 station-days that store a read time, it was read 7.5 to 8.8 hours after the
  first one, never under 3.
- Our overnight move goes the right way: the reading follows 0.66 (error 0.18) of each degree we move. NOAA's figure is 0.78 (error
  0.45).
- Most of the move is the forecast (0.51 F a station-day). The station correction moves 0.13 F and the spread 0.14 F.
- Using the overnight centre alone gains 0.0012 (t 0.5), and the overnight spread alone -0.0002. Neither can be told from zero.

**Does it stop the morning write?** No. The rule was that a fault of ours (C) would. It is also not support for it. At this scatter
it takes about 120 days, not 27, to have a four in five chance of seeing a gain of 0.0036.

Limits: 225 rows could not be solved for their centre and spread, so the last two points rest on fewer contracts. 36 contracts were
left out of the NOAA lines because its file came after our write, and 145 because New York is a low, not a high.

## 2. The morning write, forward

A new record beside the present writes, on new days only.

| | East: Miami, Boston, Washington | Middle: Chicago, Austin | Los Angeles |
|---|---|---|---|
| Written at (station's standard time) | 10:00 | 09:00 | 08:00 |
| UTC | 15:00 | 15:00 | 16:00 |

The hour in the east is two hours later than the one algo8 tried, whose file was often not out yet.

- **What is written:** the chance from the board's own blend for today, the station's correction, and 0.93 of its usual spread. Beside
  it, with no verdict of their own: the same from NOAA's blend, and the same knowing the airport's highest reading so far.
- **0.93 was not fitted.** It is the middle between algo7's 0.87 and algo8's reading that the first write's spread is about right.
- **Extra requests per day: 0.** The step runs right after one that has just asked for the same stored board. Outside the two hours it
  does not even read that.
- **Size:** about 36 rows a day of about 0.7 KB, so about 25 KB a day.
- It is written once an hour per station. If it cannot be written, a row says why.

**Two judges, and both must pass before it is a reason to ask you anything:**

| | Better than our first write? | Pays after fees at that hour's price? |
|---|---|---|
| Unit | a contract | a share bought where our gap clears the fee, a 5-point range and 2 cents |
| Looks | 2027-03-31, 2027-06-30 | 2027-03-31, 2027-06-30, 2027-12-31 |
| Chance to pass if the gain is real | half of algo8's gain (0.0044): 25% by March, 87% by June. All of it (0.0088): 94% by March | 2 cents a share: 14% by June, 75% by December. 3 cents: 44% and 98% |
| Chance to pass by luck | 2.4% | 2.6% |
| Expected, written first | passes by June | does not pass: a loss of 2 to 8 cents a share |

The price at that hour is stored and reported beside the first test. The expected answer there is that the price is still better. The
fee rule is bp13's code, unchanged, and bp13's own rows are not touched.

**No look-ahead.** The write time is stamped after every read. A board, bulletin or airport reading newer than that is not used, and
tests break if any of these checks is taken out.

## 3. Props rungs the price did not pick

The board shows one contract per player and stat: the one priced nearest even money. So every stored Props row was chosen by the
price. From now on each daily row also keeps our chance, the bid and the ask for up to eight contracts of the same player and stat,
the ones nearest his average.

- A contract with a wide or missing quote is kept too, so the quote does not decide what is stored.
- **The fair pick is fixed now:** the contract nearest his average of past games. A later test may use only that one, and only on rows
  written after its own entry.
- **Growth:** about 210 letters a row, worked out on a made-up ladder of eight. At 390 to 710 rows on a busy day that is 80 to 150 KB a
  day, and 2 to 3 MB in a month like the last. One month of all stored rows was 60 MB when last exported. The Props row itself is about
  1,500 letters now.
- The board's stored copy grows by the same field. The copy sent to a browser does not carry it.
- Which contract is shown, written, graded or judged does not change.

**Still missing for a test:** the result of a contract we did not write. Kalshi's result text sometimes gives the player's exact total
("2 receptions") and sometimes only "At least 3", so it cannot always be read off the row's own contract. The box scores the site
already reads give the total. The later entry has to say which one it uses.

## 4. Weakness scan: only what is new since algo8

Newest night 2026-12-28, the same one algo8 read. The next is 00:30Z on 12-29. Read-only routes at 10:30Z.

| Weakness | Evidence | What this round does |
|---|---|---|
| Our overnight write cannot be judged for months | 27 days, error 0.0027 against a gain of 0.0036 | said so. No change to it |
| The morning is not covered by any judged write | the settlement-day record starts at 13:00 | the morning record |
| The two later Weather versions and the Props shape still have no rows | the check at 10:30Z shows 0 | look again after the 15:36Z write |

Unchanged since algo8: Props worst in the last day before kickoff (known since algo1).

Now working, and not before: NOAA's daily bulletin reached the Weather rows for the first time on the 12-28 00Z write, 42 of 42.

## 5. Self notes and an honest milestone

The night's block now also counts the two morning tests: contracts so far, the pace to 2027-03-31, and why a station was silent.

**Milestone: nothing is proven.** No registered test version of ours has been judged forward, and no chance of ours beats the price. The
morning write is a test that has not begun. The first look of any kind is still 2027-01-08.

## Found on the way

buys12's table must name every judged entry registered before it. When it was joined with algo7, algo8 and bp13, four of their judged
entries were not in it, and its own test failed. They are now listed among the entries left out (bets, weather and sport), 122
instead of 118. No figure or ranking in the table changes.

## Checks after deploy

Routes answer only in seconds 20 to 420 of each half hour and need the site's own key.

1. `mode=algo9-looks&dry=1`: `ok: true`, two entries, both `look: null`, `gate.open: false`, reason "counts only until 2027-03-31".
2. `mode=algo9-check` before the first morning: `ok: true`, `morning` empty.
3. After 16:30Z on the first day with the code live before 15:00Z: `morning` shows hour 10 with 3 stations, hour 9 with 2, and hour 8 with 1,
   about 6 rows a station. `quoted` near `rows`. `nbm` near `rows` (it needs the 14:30Z bulletin read). `whys` empty or with a clear reason.
4. After the next daily Props write (00:08Z on a day with games listed): `props[0].withRungs` equals `rows` less `underThreeGames`, `rungsARow`
   between 5 and 8, `lettersARow` near 180 to 220. `fairRungIsAnother` is expected on about half.
5. The Props tab still lists the same players and contracts. In the browser's answer the word `rungs` does not appear.
6. After 00:30Z: `mode=algo9-check` lists the night, with two lines under `looks`.
7. `mode=algo8-looks&dry=1` and `mode=algo7-looks&dry=1` still answer as before.

On a look's day: save the answer of `mode=algo9-looks`, run `scripts/algo7-look.mjs` on it, and commit the row it prints on its own.

## Not verified

- Nothing here has run on the live store. The morning step was walked on made-up boards and an in-memory database.
- That a collector run always falls inside 15:00 to 15:59Z and 16:00 to 16:59Z. bp4's rows at 13:00 to 16:00 local time suggest it does: the
  one full day has every hour at all six stations.
- That our own three models have their morning run in by then. algo8's reader of run times would show it, once switched on.
- The growth of the Props rows on a real slate. The figure is from a made-up ladder.
- Whether the Props board's read was run whole with a fake exchange: it was not. Its parts are tested, and its source order is checked.

## Skipped

- The nine extra Weather stations: a morning write there would need its own requests.
- A corrected overnight write: the read found no fault to correct.
- A second reading of item 1 with other cuts: the entry allows one.
- Any page change.

## Top 10 for algo10

1. **The retrospective.** The questions are below.
2. First morning rows: are all six stations written, on time, with a price and a bulletin?
3. The look of 01-08 (late news), then 01-13 and 01-20, with each row committed the same day.
4. Both readers on (run times, rain and wind). The joint Weather version is silent until then. **By about 2027-01-16.**
5. Register the fair-rung Props test, once a week of rungs shows how the results can be read.
6. Refit the Props line on Kalshi's own contracts due from 12-29 (from algo7).
7. Does our own chance gain from a fresher run? Ask again once about 120 days are stored, not before.
8. When each Props contract was first listed, against the player's snap trend (from algo7).
9. Week 18 apart in every Props study (from algo7).
10. The wider spread again on stored days from 12-29, once 60 exist (from algo7).

## Questions for the retrospective (algo10)

What have rounds 1 to 9 changed that a visitor or a judged test can see?

1. Which page, figure or sentence is different for a visitor because of rounds 1 to 9? List each with its date, or say none.
2. How many entries did the nine rounds register, and how many have a verdict on new days? On history only?
3. Of the ideas that passed on history, how many now write forward every day, and how many are silent? For what reason?
4. What did the engine's own proposals lead to? 14 were made and none was registered. Is the search worth its nightly run?
5. Which faults did the rounds find that would have given a wrong verdict? Would anyone else have found them?
6. How many test versions now judge the same Weather contracts? What is the chance that at least one passes by luck?
7. Which looks fall in 2027, on what day, and is there someone to commit each row?
8. What do the rounds add to the store each day, in rows and in MB, and is each field read by something?
9. Which expected answers, written first, were wrong, and in which direction?
10. If the next ten rounds could do only one thing, would it be new information, more days, or fewer tests?

## Questions for the owner

None new. algo8's switches are still waiting: the run-time reader, and the rain and wind reader by about 2027-01-16.

## Changelog lines

- model: On the morning of each day, the site now also writes a fresher Weather chance for six cities, with the price at that hour. It is a test only: the cards do not change, and the first result is due 2027-03-31.
- data: Each stored player prop now also keeps our chance and the price for up to eight nearby lines. Until now we kept only the line the market priced closest to even, so our chances could not be tested fairly.
- data: We checked why our overnight Weather chance scored no better than our first one. 27 days are too few to tell, and we found no fault in it.
