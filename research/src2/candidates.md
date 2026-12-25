# src2: free sources, round 2 of 10 — candidates (2026-12-25)

Owner, 2026-12-24: "Can you also do 10 rounds of trying to add as many free sources as possible". Focus 2026-12-25:
model, data and formula gaps first (G1 beat the price, G2 grading, G4 figures correct end to end).

Read first, so nothing already judged is proposed again: `research/src1/candidates.md` and `audit.md` (and the earlier
rounds they list), the lane map (`src/lib/jobs/lanes.ts`), `src/lib/ingest/refused-hosts.ts` and the refused-host
file kept outside the repository. No refused host was contacted by any route.

Requests from this machine (docs only, one each, plain request, User-Agent `PulseDesk-sources-check/1.0`, no
personal data; no data fetched): `api.weather.gov/openapi.json` (the API's own description: 200);
`www.chicagofed.org` CFLMI "latest-release" and "forecast-details" pages (200; an "about" address answered 404);
`www.weather.gov/robots.txt` (404: no rules) and one MDL MOS docs address (404). No 403, 429 or challenge.

## Candidates

| # | Host | What it gives | Cadence | robots / terms (exact clause) | Rate limit | Feeds (gap) | Verdict |
|---|---|---|---|---|---|---|---|
| 0 | api.data.chicagofed.org (src1) | the CFLMI table | twice a month | as src1 | as src1 | fix: src1's probe answered but parsed nothing | **FIXED**: parser reads the served layout (one row per release and month); old layouts kept |
| 1 | api.weather.gov `/products/types/MAV/locations/<LOC>/latest` (already read, already declared on the feeds lane) | GFS MOS station max/min (°F) for the 11 stations the temperature questions and the forward record use | 4 runs a day | NWS API: "open data, free to use for any purpose" (research/free-data-sources-2026-12.md); a User-Agent asked for. www.weather.gov/robots.txt: 404 (no rules) | none published | Weather outside view (G1: station-tuned guidance the price may read) | **BUILT**, off until the dry probe shows the API carries MAV and our location codes |
| 2 | (store only) Chicago Fed forecast as a chance | cflmi-ue-v1 on Kalshi's unemployment rungs | per warm turn | n/a (no request) | none | G1 (Economy: no outside chance on the unemployment ladder) | **REGISTERED + BUILT** as a forward record (src2-a first) |
| 3 | api.sleeper.app trending as a Props feature | add/drop counts before kickoff | 2 h | as src1 | as src1 | G1 (Props late news) | **DEFERRED to round 3 (models track)**: needs a player-to-contract map and a pre-kickoff snapshot; models3's late-injury record and models4 own the Props files this round |
| 4 | api.weather.gov MEX (GFS extended MOS) | days 2-7 max/min | 2 runs a day | as #1 | | Weather | **SKIPPED**: the questions are 1-2 days out; MAV covers 3 days |
| 5 | api.weather.gov NBS/NBE (NBM text) | blend station text | hourly | as #1 | | Weather | **SKIPPED**: the same bulletin is already read from NOAA's open-data bucket (sources3) |
| 6 | www.ncei.noaa.gov Climate at a Glance (already declared) | NOAA global monthly anomaly | monthly | not read this round | | third global-temperature source beside GISTEMP and ERA5 | **DEFERRED** (round 3): global questions settle on GISTEMP; a cross-check only |
| 7 | gml.noaa.gov (CO2), noaadata.apps.nsidc.org (sea ice) | daily CO2, sea-ice extent | daily | not read | | only if such questions are listed | **DEFERRED**: whether such questions are listed was not checked this round; new hosts would need a lane-map patch |
| 8 | mesonet.agron.iastate.edu MOS archive | MOS history | | | | | **NOT CONTACTED**: refused host |
| 9 | nomads.ncep.noaa.gov gfs_mos | MOS files | | | | | **NOT RETRIED**: empty bodies to src1; the NWS API route is the documented one |

## Ranked list for round 3

1. **MOS as a registered Weather voice** (G1), once the src2 probe shows MAV is carried: a forward version that takes
   the station's MOS high (or low) at the forward record's write hour, with its own station shift, against the price's
   centre; expected answer first. If the probe shows MAV is NOT carried, round 3 instead reads the API's product list
   from the probe's output for another MOS route (no new host).
2. **Sleeper trending as a Props feature** (G1, models track): register a descriptive forward test first (do players
   in the 24-hour add top 25 before kickoff beat their over price?), snapshot taken at the pre-kickoff read.
3. **Settlement cross-check archives** (G2, already-read hosts): Kalshi `/historical/markets` and Polymarket Gamma
   closed events, to check every graded row's settlement against a second read.
4. **NOAA Climate at a Glance** global and US anomalies (www.ncei.noaa.gov, declared): a third global-temperature source.
5. **openfootball** (raw.githubusercontent.com, declared, CC0) fixtures as a second soccer schedule.
6. **Fed Board speeches RSS** (www.federalreserve.gov, declared) as a Fed-speaker calendar beside the FOMC dates.
7. NSIDC sea ice and NOAA GML CO2, only if such questions are listed.
8. US Treasury TIC (low decision value).

## Owner list: free sources that need a key or account (never signed up, never asked for a value)

Unchanged from src1 (none new this round): FINRA API credential, BEA UserID, Census API key, ERCOT subscription key,
ISO-NE account, USDA AMS MyMarketNews key, NCEI CDO token (not needed), OpenWeatherMap, WeatherAPI.com, Visual
Crossing, CourtListener, OpenAQ, NASA FIRMS, Etherscan (personal plan), YouTube Data API, Twitch, Trakt, OMDb,
Artificial Analysis; RocketLaunch.Live's full API (paid; not used, not asked).
