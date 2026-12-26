# bp5: beat the price, round 5 of 30 (2026-12-26)

Owner decision 2026-12-26 ("Yes to everything", bp1's questions) item 5: NOAA's National Blend of Models (NBM) station
text may be read once a day, under the source rules (docs, terms and robots once; the pacer; a dry route first). This
round turns it into one registered forward challenger for the Weather centre, written beside our own chance and OFF
until the integrator's dry read is clean, counts the two existing Weather challengers' silences after the 12-26 fix, and
makes every Economy row say why it carries no chance of our own. Not advice: no orders, no sizing. No price is read into
any chance.

## The host: docs, terms and robots (read once each from this Mac, 2026-12-26 18:55Z)

The "new host" is not new to the site. The NBM station bulletins come from NOAA's open-data copy on AWS,
`noaa-nbm-grib2-pds.s3.amazonaws.com`, which sources round 3 (`feed:nbm-text`, NBS, 6-hourly) and round 4
(`feed:s4-nbm-nbp`, the probabilistic bulletin NBP, 6-hourly) already read anonymously with byte ranges. Those readers
cover nine research stations (KNYC, KLGA, KMDW, KORD, KMIA, KAUS, KLAX, KDEN, KPHL) and leave out two of the Weather
board's seven: Boston Logan (KBOS) and Washington National (KDCA). Neither feeds any chance. NOMADS (the other copy) and
vlab.noaa.gov were not contacted.

| Read | Answer | Finding |
|---|---|---|
| `https://noaa-nbm-grib2-pds.s3.amazonaws.com/robots.txt` | 404 (S3 `NoSuchKey`) | no robots file: nothing disallowed |
| `https://registry.opendata.aws/noaa-nbm/` (the bucket's registry page) | 200 | Licence: NOAA data disseminated through the NOAA Open Data Dissemination program are open to the public and can be used as desired; NOAA requests attribution for unaltered data and forbids implying endorsement or affiliation. Update frequency once an hour. Documentation link: vlab.noaa.gov/web/mdl/nbm. Contact: the NODD team (address on the page). |
| Docs (already read in full on 2026-12-08, research/sources4-verdicts.md section 15) | | weather.gov/mdl/nbm_text and SCN 22-131 / SCN 26-24: NBP bulletin `blend_nbptx.tHHz` at 01/07/13/19 UTC (v5.0 lists 00/01/07/12/13/19), 20-35 MB a file for all stations in ASCII order; TXNP1/P5/P9 = the 10th/50th/90th percentile of the daily maximum (00 UTC column) and minimum (12 UTC column); v5.0 values are the quantile-mapped distribution's. |

Nothing forbids automated use. Feed state at 19:00:37Z (`/api/feeds`, store only): `feed:s4-nbm-nbp` ok, last read
17:38:29Z; `feed:nbm-text` ok, last read 13:08:21Z. No refusal from this host is on record; it is not on the refused list.

How the new reader asks (src/lib/bp5/nbm-read.server.ts): only the site's server, through `politeRequest` (one request
at a time per host, a day's pause and no retry after 403/418/429/451 or a challenge, never another host), User-Agent
`PulseDesk/1.0 (+<the site's address>)`, at most 3 bucket listings and at most 80 byte ranges of 6-24 KB a read (the
offsets kept by this copy and by sources4's copy first; about 10 requests a day once KBOS and KDCA are located), at most
ONE attempt a UTC day (stamped in kv `bp5-nbm-tried` before the read, so a failed read is not retried that day), from the
first warm step at or after 14:30Z (the 13 UTC cycle). OFF until `mode=bp5-nbm-on`.

## Live readout (read-only routes, cron secret, inside the windows; `date -u` before every call)

`/api/jobs?mode=bp-scoreboard` at 19:00:36Z (first crowd row per contract, graded, t by due day):

| Group | Rows | Due days | Ours | Price | Gap (95% CI) | t | REL ours / price | RES ours / price |
|---|---|---|---|---|---|---|---|---|
| Props | 3,596 | 15 | 0.2173 | 0.2089 | +0.0085 [+0.0020, +0.0150] | 2.58 | 0.0028 / 0.0030 | 0.0299 / 0.0383 |
| Weather | 1,057 | 27 | 0.1223 | 0.0992 | +0.0232 [+0.0137, +0.0326] | 4.80 | 0.0020 / 0.0006 | 0.0170 / 0.0383 |
| Climate | 30 | 2 | 0.1189 | 0.0640 | +0.0548 [+0.0267, +0.0830] | 3.82 | 0.0191 / 0.0418 | 0.0595 / 0.1378 |

Unchanged since bp4's 18:00Z read (no new grades). Waiting for a grade: Props 895, Weather 90, Economy 17.
`mode=bp4-check` at 19:00:36Z answered 400 (not deployed yet); at 20:00:17Z, after bp4's deploy: settlement-day rows
for 12-26 at hour 13 (12 rows, 2 stations) and 14 (18 rows, 3 stations), one silent "a low station"; btc15 rows of
12-26: 41, of which 1 asked Kalshi and was quoted within 120 s with 8 earlier results (the first write after the
deploy); Climate rows of 12-26: 10, none with a why yet (written before the deploy). Scoreboard at 20:00:18Z: unchanged
figures; waiting Props 902, Weather 90, Economy 17. One request was sent at 18:52:12Z,
outside a window, by mistake (`mode=models5-check`); the route's window guard answered 409 before any store read.
Every later call went through a script that refuses outside minutes :00-:08 and :30-:38.

### Weather challengers after the 12-26 fix (brief item 2; `mode=models5-check` 19:00:35Z, `mode=models6-check` 19:01:19Z)

| Write day | Weather rows | wx-nws-v1 spoke | wx-ens-v1 spoke | wx-obs-v1 | trail |
|---|---|---|---|---|---|
| 12-25 | 83 | 52 | 0 | 36 | 42 |
| 12-26 | 84 | 42 | 0 | 36 | 84 |

Silent reasons over all rows: ens "no nbm figure stored" 66, ens "board read after the write" 60, nws "board read after
the write" 60. Forward log (kind weather-fwd): 7 crowd / 7 NWS / 7 NBM / 7 HRRR rows for every climate date but 12-23 and
12-24 (no model voices those days); models2's shifted figure on 14 rows for 12-26 and 12-27.

Reading (counts only, no outcome): each day has two writes of about 42 rows (about 00:08Z and 15:00Z). The 12-26
00:08Z write predates models8's fix (the board read stamped after the write: both challengers silent); the 12-26
15:00Z write, after it, carries wx-nws-v1 on 42 of its rows (all of them). wx-ens-v1 cannot speak at the 15Z write by
construction (its voices for the next day are written 17:10Z, after it: "no nbm figure stored"); its first possible
write is 12-27 00:08Z, the first with the fix and with shifted voices for 12-27. So the brief's bar ">= 80% of rows" is
met by wx-nws-v1 on its first fixed write and is unreachable for wx-ens-v1 by design (at most the 00Z half, about 50%
of rows); the right bar is ">= 80% of the 00Z write's rows". Not read this round (the write is at 00:08Z on 12-27):
`mode=bp5-check` prints the split by write hour with each reason (below). No silence needs a fix today.

### Economy's own chance (brief item 3)

Economy rows carry `ours` only when a named outside source states a chance for that exact outcome label
(src/lib/econ-pick.ts bestSource: the read's `chanceFor` must equal the label, case aside); otherwise the card's pick
is the crowd's and `ours` is null by design. Only the five shown rows of each card are written. The stored rows did not
say which case held, so "17 rows" could not be explained from the store. Fix forward: every Economy row now stores
`pickBasis` (source or crowd), `pickSource`, `pickPartial`, and, without an own chance, `oursWhy` with the card's
read and chance-read counts. `mode=bp5-check` counts them by write day. Not read this round (needs the deploy).

## Milestone

**No registered challenger beats our current chance yet.** None has reached its judge date (earliest reads 2027-01-12
and 01-20, the main ones 02-15 to 03-15) and none was read early. This round adds nbm-centre-v1, expected to beat our
Weather chance when judged on 2027-03-15 (and still trail the price).

## Upgrades

### 1. Weather: a centre from NOAA's own station forecast (registered, written forward, off until the dry read)

What the owner can now trust: once switched on, every Weather row also carries the range chances our own rule gives
when centred on the National Blend's station median for that airport, so on 2027-03-15 a registered record says
whether NOAA's station forecast beats our Open-Meteo centre, the whole of the Weather gap.

- Before: our centre is an Open-Meteo grid blend plus a 21-day shift; the blend's station bulletin was read for nine
  research stations (not Boston or Washington) and fed nothing; 0 rows compare it with our chance.
- After: warm job `bp5 nbm` (feeds lane; feed-classes `feed:bp5-nbm`, a day's cadence, the host already declared for the
  lane) keeps the seven board stations' blocks once a UTC day; each Weather crowd row stores `oursNbm`, `centreNbm`,
  `nbmP10`, `nbmP90`, `nbmCycle`, `nbmReadAt`, `nbmV` or `oursNbm` null with `oursNbmWhy` (src/lib/bp5/nbm-centre.ts;
  frozen in params.ts). Rule: centre = TXNP5 for the row's kind and climate date; spread = the card's station spread;
  chance = events.ts bucketChance (the stored chance's own range rule).
- Evidence (src/lib/bp5/bp5.test.ts, 12 tests, via scripts/bp5-suite.test.mjs): the chance equals bucketChance at the
  median and a partition adds to 1; the price never moves it; every silent rule fires with its words (off, no
  correction, board or bulletin read after the write, cycle after the write, cycle over 36 h, no block, no median, a
  high station never takes the low's column); the once-a-day rule and loadFeed's refresh agree; on a fake bucket of
  about 900 stations the read finds all seven through the pacer with the site's User-Agent and ranges only, and a seeded
  read takes exactly 7 ranges; a refusal stops after one request; the dry read stores nothing; the warm job asks nothing
  while off, reads once, asks nothing again the same day, and a failed attempt is not retried that day while the last
  good copy stays.

### 2. Economy rows say why they carry no chance of our own

What the owner can now trust: Economy's thin own record can be explained row by row (no source, a source naming other
outcomes, or a label mismatch), so the next round can fix the right thing instead of guessing.

- Before: an Economy row with `ours` null said nothing; bp1 could only count 17 first rows with a source.
- After: `pickBasis`, `pickSource`, `pickPartial`, `oursWhy`, `reads`, `chanceReads` on every new Economy row
  (ledger.server.ts, bp5/nbm-centre.ts econOursWhy). No chance, pick or record changed. Test: every reason's case.

### 3. One read-only route: `GET /api/jobs?mode=bp5-check`

Counts only (tested: no hit, outcome or graded_at selected): Weather rows from 12-25 by write hour with wx-nws-v1,
wx-ens-v1 and nbm-centre-v1 counts and every silent reason; Economy rows by write day with an own chance, by basis and
reason, and first rows per contract; the kept bulletin copy (read time, stations, cycles), the switch and the day's
attempt.

## Registration (bp5-a, alone in its commit with its test-ledger row, before any code)

- **2026-12-26-bp5-weather-nbm-centre-forward** (nbm-centre-v1). Cell: the first Weather row per ticker with oursNbm,
  graded; d = (ours - y)^2 - (oursNbm - y)^2; t by due UTC day; >= 600 rows on >= 20 due days; both halves > 0;
  whole-register BH <= 0.05; judged once on 2027-03-15. EXPECTED: PASSES, mean d +0.003 to +0.010 a row, t 2 to 4;
  DID NOT PASS next most likely; against the price (reported only): THE PRICE BETTER. Disclosed: no bulletin figure was
  compared with any reading or graded row (that belongs to 2026-12-08-s4-nbm-percentiles, not read, amended or scored).

## Check routes and switches (integrator, inside a window, cron secret)

1. `/api/jobs?mode=bp5-nbm-dry&dry=1` (once): should print `ok: true`, `host: noaa-nbm-grib2-pds.s3.amazonaws.com`,
   `stored: "nothing (dry read)"`, `file: blend.<today>/13/text/blend_nbptx.t13z` after 14:30Z (07 or 01 earlier),
   `requests: {listings: 1-3, ranges: about 15-40 on this first read (KMDW, KMIA, KAUS, KLAX, KNYC seeded from
   sources4's copy, KBOS and KDCA by binary search), seeded: [5 ids]}`, `stations`: 7 entries each with a cycle and
   high/low p10 <= p50 <= p90 for today to two days ahead (the New York station's low), `missing: []`. A `refused`
   answer: STOP, do not switch on, tell the owner; never another host or client.
2. If clean: `/api/jobs?mode=bp5-nbm-on` prints `{ok: true, on: true, key: "bp5-nbm-mode"}`. The next warm step reads
   once (kv `feed:bp5-nbm`); `/api/feeds` then shows `feed:bp5-nbm` ok with a day's cadence. `mode=bp5-nbm-off` reverts.
3. `/api/jobs?mode=bp5-check` after the next Weather write: `weather.byWrite` for the newest hour: rows about 42,
   `nbm` about 42 (7 stations' ranges) when on, 0 with `silent` nbm "no bulletin kept (the reader is off ...)" when off;
   for 12-27T00Z `ens` about 42 and `nws` about 42 (brief item 2's read); for 15Z writes `ens` 0 with "no nbm figure
   stored". `economy.byDay` for the next write day: every row's reason named (no "(written before bp5 ...)").
   `nbm.readAt` today after 14:30Z, `nbm.stations` 7.

## Break-it checks

Each applied alone and undone; each failed src/lib/bp5/bp5.test.ts: the median replaced by the TXNMN mean; the 36-hour
limit dropped; the "bulletin read after the write" guard dropped; the tried stamp removed (a failed read retried the
same day); the off-marker time counted as a read (the reader never asks after the switch). The first of these passed
unnoticed at first (the fixture's mean equalled its median); the fixture was changed until it failed.

## Tests

- src/lib/bp5/bp5.test.ts: 12 tests (via scripts/bp5-suite.test.mjs), all pass normally and under the clock-ahead runner.
- The related set (node scripts/related-tests.mjs) in batches of 15 under nice. Before the rebase (530 files): normal
  3,664 passed, 1 failed (models4.test.ts matches the Weather row's tail `...ensFields(ens, row.ticker), ...trail })]);`;
  the new fields were moved before it and that batch rerun 49/0); clock-ahead 3,665/0. After the rebase onto main with
  bp4 (534 files): normal 3,705/0, clock-ahead 3,705/0.
- narrow-tsc (12 files): exit 0. The personal-information grep on the diff: 0 hits. Secret scan of the diff: 0.

## Owner questions

None needed. One to note: the existing 6-hourly NBP reader (sources round 4) and this daily one read the same file for
five shared stations. Folding the two into one reader would halve those requests but would change a running
registered entry's data path (2026-12-08-s4-nbm-percentiles), so it is not done.

## Not verified

- Nothing here ran on the deployed server: no dry read, no oursNbm row, no Economy reason exists yet.
- The bulletin's real layout for KBOS and KDCA is assumed to match the 12-07 sample (same parser as sources4's, which
  parses the five shared stations live); the dry read shows it.
- The 13 UTC cycle is assumed listed by 14:30Z (sources4's reader assumes 90 minutes); if it is not, the day's one read
  takes the 07 UTC cycle and the rows name it (`nbmCycle`).
- The Kalshi New York low is the calendar day's low; the blend's 12 UTC minimum is the overnight one. The two differ on
  days the low is set late in the evening; that is part of what the registered test measures, not corrected.
- The 12-27 00:08Z write (wx-ens-v1's first possible rows with the fix) was not read; this run ends before it.
- Economy's reasons need one write after the deploy.

## Ranked next round (bp6)

1. Run the dry read and switch (integrator), then read bp5-check after the next 15Z write: oursNbm on about 42 rows.
2. bp5-check after 12-27 00:08Z: wx-ens-v1 on the 00Z write (>= 80% of that write's rows) and nws on both.
3. bp4-check after its deploy: settlement-day rows, btc15 quotes (if Kalshi refuses the window list, btc15-kx-v2).
4. Economy: read the reasons; if most are a label mismatch, a registered fix of the label match (expected answer first).
5. Props: the receptions refit plan (models6 item 4) as rows reach 01-12.

Deliberately skipped as low value: folding the two NBP readers (changes a running entry's data path); a percentile-
shape version of the challenger (that is s4-nbm-percentiles' question); a Boston/Washington addition to sources4's
research stations (another round's universe).

## Changelog lines

- model: The Weather tab's ranges now get, beside our own chance, the chance our same rule gives when centred on NOAA's own forecast for each settlement airport (read once a day from NOAA's public data, switched on after a dry read), so a registered record will say on March 15 whether NOAA's station forecast beats the centre we use today.
- data: Every Economy row now records whether our pick came from a named outside source or is the market's own, and why a row has no chance of our own, so the small Economy record can be explained row by row.
