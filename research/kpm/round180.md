# kpm180: ready for the first money answers

31 December 2026. **No register entry, no migration, no new switch, no request.** No ending and no later price was read. The dry run used made-up rows only.

## 0. What would have gone wrong

1. **The first look anyone writes down would have turned the tests red.** The first is due on **8 January 2027** (late news before football games), not on 31 March. Some tests ask about an earlier day, and the reader stopped with an error at a look "from the future". Mended: a look counts from its own day on. The live site was not at risk.
2. **For temperatures, 31 March is in practice the only day that can say yes.** The correction over the whole register asks for z 3.66 today (p 0.000126, 794 cells), not the 2.9 kpm179 used. At 41 bets a day the first look comes at some 3,700 bets and spends more of the allowed error than the correction leaves. So the looks of 30 June and 31 December **can not pass**, however good the bets are, unless several other tests of the register pass too. Two separate programs say so, and a test shows it. The night step reads the look on its day by itself, so it can not be put off. No old bar was moved.
3. **The football test (17 February) can hardly pass at all.** On the guessed number of bets it has about 16 days where 20 are asked, and that look then uses up what the later ones need. A true gain of 4 cents is found 5 times in 100 (kpm179: 45). The number of bets is a guess here.
4. **False words from 1 April on**, whatever the answer. All are mended:
   - "no test that could change this is due", while two looks were still to come;
   - "our first test" for a later one, and "No kind has a finished test yet" after a pass;
   - "below its boundary" for a look that was over it but short of the register's correction;
   - after a pass, the pages on what holds up called the temperature result "a bigger-swings result" of the Under $10 lists.
5. "If yes: we may ask to make them a BUY" is out of date today: the owner said yes on 28 December. New words wait behind `card-when`.

## 1. What each answer does (made-up rows, `src/lib/kpm180/rehearsal.test.ts`)

| 31 March says | List of looks | Temperature bets | Page |
|---|---|---|---|
| pass | PASSES | open by themselves once the row is committed AND the kept reading agrees AND our formula has not changed | "our own chance passed its test" |
| over its own bound, short of the register | CONTINUE | shut | both facts are said |
| not yet | CONTINUE | shut | "read again on Jun 30, 2027" |
| a clear loss | CONTINUE | shut | the same. The test has no word for a loss |
| under 1,500 bets | nothing is read | shut | "was due, its answer is not here yet"; read on the first day with 1,500 |
| read, not committed | nothing | shut | "its answer is not here yet" |

**Kalshi and the weather source.** The test is graded by how Kalshi settled, and Kalshi's rules name The Weather Company. Our chance is built on the Weather Service's reading. So the money answer is the right one for these bets, but a "not yet" can come from two things at once: a weak forecast, or a different reading. It can not tell them apart.

**Do not change the temperature formula of the site before 31 March.** One tested row of another version and a pass opens nothing.

## 2. The integrator's steps for 31 March (the same for every look)

1. Before: from 25 March, `/api/jobs?mode=looks&dry=1&id=2026-12-28-bp13-weather-after-fees-forward`. Expect `graded` near 3,600, `dueDays` near 90, `look` null.
2. On 31 March, in the database window: `/api/jobs?mode=looks` once. Save the answer. The night step may have read it already; it is the same reading.
3. `node --experimental-strip-types scripts/algo7-look.mjs <saved answer>`. **Make all rows of that day from one commit before you commit any**: up to five other temperature tests are due that day, and a committed pass makes the next bar easier.
4. Append each row to `SEQUENTIAL_LOOKS` in `src/lib/bp7/sequential-looks.ts`, by itself in a commit. Change no figure.
5. `node --experimental-strip-types scripts/m6-register-fdr.mjs`; commit what it writes.
6. Run the tests of bp7, m6-register-fdr, algo21, audit33, holds-up, best-plays, buys14 and kpm180. Release.
7. After the release: `/api/jobs?mode=bp13-map`, field `ownBuy`. It says whether Weather is open, and why. Never open it by hand.
8. **The owner's yes** is not needed for the word BUY. It is needed for any amount, for any card, and for the morning chance (its after-fees test opens nothing).

On 8 January do steps 2 to 6 for the late news test.

## 3. Counts and power

Temperatures, **two days only**: 82 graded on 2 days, and 66 to 144 flagged in 46 hours. Both say 41 a day; kpm179 guessed 40. Coins, hockey and Bitcoin in 15 minutes are still guesses. No day moves by the count; the true bar moves what each day can find. Files: `research/kpm180/`.

| Test | Smallest gain found 8 times in 10, middle guess: kpm179 | now |
|---|---|---|
| Temperatures, 31 March | 3.9 cents | 4.0 (5.3 if bets of a day share more luck) |
| Temperatures, 30 June | 2.6 | no better than 31 March |
| Morning temperatures, 30 June | 3.9 | 4.8 |
| Football players, 17 November | 5.2 | none found |
| Coins at a set time, 31 December | 9.1 | 11.0 |
| Bookmakers' odds, 31 December | 8.3 | 10.4 |
| Bitcoin in 15 minutes, 8 July | 3.2 | 3.8 |

At a true gain of 3 cents, 31 March says yes 41 times in 100. We still expect a loss.

**The helper**: `src/lib/kpm180/look-power.ts`. `scripts/kpm180-bar.mjs` prints today's bar and what each look can find. A register entry with several looks, registered from 1 January 2027 on, fails `look-power.test.ts` unless it carries its own sum (the head of that file says how) and leaves its later looks able to pass, with half as many bets again as planned.

## 4. The page

"Bets without a card" now holds six more lines: temperatures, football players, coins at a set time, hockey before and during the game, bookmakers' odds. Counts are of rows only, with the judges' own scope; no statement asks for an ending or whether one is stored. All of it, the "read again" words on empty boards and the new "If yes" words are behind `card-when`, which is OFF. While it is off a bet page reads one more small stored value (the switch).

Not behind the switch, since they are corrections: the "below its boundary" words, the "holds up" words and the "finished test" words. Today they are letter for letter what they were.

Reading test: two AI readers, small model. Both gave the right day, count, what the day can and can not show, and "it does not say how a test is going". One could not tell whether real money is used, and both stumbled over where the "later look" words stood. Both places were rewritten **after** the reading, and not read again.

## 5. A better chance: temperatures, its own round

Not built here. Pick: **temperatures**. It has 41 cases a day, where every other kind has at most a few or a short season, and it has the largest gains on past days:
- Four inputs fitted together (which model stands apart, how far they differ, rain, wind) lowered the log loss by 0.050 a station-day, at all 9 stations, on 17 months kept aside (`2026-12-28-algo6-weather-joint-history`). They are free and already read.
- A forecast run from the morning of the day beat our first write by 0.0088 a range (`2026-12-28-algo8-weather-morning-write-history`). That needs the new input: NOAA's blend by its morning run, from NOAA's open store; its terms are in `research/sources4-verdicts.md`, part 15.

Doubt: both are gains against our own older chance, not against the price. The present chance lost 4.3 cents a share on 442 past bets. A better forecast may only lose less.

The entry must be new, with ONE look, on bets first flagged after it is registered. At 41 a day and z 3.66 it finds 3 cents after about 5 months and 2 cents after about 11. The old test goes on.

## 6. Routes, in order, after the release

1. `/api/jobs?mode=card-when`: `afterFees` has six rows; temperatures 144 or more, football 50 or more, coins, hockey and odds 0 until 8 January. `page.others` holds the words.
2. Read them, then `/api/jobs?mode=card-when-on`.
3. kpm179's routes 2 (from 2 January) and 3 (after 9 January) still wait.

## 7. Not checked

- Nothing here ran on the live store. The time the new counts take there is not known; they run at most every 3 hours, and only while the switch is on.
- The fold was not looked at in a browser.
- The bar of 3.66 is today's. It rises with every new tested cell.

## Changelog lines

- fix: From the day a test of our bets has been read, our pages would have said some wrong things about it. For one, that no more tests are due. We found this with made-up numbers, before the first real answer, and fixed it.
- data: We worked out again what our temperature bets must show on March 31, 2027. The bar is higher than we said, and later looks can hardly pass. We still expect these bets to lose.
- feature: "Bets without a card" now also lists the tests that count all bets of a kind, with their days and counts. (Only once `card-when` is on.)
