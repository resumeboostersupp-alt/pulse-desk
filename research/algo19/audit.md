# algo19: does the site know its own weakest spot? (2026-12-29)

Not advice. No page, shown chance, stored forecast or running test changes, and nothing is switched on.

## The answer

**Too few to tell. The scan was not run and no contract's result was read.**

The scan needs 30 days of results in at least 5 of its 20 slices. Leaving out every contract that a test still open holds, no slice
has them: the longest has 15 days, and no weather station has more than 9.

**Waiting will not fix this soon.** Every new Weather and Props contract joins an open test on the day it is first written. The free
days stopped growing on 12-15 for Weather and on 12-23 for Props.

## 1. What already does part of this

| Round | What it does | What it misses |
|---|---|---|
| algo1 | lists the ten largest gaps to the price every night | never asks if a named spot stays weak on later days |
| algo3 | checks the engine's ideas for luck and repeats; labels each cell | checks ideas, not weak spots; labels use all days at once |
| algo10 | looked back at nine rounds; proposed asking less, not more | no scan |
| algo17 | an alarm when a whole family gets worse | does not say where |

New here: slices fixed beforehand, one correction over all of them, and a second look on days the naming never saw.

## 2. The rule

`2026-12-29-algo19-weekly-weak-spot`, version weak-spot-v1 (`src/lib/algo19/weekly.ts`).

- **Twenty slices:** three families, seven stations, three kinds of prop, and hours left, hour of writing and our own confidence.
- **Measure:** each due day, our squared miss less the price's. A narrow slice is compared with the rest of its family that day, so a
  family that is weak everywhere is named once.
- **Named** on the first 60% of days: Holm over all twenty at 5%, and a gap of at least 0.01 a contract.
- **Held up** when the later 40% of days alone are above 0 at 5%.
- **Control:** the sign of each day turned at random, 2,000 times. Written down, not run: there was nothing to compare it with.

**Why 30 days.** From made-up days only, set before any row was counted (`made-up.json`):

| Due days | Names something when nothing is weak | A gap like Weather's (0.9 of a day's swing): named, held | A gap like Chicago's (0.5): named, held |
|---|---|---|---|
| 30 | 5% | 71%, 64% | 18%, 9% |
| 60 | 6% | 99%, 99% | 50%, 38% |
| 120 | 4% | 100%, 100% | 91%, 87% |

So 30 days can find a weak family. A weak station needs about 120. These days are unrelated to each other, which is kind to the scan.

## 3. The counts (Actions run 52576661777, 2026-12-29 18:02Z, no result kept)

| Judged contracts, with the due days they fall on | Weather | Props | Climate | Slices open |
|---|---|---|---|---|
| All | 1,183 on 30 | 3,945 on 18 | 30 on 2 | 0 |
| In no open test of our own chance | 602 on 16 | 3,660 on 18 | 30 on 2 | 0 |
| In no open test of the price | 524 on 30 | 1,752 on 18 | 30 on 2 | 0 |
| **In no open test at all** | **326 on 16** | **1,737 on 17** | **30 on 2** | **0** |

A day counts for a slice only with 5 of its contracts, so slices have fewer days than this: free, Weather as a whole has 15 and
Props 13.

**What we expected, written first:** no slice open (right), and under 100 free contracts (**wrong: 2,093**). Many Props contracts are
never in the daily price record, so the price tests do not hold them. There are enough contracts. There are too few days.

**The free count is a little too high.** Two more open tests touch some of these contracts and could not be taken out by contract:
the Weather Service forecast test and the props usage test.

**One slice was a poor choice.** "Weather, first written before noon UTC" holds no contract at all. It stays in the entry and in the
correction; it changed nothing here.

**What is off limits:** price bands, wide quotes, late drift and trade tapes (the rule of algo15 and algo18); Weather rows made from
12-15 and Props and Climate rows from 12-23 06:00Z (our own chance's tests); every test version's own chance.

## 4. When it could be asked

- **Under the strict rule: not in 2027.** The price tests are read on 2027-06-30. That frees Weather's older days, about 28 in all, still under
  30. Everything written from 12-28 on is held by the after-fee tests, to 2027-12-31 for Weather and 2028-02-16 for Props.
- **If the integrator decides our shown chance against the price may be read on contracts in open tests:** Weather as a whole has 29
  counted days today and the stations 27 to 29, so 5 slices should be open within days. Props would need 12 more due days.

## 5. For the integrator: two rules disagree

The nightly engine (algo1) already compares our chance with the price on **every** graded contract, cell by cell, including those in open
tests. algo17's entry says that is allowed for whole families because no test's verdict is that figure. algo15 and algo18 leave such
contracts out whole. This round followed the stricter rule, as briefed.

One of the two should be made the rule for all. If the strict one, the nightly list reads more than it should. If the looser one,
this scan can be asked under a new entry with the same slices and floors. Nothing was changed here.

## Runs

- Counts: 52576661777, read only, inside the database window.
- CI: see the hand-back.

## After-deploy checks

1. The Tests list shows this entry as "too few to tell".
2. Nothing else: no route, table, job, host or page was added.

## Not verified

- Whether any spot is weak: not read.
- The naming rule has run only on made-up days. No shuffled control was made on stored days.
- The weekly job and its stored proposal were not built: there is nothing yet for them to say.
- The dates in section 4 come from the register's own dates and today's counts, not from a second count.

## Changelog lines

- model: We planned a weekly check that would name where our own forecasts are weakest and see if that spot stays weak. We stopped before reading any result: without the contracts our open tests still hold, we have at most 15 days of results where 30 are needed.
