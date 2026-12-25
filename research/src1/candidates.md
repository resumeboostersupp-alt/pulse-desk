# src1: free sources, round 1 of 10 — candidates (2026-12-24)

Owner, 2026-12-24: "Can you also do 10 rounds of trying to add as many free sources as possible".

What was read first, so nothing already judged is proposed again: `research/free-data-sources-2026-12.md`,
`sources2.md`, `sources2-candidates.md`, `sources3-feeds.md`, `sources4-verdicts.md` (and stage 1's
`sources4-candidates.md`), `sources5/audit.md`, `feeds4-audit.md`, `feeds5-audit.md`, `unlock-verdicts.md`,
`options2-sources.md`, `media7-sources.md`, `models1/inventory.md`, the lane map (`src/lib/jobs/lanes.ts`, 227 hosts),
`src/lib/ingest/refused-hosts.ts`, and the refused-host file kept outside the repository. No refused host was contacted
by any route.

Requests from this machine: robots.txt, then one docs or terms page, per new host, with a plain request
(User-Agent `PulseDesk-sources-check/1.0`, no personal data). No data was fetched from this machine: the data is
read only by the deployed site, through its polite getter, first by a dry probe route the integrator runs.

## The gaps this round aims at (models1 inventory, weaknesses W1 to W16)

- Economy cards: 612 of 893 Economy rows had no outside source of their own (W6). The unemployment-rate ladder has no
  outside forecast at all (the BLS reader gives only the last published figure).
- Props: the rest of the gap to the price is late news (inactives, role news; W3).
- Weather: the price's centre beats ours; the price has newer runs and MOS (W1).
- Launch questions: Launch Library 2 is the only schedule (single source).

## Candidates

| # | Host | What it gives | Cadence | robots / terms (exact clause) | Rate limit | Feeds | Why it beats what we have | Verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | api.data.chicagofed.org/CFLMI (host already read for NFCI and CARTS) | Chicago Fed Real-Time Unemployment Rate Forecast, layoffs and other separations rate, hiring rate for unemployed workers | twice a month, 8:30 ET (advance and final) | www.chicagofed.org/robots.txt empty. Legal notices: "hereby grants permission to reproduce written materials ... provided that reproduction is not for the purpose of private and/or commercial gain and the materials are appropriately credited to the Federal Reserve Bank of Chicago." | none published | Economy tab; outside view of unemployment-rate questions | The only outside forecast of the BLS rate; the bank's paper (WP 2026-09) reports it beats a no-change forecast 2018-2026 | **BUILT** (personal-use: off if the site is marked commercial) |
| 2 | api.sleeper.app | NFL trending adds and drops (24 h), players file with injury_status | lists any time; file once a day | robots: nothing banned. docs.sleeper.com: "free to use for non-commercial purposes", "No API Token is necessary", "Please give attribution to Sleeper you are using our trending data." | "stay under 1000 API calls per minute"; players file "once per day at most" | NFL injury section; props context | A same-day read of role news (W3), and a second injury status beside nflverse's | **BUILT** (personal-use) |
| 3 | fdo.rocketlaunch.live | Next five launches: time, rocket, pad | updated "regularly throughout each day" | robots: only /user, /users/, /poll-*, /contribute, /premium/ disallowed. /api: "The next five launches are accessible freely"; llms.txt: "Next 5 launches (free, no key required)", "Please cite rocketlaunch.live when using this data." | none published for the free feed | outside view of launch-by-date questions | A second schedule beside Launch Library 2 | **BUILT** |
| 4 | www.seismicportal.eu (EMSC) | Earthquake list, second source beside USGS | live | robots.txt: "Disallow: /fdsnws/event/1/query*" (and /count*) | | Hazards | | **REJECTED**: robots bars the query service |
| 5 | nomads.ncep.noaa.gov gfs_mos (GFS MOS MAV/MEX station max/min) | MOS station highs and lows | 4 runs a day | robots.txt 404 (no rules); NOAA open data | NOMADS limits hits per minute | Weather (W1) | The station guidance the price is said to use | **DEFERRED**: the `gfs_mos/prod/` index answered 200 with an empty body, so the file layout could not be confirmed from its docs; round 2 tries the documented NWS product route instead |
| 6 | nomads.ncep.noaa.gov lmp (LAMP hourly station guidance) | hourly-updated station temps | hourly | as above | | Weather (W1) | Newest runs | **NOT BUILT, owner decision**: LAMP's archive host vlab.noaa.gov refused (2026-12-08); reading LAMP from another NOAA host could be read as going around that refusal |
| 7 | Sleeper players file as a stand-alone injury feed | injury_status for every player | once a day | as #2 | | NFL | | folded into #2 (same host, same terms) |
| 8 | data.chicagofed.org (portal page) | lists the CFLMI files | | robots.txt 404 | | | | docs only (read once to find the file names) |

## Ranked list for round 2

1. NWS MOS text products through api.weather.gov (already-read host; product types MAV/MEX/NBS if the API lists them):
   station MOS highs and lows for W1. Verify the product type list on the deployed server with a dry route first.
2. Chicago Fed CFLMI as a chance, not only context: a registered rule (forecast ± its published RMSE, rounded the way
   BLS rounds) for the unemployment ladder; needs a models-track registration, expected answer first.
3. Sleeper trending as a Props feature: register a forward test (does a big add count before kickoff predict the
   player's over?) before any score uses it.
4. NOAA Climate at a Glance global anomaly (www.ncei.noaa.gov, already-read host): a third global-temperature source
   beside GISTEMP and ERA5 for "hottest year" questions.
5. NSIDC sea-ice extent (noaadata.apps.nsidc.org) for sea-ice questions, if any are listed.
6. NOAA GML Mauna Loa CO2 daily (gml.noaa.gov) for CO2 questions, if any are listed.
7. Polymarket Gamma `/events/results` and Kalshi `/historical/markets` (already-read hosts): settlement archive
   cross-checks.
8. openfootball (raw.githubusercontent.com, CC0) fixtures as a second soccer schedule.
9. Fed Board press RSS speeches (www.federalreserve.gov, read) as a Fed-speaker calendar.
10. US Treasury TIC (ticdata.treasury.gov) monthly foreign holdings (low decision value; context only).

## Owner list: free sources that need a key or account (never signed up, never asked for a value)

Carried from earlier rounds and still open; none new this round:
- FINRA API credential (TRACE corporate breadth; otcMarket datasets), BEA UserID, Census API key (EITS), ERCOT
  subscription key, ISO-NE account, USDA AMS MyMarketNews key, NCEI CDO token (not needed), OpenWeatherMap,
  WeatherAPI.com, Visual Crossing (free keys, terms allow a public site with credit), CourtListener, OpenAQ, NASA
  FIRMS, Etherscan (personal plan), YouTube Data API, Twitch, Trakt, OMDb, Artificial Analysis.
- RocketLaunch.Live's full API (all launches, filters) is a paid membership: not used, not asked.
