# algo14: the judges algo12 left unmended, and the weekly check of the two Weather ideas (2026-12-28)

Not advice. No bar moves, no verdict is changed, no stored row is re-scored and no unjudged result was read: dates, counts and forecasts only.

## 1. The whole-register correction (weak1, weak2, and the news-tone record)

**Defect.** The entries of weak1 and weak2 pass a cell only after a Benjamini-Hochberg step over the whole register. The site's answer stops one step earlier, at "meets the bar before the correction". A script took the step for the two history parts; nothing took it for the two forward parts due 2027-06-30. `2026-12-22-sentiment7-live-record`, due the same day, asks for the same step and printed PASS without it.

**Mend.** The step is in one place, `scripts/whole-register.mjs`. A cell that met its bar gets no final word without a corrected p: the function throws.

| Record | How its final word is said |
|---|---|
| weak1, weak2, history | as before, `scripts/stance-variants-results.mjs fast` or `maker`, now through the shared step |
| weak1, weak2, forward | the same script, `fast-forward` or `maker-forward`; the ledger row stays "running" until then |
| sentiment7 live record | `scripts/whole-register.mjs tone answer.json`; the site says "MEETS THE BAR BEFORE THE CORRECTION", never PASS |

The site's own answers name the script when a cell met its bar, and say it is not a pass. The insider-cluster and laggard-short graders already say "the whole-register check decides", so they stay as they are. The history of weak1 stays as scored on 2026-12-23.

One reading to know: sentiment7's entry puts only its primary cell in the family. Its other classes are held to the same step alone in the primary's place, the stricter reading.

Its address also showed the running mean and t before the judging day. It now shows counts only until then.

## 2. The Kalshi 91-99¢ paper orders: which 300 a day

**Defect.** `2026-12-22-bets13-kalshi-dear-maker-recorder-rules` keeps the 300 markets with the lowest hash. The code filled the 300 one series at a time, in alphabetical order, so a crowded day kept the early letters.

**Mend.** The day's orders wait until every series is read or the New York day ends, then the 300 lowest hashes of the whole day are written, each with the time and price of its own read. No trade is read before that: a tape is read only after its market closes, a day or more later.

- **The day it changed** is stored once (kv `bets13-maker-cap-since`) and shown as `cap.wholeDaySince`, with the days and orders written before it.
- A day begun under the old order ends under it. No old order is touched.
- A day that ends half read writes what was read; the rest stays missed, as before.
- Its address and its public log line now give counts only until the test is judged. Both used to carry the running result.

Seen on 12-28, 17:30Z: the last full day (12-27) had 36 series read, none missed, 235 orders and none over the cap, so the fault did not bite that day. Earlier days were not checked.

## 3. Small deals, and the SEC history

**Price order.** `2026-12-14-smalldeals-forward` takes a close from the Under $10 list, then `closes_daily`, then `universe_names`. The code asked `universe_names` before `closes_daily`, both for entries and for the days after. New rows follow the entry; stored rows stay.

**Two part-readings.** Two later entries say the verdict must also be given over the entries written before the machine labels, and over the deals the reader's own walk found, with the labels' precision by source and the count by how each deal was found. The judge now writes all of them with the verdict, in the same single write, and the page shows them. If one cannot be worked out, no verdict is written that day. A part under 60 a side says "too few to tell".

**`2026-12-07-sec-fundamentals-history`.** The ledger says "running". Whether an answer is already kept is not known yet: `mode=algo14-check` says so, with its date and how many companies it covers. If it exists, the ledger's line should say it was judged and when; nothing else changes. No ledger line was changed on a guess.
The code also differs from the entry in one way, left as it is: the entry wants closes on the day, 5 and 20 sessions on; the code asks only for the horizon's own close.

## 4. A hit rate while the test runs

Both entries say "never a hit rate" while they are open: `2026-12-14-signals1-indicator-rule-forward` and `2026-12-20-screener2-wide-indicator-forward`. Two places would have shown one: the rule lines on Best buys from 10 graded sessions, and the rating report card (which feeds the table of what each BUY has done) from 40. Both now say "not tested yet" until the verdict is written. No session of either record is graded before January 2027, so no hit rate had been shown yet.

The mean against SPY still shows beside "not judged": the entries forbid the hit rate, not the mean. Hiding it too would be an owner's choice.

## 5. Why two Weather tests will say VOID, and what a new entry would do

This page changes nothing. `2026-12-26-bp4-weather-settlement-day-forward` (2027-03-01) and `2026-12-08-s4-extra-forecasts` (2027-03-31) keep their rules and will be judged by them.

**The rule.** Each swaps one station's reading for another's on the same date, 200 times. If more than 7% of the swapped versions reach |t| above 2 in a half, the test is void. The idea: a swapped reading carries no information, so its t should pass 2 only about 5% of the time.

**Why that is wrong here.** A swapped reading is not empty, it is false. It does harm, the same way, every day.

- Settlement day: Miami's 76° put in Boston's place says Boston cannot end under 76°. The chance is wrong nearly every time, so the swapped version loses by a wide margin on every date, and its t is far below -2.
- Extra forecasts: another city's forecast, moved to this city's average, is noise added to a good forecast. Squared error punishes noise every day.

The rule counts |t|, so a swapped version that loses badly counts exactly like one that wins. It voids the test because false readings hurt, which says nothing about whether the true reading helps.

**Checked on made-up weather**, with the judges' own scorers (`src/lib/algo14/placebo.test.ts`):

| Made-up case | Voided | Swapped versions past 2 on the losing side | On the winning side |
|---|---|---|---|
| Settlement day, the version works | every time | over 90% | none |
| Settlement day, the version is useless | every time | over 90% | none |
| Settlement day, works, one climate for all six cities | every time | over 90% | none |
| Extra forecasts, the provider helps | every time | nearly all | none |
| Extra forecasts, the provider is a copy of ours | every time | nearly all | none |

So VOID is close to certain, whatever the true answer. When it comes it must be read as "this test could not tell", not as "the idea failed". That corrects algo12's note, which blamed an effect shared by all stations: one climate for all six voids too.

**What a new entry would do differently.** A new entry, its own days, its expected answer first. Never an amendment of these two.

1. **Compare, do not count.** The real t must beat 97.5% of the swapped ones. A false reading that hurts can then never void a test.
2. **Look at the winning side only.** Void when swapped versions win too often: t above +2 in more than 7% of draws. That is the sign of a leak or a broken score, which is what a placebo is for.
3. **Swap like with like.** Swap the reading's distance from the day's own centre, between dates at one station and within a month. Cities stay in their own climate.
4. **Test the placebo first.** Run it on made-up days with no effect and with one, before the entry is registered. It must void at most about 5% of the first and almost none of the second.
5. **Count dates, not stations.** Six stations on one date are close to one observation: 45 dates or more.

Rows of the old tests may not be reused to pass a new one: a new entry starts on new days. For settlement day the rows already being written would serve from its first day on.

## 6. Weekly check of the two Weather ideas (counts only)

Read at 17:30Z on 2026-12-28. No outcome is in these reads.

| Idea | Rows | Silent | When written | First look |
|---|---|---|---|---|
| Morning write (`wx-morning-v1`) | 36, all six stations, 36 with a quote, 11 with a paper stake | no station; the airport's reading so far on 36 of 36; the NOAA reading on 0 of 36 (section 7) | local standard hour 10 in the east (18 rows), 9 in the middle (12), 8 in Los Angeles (6), as registered | 2027-03-31, at 2,700 graded contracts |
| Everything together (`wx-joint-v1`) | 42 | none | with the Weather rows of the first write | 2027-03-31, at 3,000 graded contracts |

- Both have written on one day, so there is no pace to give yet.
- The morning test counts days from 2026-12-29 on: its 36 first rows are in no look, and 0 units is right today.
- At 34 contracts a day the morning test has about 3,100 by 2027-03-31, enough for its first look. At 42 a day the joint test has about 3,900.
- The reads give the hour of a write, not the minute.
- The settlement-day test stands at 9 station-days on 2 dates, all with answers. It needs 200 on 30 dates by the end of February.

## 7. The NOAA reading of the morning write

**What was seen.** 36 of 36 rows of 2026-12-28 had no NOAA reading: "no median for the day".

**Cause, from the kept evidence.** The board's copy is read once a day from 14:30Z and holds the 13Z cycle; the rows are written at 15Z and 16Z. NOAA's own 13Z text, kept in research/sources4-verdicts.md, starts 23 hours ahead, with tomorrow morning's low. Today's high is not in it. A test reads that text and holds the fact. So the field could never have spoken at its hour. The last word is the read of the two stored copies (`mode=algo14-check`), due after this hand-back.

**Mend, under an amendment registered first** (`2026-12-28-algo14-weather-morning-bulletin-copy`). New rows take the newest kept cycle that gives the day: the board copy, the research reader's copy (07Z), or the board copy of the day before, now set aside when a new one is read. The row stores the cycle, its read time and which copy it was. No request is added. The guards are the old ones: read before the write, cycle at most 36 hours old. If the board copy ever does give the day, it is the newest and it is used, so the mend is right in both cases.

Expected: Miami, Chicago, Austin and Los Angeles speak from the first morning; Boston and Washington from the first morning after a copy has been set aside, on a run 26 hours old. Rows of 12-28 stay silent. Our own morning chance, the test, its bars and its days do not move.

## 8. What can now be trusted

On a judging day, none of these records can be called a pass by the site before every step its entry asks for has been taken.

## 9. After the deploy

| Read | Expect |
|---|---|
| `mode=algo14-check` | the 13Z copy's first high is tomorrow's, the 07Z copy's is today's; which kept answers exist |
| `mode=bets13-maker&dry=1`, after the first 2 pm New York read | `cap.wholeDaySince` is that day; `sample.waiting` above 0 only while series are unread; no mean in `status` |
| `mode=algo9-check`, after 16:20Z on the first full day | `bulletins`: "research", 4 stations, 8 to 9 hours old; from the next day also "read before", KBOS and KDCA, 26 hours old |
| `/api/sentiment3?part=live` | counts, no mean or t |
| Research, rating report card | no hit rate on the indicator rule's rows |

## 10. Not verified

- The two stored bulletin copies themselves: the cause rests on NOAA's own text of the same cycle and on the two copies' cycle hours, not yet on their stored days.
- Whether the four kept answers exist (`mode=algo14-check`).
- Whether any paper-order day before 12-27 went over the cap.
- No types were checked on this machine before the first push, and that run went red on types in two files (`maker.server.ts`, `algo9/morning.server.ts`). They were mended before the hand-back, on a second branch.
- The forward steps of section 1 have run on made-up answers only; their day is 2027-06-30.

## 11. Skipped as low value

- The insider-cluster and laggard-short judges could call the shared step: their words are already honest, and their looks are late in 2027 and in 2029.
- Re-pricing small-deals rows stored in the old order: the entry forbids rewriting them.
- A page line for the day the paper orders' cap changed: the test is on no page.

## Changelog lines

- fix: Several tests could have been called passed one step too early, or shown a hit rate while still running. Now nothing is called a pass before every step written down in advance is done.
- model: The morning Weather chance now also keeps NOAA's own reading for the day, taken from the newest forecast that still covers it. On its first morning that reading was missing on every row.
