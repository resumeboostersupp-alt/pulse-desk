# kpm round 194: where the half-hourly run's requests to Kalshi go, and fewer of them (1 January 2027, UTC)

No migration. One new switch, OFF. Requests to Kalshi fall, none to anyone else. No BUY, card, rule, bar, date or verdict changes. Nothing here has run live.

## 1. Result

- **The two half hours (08:30 and 09:00) were not lost by a fault.** Kalshi refused during the run itself, at 08:38:40 and 09:08:46. We then leave it alone for 15 minutes. The late read by name must be over before the database window closes, about 16 minutes into the half hour. So it can only save a half hour whose refusal came before the run.
- **Refusals in this run all fall in its first 40 seconds.** That is 7 of 7 since 30 December. It is the stretch in which we ask fastest, and it holds about a third of the run's requests.
- **Built: about 540 fewer requests a day, about 11 a run, all from that stretch.** Seven series were asked twice in every run. Now the soonest question's name is kept and the seven price requests become one.
- The saved seconds are used to space out the requests that follow, so none goes later than today.

Register: `2027-01-01-kpm194-board-asks-once`, entered alone, before the code.

## 2. Why 08:30 and 09:00 were not saved by name

| Half hour | Refused at | Pause ends | Last moment for the late read | Saved? |
|---|---|---|---|---|
| 08:30 | 08:38:40, during the run | 08:53:40 | about 08:46 | no, the pause is still running |
| 09:00 | 09:08:46, during the run | 09:23:46 | about 09:16 | no, the same |
| 11:00 | 11:00:38, before the run | 11:15:38 | about 11:16 | yes: 200 questions, 2 requests |

The daily allowance played no part. A refusal in the run always comes at minute 8 or later, so this way can never save such a half hour. A read at minute 25 was looked at in round 175 and advised against. Catch-up reading after a lost half hour stays as it is. So the cure is fewer refusals.

## 3. Where the requests go

24 hours to 12:00 UTC on 1 January: 6,349 requests, 5,142 of them by this run (about 107 a run), 9 refusals, 6 of them in this run. The counts are stored by kind of request. The split between steps was worked out from the code, and rows marked * are such sums. The new status route gives the count by step.

| Step | What is asked | A day | Who uses the answer | How often it had changed | Twice in a run? | Many in one? |
|---|---|---|---|---|---|---|
| Gap check | order book of each pair with a gap | 1,271 | Lock-ins; record audit21 gap books | prices: always | no | no, one market each |
| **Seven series: Fed, inflation, jobs, petrol, rain in two cities, warmth** | which questions are open | **336*** | the daily record | **11 times in 32 days** | 4 of them also by the Economy page, every 3 hours | **keep the name: built** |
| **The same seven** | prices of the soonest question | **316*** | the daily record | always | 4 also by the Economy page | **one request: built** |
| The lists, in turns | pages of 200 questions | 558 | all tabs, BUYs, cards | always | no | full already |
| Weather | open days, contracts, prices | 496 | Weather page, daily record, station record | days: once a day; prices: always | no | partly, see 6 |
| Props yardstick | hourly price history, one contract each, four times a day | 448 | record props-model-gate | never: old games | no | **yes, see 6** |
| Strategy | trades of each followed market | 380 | three forward tests | always | no | no, one market each |
| Gap check, strategy, outside marks | prices by name | 331* | Lock-ins, tests, outside record | always | the same names at other moments | 60 to 100 a request |
| Gap check and lists | a series' fee and source | 301 | costs on cards, BUYs and lock-ins | rarely: kept 7 and 28 days | no | not known |
| Politics | six pages | 278 | Politics page, daily record | 47 new questions in 32 days | no | the record needs the walk (round 178) |
| Player props and games | open contracts by series | 252 | Props page, daily record | always | no | full pages |
| Props against bookmakers | open games, their contracts | 164 | record props book | games: weekly | no | partly, see 6 |
| Bitcoin price | the quarter hour's contract | 60 | record bp4 | always | no | one request |
| Grading inside this run | how closed bets ended | about 170* | all records | not looked at | no | 60 to 100 a request |

## 4. At which request refusals fall

Kalshi's 19 refusals since 30 December, 10:49 UTC. Seven fell in this run:

| When | Requests in the 10 seconds before | Since the run's first request |
|---|---|---|
| 30 Dec 16:38:14 | 7 | 7 |
| 31 Dec 17:38:13 | 4 | 4 |
| 31 Dec 18:38:12 | 16 | about 16 |
| 31 Dec 22:38:36 | 25 | not kept then |
| 31 Dec 23:08:49 | 19 | not kept then |
| 1 Jan 08:38:40 | 25 | 33, in 34 seconds |
| 1 Jan 09:08:46 | 25 | 31, in 33 seconds |

- **25 in ten seconds is our own top speed.** Three of the seven came at it, one at 19 and one at 16. Two came after a handful of requests, so speed is not the whole story.
- None came in the later two thirds of the run (order books, trades, lists), where we ask more slowly. If refusals fell evenly over the requests, 7 of 7 in the first third would happen about once in 2,000 times.
- It could also be the minute and not the speed. Others who share our server's address may ask at :08 and :38 too. We cannot tell the two apart from here.
- The other 12 came to pages and small jobs, 11 of them after 10 or fewer requests in ten seconds.
- **The published limit**, as our notes hold it (read 8 December): 20 reads a second. We ask at most 2.5. By that limit no refusal should come, so spacing out is not sure to avoid them. Kalshi never says how long to wait.

## 5. What was built

Switch `board-asks`, off. For the daily record's own board and nobody else:

- **The name is kept** for up to three hours, until its first contract closes, or until its prices come back empty. Then the run asks as today.
- **Prices are never kept.** Each run reads them for every contract open now, so a contract added later shows as today.
- **The kept questions' prices come in one request.** Our notes do not say whether Kalshi takes several question names there. The first run finds out. If not, it is written down, each is asked alone from then on, and it is not tried again.
- **A refusal** stops everything, as before. What was not read is named, and a kept name never looks newer than Kalshi's last answer.
- **The saved time** goes back to the same step: its next requests stand up to a quarter of a second further apart until it is used up. Visitors and other jobs keep their pace.

**Before and after, on the stored days 1 to 29 December** (the seven series' stored questions and closing times, 48 runs a day):

| | Before | After | If Kalshi takes one name only |
|---|---|---|---|
| 14 December, when the petrol question changed | 672 | **105** | 392 |
| All 29 days, least to most | 672 | 104 to 114 | 392 to 395 |
| Runs in which the question or its contracts differed | - | **0 of 1,392** | 0 of 1,392 |
| Most requests over today's in one run | - | 0 | 0 |

With the lost runs of 1 January taken out, about 650 a day become about 110. That is 8 or 9 in 100 of all requests to Kalshi, and about a third of the fast stretch.

**How many half hours this saves is not known.** The fast stretch gets about a third shorter. If refusals follow its length, 6 a day in this run would become about 4.

Tests: a made-up Kalshi over four days, half hour by half hour, with the same answers as today in every run; five ways of not taking several names; a refusal at three places; the real board with the switch off and on, where the cards are the same and 16 requests become 3.

## 6. Left as it is, and why

- **Order books and trades:** one market each, and registered records read them at their own moment.
- **Politics:** the daily record needs the whole walk (round 178).
- **Weather:** its lists are kept two hours already. Keeping them longer would change when a new day's contracts are first written. If Kalshi takes several names, the seven cities' contract lists could be joined too: up to about 150 a day. That needs an entry of its own.
- **Props against bookmakers:** the list of games is asked for in each run, about 70 a day. A kept name would do; it needs an entry of its own.
- **Props yardstick, about 400 a day:** one request a game instead of one a contract is built and off since 25 December (`2026-12-25-src5-event-candles-same-quote`). It waits for its registered check, three requests. **This is the next largest saving, and the code is ready.**
- **Fees and sources:** one list might hold all series. Our notes do not say so, and we may not look from here.
- **A slower pace for the whole site:** not proposed. Two of the seven refusals came after seven requests or fewer.

## 7. For the integrator

1. Deploy. In minutes :00 to :09 or :30 to :39, `/api/jobs?mode=board-asks`: `on: false`, and `steps` holds the requests by step for the last day. Keep that answer: it is the "before".
2. `mode=board-asks-on`. After the next half hour: `severalNames` says `untried`, `days` one run of 14 requests. After the one after that: `yes` or `no`.
3. After a day: `days` about 110 sent of 670 (`yes`), or about 390 (`no`). Write down the refusals of the day too.
4. Check the daily record's count of rows for Rates, Inflation, Jobs, Fuel and Climate against the day before.
5. To undo: `mode=board-asks-off`. The stored value is deleted.

Storage: one value under 10 kB, replaced each run. 0 MB a month.

## 8. Not verified

- Whether Kalshi takes several question names in one request, and in which order it answers. We sort them as the last request for each question alone stood.
- The requests by step: sums from the code until the status route has run.
- Whether refusals become fewer. That shows only live, and 6 a day is too few to judge in under about a week.

## Changelog lines

- data: We now ask Kalshi for the Fed, inflation, jobs, petrol, rain and warmth questions in far fewer requests, with prices just as fresh. Kalshi should turn us away less often, so fewer half hours go missing. (Only once the switch is on.)
