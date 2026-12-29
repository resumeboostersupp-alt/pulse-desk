# weak47: refusals, short waits, and getting the data back (2026-12-29)

## The decision
The round began as "one refusal stops every reader", with a full pause of api.weather.gov written first. The owner
answered on 2026-12-29: "i want nothing paused we need all data". So api.weather.gov is not paused, the pause patch was
dropped unshipped, and this patch shortens the wait after a refusal for five public data hosts instead of spreading
day-long pauses. The answer was about the weather service; every other refusal, limit and refused-list entry stands.

## What was seen
At 06:38:36 to 06:38:45 UTC on 2026-12-29 six hosts answered 403 to the bets lane within ten seconds; api.weather.gov
answered 403 four times, then answered normally for the rest of the day. By elimination (request counts, lane notes, no
hold in `weather-forward-refusals`) a forecast reader was refused. **The exact function is not named by anything stored,
and the cause of the burst across six hosts is not known.**

## Why a pause was not worth it: what each paused day would have cost
| Test | Not written or not read | The look |
|---|---|---|
| 2026-12-02-weather-forward-nbm | The Weather Service voice: 7 rows a day (one a station). The crowd, NBM and HRRR rows (21 a day) are written, but no day is settled, because the result is read only from this host's climate report. A day not settled in 6 days closes as missing | No fixed date: each voice is judged at 300 paired station-days on 45 dates, so each lost day moves every voice's look about one day. Paused under 6 days, days whose report is still listed settle late and are kept. The registered 80% coverage rule counts lost days against the Weather Service voice; a long pause can void that voice. A hold also ran 12-14 to 12-24 |
| 2026-12-24-models2-weather-voices-station-shift-forward | Settled days, as above. Its shift also needs 7 settled misses from the last 21 days, so it falls silent as those age out (about two weeks in) | Fixed: 2027-03-31. Does not move; fewer station-days (needs 300 a voice on 30 dates) |
| 2026-12-25-models3-weather-voices-ensemble-forward | Every row: it needs all three voices | Fixed: 2027-02-28. Does not move; needs 300 rows on 10 due days |
| 2026-12-24-models1-weather-nws-blend-forward | Every row, once the kept figure is 6 hours old; the row says there is no Weather Service figure | Fixed: 2027-02-15. Does not move; needs 300 rows on 10 due days |
| 2026-12-24-weak4-rain-month-forward, 2026-12-24-weak7-rain-month-normals-forward | Both silent on every rain row (they need the grid's rain figure). The price rows are still written, now with the reason beside them; before this patch a missing grid dropped the whole card | Fixed: 2027-06-30. Does not move; needs 60 rows on 8 due days |

Where they stood at 17:30 UTC on 2026-12-29, from the stored rows (counts only, no result read):
- Forward log: the Weather Service voice has 144 settled station-days on 21 dates; NBM and HRRR 130 on 19 (two days
  were lost to an Open-Meteo rate limit). With no pause the first looks would come at about 2027-01-21 (Weather Service)
  and 2027-01-23 (NBM, HRRR). Each day that is not settled moves them one day.
- The rows for 12-29 and 12-30, and three stations of 12-28, are written but not settled. They are lost too if the pause outlasts six days.
- Weather Service blend: about 346 rows written with its figure since 12-25, on about 6 due days. It has the rows but not the 10
  days: about 4 more days with the source are needed before 2027-02-15.
- Three-voice average: 126 rows on about 3 due days, 42 a day. About 7 more days with all three voices are needed before 2027-02-28.

A look with a fixed date that comes up short reads "too few to tell"; nothing is extended.

### What loses nothing
- Our shown Weather chance: its centre is the Open-Meteo three-model forecast, its station correction the climate store,
  which has been fed by ACIS and NOAA daily summaries, not this host, since 12-22. So 2026-12-14-weather-correction-cli-forward,
  the settlement-day record (bp4), after-fees (bp13), more stations (src7), algo3, algo4, algo5, algo6, algo9 and algo17 go on.
- Read from other sources: NBM bulletins on NOAA's AWS bucket (bp5, algo14, the s4 percentiles amendment), METAR
  observations (weak4 observed today, models4 trail).
- Tests labelled "NWS CLI" (sig-13, s4-weather-observed, s4-nbm-percentiles, s4-extra-forecasts, unlock-tomorrow): the
  judge takes a final report where one is stored and the ACIS reading otherwise.
- Kalshi-settled crowd rows: graded from Kalshi.
- Rows already stored: not touched.

## The rules now, in one place (`src/lib/ingest/stored-pauses.ts`, asked by the one gate in `net-meter.ts`)
| Answer | Who stops | How long |
|---|---|---|
| 403 from api.weather.gov, api.stlouisfed.org, www.atlantafed.org, www.clevelandfed.org, markets.newyorkfed.org | every reader | an hour; then one reader asks. Answered: all go on. Refused: two hours, four, eight, sixteen, a day at most. Never held for good |
| 403 from any other host | the reader that got it, by its own memory, as before | as before (a day for most). No other reader is stopped; the source check leaves the host for a day |
| 429 or 418, any host | every reader (Kalshi and Polymarket keep their own stored pause, `exchange-pacer.ts`) | the host's Retry-After, else an hour |
| A bot check or a 451, any host | every reader | a day, then one ask; a second within 7 days holds it until the integrator lifts it |
| A host on the refused list | every reader | not touched by this patch |

- Same client, same address, same requests as before or fewer. Nothing goes around a refusal.
- A burst inside the running wait counts as one refusal. An answer after the wait resets the next one to an hour.
- The five hosts' readers no longer keep a day-long pause of their own beside the gate's wait (section stores, kept
  feeds, the Fed money feed, the EIA backup through FRED, macro vintages, BEA through FRED). Day pauses already written
  for them are let go after the deploy. One made since for a bot-check page the gate cannot see runs its day.
- Each process carries a copy of the waits, read at most once a minute and only after a query the site was making anyway
  (`db.ts`), so it never wakes the database.
- A stopped caller gets an error that says so, not a made-up 403. A lane step that meets it is cut short, not failed.
- Health, jobs block: a host refusing a second time in a row is named with its next ask, amber.
  `/api/collect?only=host-pauses` (database window) shows the waits, the runs of refusals and the last refusals' words.
- FINRA's file host is left out: its 403 means the day's file is not there yet.

## The climate-report store
It had held api.weather.gov since 2026-12-22 19:07 UTC, after one 403, "until a person clears it". Now: one reader asks
for one station's list; answered, the record goes and every station fills at its normal turns (a list at most every 3
hours, each report fetched once, 20 at most a turn, as before the hold); refused, an hour's wait, doubling to a day. Only
api.weather.gov: NOAA's daily summaries (NCEI) and ACIS stay held after a refusal until a person clears them. A bot check
still holds the store. A fault page that is not a bot check is now a failed read, not a refusal.

What can still be read back (the site has seen this list hold about a week; the exact reach shows on the first list):
- The store's newest report is for 12-21 at Chicago, Miami, Boston, Washington, Los Angeles and New York, 12-22 at Austin.
  12-22 is held from NOAA's daily summaries where there is no report; 12-23 to 12-28 are missing at all of them. A report
  is issued the morning after its day, so with a week's list a deploy on 12-30 can read back 12-23 on, and 12-22 only if it is
  early that day. Each day the deploy waits loses one more day's report for good.
- Providence, Denver and Philadelphia have never had a report. The same last week can be read for them; every report
  before that is gone for good.
- Gone as a report does not mean gone as a figure: ACIS holds all ten stations' daily highs, lows and rain through 12-28.
- The store stamps when it read a report (`read_at`), so a report read late is not mistaken for one held at the time.

Registered rules that use the store say "the climate report where the store holds one, else ACIS", so they take the
reports back with no change. Rows already written keep what they used; nothing judged is scored again.

## What was skipped on 2026-12-29 because of the stored day pause
Nothing. `host_state` stored a day's pause for the five hosts at 06:38 UTC, but no step obeyed it; the lanes only noted it.
Read at 18:00 UTC: in the hour before, api.weather.gov was asked 89 times, api.stlouisfed.org 7, www.atlantafed.org 3,
www.clevelandfed.org 7 and markets.newyorkfed.org 7, with no refusal and no failure. Over the day they answered all but 4 of
1,770, 3 of 319, 1 of 70, 1 of 168 and 1 of 187. The 18:00 feed table (176 on time, 3 paused) has the same counts as one
saved on 12-28, before the burst, so it shows no feed newly paused; it does not name the 3. What was lost is the few answers refused at
06:38, whose readers asked again later, and, since 12-22, the climate-report store's reports above. The forward log's
rows for 12-30 were written in today's window.
Had the first version of this patch shipped as it stood, all of these would have stopped for a day.

## Open-Meteo's rate limits
There is no exception for it: a 429 stops every reader for its Retry-After or an hour, so on a bad day some half hours
have no new Weather forecast, and rows of those hours stay missing. In the saved days it refused 2 to 18 of about 340
requests a day.

What trips it, from what is stored:
- Not the published volume limits. Our day's total on its three hosts is about 430 requests; it allows 10,000 a day,
  5,000 an hour and 600 a minute, so even the whole day's requests in one minute would fit by count.
- Who asked, on a day with 16 refusals: the bets lane 234 (9 refused), one page function 49 (7 refused), collect 25,
  the feeds lane 9.
- The Weather board asked for all its stations at the same instant, on two hosts at once. Its answers also cover several models and
  21 days, which Open-Meteo may count as more than one call each.
- Not known: which minute, and whether other sites sharing our host's outgoing address use up the allowance. The tally
  is kept by the hour, and the refusal's own words were never kept.

What this patch does about it:
- Every process asks Open-Meteo one request at a time, its three hosts together, 250 ms apart. That removes the burst.
  Two processes can still ask at the same moment.
- Each refusal from any host now keeps how many asks that process sent it in the minute before, by which reader, the
  Retry-After, and the first 160 characters of the answer (`/api/collect?only=host-pauses`, `lastRefusals`). Open-Meteo's
  answer names the limit it applies, so the next one should settle the question.
Not done: one request for all stations instead of one each. Open-Meteo may still count it once per station, and it
touches the reader behind the shown chance, so it should wait for the first kept refusal.

## The source check
It asks neither a refused-list host nor one that refused any reader in the last day, and shows the reason with what the
source answered when last asked. Hosts that refused every ask on 3 or more days at least 6 days apart go on a list (kv
`hosts-refused-week`) and are not asked by anything until `/api/collect?only=host-pauses&release=<host>&write=1`. The five
hosts above are never put on it.

## The two hosts that fail nearly every time
- **ir.pnsmartenergy.com** (35 of 37): a read that got no answer did not move the row's "last read" time, so the row
  stayed first in line and was asked on every run instead of every 8 hours. Fixed: it waits its 8 hours, and after 3
  in a row it rests 7 days. This held for every newsroom that stops answering. Why the site itself does not answer is not known.
- **www.nasdaq.com** (44 of 44): no refusal status, no usable answer, and the reader had no back-off, so it was asked
  again every 20 minutes. Fixed for every news source: after two failures in a row the wait doubles, up to a week; the source check tries it
  weekly. What it answers is not visible in anything saved here. An earlier survey records that its terms bar
  automated capture, so taking it off for good is a decision to put to the owner.

## The forward weather log's own stop rule (an open decision)
The registered entry 2026-12-02-weather-forward-nbm says that if api.weather.gov or Open-Meteo answers its collector with
a 403, 429 or a challenge, the collector "stops using that host at once ... no retry", and that is a condition that can
void the test. That code is unchanged: the source watch lifts such a hold after 7 days, or
`/api/collect?only=weather-forward-clear` does. There is no such hold now. To put the log on the short wait too, a
dated amendment has to be registered before a refusal happens; a draft is in `acis-settlement-draft.md`. A wait set off by another reader does
not trip the rule: the log's step is told "not asked" and tries again at its next run in the 17:00 to 18:59 window.

## Settling the forward log from ACIS
A draft register entry is in `research/weak47/acis-settlement-draft.md`. It is not in the register. ACIS and the stored
climate reports gave the same high and the same low on 107 of 107 station-days.

## Changelog lines
- fix: When the Weather Service, FRED or one of three regional Feds turns a request down, the site now waits an hour and asks once, instead of leaving the source alone for a day. You keep getting its forecasts and figures after a brief refusal.
- data: The Weather Service's daily climate reports are read again. The store had stopped on December 22 after one refusal. Reports still listed are read back; forward test rows that were missed stay missing.
- fix: Forecast requests to Open-Meteo go out one at a time instead of all at once, to stay clear of its rate limit. When it does say to wait, every reader waits.
- fix: The source check no longer asks a source that refused in the last day or has refused for a week. It shows what the source last answered and why it is not being asked.
- fix: Company newsrooms and news feeds that never answer are asked less and less often, instead of on every run.

## After-deploy checks
1. `/api/collect?only=host-pauses` (database window): none of the five hosts still paused from 06:38 UTC on 12-29; `refusingInARow` empty.
2. `/api/jobs?mode=e2e12-check` within a few hours: the refusal record no longer names api.weather.gov; `newestCli` is the station's yesterday or the day before; list each station's `missing` days.
3. Health, network block: api.weather.gov requests an hour close to the days before; refusals 0, or one an hour at most while it refuses.
4. Health feeds: no feed on the five hosts "paused after a refusal" from 12-29.
5. `lastRefusals` for api.open-meteo.com after its next 429: the words, the asks in that minute and who sent them. Its refusals a day against 2 to 18 before, and Weather rows a day against the day before.
6. ir.pnsmartenergy.com at most 3 asks in a day, then none for a week; www.nasdaq.com's daily count falling.

## Not verified
- Which function was refused at 06:38 UTC, and why six hosts refused together.
- Nothing was asked of any live host; every refusal in the tests is made up. Whether api.weather.gov answers the climate store again is known only after the deploy.
- That the burst is what Open-Meteo turns down. It is the likeliest cause in our own code, not a shown one.
- When a wait ends, a process that cannot use the database waits 30 minutes more and then sends one request of its own, so
  more than one can go out across processes. A process that has made no query yet does not know the waits.
- What www.nasdaq.com answers is not visible in anything saved. Its terms are recorded as barring automated capture; taking it off for good is the owner's decision.
