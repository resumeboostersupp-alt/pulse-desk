# audit37: five explosive tests in one judge, the weather blend's own figure kept, and a shut exchange no longer stops two records

2026-12-31 (New York). No judge was run on live rows, no outcome of an open test was read, no bar, date or verdict changed, and nothing graded was graded again. All tests use made-up rows. No live page or host was called from here. No migration.

## 1. The weather blend's own figure is kept every day (item 6a)

Entry `2026-12-31-audit37-blend-own-figure-kept-daily`, alone and first. It amends only how the baseline of `2026-12-08-s4-nbm-percentiles` is kept.

- That test holds the blend's percentiles against its own high and low with their spread (TXN, XND). Only the newest copy was kept, so the test could never be judged.
- The figures come out of the bulletin the site already reads every six hours. No request is added.
- Nine stations, 45 series named `nbs:<station>:...` in the store that keeps every change. Measured on 30 made-up days with four reads a day: 4,214 rows, 1.2 MB a month.
- The two readers run on their own clocks and seldom read the same bulletin. So the entry fixes the pairing now: the first bulletin of 13 to 18 UTC that day stands in, which can only make it harder for the percentiles. The days with the 13 UTC one alone are printed beside it, without a verdict.
- Code: `src/lib/audit37/blend-days.ts`, `blend-days.server.ts`. The site's temperature formula is untouched.

## 2. A day the exchange is shut without warning (item 6b)

Entry `2026-12-31-audit37-due-on-an-unplanned-closed-day`, alone and first.

- The weekly stock ranges and the strict BUY record asked for a price on a fixed day. Had the exchange been shut that day, they would have waited for ever. They now take the next day it really traded.
- It moves only if the day is typed into `SPECIAL_CLOSURES` (`src/lib/nyse-calendar.ts`). Until then the row waits and the job's note names the day.
- Without such a day the stored answer is the same to the last character (tested).
- A waiting weekly row also held one of the two places its grader has a run.
- **Found, not changed:** a closed day in the middle of the 20 sessions makes the weekly row drop every stock. That is about 19 times likelier than one on the last day. And `2026-12-28-buys8-strict-buy-stopped-forward` would still wait for ever. Both are owner decisions below.

## 3. The five explosive-move tests: one judge (item 2)

`src/lib/audit37/explosive.ts` (two programs) and `explosive-judge.server.ts`, read by `mode=looks`. Until now their tally said "decided" at the count but never gave a verdict, and nothing made them decide on the last day.

| Test | Read at | Or on | Passes when, besides an adjusted p under 0.05 and both halves the same way |
|---|---|---|---|
| `2026-12-06-explosive-h2-dtc-catalyst-rvol-forward` | 100 firings | 2027-12-31 | jumps at least twice as often as all watched stocks |
| `2026-12-06-explosive-h3-otm-calls-forward` | 60 firings | 2027-12-31 | at least 1.5 times as often |
| `2026-12-06-explosive-h4-dealer-delta-forward` | 30 entries | 2027-12-31 | cannot: the free option chains carry no open interest. Ends as too few to tell, and says why |
| `2026-12-06-explosive-h5-gap-rvol-5min-forward` | 60 gap-ups in each group | 2027-12-31 | high volume earns more after costs than low (Welch's t) |
| `2026-12-06-explosive-h8-crypto-flush-forward` | 30 onsets | 2028-06-30 | flushes more often than on all days |

Under 30 firings is too few to tell. Before the day only counts are read.

Where the entries leave room, fixed in the code before any look:

- **One correction** (Benjamini-Hochberg, Holm printed beside) over the tests that had reached their decision point by the day this one did. One with too few firings counts as p = 1.
- **A test decided earlier keeps its verdict when a later one joins.** Its kept p counts for the later one. What its adjusted p would be now is printed, without a verdict.
- Rows end with the day that fills the count. A look read late reads the same rows as one read at once.
- Halves are cut at the day of the middle firing, as the history test did. The t test is two-sided, the harder reading.
- Fisher's p is exact at any size. The shared function turns to an approximation above 20,000 rows, which h2 will reach.
- h3 must report the 21-session return. The record never stored it, so the judge says so.

The two programs agree on 150 made-up stores, before and after the last days. A planted mistake keeps nothing.

## 4. Tests nobody judges: 32 before, 27 after (item 4)

Eight were said to be perhaps empty. Read in the code, not counted in the live store:

| Entry | Rows? |
|---|---|
| sig-05 bookmakers against the exchange | **No writer.** It needs five books or more an hour before the start; the site keeps each day's first line, one book or an average |
| sig-06 call against put volatility | **No writer.** The daily options row keeps neither side alone |
| sig-16 cost to borrow from options | **No writer.** Same reason |
| sig-07 report moves against options | the catalyst-size forward rows hold the implied move and the move |
| sig-08 long shots by category | `bet_marks` and `bet_results`; its 2024 slopes are not fitted |
| sig-23 coin options against the exchange | `bet_refs`, crypto family |
| swing scores against implied | `squeeze-v2-day` and `options-card-day` rows |
| sw2 companion | its parent's rows, and only if the parent passes |

The list in `src/lib/algo11/judges.ts` now says this. No judge was written for them.

## 5. The mood reading's time (item 3)

The judge of the three mood tests reads half a year of marks on 2027-06-30. Measured on this Mac with a database in memory and made-up marks, 900 a day, each with four exchange quotes a day:

| Days | Marks | Read, with the prices after them | Both programs | Second read (leans) | Memory the rows take |
|---|---|---|---|---|---|
| 10 | 9,000 | 0.5 s | 0.1 s | 0.1 s | 10 MB |
| 30 | 27,000 | 2.8 s | 0.4 s | 0.7 s | 31 MB |
| 90 | 81,000 | 5.2 s | 0.5 s | 1.5 s | 93 MB |
| 188, the whole stretch | 169,200 | 13.5 s | 1.0 s | 2.8 s | 194 MB |

So about 17 seconds in all, where the job may take 300. It reads twenty days at a time, so no single question comes near the database's limit of 120 seconds. Nothing needs changing. The live tables hold more quotes and sit across a network, so the real time will be longer; there is a wide margin. Read the live time once when it is run.

## 6. Exact steps for later

1. **After release** (minutes :00-:09 or :30-:39 UTC). `/api/jobs?mode=looks&dry=1&id=<id>` for each of the five in section 3. Expect `look` null and counts only. `units` of 0 for h2 or h8 = the record is not written: find that first. h4 shows graded 0 always.
2. **Seven hours or more after release.** Count the series that start `nbs:` in the store: up to 45, over nine stations. None after two reads of the bulletin = a fault.
3. **The same day the exchange is shut without warning.** Type the day into `SPECIAL_CLOSURES` in `src/lib/nyse-calendar.ts`.
4. **Before 2027-06-30.** Write the judge of `2026-12-08-s4-nbm-percentiles`, paired by `baselineOf` in `src/lib/audit37/blend-days.ts`.
5. Steps 1 to 7 of research/audit36/audit.md section 5 still stand.

## 7. Not verified

- The live site after this change. No new judge has read a live row, and no `nbs:` row has been written yet.
- The whole type check and the whole test run here; the build check does those.
- Section 4 is from reading the code; no table was counted.

## 8. Owner decisions

1. A closed day without warning in the **middle** of a weekly range row's 20 sessions drops every stock in that row. Let it count real sessions instead? New entry.
2. Let `2026-12-28-buys8-strict-buy-stopped-forward` take the next real session too? New entry.
3. sig-05, sig-06 and sig-16 can only end as too few to tell. Build writers for them, or leave them to run out?
4. Still open: reading the props, weather trend or BUY map before 2028 (6c).

## 9. Skipped

- Items 1 and 5: they wait for the release and for about 2027-01-12.
- 6(c): not approved.
- Judges for the five entries whose rows others write: due 2027-12-31 or later; for audit38.

## Changelog lines

- data: Five tests of our big-move signals, four on stocks and one on coins, now each get one final answer, at a set count or on a set day.
- data: We now keep the US weather blend's own daily high and low for nine stations. That lets us judge, next June, whether its detailed chances are better.
- fix: If the stock exchange shuts without warning, our weekly price ranges and our strict BUY record now use the next trading day. Before, they could have waited for ever.
