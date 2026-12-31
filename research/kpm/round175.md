# kpm175: fewer refusals from Kalshi, by asking less (31 December 2026)

Register: `2026-12-31-kpm175-our-own-checks-ask-less`, entered alone, before the code. A count with an expected answer, not a test of a strategy.
Nothing was asked of Kalshi, the live site was not opened, and no result or later price of ours was read.

## In short

- **All ten kept refusals fell while our own live check was running.** It opens every page after each release: 38 times in those 22 hours, 20 minutes each.
  It covered 59 of 100 minutes, so ten of ten by chance alone is about 1 in 190. A strong hint, found by looking; not a proof.
- Every page load, on any tab, also reads the boards of the other tabs in the background. So the check kept asking for what our half-hourly
  run had stored minutes before.
- Built, **off**: our check says who it is, and five boards then answer it from the store. A visitor's load is handled as before.
- Expected: refusals from 10 to about 6 in such a day.
- **One doubt to weigh before switching on:** see "What a visitor may notice".

## 1. Who asks

From the health answer of 31 December 08:40 UTC, 7,099 requests in 24 hours. The refusal log covers 22 of them.

| Who | Requests a day | Refusals | One in |
|---|---|---|---|
| The exchanges' lane | 4,648 | 1 | 4,600 |
| Grading | 420 | 0 in the log | |
| Pages, and the rest of the jobs | about 1,700 to 2,000 | 9, all to pages | about 200 |

| Page function | Page | Requests a day | Refusals | Reads what the lane stored? |
|---|---|---|---|---|
| loadPolitics | Politics | 405 | 3 | yes, stored every half hour |
| loadWeather | Weather | assumed 180 | 2 | yes |
| loadProps | NFL props | 200 | 1 | yes |
| loadEconomy | Economy | 142 (30 December) | 1 | yes |
| loadKalshiExchange | Notice on the Kalshi tab | assumed 120 at most | 0 | yes |
| loadLiveQuotes | Kalshi tab, prices on screen | 209 | 1 | no: live on purpose |
| loadWrongBoard | Kalshi tab, "priced wrong" | under 200 | 1 | no: live on purpose |

"Assumed" is worked out from the shapes of all requests, since the health answer names only the five largest callers. The new route lists them all.

By route: `/events?cursor&status` (535 "other") and `/events?status` (119) are the Politics board. `/markets/*/orderbook` (904), `/series/*` (370),
`/markets/trades` (360) and the candlesticks (400) belong to jobs. The jobs were hardly ever refused, so they were left alone.

Why pages are refused more often than the lane is **not known**. All ten came with 11 requests or fewer in ten seconds.

## 2. What was built

| Part | Switch |
|---|---|
| The three scripts of the live check set a cookie. The request tally and the refusal log write "check" behind the page function's name | none: a count |
| `mode=own-checks`: requests and refusals a day by our check, visitors and jobs, and every caller of the last day | none: read only |
| Weather, Economy, Politics, Props and the exchange notice answer our check from the store and start no read | `own-checks-on` / `-off` |

**Age limits**

| Who | Limit | Why |
|---|---|---|
| A visitor, all boards | as today: 10 minutes, 15 for Economy, 30 for the notice before it is read again | prices stand beside our chances there |
| Our own check, the five boards | 45 minutes | the lane renews them each half hour and may start until minute 13; older means a turn was missed |

- A stored board keeps its own read time and shows it.
- A copy with a part missing, or made by an earlier build, does not count. So a new build is still tried once by our check, on every board.
- Best bets, BUYs, cards, live quotes and "priced wrong" are left alone.
- Anyone could set the cookie. All it can do is save a request.

**Requests in one half hour, counted by the test** (made-up exchange; the lane, a check of 11 loads, two visitors; the notice left out)

| Route | Before | After |
|---|---|---|
| `/events?cursor&status` | 30 | 20 |
| `/events?status` | 6 | 4 |
| `/markets?series_ticker&status` | 24 | 16 |
| `/markets?tickers` | 8 | 5 |
| `/events?series_ticker&status`, `/markets?event_ticker&status` | 24 | 24 |
| **All** | **92** | **69** |
| of them our check | 35 | 0 |
| of them the two visitors | 11 | 23 |

| Else | Before | After |
|---|---|---|
| A visitor's load, at minutes 2, 7, 12 and 40 | the same | the same answers, ages and requests |
| After a refusal, until the pause ends | 0 | 0 |

The props board is played by a stand-in with the same limits, through the real reader.

## What a visitor may notice

Our check has kept these boards warm by accident. With the switch on, a visitor who comes while a check is running may have to make a read that the check
made before: the last line of the table. No route is asked more in all, no price is older than the limits above, and no list is emptier. But someone who opens Politics
directly then may wait the few seconds that they already wait whenever no check is running (4 in 10 minutes of that day, most of a quiet day).
Taken strictly this is "slower than today" in those minutes. I found no way round it: showing older prices is not allowed, and asking is what we want to stop.

## Expected, written before the change

- The five boards from pages: about 1,050 requests a day to about 450 with some 38 checks. What is left is the one try of each new build, and visitors.
- Refusals: 10 to about 6 if every page request carries the same risk (3 to 10 would not surprise); to about 9 if the risk follows all our requests alike.
- Read once, after seven whole days with the switch on. At 0.26 refusals a check or more, it did not help.
- Fewer releases a day would lower both by themselves. That is why the measure is "per check".

## 3. The walk of Kalshi's event list

It is the Politics board: six requests each time, about 119 times a day, for pages and the lane alike.

**Can the stored list answer it? No.** Its prices are one to four hours old (89 to 268 minutes at 08:40), against ten minutes on the page.

**What could:** keep the walk's list of questions for two hours and read only the prices of the shown ones by name, as the Economy board does. That is about 2 to
4 requests instead of 6, as fresh as today. Not built: the forward record writes the shown questions down each day, and the busiest twelve could then differ now and then. It needs an entry of its own.
Most of what it saves is asked by the lane, which was refused once in 4,600.

## 5. Proposal for the owner: a read at about minute 25 (not built)

Four of six pauses end after minute 17:30 of their half hour, when the database should be asleep.

| | |
|---|---|
| What it would do | Only after a lost read: one more read by name (200 prices) once the pause is over, between minutes 20 and 28 |
| Database time | It sleeps after about 5 idle minutes. Waking it at minute 25 keeps it awake until the next run: about 5 minutes each time. At 4 or 5 a day about 0.4 hours a day, 11 a month. For every half hour it would be 4 hours a day |
| What it gives | 200 prices 5 to 13 minutes before the next half-hourly read brings them anyway |
| Risk | Refused at minute 25, we would wait until minute 40: the next regular read is lost too |

**My advice: no.** Little is gained, and a second loss is possible. If refusals fall as expected, there is less to mend. The 5 minutes and the size of the database are
from our own notes, not measured.

## Left for the integrator (item 4)

kpm174 must have run for a whole day first. Then `/api/jobs?mode=half-hours`, set beside the table "Lost half hours before the mend" in round174.md: refusal 6 of 44, not started 2 in
eleven days, time ran out not known, other 2 of 45. If "time ran out" or "other" is more than one a day, find the step.

## Routes, in order, after the release (first ten minutes of a half hour)

1. `/api/jobs?mode=own-checks`, a day after the release, switch off. Expected: `checksToldApartSince` set; under `days`, `check` with several hundred requests
   and most of the refusals, `visitor` with far fewer. **If the refusals are among the visitors instead, do not switch on:** the hint was wrong.
   To name the functions: save the answer, then `node scripts/fn-names.mjs --health <file> --all`.
2. `/api/jobs?mode=own-checks-on`. Expected `on: true`. Undo: `own-checks-off`.
3. The next live check: green as before. Its board loads show read times up to 45 minutes old.
4. Seven whole days later `mode=own-checks`, with the number of live checks from GitHub, against the entry.

## Not verified

- Nothing ran on the live site. That the cookie reaches the page functions there is tested on the pieces only.
- The share of page requests that is ours. It is inferred from the times; step 1 shows it.
- Whether fewer page requests mean fewer refusals.
- If Polymarket does not answer, the Politics board counts as partial and is read again after a minute, all six Kalshi requests included. Seen in the test, left as it is.
- `scripts/accuracy.mjs` opens the site too and is not marked: it checks that prices are right, so it should ask as a visitor does.

## Changelog lines

- fix: Our own checks of the site can now read stored prices instead of asking Kalshi again. We expect Kalshi to turn us away less often. This is off until we switch it on.
- data: We now count how many requests to Kalshi come from visitors, from our own checks and from our regular runs.
