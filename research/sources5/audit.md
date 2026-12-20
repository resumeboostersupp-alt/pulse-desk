# sources5: readers for eight free-key sources (owner 2026-12-20: "Yes, build them")

Branch `builder/sources5`, based on origin/main 1eb1a478. Pattern: sources round 4 (ReaderSpec through `runReader`, one
host each, shared quota taken before each request, a day's pause after a 403/418/429/451, never another host, last good
copy kept, OFF with no request and no database read until a key is set). Code: `src/lib/sources5/catalog.ts`,
`src/lib/sources5/parse.ts`, `src/lib/sources5.server.ts`, `src/lib/sources5.functions.ts`,
`src/components/sources5-readings.tsx`; tests `src/lib/outside/sources5.test.ts` (14 tests; picked up by the existing
`src/lib/outside/*.test.ts` pattern in the test script, so package.json, which learn5 changes, is untouched).

## Value first: the ranking, and what came of it

| Rank | Source | Value to a decision | Outcome |
|---|---|---|---|
| 1 | OpenFIGI | Explains the symbols the Screener leaves out (renamed, delisted, units), so the coverage line is checked, not assumed | **built, runs now without a key** |
| 2 | CourtListener | A dated, linkable court filing against a followed company: catalyst context | **built, off until token** |
| 3 | NOAA NCEI CDO | Weather-bet history | **dropped**: the same GHCN-Daily history is already read keyless from the same host |
| 4 | NASA FIRMS | Wildfire questions; hazards context | **built, off until map key** |
| 5 | OpenAQ | Air quality context for followed cities | **built, off until key** |
| 6 | AirNow | Same as OpenAQ | **dropped**: OpenAQ carries the same US monitors; guidelines unreadable |
| 7 | Delphi Epidata | Flu rates | **dropped**: the API serves nothing after 2026-09-22 |
| 8 | Etherscan | On-chain context | **dropped**: the free plan may not be shown to others |

None of the four readers is a signal. Each is context, feeds no score and no BUY, so nothing was registered in
`research/register.json` (no entry, no amendment). A future test on any of them is registered before it runs.

## Terms and limits read (2026-12-20, WebFetch, one polite read per page, no account, no key, no terms accepted)

| Source | Page(s) read | What it says (short quotes) |
|---|---|---|
| OpenFIGI | www.openfigi.com/api/documentation | Without a key "25 Per Minute", "10 Jobs" a request; with a key "250 Per Minute", "100 Jobs"; key header `X-OPENFIGI-APIKEY`; "The API is free and open to the public, though unauthenticated traffic will be subject to a lower rate-limit." Licence not on that page; research/free-data-sources-2026-12.md records FIGIs as public domain. |
| NASA FIRMS | firms.modaps.eosdis.nasa.gov/api/area/ | Address `/api/area/csv/[MAP_KEY]/[SOURCE]/[AREA_COORDINATES]/[DAY_RANGE]`; day range 1 to 5; "MAP_KEY limit is 5000 transactions / 10-minute interval". No citation clause on that page; the credit line used is NASA's usual "NASA FIRMS (LANCE)". |
| OpenAQ | docs.openaq.org/using-the-api/rate-limits; openaq.org/terms/ | Free key "60 / minute" and "2,000 / hour"; "Adherence to OpenAQ Terms of Use is required, including source attribution". The website terms page sets no data licence; per-monitor licences are the original providers'. |
| AirNow | docs.airnowapi.org/faq; docs.airnowapi.org/docs/DataUseGuidelines.pdf (second read on that host, because the FAQ points to it) | FAQ: no number, "limit web service calls ... to the maximum permitted for the web service"; users "are expected to follow the AirNow Data Use Guidelines". The PDF's text could not be extracted here (font-encoded), so its display rules were NOT read. |
| CourtListener | www.courtlistener.com/help/api/rest/ (301 to wiki.free.law/c/courtlistener/help/api/rest/v4/overview, read once) | "5 requests per minute, 50 requests per hour, and 125 requests per day"; `Authorization: Token <your-token-here>`; no display or attribution rule on that page. |
| Etherscan | etherscan.io/apiterms | "The Free, Lite and Standard Plans are licensed for Personal & Research use only"; display to end users only on plans with "Commercial Application use"; attribution required wherever data is displayed. |
| Delphi Epidata | cmu-delphi.github.io/delphi-epidata/api/api_keys.html; .../api/README.html (second read on that host, for licensing) | Without a key "60 requests per hour", with one "no rate limit", key as `token`; the API "no longer produces or serves data with a time value after 2026-09-22" and is being retired. Delphi's own data CC BY; mirrored data keep their source's licence. |
| NOAA NCEI CDO | not read | Dropped without a read: nothing to add (below). |

No host refused. No refused host (src/lib/ingest/refused-hosts.ts) was contacted.

## Built: what each reader does

| Source | Env name (also looked for) | Provider limit | Site cap (ingest/quota.ts) | Cadence and requests | Credit shown | Kept copy | Feeds / shown on |
|---|---|---|---|---|---|---|---|
| OpenFIGI | OPENFIGI_API_KEY | 25/min, 10 tickers a request (keyless); 250/min, 100 a request (key) | 20/min, 60/day | every 6 h, 3 requests (30 symbols keyless, 300 with a key), 2.6 s apart keyless | "Identifiers: OpenFIGI" | feed:s5-openfigi (48 h age limit) | Sources › Data use: a line explaining the left-out symbols; /api/health?detail `sources5.openfigi` |
| NASA FIRMS | NASA_FIRMS_MAP_KEY (FIRMS_MAP_KEY) | 5,000 transactions / 10 min | 10/min, 24/day | every 3 h, 1 request (VIIRS S-NPP NRT, lower 48 states, last day) | "NASA FIRMS (LANCE, VIIRS S-NPP near real time)" | feed:s5-firms (24 h) | Hazards block: total and high-confidence detections, and per followed city the count within 100 km, nearest km and largest FRP |
| OpenAQ v3 | OPENAQ_API_KEY | 60/min, 2,000/hour | 48/min, 400/day | every 3 h, 1 request a city (7), plus 1 to find its nearest PM2.5 monitor (looked up weekly) | "OpenAQ, with each monitor's original provider" (provider named on each row) | feed:s5-openaq (24 h) | Hazards block: PM2.5 µg/m³ at the monitor nearest each followed city, with station, distance and time |
| CourtListener v4 | COURTLISTENER_API_TOKEN (COURTLISTENER_TOKEN) | 5/min, 50/hour, 125/day | 4/min, 96/day | every 2 h, 2 requests 13 s apart (24 a day), 12 companies each; the 120 largest listed companies every 10 h; dockets filed in the last 3 days, kept 30 days | "CourtListener, Free Law Project (RECAP archive)" | feed:s5-courtlistener (24 h) | Catalysts › Just happened: dockets whose case name carries a followed company's exact legal name, linked |

Everything else wired: warm step `sources5` (feed-warm.server.ts, 30 s, feeds lane) and its four hosts in the
"warm feeds" lane plan (jobs/lanes.ts); warmed rules (feed-classes.ts); age limits (source-watch.ts FEED_MAX_AGE_HOURS);
feed names (feed-sources.ts, added by hand: the generator also reorders three unrelated lines); quota lines on
Data status (api-quotas.ts KEYED_SOURCES, so a source with no key reads "no key set, so no keyed requests are made"
with its env name, and budgets.ts joins it to the site cap); connection rows and sign-up rows (connections.ts; the
OpenFIGI row now names this reader); a names-only key block in `/api/health?detail` (`sources5`). A switched-off reader
leaves an "off: no key set" marker under its key so the feed check does not call it late.

Exact-name rule (CourtListener): a company's universe name with share-class words cut ("Alphabet Inc. Class C Capital
Stock" to "Alphabet Inc."), "(The)" dropped, one per company; only names with a corporate suffix or two words or more
(one-word names such as ConocoPhillips are left out: a lone word cannot be told from a person or place). Matching is
whole-word on the lower-cased, punctuation-free case name, with Corporation=Corp, Incorporated=Inc, Company=Co,
Limited=Ltd, PLC=plc as the only equivalences. "Apple Inc." matches "Doe v. Apple, Inc." and never "Apple Hospitality
REIT" or "Pineapple Inc." (tested).

### Not built from a page read (check on the first live read)

- OpenAQ v3: `/v3/locations?coordinates=lat,lon&radius=25000&parameters_id=2`, `/v3/locations/{id}/latest`, the
  `X-API-Key` header and the fields (`results[].sensors[].parameter.name`, `results[].sensorsId`, `datetime.utc`) are
  from general knowledge of v3. Another shape parses to nothing (last good copy kept), never a wrong figure.
- CourtListener v4: `/api/rest/v4/search/?type=d`, the `caseName:(...) AND dateFiled:[from TO *]` query and the fields
  (`caseName`, `docket_id`, `dateFiled`, `court`, `docketNumber`, `docket_absolute_url`) are from general knowledge.
  Also: a search page holds 20 results, so a busy day for a very large company can push older dockets off a request.
- FIRMS columns (`latitude, longitude, acq_date, acq_time, confidence, frp`) are VIIRS's usual CSV header; the reader
  finds columns by name and an "Invalid MAP_KEY." page is no answer.

## OpenFIGI: how many left-out symbols it explains (measured, N = 16)

The deployed site's completeness check (read with the cron secret, `/api/jobs?screener=status`, 2026-12-20 16:32 UTC):
25,684 of 25,684 held US symbols covered, unexplained 0; 7,090 left out (6,995 foreign, 57 unit/warrant/right held
only in a price store, 38 no close in 30 days). It stores 8 examples per reason, so those were asked, key-less, from
this Mac (3 POSTs to api.openfigi.com, 3 to 4 s apart; no key; answers 200):

| Group | Asked | Result |
|---|---|---|
| No close in 30 days (ACAGF ACNNF ADTY ADVT AGXRW AMNNF ARMM ASNHF) | 8 | 3 still identified as Common Stock (ADVT "ADVANTIS CORP"; AMNNF "ADSL HOLDINGS INC" and ASNHF "AVIDUS MANAGEMENT GROUP INC": names unlike the old tickers, i.e. renamed); 5 "No identifier found" (gone) |
| Unit / warrant / right (AIIA-R AIIA-U ALUB-U BCSS-U BEBE-U BIII-U BWIV-U COPL-U) | 8 | as sent with "-": 1 found (AIIA-R, Right), 7 not found. With the suffix written OpenFIGI's way ("ALUB/U"): 7 of 7 found as Unit. The reader writes them that way (`figiTicker`). |

So 16 of 16 get a reason from OpenFIGI (3 renamed or still trading, 5 gone, 8 confirmed units/rights). On the server
the reader explains the full left-out set (every-stock rows with no close in 30 days, plus the check's examples), 30
symbols a run key-less, so the 38 + 57 are done in about 4 runs (a day). It changes no Screener row: wiring a FIGI join
into the price stores is for the integrator (below), because those files belong to running builders.

## Dropped, and why

- **NOAA NCEI CDO (NCEI_CDO_TOKEN)**: its daily station history is GHCN-Daily, which the site already reads without a
  key from www.ncei.noaa.gov (Access Data Service, `climate-days.server.ts`, `weather-live.server.ts`). A second client
  on that host would break one-reader-per-host and add no data. If a longer backfill for weather calibration is wanted,
  it is a change to the existing keyless reader (more days per station), not a new key.
- **AirNow (AIRNOW_API_KEY)**: OpenAQ's US monitors come from AirNow, so the reading is the same; and the Data Use
  Guidelines that set AirNow's display rules could not be read as text here.
- **Etherscan (ETHERSCAN_API_KEY)**: "The Free, Lite and Standard Plans are licensed for Personal & Research use only";
  display to end users needs a Commercial Application plan. The brief drops a source whose terms bar public display.
  Coin Metrics (sources2) and ultrasound.money already give Ethereum supply and fees.
- **Delphi Epidata (DELPHI_EPIDATA_KEY)**: no data after 2026-09-22 (its own page; health-signals.ts saw the same on
  2026-12-05). A key opens nothing current. The CDC NHSN respiratory file and wastewater feed carry current figures.

## Checks run (real exit codes)

- `node --experimental-strip-types --test` on sources5.test.ts plus the guard tests it touches (feed-classes,
  feed-max-age, feeds3, test-list, lanes, site-map, api-quotas, budgets, unlock, sources4, source-watch, connections,
  feeds2-connections, read-clock, tiingo-research, health, health-callers, collector-budget, feeds-health,
  function-limits, route-policy): **exit 0, 202 pass, 0 fail**; the same under
  `NODE_OPTIONS="--import ./scripts/clock-ahead.mjs"` (120 days ahead): **exit 0, 202 pass**.
- eslint on the new and edited files: exit 0.
- A type check limited to the new and edited files (temporary tsconfig, niced, no other tsc running): no error in
  them (the one error printed is the route tree, which a partial check cannot see). The full typecheck and build: CI.
- Diff grepped for the owner's name, local paths and email: none. The only key-shaped string is the test's made-up
  value marked `secret-scan: ignore`, as sources4's tests do.

## What the integrator must do or run

1. After deploy: `curl -s -H "Authorization: Bearer $CRON_SECRET" "<site>/api/health?detail=1" | jq .sources5` shows
   four readers (three "off: no key set") and, after the first run, `openfigi` counts.
2. Changelog lines (changelog.ts is changed by learn5 and tabs16, so not edited here):
   - data: "Sources, Data use: you can now see why each US symbol the Screener leaves out is left out by an outside check: OpenFIGI says whether it still trades under its identifier (often renamed), is a unit, warrant or right, or has no identifier at all (gone)."
   - data: "Saving NASA_FIRMS_MAP_KEY turns on satellite fire detections over the lower 48 states and within 100 km of each followed city on the Hazards block, every 3 hours."
   - data: "Saving OPENAQ_API_KEY turns on the newest PM2.5 reading at the monitor nearest each followed city on the Hazards block, every 3 hours."
   - data: "Saving COURTLISTENER_API_TOKEN turns on new federal court dockets that name a followed company by its exact legal name, in Catalysts › Just happened, every 2 hours."
   - (OpenFIGI: saving OPENFIGI_API_KEY lets each run check 300 symbols instead of 30.)
3. docs/OWNER-RUNBOOK.md (cicd4 changes it, so not edited here). Paste:

   ```
   ### Sources round 5 keys (2026-12-20) — each is free; save in Vercel, no redeploy wording needed beyond the usual
   | Env name | Sign up | What turns on |
   |---|---|---|
   | OPENFIGI_API_KEY | https://www.openfigi.com/api (free account, API key page) | Optional: OpenFIGI already runs without a key; a key checks 300 left-out symbols a run instead of 30 |
   | NASA_FIRMS_MAP_KEY | https://firms.modaps.eosdis.nasa.gov/api/map_key/ (email only) | Satellite fire detections on the Hazards block, every 3 hours |
   | OPENAQ_API_KEY | https://explore.openaq.org/register | PM2.5 near each followed city on the Hazards block, every 3 hours |
   | COURTLISTENER_API_TOKEN | https://www.courtlistener.com/sign-in/ then Profile › API token | New federal dockets naming followed companies, Catalysts › Just happened, every 2 hours (24 of its 125 requests a day) |
   Not built (no key worth saving): NCEI_CDO_TOKEN (same data already read keyless), AIRNOW_API_KEY (OpenAQ carries it),
   ETHERSCAN_API_KEY (free plan may not be shown publicly), DELPHI_EPIDATA_KEY (API serves nothing after 2026-09-22).
   ```
4. Optional follow-up in files other builders hold (not done here): join FIGIs into the price stores and the
   Screener's left-out reasons (`screener-every.server.ts`, screener4/lists1; `universe-wide.server.ts`, lists1): a
   left-out "dead" symbol whose FIGI still trades is a rename to look up, not a delisting.

## Deliberately skipped as low value

- A FIGI-keyed join inside the price stores (above): belongs to running builders' files.
- Point-in-time store series for the four readers: nothing reads them yet and nothing is registered.
- An official AQI from PM2.5: one hourly monitor reading is not the NowCast AQI; showing a category would overstate it.
- Fire perimeters or per-state fire counts: no question on the site needs them yet.

## Owner decisions

None needed. Optional: save the three keys above (and OPENFIGI_API_KEY if more speed is wanted).
