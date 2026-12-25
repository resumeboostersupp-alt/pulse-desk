# src1: free sources, round 1 of 10 — audit (2026-12-24)

Brief: `~/.config/pulse-desk/briefs/src1-brief.md`. Candidates, terms quotes and the round-2 list: `candidates.md`.

## Plain words first

- Three new free sources, each keyless, read only by the deployed site's collector (feeds lane, warm job `src1`),
  each with a quota under its provider's figure, a kept copy, a health age, a connections row and a Sources row:
  1. **Chicago Fed Labor Market Indicators** (api.data.chicagofed.org/CFLMI/table.csv): the bank's real-time forecast
     of the coming BLS unemployment rate. The owner can now see an outside forecast beside the price on every
     unemployment-rate question, and on the Economy tab's Chicago Fed card; before, the site showed only the last
     published rate.
  2. **Sleeper** (api.sleeper.app): the NFL players fantasy managers add and drop most in 24 hours, with Sleeper's
     injury status, under the NFL tab's injury section. A same-day read of role news, which the Props gap is about.
  3. **RocketLaunch.Live** (fdo.rocketlaunch.live): a second launch schedule beside Launch Library 2 on launch
     questions, saying whether its listed time is before or after the question's deadline.
- Nothing is a signal: no chance is drawn from any of them, no score or pick uses them, no registered model's inputs
  change, so there is nothing to register (no src1-a.mbox).
- Every reader stays OFF until the integrator has run the dry probe once and then `mode=src1-on`, so each new host's
  first request is the probe. Sleeper's and the Chicago Fed's terms allow non-commercial use only: both switch off if
  SITE_NONCOMMERCIAL=0.

## Upgrades (before / after)

| # | Kind | What | Before | After |
|---|---|---|---|---|
| 1 | data | Unemployment-rate questions get an outside forecast | BLS reader: last published rate only; no forecast | Chicago Fed's real-time forecast for the coming month, with the previous month's, as an outside read (context, no chance) |
| 2 | data | Economy tab Chicago Fed card | NFCI and CARTS only | plus the unemployment forecast and the two flow rates, source and read time on hover and below |
| 3 | data | NFL injury section | nflverse's weekly report only | plus Sleeper's 24-hour most added and dropped, each with Sleeper's injury status |
| 4 | data | Launch questions | Launch Library 2 only | plus RocketLaunch.Live's listing for the same rocket, before or after the deadline |
| 5 | feature | Dry probe and switch | none | `/api/jobs?mode=src1-probe&dry=1`, `mode=src1-on`, `mode=src1-off` (database window only) |

## Budgets (provider's figure, site cap, use)

| Source | Provider | Site cap (ingest/quota.ts) | Use |
|---|---|---|---|
| Chicago Fed CFLMI | none published | `cflmi` 2/min, 4/day | 1 every 12 h (2/day) |
| Sleeper | "stay under 1000 API calls per minute"; players file once a day | `sleeper` 10/min, 40/day | add + drop every 2 h (24/day) + players file 1/day |
| RocketLaunch.Live | none for the free feed | `rocketlaunch` 2/min, 12/day | 1 every 3 h (8/day) |

## Files

New: `src/lib/src1/{parse,catalog,src1.test}.ts`, `src/lib/src1.server.ts`, `src/lib/src1.functions.ts`,
`src/lib/outside/src1-readers.ts`, `src/components/src1-readings.tsx`, `scripts/src1-suite.test.mjs`.
Changed (one line or one block each): `feed-warm.server.ts` (job), `feed-classes.ts` (4 rules), `feed-sources.ts`,
`source-watch.ts` (health ages), `connections.ts` (3 rows, not probed), `ingest/quota.ts` (3 caps), `sources.ts`
(Sources rows), `outside/readers.ts` (2 readers), `economy-extras.tsx` and `nfl-injury.tsx` (one mount line each),
`routes/api/jobs.ts` (the probe and switch).

**Separate patch: `~/.config/pulse-desk/patches/src1-lanes.patch`.** `src/lib/jobs/lanes.ts` is changed on
builder/audit21 (not yet on main), so the lane map's host declaration (api.sleeper.app and fdo.rocketlaunch.live on
the feeds lane's "warm feeds" step; api.data.chicagofed.org is already there) and its test are in this patch. Apply it
after audit21 lands (the hunks touch a different line from audit21's). Until then net-meter names the two hosts as
undeclared on health; nothing else depends on it.

## Tests

`src/lib/src1/src1.test.ts` (16 tests; 17 with src1-lanes.patch) through `scripts/src1-suite.test.mjs`: both
Chicago Fed layouts and a year end, unknown shapes parse to nothing, Sleeper's documented shapes, RocketLaunch's
fields, outside reads carry no chance, a 403/429 stops the host with no retry and no other host, personal-use
readers make no request when the site is commercial, the switch and its markers, the dry probe (nothing stored, a
refusal named), and the wiring (job, rules, ages, connections, quotas).

## Dry probe routes (integrator, after deploy, inside the window, with the cron secret)

1. `GET /api/jobs?mode=src1-probe&dry=1` should print `{ ok: true, at, lines: [3 lines] }`:
   - `cflmi`: `outcome: "ok"`, `rows` about 12 or more (months), `sample` with `forecast` near 4 to 5 (percent),
     and `head` = the table's first three lines. If it says "answered, but nothing parsed", read `head`: the table's
     layout is not one of the two the parser knows; send it to the next round. Nothing is stored either way.
   - `sleeper`: `outcome: "ok"`, `rows: 25`, sample `{ id, count }`.
   - `rocketlaunch`: `outcome: "ok"`, `rows: 5`, sample with `name`, `vehicle`, `at` or `day`.
   - Any `refused <status>: stop, add <host> to the refused list`: add that host to refused-hosts (file and
     src/lib/ingest/refused-hosts.ts) and do not switch the readers on.
2. Only if all three are ok: `GET /api/jobs?mode=src1-on` prints `{ ok: true, on: true }`. The next feeds-lane run
   reads them; health's warm-step line then says "free sources round 1: Chicago Fed labor indicators read; Sleeper
   trending read; Sleeper players read; RocketLaunch.Live read".

## Not verified

- The Chicago Fed table's and RocketLaunch.Live's real answers were not seen (no data fetched from this machine); the
  fixtures are hand-made in the documented or likely shape. The dry probe is the check.
- Sleeper's players file size and time on the deployed server (docs: about 5 MB); budget 26 s, timeout 20 s.
- Nothing rendered was seen (no browser from this Mac).
- The `gfs_mos` directory on NOMADS answered 200 with an empty body (one read): GFS MOS deferred.

## Deliberately skipped as low value (or not allowed)

- EMSC earthquakes: robots.txt disallows `/fdsnws/event/1/query*`.
- LAMP from NOMADS: same information whose archive host refused (owner decision, listed).
- RocketLaunch.Live's full API: paid.
- A Sleeper-based Props score: needs a registered forward test first (round 2 list).

## Changelog lines

- data: Unemployment-rate questions now show the Chicago Fed's real-time forecast of the coming jobless rate beside the price, and the Economy tab's Chicago Fed card adds it with the bank's layoffs and hiring rates.
- data: The NFL injury section now lists the players fantasy managers added and dropped most on Sleeper in the last day, with Sleeper's injury status, a same-day read of role news.
- data: Launch questions now show RocketLaunch.Live's listing for the same rocket beside Launch Library's, and whether it falls before the question's deadline.
