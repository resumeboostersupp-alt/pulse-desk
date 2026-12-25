# src2: free sources, round 2 of 10 — audit (2026-12-25)

Brief: `briefs/src2-brief.md` (outside the repository). Candidates, terms and the round-3 list: `candidates.md`.

## Plain words first

- **The Chicago Fed reader is fixed.** src1's dry probe (2026-12-25T06:01Z) reached the bank's table, but the parser
  knew only two layouts and the bank serves a third: one row per release (Advance or Final, an estimate month and a
  reference week) and month. The parser now reads that layout from the probe's own header and row (the test uses
  those exact lines), each month keeping its newest release; the two old layouts still parse. The reader is still
  OFF: the integrator re-probes it, then switches it on.
- **One switch per source.** `mode=src1-on&only=sleeper,rocketlaunch` switches on just the sources whose probe was
  ok; `mode=src1-probe&dry=1&only=cflmi` re-probes one source alone (one request). Plain `src1-on` still switches on
  all three. Both need `src2-jobs.patch` (jobs.ts is changed on builder/models3); without it the plain commands work.
- **One new source: NOAA's GFS MOS station bulletins** (MAV) through api.weather.gov, a host the site already reads
  and declares. It gives the station-tuned daytime high and overnight low for the 11 stations the temperature
  questions and the forward record use, four runs a day, shown in the outside view of each station temperature
  question beside the blend's figure. Context only, in no score. OFF until a dry probe shows the API carries the MAV
  type and our location codes (not seen from this machine: the API's description lists the route, not its types).
- **One registered forward record: cflmi-ue-v1** (src2-a, registered before any row exists). A chance on each of
  Kalshi's monthly unemployment rungs made only from the Chicago Fed's forecast (spread 0.12 point, BLS rounding),
  written and graded from the store, never shown as the site's chance. Expected answer, written first: the price is
  as good or better.

## Upgrades (before / after), and which gap each moves

| # | Kind | Gap | What | Before | After |
|---|---|---|---|---|---|
| 1 | fix | G4 | Chicago Fed table parser | the served table parsed to nothing (probe: "answered, but nothing parsed") | reads the served layout: Nov 2026 Final 4.11% from the probe's row; old layouts kept |
| 2 | fix | G4 | Chicago Fed hover | forecast and read time | plus which release (Advance/Final), the week its data end, and the bank's flow-consistent rate |
| 3 | feature | — | per-source switch and probe | all three sources on or none | `only=` names single sources (with src2-jobs.patch) |
| 4 | data | G1 | GFS MOS station high and low | the outside view had the NWS grid forecast and the blend (NBM) | plus MOS for the same station and date (after probe + switch) |
| 5 | model | G1, G2 | cflmi-ue-v1 forward record | unemployment rungs had no outside chance | a registered chance per rung per day, graded from the exchange's settlement |

## Budgets

| Source | Provider | Site cap (ingest/quota.ts) | Use |
|---|---|---|---|
| NWS GFS MOS (api.weather.gov) | none published | `nwsmos` 12/min, 60/day (its own cap) | 1 request per station every 6 h: 11 per run, 44 a day |
| cflmi-ue-v1 | none (store only) | n/a | one crowd-row read per warm turn; a few inserts a day |

A refusal on api.weather.gov pauses the HOST for every reader there (the getter shares holds), so the MOS reader asks
one station at a time, stops at the first refusal, and the probe reports any refusal for the integrator to decide.

## Files

New: `src/lib/src2/{parse,catalog,src2.test}.ts`, `src/lib/src2.server.ts`, `src/lib/outside/src2-readers.ts`,
`scripts/src2-suite.test.mjs`, `research/src2/{candidates,audit}.md`.
Changed: `src/lib/src1/parse.ts` (layout 3), `src/lib/src1.server.ts` (per-source switch and probe),
`src/lib/src1/src1.test.ts`, `src/components/src1-readings.tsx` (hover), and one line or block each in
`feed-warm.server.ts` (job src2), `feed-classes.ts`, `feed-sources.ts`, `source-watch.ts` (health age 36 h),
`connections.ts`, `ingest/quota.ts`, `sources.ts`, `outside/readers.ts`.
src2-a: `research/register.json` and `src/lib/test-ledger.ts` (the registration alone).

**Separate patches** (files changed on builder/models3, not yet on main; both checked to apply on models3's tip):
- `patches/src2-jobs.patch`: `src/routes/api/jobs.ts`: the `only` argument on src1's probe and switch, and the
  `mode=src2-probe&dry=1`, `mode=src2-on`, `mode=src2-off` routes. Apply after models3 lands, before the probe.
- `patches/src2-scorecard.patch`: `src/lib/call-scorecard.ts`: the `cflmi-ue` kind's grading link (so the record
  page explains a late grade). Apply after models3.

The lane map is unchanged: api.weather.gov is already declared on the feeds lane's "warm feeds" step.

## Tests

`src/lib/src2/src2.test.ts` (15 tests, through `scripts/src2-suite.test.mjs`): MOS bulletins (12 and 00 UTC runs, two
stations in one product, 999 and blanks never zero, a year end), the API's JSON shapes, the catalogue's stations, the
outside read (no chance), cflmi-ue-v1's month and rung reading, its formula (Normal CDF, rounding, clipping), its plan
(month match, one row per contract, the price never read in), its write and its store-only grade, the reader (one
request per station, one host and path, kept copy), a 403/429 stopping at once, the switch, the dry probe (types,
locations, one bulletin; a missing type asks nothing more; a refusal named), and the wiring.
`src/lib/src1/src1.test.ts` (22 tests, +6): the probe's exact lines, release choice, the reader and outside read on the
served layout, the per-source switch and the single-source probe.

## Dry probe routes (integrator, after deploy + src2-jobs.patch, inside the window, with the cron secret)

1. Chicago Fed re-probe: `GET /api/jobs?mode=src1-probe&dry=1&only=cflmi` should print `{ ok: true, lines: [1 line] }`
   with `cflmi` `outcome: "ok"`, `rows` 1 or more (months), `sample` rows like
   `{ month: "2026-11", forecast: 4.11, layoffs: 2, hiring: 46.78, flow: 4.11, report: "Final", ... }` and `head` the
   table's first three lines. Without the patch, `mode=src1-probe&dry=1` re-reads all three (one request each).
2. Switch on: if all three are ok, `GET /api/jobs?mode=src1-on` prints `{ ok: true, on: true }`. Per source (with the
   patch): `GET /api/jobs?mode=src1-on&only=cflmi,sleeper,rocketlaunch` prints `{ ok: true, on: true, only: [...] }`;
   an unknown name prints `ok: false` and switches nothing on.
3. MOS: `GET /api/jobs?mode=src2-probe&dry=1` should print three lines, each `outcome: "ok"`: `nwsmos:types`
   (sample lists MAV and any of MEX/NBS the API carries), `nwsmos:locations` (sample `ours` says which of LAX, NYC,
   MDW, ... are "listed"), `nwsmos:latest` (one station's block: `cycle`, `issued`, the first four temps, the
   bulletin's head). If types says "not what the reader needs", MAV is not carried: leave src2 off and send the
   sample to round 3. If a code is "missing", the reader skips that station (it asks it anyway; a 404 costs nothing).
   Any `refused <status>`: do NOT switch on; api.weather.gov is shared with the weather readers, so decide by hand.
4. Only if 3 is all ok: `GET /api/jobs?mode=src2-on` prints `{ ok: true, on: true }`. The feeds lane's warm line then
   says "free sources round 2: GFS MOS read; cflmi-ue <day>: wrote n of m ...; cflmi-ue graded k".

The cflmi-ue-v1 record writes from the store from the first deploy on (no request; only after src2-a is on main).

## Not verified

- Whether api.weather.gov carries the MAV type and which location codes it uses: the OpenAPI document lists the
  route, not the types. The dry probe is the check; the reader is off until then.
- The MOS fixtures are hand-made in MDL's documented layout (no bulletin fetched from this machine).
- The Chicago Fed table beyond its header and one row (the parser's choice between releases is tested on hand-made
  rows of the same shape).
- The exact labels of Kalshi's unemployment rungs beyond "Above X%" (one stored board read); other wordings are
  read by the rung parser and anything else is skipped and counted.
- Nothing rendered was seen (no browser from this machine). narrow-tsc on the changed files: exit 0.

## Deliberately skipped as low value (or not allowed)

- NWS MEX (extended MOS): the questions are 1 to 2 days out.
- NWS NBS/NBE text through the API: the blend's text is already read from NOAA's open-data bucket.
- Sleeper as a Props feature: needs the models track (player-to-contract map, pre-kickoff snapshot); round 3.
- IEM's MOS archive: refused host. NOMADS gfs_mos: answered src1 with empty bodies; not retried.

## Changelog lines

- fix: The Chicago Fed's real-time unemployment forecast is read from the table the bank actually publishes (one row per release), so the Economy card and unemployment questions can show it once switched on; its hover now names the release and the week its data end.
- data: Station high and low temperature questions can show NOAA's GFS MOS guidance for the same station and date beside the blend's figure, once the National Weather Service route is confirmed.
- model: A new forward record turns the Chicago Fed's forecast into a chance on each monthly unemployment rung and grades it against the price from the exchange's own settlement; it is not shown as this site's chance unless its registered test passes.
