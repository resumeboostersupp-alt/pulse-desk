# algo17: an alarm for when our own chance slips (2026-12-28)

Not advice. No page, shown chance, stored forecast, test version or test date changes in this round.

## The answer

**On made-up series the alarm works. On our own results it is too early to tell.**

- **False alarms:** 17% of made-up years had one, over four families together. The limit was 20%.
- **Time to notice:** about 38 due days when Weather's gap to the price doubles, against about 100 days by waiting for the dates the
  register already has. It was sooner in 86% of the series.
- **Our own stored results:** no alarm, for Weather or Props. Only 9 Weather days and 1 Props day could be watched, and an alarm needs at
  least 11 very bad days, so it could not have fired. This is not evidence that we have not slipped.
- **This is the second version.** The first had a false alarm in 20.035% of made-up years against its limit of 20%, so it stays on record as
  "did not pass". The second waits for more evidence. Its bar was picked after seeing that run, then tried on new series with the limit unchanged.

What the owner can now do: open one route and see, per family, whether the alarm would be on, since when and on how many contracts.
Nothing acts on it yet.

## 1. What already does part of this

| What | What it does | What it misses |
|---|---|---|
| Nightly watch (algo1, 2) | silent writers, stuck grades, our chance moving away from the price | reads no result, so cannot say we got worse |
| Weekly progress (sig17) | the gap to the price each week | no rule for when a bad week means something |
| Ranges for one day's gap (algo4) | says if a day is unusual | one day is not a change of level |
| Learning rule (algo2) | moves weights in a blend nobody sees | raises no alarm |
| After-fee tests (bp13) and the BUY rule for them (buys14, not merged) | end a BUY on a running loss | only after a pass, and only from 100 bets on |
| Age of the Weather correction (bp11) | looked once at one cause | no standing rule |

New here: one standing rule, with a stated rate of false alarms over all families.

## 2. The rule

Entries `2026-12-28-algo17-drift-alarm-own-chance` (v1) and `2026-12-28-algo17-drift-alarm-v2-own-chance` (v2), both written before any stored
result was read.

- **Families:** Weather, Props, Climate. The rate is shared over four, so one more can join.
- **Measure:** each due day, our squared miss less the price's, on first rows. A day needs 20 graded contracts.
- **Alarm:** each day is ranked among the family's own earlier days. Worse than usual adds to a running sum, better takes away. It starts
  after 15 days and fires at 17 (v1: 15).
- **While it is on, for that family only:** no new BUY from our own chance, a range twice as wide, one sentence saying why.
- **It ends** when 14 days in a row average no worse than before the slip.
- **It never** raises a confidence, narrows a range, edits a stored forecast or touches a test.

**Off limits, and not read:** every test version's own chance, rows of any other kind (settlement day, morning, more stations, late props,
props gate, college basketball, btc15), the after-fee fields, every stock record, and the coverage and closing-price records of algo3 and
algo4. The full list is in the entry. Stock BUY lists are left out because they are open tests whose 20-session periods overlap.

## 3. Made-up series

20,000 series a line (`research/algo17/made-up.mjs`, seeded; `made-up.json`).

| No break | One family, a year | Any of four, a year | False alarms a year, four families |
|---|---|---|---|
| Days unrelated | 1.3% | 5.0% | 0.05 |
| **Days related at 0.2 (the registered case)** | 4.4% | **16.5%** | 0.18 |
| The same, one day in seven three times as noisy | 3.8% | 14.5% | 0.15 |
| Days related at 0.4 | 14.3% | **46.0%** | 0.57 |

| Break (days related at 0.2) | Alarm: middle wait | Four in five within | Never in 2027 | Waiting: middle | Alarm sooner |
|---|---|---|---|---|---|
| 0.7 of a day's swing | 67 days | not in 2027 | 25% | 115 | 64% |
| **0.9, about Weather's gap doubling** | **38** | 63 | 6% | **99** | **86%** |
| 1.5 | 17 | 23 | 0% | 83 | 98% |

"Waiting" is a comparison the register does not make today: at 03-31, 06-30 and 12-31 the newest days against the older ones. So it is kind to waiting.

## 4. Our stored results, read once

| | Weather | Props | Climate |
|---|---|---|---|
| Due days read | 24 (12-01 to 12-24) | 16 (12-01 to 12-27) | 0 |
| Contracts | 978 | 3,750 | 0 |
| Days watched | 9 | 1 | 0 |
| Alarms | 0 | 0 | too few days |
| Gap to the price, first 15 days, then watched days | 0.0271, 0.0152 | 0.0129, 0.0178 | |
| Swing from day to day (first 60% of days) | 0.0289 | 0.0176 | |
| How related neighbouring days are | 0.20, give or take 0.27 | -0.41, give or take 0.33 | |
| A break as large as our own gap, added to the watched days | not noticed | not noticed | |

- Weather's days look related at about the 0.2 the rate assumes, but with so few days it could be 0.4, where the rate would not hold.
- The added break was not noticed because there were too few days.
- For Props the watched figure is one day. It says nothing.

**Against what was expected:** the same answer. The time to notice was 38 to 40 days against 37 expected. Fewer days could be
watched than expected: 9 and 1 against 13 and 2.

## 5. What it cannot do

- **Small slips.** A rise of 0.7 of a day's swing is missed in a quarter of the series.
- **Props in one season.** Doubling the Props gap is a smaller step than for Weather: about 67 due days, more than a season has.
- **Slow slips.** A family that gets worse a little at a time moves its own yardstick.
- **Quick news.** A day is read when all its contracts are graded or after 72 hours. On 12-28 at 20:04Z the newest Weather day read was 12-24, so add about 3 days.
- **Which cause.** It says that we slipped, not why. A price that got better looks the same as a chance that got worse.

## 6. If it goes on

1. **Read the route once a week** and turn nothing on before Weather has 30 watched days, about 2027-01-18.
2. **Check how related the days are then.** If it is clearly above 0.2, the stated rate is wrong and a new entry is needed.
3. **Turning it on needs its own entry** and the integrator's reading.

**Where it would hook into buys14** (nothing there was edited): in `src/lib/buys14/own-buy.server.ts`, `ownBuys` builds its list from `ownStates(...)`. A group
whose alarm is on would be left out of that list, for as long as it is on. It should not go through `keepOwnClose`, which closes a group for
good. `src/lib/buys14/own-buy.ts` `since()` must keep counting every flag, so the test's record is not changed by the alarm.

**Words for the page:** "Our own Weather chances have done worse against the price than they used to since Jan 12, 2027: 412 contracts over 11 days. Until that
ends we show a wider range and call no new BUY from them." (Made-up figures.)

## Runs

- The study: Actions run 52374806111, one read of the export, 107,995 rows, 20:03Z to 20:04Z (`study.json`).
- CI: see the hand-back.

## After-deploy checks

1. In a database window, with the cron secret: `GET /api/jobs?mode=algo17-dry`. Expect `ok` true, `wrote` false, `version` drift-v2; Weather `watching`
   with 24 days or more; Props `watching` with 16 or more; Climate `too few days`; no alarm.
2. Outside a window it answers 409.
3. The Tests list shows v1 as "did not pass" and v2 as "too few to tell".

## Not verified

- The route has not run on the live database. Its read was tested on an in-memory Postgres with every migration; the study used the same rule on the export.
- Whether the alarm finds a real slip.
- Whether the false-alarm rate holds on our own days: it rests on neighbouring days being related at 0.2 or less.

## Changelog lines

- model: We built an alarm that should notice when our own Weather or Props chances get worse than they used to be, compared with the market price. If it is ever turned on, it can only make us more careful. For now it changes nothing you see and only answers when we ask it: on made-up results it works, but we have too few days of our own to know if it catches a real slip.
