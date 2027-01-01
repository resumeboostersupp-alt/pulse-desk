# algo35: half hours without Kalshi's prices (1 January 2027)

Register: `2027-01-01-algo35-lost-half-hours`, entered alone, before the code. A count with an expected answer, not a test of a strategy.
No exchange was asked from here. No result and no later price of ours was read. No BUY changed. No migration.

## In short

- **Our own pace does not explain the refusals.** 13 of the 16 kept ones came with 12 requests or fewer in ten seconds, five with 4 or fewer. The limit we noted is 200 in ten seconds.
- **So a slower pace is not the mend, and it was not built.** At half the pace each run reads half as many pages: on the replay prices would be about 65 to 100 minutes older.
- **Our own live check of the site is the clearest lead.** All 10 refused page loads came while it was running. Its mend is already built by kpm175 and still off: it asks less, and might have saved up to 4 of the 15 lost half hours. It should go on first.
- **The code of this round does not make Kalshi refuse less.** What was built makes a lost half hour cost less, and mends one that was our own clock's fault. Both are off.
- **Catch-up:** the next run reads the pages that the lost half hour left. On the replay prices are 15 to 25 minutes younger.
- **Stand-in:** on 31 December the half hour of 19:30 was lost because the machine of our first clock died and the second did not notice. Now the second can start the run.

## 1. What the 16 refusals have in common

Kept from 30 December 10:49 to 1 January 02:33 UTC (`research/algo35/refusals.json`). All are "too many requests"; none named a time to wait.

| | Number of 16 |
|---|---|
| 12 requests or fewer in the ten seconds before | 13 |
| 4 or fewer | 5 |
| More than our own pace allows (25) | 0 |
| A page and the half-hourly run asking at the same time | 0 |
| Several page functions, or several of our jobs, in those ten seconds | 8 |
| Asked by a page / the half-hourly run / the grading job | 10 / 5 / 1 |
| While our live check of the site was running | 12: all 10 page loads, 2 of the 6 jobs |

- **Pages are refused far more often for each request.** 31 December: pages sent 691 and were refused 4 times (1 in about 170); our jobs sent 5,744 and were refused 4 times (1 in about 1,400).
- **The walk of Kalshi's list was never refused**, though it is a fast, steady stretch: about 560 requests a day.
- **Most refusals come at the start of a stretch of requests.** Four of the five in the half-hourly run fell 3, 7, 12 and about 10 seconds or less after it began; the fifth after 39. Page loads are short stretches too.

**Our live check.** It loads every page after each release, in about 20 minutes. It ran in 14.5 of the 24.2 hours up to 31 December 11:00 and in 2.2 of the 15.6 hours after.
- All ten refused page loads fell in those hours. By chance alone that would be about 1 in 700. But the first nine were seen before this was asked (kpm175 noted them), so only the tenth is new. It is marked as the check's own.
- The first nine cannot be told from a visitor's: the mark exists only since 31 December 11:00. Since then no visitor's page load was refused.
- The check follows a release, so its servers are also freshly started. The two cannot be told apart yet.
- Eight of the ten went to boards that kpm175's switch answers from the stored copy for our own check. They cost four half hours: 30 December 22:30, 31 December 02:30, 07:30 and 18:00. It would not save all for certain: a new build still reads each board once.
- It does not explain the half-hourly run: three of its five refusals, and the grading job's, came with no check running.

**What the rest suggests, not proven:** something beside our own count is counted. Our site runs on shared servers, so other people's requests may leave from the same address. That would fit
refusals after one request, and at the start of a stretch. We cannot see it from here. Each new refusal now also keeps how many requests that server sent in the last minute, when the first of them was, and how long the server had been up.

**Not known:** the site's requests in the 60 seconds before. Only 15 seconds are kept. Keeping a minute would mean rewriting a much larger row with every request.

**The limit.** The repo notes 20 reads a second for the plan without a key (read 8 December, not visited again). We send at most 2.5.

## 2. Which refusals cost a half hour

Every half hour lost to a refusal in those 40 hours follows from exactly one kept refusal and its pause of 15 minutes (test). Two of them, 30 December 16:30 and 31 December 02:30, are "not known" in the site's own count and were placed here by their refusal.

| Cause | Half hours |
|---|---|
| Refused before the run, by a page load | 6 |
| Refused before the run, by our grading job | 1 |
| Refused in the run, before it reached the list | 5 |
| Not started | 3 |

In the run the list comes last, after roughly 40 other requests (worked out from the day's counts). So a refusal early in the run loses the list.

**The three not started.** 30 December 14:00 and 31 December 08:00: GitHub had no machine free in time. The job of 30 December was made at 14:08:04 and began at 14:13:00, when the site no longer takes it. Mended by kpm174 (on since 31 December 10:07).
31 December 19:30: ours. The first clock's machine was lost after 19:08. GitHub listed it as running until 19:57, and the second clock goes by that list. kpm174's late start could not help: the same lost machine makes that call.

## 3. What was looked at and not built

| Idea | Why not |
|---|---|
| A slower shared pace | At most 3 of the 16 moments had more than 12 requests in ten seconds. Half the pace costs far more than it saves. One shared line for all askers exists already |
| Page visits from the stored copy while the run asks | It would have met 3 of the 7 losses before the run. But a visitor would see prices up to some 35 minutes old (the site's own rule is ten), and running records take those same stored boards, so they would be read at another time |
| Kalshi's list first in the run | It would probably have saved all 5 losses in the run. But the Weather, props, Bitcoin and other forward records read before the list today. They would be read later, or not at all when the list is refused. Left as it is; see owner decisions |
| A longer wait after a refusal | No refusal came right after a pause, so nothing shows that it would help. It would cost more half hours |

## 4. What was built, both off

**Catch-up** (`catch-up`). When one of the last six half hours had no read and this run read its own pages without a refusal, it reads up to 15 more pages from the place where the walk stands.
- Last act of the run: every record that the run writes is read at the same moment as today. A lane that catches up may end some 25 seconds later, and the cards made after the lanes with it.
- Each lost half hour is made good once. Never during a pause. A refusal ends it, what was read is kept, and the pause is the usual one.
- Records that take the newest stored price will find a fresher one, by the rule they already have.

**Stand-in** (`stand-in`). In minutes 9 and 39 the second clock looks whether the half-hourly run was started. If not, it asks the site's switch, looks again after 20 seconds and starts it.

**Without a switch:** one reading a half hour of how old the stored prices are. It asks nobody.

### Requests to Kalshi a day

| | |
|---|---|
| Before | 6,435 to 7,533 on the last three whole days; 7,352 on average from 25 to 31 December |
| A refused run sends | less than an ordinary one: most of its requests never go out |
| Catch-up adds | 15 pages a lost half hour, some 50 to 130 a day |
| Ceiling | none is sent if the last 24 hours would pass the average of the seven whole days before switch-on. That average is kept and never raised |

**To weigh before switching on:** a day with refusals gets more requests than the same day has now. It does not get more than our ordinary day had.

### The replay (made-up clock, 81 half hours, 15 of them lost)

The list's length is not known exactly. It was played at 75, 90 and 105 pages.

| | Middle age of a price, average |
|---|---|
| As it was | 80, 80, 116 min |
| With the catch-up (225 more pages) | 65, 65, 91 |
| With kpm175's switch, if it had saved all four | 74, 74, 107 |
| With the stand-in alone (one half hour less lost) | 78, 78, 113 |
| No half hour lost | 60, 60, 90 |
| Half the pace, and every refusal above it gone | 144, 178, 212 |

Lost half hours in the replay: 15 before, 14 with the stand-in. Moments forbidden by half the pace: 3 of 16.
The replay counts pages alike; real prices also depend on which questions trade, so its ages are lower than the real 111 to 262 minutes. The difference is what to look at.

## 5. How it is measured

Fixed in the register: lost half hours a whole day, the middle of the day's readings, and requests a day, seven whole days before and after. Expected: at most one lost half hour a day fewer, prices about 20 minutes younger (10 to 30).
Under 10 minutes while four or more a day are lost: it did not help.

Stored: two small rows a half hour at most, under 1 MB a month.

## 6. Routes, in order (first ten minutes of a half hour)

1. After the release: `/api/jobs?mode=lost-half-hours`. Expected: both switches off, `days` filling with `half` from the next run on.
2. At once: `/api/jobs?mode=own-checks-on` (kpm175, already on the site). Expected by its own entry: fewer requests, and fewer refusals of page loads while our check runs. It then stands in the whole "before" week of step 4, so the two are not mixed up.
3. At once, if wished: `/api/jobs?mode=lost-half-hours-on&what=stand-in`. The running clocks take the new code only with their next successor, up to six hours later. Most days nothing is logged. After a lost machine: "started collect.yml in chain a's place".
4. After seven whole days of readings: `/api/jobs?mode=lost-half-hours-on&what=catch-up`. Expected: `requestsADayAtMost` near 7,000. Sooner is possible, but then there are fewer days to compare with.
5. After the next lost half hour, the first route: `lastCatchUps` with 15 pages. `requests.last24h` under `atMostADay`.
6. Seven whole days later: read once against the entry.

Off again: `lost-half-hours-off` with the same `what`.

## 7. Not verified

- Nothing ran on the live site. How long 15 pages and their storing take there is taken from ordinary runs (13 s for a whole read of both lists).
- That our live check causes the refused page loads. They fall together; kpm175's switch is the trial of it.
- That a shared address explains the rest. It is a guess that fits.
- That the second clock sees a start within a minute. If GitHub's list is later than that, a second run queues and finds its lanes already done.
- The type check of `src/routes/api/jobs.ts` and `src/lib/ledger.server.ts`, and the whole test suite, were left to GitHub.

## 8. Owner decisions

1. **Switch on kpm175's `own-checks-on`?** It only asks less. Recommended first.
2. **Kalshi's list first in the run.** It would have saved up to 5 of 15 lost half hours, more than anything built. Price: the forward records named in section 3 are read up to half a minute later, and are missed when the list itself is refused (not once so far). It needs an entry in the register for each.
3. **Is the catch-up's extra asking all right** (some 50 to 130 requests a day, never above our former average)?
4. Signed requests with a key would be counted for us alone. Still your open question; nothing was built.

## Changelog lines

- fix: When a half hour passes without new Kalshi prices, the next run can now read the pages that were missed. Prices should be about 20 minutes fresher on such days. This is off until we switch it on.
- fix: If the machine that starts our price runs fails, a second one can now start them. This is off until we switch it on.
- data: We now keep a count, every half hour, of how old the stored Kalshi prices are.
