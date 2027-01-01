# audit36: thirteen more tests get a judge, the props gate can be decided, and the next closed day

2027-01-01. No judge was run on live rows, no outcome of an open test or later price was read, no bar, date or verdict changed, and the register has no new entry. The tests use made-up rows. Live reads were counts only.

## 1. Tests nobody judged: 46 before, 32 after

The brief says 49; rounds since had taken three. Thirteen got a judge here. One had a judge all along and was listed by mistake. None was added.

| Test | Read on | Sooner at |
|---|---|---|
| `2026-12-14-media6-entity-features-forward` | 2027-06-30 | |
| `2026-12-21-signals1-indicator-forward` | 2027-06-30 | |
| `2026-12-23-models8-wl-chance-shrunk-forward` | 2027-06-30 | 60 closed sessions |
| `2026-12-21-signals1-best-buys-formula-challenger` | 2027-09-30 | 40 shared sessions |
| `2026-12-24-weak4-gas-rbob-forward`, `-rain-month-forward`, `2026-12-24-weak7-rain-month-normals-forward` | 2027-06-30 | |
| `2026-12-26-models9-gtemp-ytd-forward`, `2026-12-27-models10-gtemp-rule-line-forward` | 2029-03-31 | |
| `2026-12-07-news-press-events-forward` (three parts) | 2027-12-31 | 100 rows a kind |
| `2026-12-07-explosive-direction-commodity-forward` | 2027-12-31 | 150 calls |
| `2026-12-25-src2-cflmi-unemployment-chance-forward` | 2028-01-01 | 60 pairs over 4 months |
| `2026-12-07-crypto-drivers-forward` | 2027-06-30 | |
| `2026-12-02-options-unusual-forward` | its own | had `armTally` already |

Each counts until its day. On the day two programs work out the figures; where they part nothing is kept. Each test file plants a mistake in the second program and sees it refused.

**Counts read 2027-01-01 00:06Z:** gas 12 rows on 2 due days, 8 graded; rain by month 40 rows, 0 graded; rain with normals 54 rows, 0 graded; commodity calls 6 graded sessions; the formula's list had no row stored yet.

**A count that was wrong.** The calendar counted commodity calls by session, but one session holds several calls. It now counts calls, so its expected day will come forward. The test's rule did not change.

Choices where the words leave room:

- News readings: of a weekend's several rows, the last before the open. One 0.2% round trip comes off the spread.
- Stock model's chance: the base rate is taken over every earlier session, as the entry says. The version that uses only what was known by then is printed beside it, with no verdict.
- Six shown readings: the flags are the stored ones. A session measured again since carries its later flags; the first ones were not kept.
- Commodity calls: the days up to the one that brings the 150th call. Later ones are not read.

Time and memory on 2,400 made-up stocks: at most 4.4 seconds and about 300 MB.

**One can never be judged as things stand: `2026-12-08-s4-nbm-percentiles`.** Its candidate is kept every day. The figure it is held against (the same bulletin's TXN and XND) is kept only as the newest copy. Keeping it daily needs a new register entry. Without one it ends "too few to tell" on 2027-06-30.

**Left, and why:** the five `explosive-h*` share one correction over those that have reached their count, so they need one judge together (next round). Football closing lines, buys1, 7, 8 and 13, Congress, dividends and the 2028 ones have later days. The `sig-*`, `swing-scores` and `m9-sw2` tests have no writer or scorer that was found: look for rows first.

## 2. The mood reading's time (item 6): not measured

Free swap was 747 MB and the rule for this Mac asks for 900 MB. Still open, before June.

## 3. The props gate on 2027-02-16 (item 8)

Thought through against the code, not the live store. **As built it could have refused for ever.** The exam runs through the Super Bowl, but the site's injury read stops at week 18. A playoff unit with a usable price would have waited for a report that never comes, and one waiting unit stops the decision.

Mended, in the decision step only:

- A playoff unit (week 19 on) without a report goes in with that term off, as part (b) of `2026-12-26-models8-props-gate-exam-reader` says for a week not had by the decision date. It changes no chance: the season record holds no playoff box scores, so no player can be placed and the unit keeps the crowd's chance either way. A test shows the chances are the same with and without a report.
- A regular week (13 to 18) with no box scores now refuses by name. Before, its units would have kept the crowd's chance without a word.

| Question | Answer |
|---|---|
| Season record still 2026? | Yes. The builder moves to the new year in August |
| Weeks 17 and 18's injury report | Read by the site about a day after the week ends, if its switch is on. Missing = the decision refuses |
| Every game's events in? | Not checked by the code. Look at `events` in the dry answer: no event should have only the slot `empty` |
| Playoff units | Counted in the answer as `playoffUnits`. They add no gain or loss |
| Too few units (under 2,850) | Not decided; waits for 2027 week 8 |

**Two things open.** nflverse may publish playoff injury reports, which the registered read leaves out ("regular season"). And the extension cannot be decided as built: by November 2027 the season record is 2027's and the reader refuses any year but 2026. That matters only if February has too few units.

## 4. An unplanned closed day in future (item 7): report only

On such a day the calendar still says "session", so the last closed session is a day without closes. Read in the code, not rehearsed:

| What happens | Records |
|---|---|
| **Skips it.** No fresh close, so no row; the window shuts at the next open | commodity calls, drivers record, breakout record (writes the day as skipped) |
| **Waits for ever** when the closed day is the day it is graded on | weekly stock ranges (wants that day's closes), strict BUY (wants SPY's close). Nothing gives up |
| **Waits, then gives up** | commodity calls (45 days), news events (5 sessions), reports that explode (2 sessions), buying windows, options flow (7 days) |
| **Marks it without a result at once** | FDA decision dates: no close on the entry or exit day |
| **Grades one day off** where it counts stored closes, not calendar days | drivers record, Congress trades: five or twenty real sessions, so one calendar day later |
| **Calls it missing** | the running records of algo23 list the day among missing sessions; no verdict uses it. The lean test leaves out the moves into and out of the day |

A commodity can trade while stocks are shut. Then the calls may be written for that day.

**What to do on such a day:** add it to `SPECIAL_CLOSURES` the same day. That mends the lookups beside a past day, not the two records that wait for ever. Letting those two grade on the next real session changes a due day, so it needs its own register entry first.

## 5. Exact steps for later

1. **After release** (minutes :00-:09 or :30-:39 UTC). `/api/jobs?mode=looks&dry=1&id=<id>` for each of the thirteen in section 1. Expect `look` null and counts only. A zero where rows are expected = the record is not written: find that first. Same call for audit35's nine; write those into research/audit35/audit.md section 4. `2026-12-14-bet-media-forward-v6` at 0 comes first.
2. **Same day.** `mode=algo10-calendar`: `unjudged` empty; the commodity calls' expected day is sooner than 2027-09-11.
3. **Same day.** The price check `closes-not-session`: a close dated 2018-12-05 or 2025-01-09? Find which source wrote it before removing anything. In the bets run note, "0 prices after a BUY" for a whole day with BUYs written = a fault to find first.
4. **From 2027-01-07.** `/api/jobs?clock=closes` into research/audit32/audit.md section 1. Expect currencies nearest hour 0, end of day 24, coins 23 or 24, futures 18 to 22. If futures or coins differ, that comes first.
5. **About 2027-01-12.** `mode=models8-exam-check`: weeks 13 to 18 in `injuryReport.examWeeksRead`, and `seasonRecord.examWeeksMissing` empty. Playoff units show as waiting here until the decision; that is expected.
6. **2027-01-20.** Part 1 of `mode=models4-weather-read` (no `&go=1`) into the note.
7. **2027-02-16 after 10:00Z.** `mode=props-gate-decide`; read `events` and `units`; then `&go=1` once; then `scripts/backtest-props-gate.mjs --decision <file>`.

## 6. Not verified

- The live site after this change. The new judges have not read live rows.
- The whole type check here (too little memory); the pure files pass, the rest is the build check's.
- Whether every exam week's events are in the store.
- Section 4 is from reading the code of the records named, not every record.

## 7. Owner decisions

1. Keep the weather bulletin's own figure every day, so its test can be judged? It needs a new entry, and rows count only from then on.
2. Let the two records that would wait for ever grade on the next real session after an unplanned closed day? New entry.
3. Still open from audit35: a new entry to read the props reading, the weather trend or the BUY map before 2028.

## 8. Skipped

Items 1 to 4 of the brief wait for the release, their days or the owner.

## Changelog lines

- data: Thirteen more running tests, on news, stock readings, gas, rain, coins and commodities, now each get one final answer on a set day.
- fix: The test of our player props model can now be settled after the Super Bowl. Playoff games would have blocked it.
- fix: The countdown for our commodity calls now counts calls, not days, so you see the real progress.
