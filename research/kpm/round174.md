# kpm174: a bet price read every half hour (31 December 2026)

Register: `2026-12-31-kpm174-half-hours-without-kalshi`, entered alone, before the code and before the first count. A count and one alarm limit,
not a test. The live site was not opened and no exchange was asked. No result and no later price of ours was read.

## In short

- About 6 of 44 half hours in the last day passed without a read of Kalshi's list, all after a "too many requests". Late starts cost 2 in eleven days.
- After a refusal, 2 of those 6 could have been mended by a later read. The other 4 pauses end after the minutes in which the database may be awake.
- Two late reads are built, both off: the exchanges' lane when it never began, and two requests by name once Kalshi's pause is over.
- Our own checks on GitHub now wait on pushed branches in minutes :03 to :13 and :33 to :43.
- The coin record stays as it is. Another store had a price for at most 8 of 98 questions (8 in 100; the limit was 20).

## Lost half hours before the mend

| Cause | Half hours | Over | How known |
|---|---|---|---|
| Refusal before the run | 5 (30 Dec 20:30, 22:00, 22:30; 31 Dec 02:30, 07:30) | 22 hours, 44 half hours | Refusal times are kept. A note with no page is stored for 07:30 only; the others follow from their times |
| Refusal during the run | 1 (30 Dec 16:30) | same | The lane's log at 16:38 says that Kalshi was cooling off. That no page was stored is likely, not read |
| Not started in time | 2 (30 Dec 14:00; 31 Dec 08:00) | 11 days, since 20 December | GitHub's times: both jobs reached the lanes at :13:00 or later |
| Time ran out | not known | | Only the site's own rows can say |
| Other | 2 stored notes with no page (30 Dec 08:30 and 09:30) | 45 stored notes | The refusal log began at 10:49 that day, so their cause cannot be shown |

Before the clock (17 to 19 December) the Watch was not sent in most half hours: 42 of 48, 42 of 48 and 35 of 48. A 14-day total is therefore led by those
days if the older collector did not read then. `mode=half-hours` counts all 14 days from the stored notes. Refusals before 30 December 10:49 UTC have no
kept time; they are counted as "refusal, its time not kept".

## The three causes in the brief, checked

| Said | Found |
|---|---|
| (a) One refusal at 07:37:50 cost the half hour | Right. The pause ran to 07:52:50 |
| (b) The Watch began too late at 08:08 | Right. It reached the lanes seconds after 08:13:00. The clock had a machine all the time, but no rule to ask for a lane |
| (c) 98 coin questions, 90 with no fresh price anywhere, 8 in another store | The stored answer says 98 and 0. Either way under a fifth |

## What was built

**After a refusal (switch `pause`).** The clock's job calls once in minute 12. If Kalshi's last answer was a plain request limit, the call waits until the
pause is over and one second more, then sends at most two requests of 100 names: Bitcoin and Ether questions first, then traded questions that close
soonest.
- They take the place of the regular check's two requests by name, and go out only if that check says that it left Kalshi alone.
- Never after a block or a challenge. Another refusal ends it, and its pause is kept for everyone.
- Prices go to the reading plan's store, which visitors' lists read. The coin record does not read it.
- **It does not help coin cards**: these are made right after the lanes, before the pause is over.

**A late start (switch `start`).** If no run of the exchanges' lane began, the same call runs it. The lane's claim in the database lets it run once a half
hour, whoever asks. Only the exchanges' lane is asked for; the other four still miss such a half hour.

**After minute 13** nothing starts, and a run must be over in 270 seconds. That rule keeps the database asleep for the rest of the half hour, which is
what keeps its hours within our plan. It is unchanged. It is also what stops the other 4 of the 6.

**May pages ask in the two minutes before the lane?** Yes, they may go on. None of the six costly refusals fell in those minutes. The pause lasts 15 minutes, so
any refusal from about :54 costs the next read just as much. To keep pages quiet that long would leave visitors with old prices half of the time.

**A note that got lost.** The exchanges' step wrote what it had read only at its very end, and the lane may leave it before that. Such a half hour would look
lost though it was read. The list's own words are now kept at once (one row in `job_runs`). This part has no switch: it asks nothing and changes no list. For
older half hours of that kind the count says "not known".

## Our own checks on GitHub

GitHub gives us 20 machines at once. The clock always holds two.

| When | Machines in use | Of them our checks | Waiting |
|---|---|---|---|
| 31 Dec 08:06 to 08:13 | 18 | 14 to 17 | 4 to 9 |
| 30 Dec 14:00 to 14:15 | 12 to 19 | 10 to 13 | 5 to 18 |

A builder's push takes 6 machines, the integrator's 10, main 11.

**The change:** a small first job, `ci-turn`. On a pushed branch that is not main it waits, on one machine, when the run begins in minutes 3 to 12 or 33 to 42. Every check
still runs under its old name, and `ci-check` and `ci-safety` still decide.
- On 31 December it would have held back four runs of builders and integrator (08:04:58 to 08:06:46).
- On 30 December it would **not** have helped: five branches and main had started between 13:51 and 13:57 and were still queued at 14:08. The late start covers that case.
- Cost: up to ten minutes more for a push in those minutes, and one short job for every run.

## The alarm

A row on the health page, `kalshi-half-hours`. Amber when the last two finished half hours both passed without a read, never red. A half hour is judged after 20 of
its minutes. It works at once, with both switches off.

## Tests

- Off: no request, no row, no change. The counting test runs the list refresh and the regular check against a made-up exchange, once as usual and once with
  Kalshi pausing plus the late read: no more requests to Kalshi or Polymarket than usual.
- For every 15 seconds of a half hour and every length of a pause: never a request before its end, never past the run's own time, and a new pause would be
  over before the next lane.
- A lane still running at minute 12 is waited for only until its list and check are done.

## Routes, in order, after the release

1. `/api/jobs?mode=half-hours` (first ten minutes of a half hour), with everything off. Expected for each full day since 30 December: 3 to 6 `without`, nearly all by refusal;
   `not started` 1 on 30 and 1 on 31 December; `longestInARow` 2 or more on 31 December. `notKnown` should stop growing after the release.
2. The health page: row `kalshi-half-hours`, green most of the time.
3. `/api/jobs?mode=late-bets-on&what=start`. Then `...&what=pause`. The clock's running jobs take up the new call only with their next successor, up to six hours
   after the release. Its log then says "late read: HTTP 200" twice an hour, nearly always with "nothing to do" words such as "the exchanges' lane has run".
4. A day later `mode=half-hours` again: `lateReads` 1 to 3 a day with 100 to 200 prices each; `lateStarts` 0 on most days.

Off again: `late-bets-off` with the same `what`.

## Not verified

- Nothing ran on the live site. That the clock's call reaches it in minute 12 is tested on the clock's rule only.
- How often the lane leaves the exchanges' step before its note. Both long lanes looked at ended at the deadline; which step was cut was not in the log.
- 2 of 6 is a small count of one day.
- If the Watch is only a little late, the clock may start the lane first. The Watch then hears "already ran" and may make its coin cards before the new prices are there.

## Changelog lines

- fix: When Kalshi asks us to wait, we wait. If the wait ends soon enough, we can now read the most urgent bet prices right after it instead of half an hour later. This is off until we switch it on.
- fix: Sometimes our half-hourly price run started too late and no bet prices were read. A second starter can now step in. It is off until we switch it on.
- data: A new check on our health page warns us when two half hours in a row pass without new prices from Kalshi.
- fix: Our own software checks are now less likely to take the machines that our price runs need.
