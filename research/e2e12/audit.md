# e2e12: data end to end, round 12 of 50 (2026-12-27). Focus G4, G1.

Brief: briefs/e2e12-brief.md (same rules as models6 and RELAUNCH-COMMON). Built on refs/remotes/origin/main. Not advice:
no orders, no sizing; the site's pick is its own.

## New since e2e11

- The climate-report store's stall (algo2 weakness 4): first seen by algo2 at 00:30Z 12-27, never traced. New data:
  algo2's check route went live with build 842ad910, so the store's state could be read for the first time.
- The Bitcoin-coin 24-hour basis read (e2e11 carry-over): due only after about 11:00Z 12-27.
- bp6's NBM reader switched on (kv bp5-nbm-mode on at 01:33:25Z 12-27): the first warm-step read at 14:30Z and the first
  16Z Weather write with the bulletin are new.
- bp7's first inactives write (rows due 16:35-17:50Z 12-27) and bp8's first check after it deploys.

## Item 1: the climate store stall, end to end

### The reader, step by step

| Step | Where | What it does | State read 2026-12-27 03:00:21Z (`mode=algo2-check`, build 842ad910) |
|---|---|---|---|
| Who asks | `market.functions.ts` climateCards (rain cards KXRAINLAXM, KXRAINPVDM: `monthRain`) and the Weather correction (`climateHistory`), from the crowd, weather forward and page-answer steps | asks the store for a station | Climate rows written every daily write (bp4-check: 9 on 12-27), so the store is asked |
| Top-up | `climate-days.server.ts` fillStation | if `kv climate-days:refused` names api.weather.gov, skip; else take the station's 3-hour turn (`climate_fills.cli_at`), list the CLI products, fetch each new one once (`climate_products`), keep the parsed report (`climate_reports`) | **the record names `api.weather.gov`** |
| Source | api.weather.gov `/products/types/CLI/locations/<code>` then `/products/<id>` | the Weather Service daily climate report | not contacted by this round (it is on no refused list; no builder request is needed for the trace) |
| Last good turn | `climate_fills` | KLAX `cli_at` 2026-12-22T19:07:04Z (the last turn taken; none since); KPVD: **no row at all** | KLAX ncei 2026-12-14T08:35:15Z |
| Last report stored | `climate_products`, `climate_reports` | KLAX newest product issued 2026-12-22T08:43Z, 13 parsed, 0 unparsed in 10 days; newest month-to-date day **2026-12-21** (2.38 in, final, read 2026-12-22T09:30:19Z) | KPVD: no month-to-date row |
| Answer | `monthToDate` | the newest stored report's month line | KLAX 2.38 in through 12-21 at every write since; KPVD null |

### Cause

- **Why it stopped:** a refusal (the store's record names only `api.weather.gov`; its status and time print on the new
  check route, below) was written at or soon after KLAX's 2026-12-22 19:07Z turn. The store writes any 403, 429 or web
  page answer into one kv row shared by all eight stations and never asks that host again "until the record is removed".
- **Why it stayed stopped, unseen, for five days:** every other "stop until a person clears it" record of the site is
  listed in the source watch (`source-watch.ts PAUSE_KEYS`): shown as an alarm after a day, and lifted for one more try
  7 days after it began (`RETRY_DAYS`, the house rule). `climate-days:refused` was never listed: no alarm, no weekly
  try, no route that showed it. The source watch's own copy of the reader stamp (`reader-ok:nws-cli`, limit 7 days) would
  first have alarmed on 12-29.
- **Not the cause:** the gate (api.weather.gov is on neither refused list), the host itself for the site (the Weather
  forecast readers on the same host answered: wx-nws-v1 spoke on 42 of 42 rows at the 12-27 00Z write), a parse fault
  (0 unparsed), the 3-hour claim (no turn was taken after 19:07Z).
- **KPVD:** no `climate_fills` row exists, so the store never took a turn for it: no reader asked for KPVD between the
  store's start (12-14) and the record (not traced further: no stored log of page asks), and every ask since was
  skipped by the record. It has never held a Providence report.
- **Reach:** every station of the store, not only the rain pair: the seven temperature stations' 21-day Weather
  correction has been reading the days held up to about 12-21 (NOAA's daily summaries fill a missing day only once it
  is 6 or more days old). The rain challengers: rain-month v1 never spoke (`rainDaysLeft` 10 at LAX on 12-25, 12-26 and
  12-27: its 7-day rule never held), v2 spoke at LAX only, counting the month from 12-22 while the grid starts at the
  write (12-22 to the write in neither part). Those rows stay as written and scored (registered inputs untouched;
  nothing re-scored).

### Fix (forward only; the stop rule unchanged)

Owner decision 2026-12-27 (relayed by the integrator): api.weather.gov stays refused (no retry, proxy or other client);
find a different free publisher of the same daily figures whose terms allow automated use.

1. `source-watch.ts PAUSE_KEYS["climate-days:refused"]` (manual, host-keyed, connections nws, ncei, acis) with a new
   `held` words field: the record is now listed on the health page and in the daily copy as the owner's decided hold
   ("stopped after a refusal N days ago, held by owner decision (2026-12-27): the store does not ask a refusing host
   again; the rain stations' month so far is filled from ACIS ... once its dry read is clean"), never an alarm, and
   **never lifted** for the weekly one more try (`retry` false for a `held` key; every other manual hold keeps its try,
   tested). A hand-clear route drafted earlier in the round was removed before hand-back (it would re-ask the host).
2. The second source (below), registered first, store only, behind its own switch.
3. `mode=e2e12-check[&asOf=ISO]` (read only, window only): the record's hosts with time and status, the reader's last
   good list read, the request tally (`api_tally`, `api_tally_callers`) three hours either side of the record, per
   station the finished days held in the last 30 UTC days (by source, final, NOAA only, missing days, held before
   `asOf`), the newest report and month-to-date day, the turns, and the ACIS feed's switch and days.

### The second source: candidates, in the owner's order

| # | Candidate | Terms / robots (read once, 12-27) | Freshness | Verdict |
|---|---|---|---|---|
| 1 | NOAA NCEI daily summaries (GHCN-Daily), `www.ncei.noaa.gov/access/services/data/v1` (declared; the store's gap filler) | robots.txt 05:35:28Z: disallows `/data*`, `/orders*`, parts of `/access/crn/`; `/access/services` allowed. The service documentation (05:35:40Z) names no key and no bar; a federal public-domain archive | one request 05:39:40Z (KLAX + KPVD, Dec 1-26): newest day **12-16** (KLAX, 16 days) and **12-15** (KPVD): 10-11 days behind | **Not used for the month**: registered first (`2026-12-27-e2e12-climate-store-ncei-feed`, 05:38Z, expected 1-4 days behind); its rule (c) keeps its switch off, so its feed is not built. KLAX Dec 1-16 sum 2.37 in (the report's month line through 12-21 is 2.38) |
| 2 | ACIS, `data.rcc-acis.org/StnData` (the NOAA Regional Climate Centers' Applied Climate Information System; declared: `connections.ts` "acis", `lanes.ts READER_HOSTS`, read by `outside/climatology.ts`) | robots.txt 05:41:01Z: 404 (no rule). Web services documentation (`www.rcc-acis.org/ACISWSdoc.html`, 05:41:49Z) names no key, no rate limit, no bar on automated use | one request per station 05:42:19Z, 05:42:26Z (Dec 1-26): newest **12-25** at both (12-26 missing: yesterday) | **Chosen**, registered (`2026-12-27-e2e12-climate-store-acis-feed`, 05:45Z, expected answer first; the one pre-read disclosed). KLAX Dec 1-21 sum **2.38 = the stored report's 2.38** |
| - | Iowa State mesonet | on the refused list (gated 12-14) | - | excluded |
| - | aviationweather.gov METAR (declared) | - | hourly | not the same figures (a day's max/min from hourly reports differs from the climate report) |

ACIS keeps its own archive of the Weather Service's daily station reports; it is not a pass-through that asks
api.weather.gov for us. It is not the document Kalshi's contracts settle on (the climate report), so the switch goes
on only after the dry read shows the agreement on history (registered bar: 95% exact on high, low and precipitation).

The ACIS feed (`src/lib/e2e12/acis-feed{,.server}.ts`, migration `0358_e2e12_climate_acis.sql`):

- `mode=e2e12-acis-dry` (window): one StnData request per store station (10 since src7 added KDEN and KPHL, 1 s apart) for the 35 days before the UTC
  day and one NCEI request for all stations, each compared with the stored final climate reports: pairs and exact
  shares for high, low, precipitation, per station, up to 20 differing days listed, `clean` (the registered bar);
  stores nothing (a refusal is written to the store's record, the store's rule).
- `mode=e2e12-acis-on|off`: kv `climate-acis-feed`. While on, from the rain cards' own read (`monthRain`, the crowd
  and page-answer steps, which already list data.rcc-acis.org): at most every 6 hours (kv claim), one request per store
  station, the rain stations (KLAX, KPVD) first and none started after 20 s, kept in `climate_acis`; the month so far is the report's line plus ACIS's consecutive daily
  totals after it, never past the station's yesterday, marked `source: "cli+acis"`, `addedDays`. Off: unchanged
  (tested). The Weather temperature correction and every page are unchanged (a later registered step may use the
  stored highs and lows).
- Declared hosts: data.rcc-acis.org is already declared (connections.ts, READER_HOSTS of the crowd and page-answer
  steps, api-audit 2026-12-08); no lanes.ts edit (src7's file). data-status: `climate_acis` and kv `climate-acis-feed`
  added to the climate-reports dataset.

### Station days stored, before and after

Before (read 03:00:21Z 12-27, algo2-check): KLAX newest climate report 2026-12-21 (month line 2.38 in), last turn
12-22 19:07Z; KPVD none (no turn ever). The per-station count of finished days held in the last 30 UTC days prints on
`mode=e2e12-check` once deployed (see the live table below). After: the fix keeps api.weather.gov refused, so the
climate-report counts do not grow by design; the new days arrive in `climate_acis` only after the dry read is clean and
the switch is on (35 days per rain station per read; the month so far then reaches the station's yesterday).

## Items 2-4: live readouts

(Filled at each read; every read inside a window, `date -u` immediately before each call.)

| When (UTC) | Route | Print |
|---|---|---|
| 11:00:51 | `/api/collect?only=audit1&family=e2e9&step=coin-basis` | board copy `board-quotes:v1:all` read 09:09:16Z: coins 18, rolling **0**, utcDay **18**, agree 0; kept samples per coin n 42, oldest **2026-12-26T07:30Z** (25.6 h before the copy: about 26 h, as expected), newest 09:05Z; every row "a kept sample now exists for that time (merged after the read)", base 12-26T09:03Z |
| 11:01:11, 11:01:33, 11:02:40 | `/api/quotes?board=crypto` (3 reads; the third `x-vercel-cache: MISS`, age 0) | 208 rows each; the 18 Kraken coins **utc-day 18 of 18** at asOf 11:01, 11:01, 11:02; the other 162 coins rolling-24h |
| 18:01:08 | `mode=bp7-check` (read by the integrator) | 12-27 inactives rows **194** (role 185), report rows 614 (role 594); across: rows 194, meanAbsOursMove **0** (expected 0), meanAbsPriceMove **0.0131** (the first forward figure), meanPriceMove 0.0017, 10 prices moved 5c or more, meanMinutesAfterFirstRow 822; 12-27 flags 66 of 383 rows (oursStale 16, reportStale 17), 0 on earlier days |
| 18:01:08 | `mode=bp8-check` (read by the integrator) | 12-27: rows 383, stamped 57, spoke 57, touched **2** (3.5%; expected 8 to 20%: **missed**, on one part-day), touchedBelowV1 0, untouchedDifferFromV1 0, meanMoveFromV1 0.0099 (expected 0.005 to 0.02), maxMoveFromV1 0.0179 (expected under 0.15); newsRows spoke 502 of 808 |
| 18:01:08 | `mode=bp5-check` (read by the integrator) | unchanged from 16:30Z |
| 16:30:50 | `mode=bp5-check` (build dec5269b) | Weather today: 15Z write rows 41, nws **41**, ens **0**, nbm **0**; 16Z write rows 1, nws 1, ens 0, nbm 0. ens silent "no nbm figure stored" 42 of 42; nbm silent "off until the dry read ..." 42 of 42; nbm.stations still [], tried null |
| 15:01:21 | `mode=bp5-check` | nbm.mode on (01:33:25.734Z), **tried null, readAt null, stations []** (expected 7 after the 14:30Z warm step); weather.byWrite 12-27 00Z: rows 42, nws 42, ens 42, nbm 0 |
| 15:02:21 | `/api/feeds?cls=warmed` (public) | `feed:bp5-nbm` lastRead **2026-12-26T21:08:24.946Z** (the off marker), cadence 24 h, nextTry **2026-12-27T21:08:24.946Z** |
| 07:00:17 | `mode=bp8-check` (build 4972ef43, bp8 live) | 12-27: rows 333, stamped 7, spoke 7, touched 0, touchedBelowV1 0; untouchedDifferFromV1 0; mean/maxMoveFromV1 null (nothing touched); newsRows rows 294, spoke 7; 12-17..12-26 stamped 0 (before deploy). A 06:59:16 attempt got 409 (outside the window, no read) |

### Item 2: why the Kraken coins are still "since 00:00 UTC" (cause found; not changed: an owner question)

The samples a day back are in kv (`coin-day-samples:v1`, read by coin-basis), so e2e9's write-back works. The answer
path does not use them: `market.functions.ts quoteWide` computes `base24(coinBase.heldCoinSamples(), ...)` from this
server instance's memory **before** the kv merge, which `syncCoinSamples` starts without waiting ("nothing on the
answer's path waits on the database", the fast-lane rule); the memo (`boardMemo`) then serves that first answer for the
board's life. The merge also starts only inside the database windows, so outside them a new instance never gets the kept
samples. (Read from the code and consistent with every live read; not observed inside an instance.) A fresh instance's memory holds only what it read itself (minutes, never 24 h), so the first answer of
each instance, which the memo and the edge then share, is since 00:00 UTC. Both the collector's board copy (09:09Z) and
the fast lane (three reads 11:01-11:02Z) show it. Two possible fixes, both changes to how the board answers, left for
the owner (brief: a fast-lane rule change is an owner question): (a) the collector's own board write (not the fast lane)
waits for the merge before it computes, and the fast lane reads that copy's 24-hour bases; (b) the fast lane waits for
the merge at most once per instance, with a short cap (e.g. 300 ms), then answers as now.

### Item 3: why bp6's NBM read did not happen at 14:30Z (cause found; not changed)

The warm step decides which jobs run from each feed key's stamp (`feed-warm.server.ts dueJobs`: due when
`now - value.at >= everyMs - warmEarlyMs`), before the job's own 14:30Z rule (`nbmDue`) is ever asked. While off,
`warmBp5Nbm` writes an off marker into `feed:bp5-nbm` with `at: now` (last written 2026-12-26T21:08:24Z), and the key's
rule is 24 hours (`feed-classes.ts`). So after the switch went on at 01:33Z the job is first due at about 20:58Z on 12-27
(21:08Z less the 10-minute early margin), not 14:30Z: the 16Z write of 12-27 will have nbm on 0 of 42 rows, and the read
should come at the first feeds warm step after about 20:58Z, so the 12-28 16Z write is the first with the bulletin. It
will not move back to 14:30Z by itself: after a 20:58Z read the key is next due 24 hours less 10 minutes later, so the
daily read stays in the evening, and the morning write uses a bulletin about 18 hours older than the rule meant (still
inside the 36-hour cycle limit, so nbm-centre-v1 should speak on 12-28). No change made in this round (bp5/bp6's files;
brief item 3 asks for counts). Fix for the next bp round: let the job's own nbmDue decide (a feed rule that is due at
14:30Z), not a flat 24 hours.

### Item 3: why wx-ens-v1 is silent at the morning write (cause found; algo2's explanation does not hold)

algo2 weakness 5 said the 16Z silence waits for bp5's NBM switch. It does not. wx-ens-v1's "nbm" voice is the forward
weather log's own row (`models3/weather-ens.ts ensVoicesOf`, kind `weather-fwd`, Open-Meteo's NBM), and that log writes
only from 17:00 to 18:59 UTC for the next day (`weather-forward.ts writeWindow`). The morning write (15-16Z) scores
tomorrow's ranges, whose voices do not exist until 17Z. So wx-ens-v1 speaks at the 00Z write and can never speak at the
morning one, whatever the bp5 switch says. Making it speak there is a rule change (a new registered version), not a fix.

## Owner questions

1. Kraken coins' 24-hour change (18 coins): may the collector's own board write wait for the kept samples, or may the
   fast lane wait up to about 300 ms once per server instance? Until then these 18 say "since 00:00 UTC", correctly marked.
2. The refusal record holds only the climate store. The weather forecast readers still ask api.weather.gov and were
   answered on 12-27 (wx-nws-v1 42 of 42). Is "stays refused" meant for the store alone (assumed here) or for the site?

## Not verified

- The status and exact time of the 12-22 refusal, and station days per station: they print on `mode=e2e12-check`, after deploy.
- Exact-match rates of ACIS against the stored reports: they print on `mode=e2e12-acis-dry`, after deploy. The only
  agreement figure so far is one sum: KLAX December 1-21, 2.38 in on both. High and low have not been compared.
- The ACIS switch, KLAX and KPVD month figures after it, and the source watch line on the live health page.

## Skipped as low value or taken elsewhere

- The NBM warm-stamp fix (bp9 has it). wx-ens-v1 at the morning write (needs a new registered version).
- A NOAA NCEI feed (10-11 days behind). Feeding ACIS highs and lows to the Weather correction (needs its own registration
  and the dry read's agreement first).

## Ranked next round

1. Read e2e12-check and e2e12-acis-dry; switch on only if clean; then confirm KLAX and KPVD rain rows speak.
2. If high and low agree, register ACIS as the 21-day correction's input while the store is held (the seven temperature
   stations' correction ages from 12-22 on).
3. The coin basis, once the owner answers.
4. wx-ens at the morning write as a new registered version, or its silence reason renamed to "forward log not written yet".
5. bp8's touched share again after a full Sunday and Monday (3.5% against 8 to 20% expected).

## Changelog lines

- fix: The weather desk's climate-report store no longer stops silently: a refused source now shows on the health page as a held source, so a stuck rain month is visible the day it happens.
- data: The rain cards for Los Angeles and Providence can take their month-to-date rain from the NOAA regional climate centers (ACIS) while the Weather Service's own feed is refused; it stays off until its comparison with five weeks of stored reports passes.
