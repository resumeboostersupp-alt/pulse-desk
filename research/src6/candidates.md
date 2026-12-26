# src6: free sources, round 6 of 10 — candidates (2026-12-26)

Owner, 2026-12-24: "10 rounds of trying to add as many free sources as possible". Focus 2026-12-25: model, data and
formula gaps first (G1 beat the price, G2 buy records graded right, G4 figures correct end to end); UI last.

Read first, so nothing already judged is proposed again: `research/src1/` to `research/src5/`, models8's exam reader
(branch builder/models8-r4: its register entry, `scripts/props-exam-injuries.mjs`, `src/lib/props-exam/`), the lane map,
and the refused-host file kept outside the repository. No refused host was contacted by any route.

Requests from this machine: none. Every source this round is on a host the site already reads (github.com, nflverse
release files, declared in the lane map under "nfl injury", "nfl desk", "nflverse props"); no new host's docs, terms or
robots were needed, and no data was fetched from this machine. The nflverse release files are CC BY 4.0 (as judged in
`research/free-data-sources-2026-12.md` row 11 and named in every nflverse reader's header); the site credits
"nflverse (github.com/nflverse/nflverse-data, CC BY 4.0)" wherever it shows them.

## Candidates

| # | Host | What it gives | Cadence | Terms / licence | Rate limit | Feeds (gap) | Verdict |
|---|---|---|---|---|---|---|---|
| 1 | github.com `nflverse-data/releases/download/injuries/injuries_2026.csv.gz` (brief item 1; host declared, file already read every 6 h by the NFL desk's core loader) | the final injury report of every team-week: report_status Out or Doubtful per player | nflverse rebuilds it once a day near 07:00 UTC; one read a completed exam week | CC BY 4.0 (nflverse-data); GitHub release asset, no key | the site's politeFetch (one at a time per host, 30 s, no retry after a refusal) and the shared one-day github.com pause | **G2: the props gate's exam weeks** (amendment (b) of 2026-12-26-models8-props-gate-exam-reader: a unit whose week's report is not read waits, and a week nobody commits by the decision date is priced with the share-out off) | **BUILT** (src6-b): read by the collector's "nfl injury" step once a completed exam week is missing, after the freeze, switch-guarded, append-only (kv props-exam-injuries); the exam reader takes the union, committed weeks first (patch). Registered first (src6-a) |
| 2 | Sleeper `injury_status` (api.sleeper.app, declared; already kept in kv feed:s1-sleeper-players and copied into every sleeper-props-v1 row as `injury`) as a second injury source for the Props injury challengers (brief item 2) | Sleeper's own status per player | the players file daily | as src1 | as src1 (`sleeper` quota) | G1 Props late news | **DEFERRED to round 7 (the brief's condition is not met)**: sleeper-props-v1 was merged 2026-12-25 18:18Z; its first rows are the Christmas games of week 16, and a whole graded week cannot exist before week 16's last game (Monday 12-28 night ET) plus the 2-hour grading wait. No new request is needed when it is built: the status is already in the store |
| 3 | src5's ranked list (brief item 3): settle and event-candle routes | Kalshi settlement fields, event candles | n/a | n/a | n/a | G2 | **INTEGRATOR STEPS, not sources**: both are built and wait for their dry routes (src5 audit). Nothing to add |
| 4 | Kalshi `/events/{event}` for stuck markets | event state | as asked | as src3 | as Kalshi | G2 | **NOT NEEDED**: src3's probe found 0 stuck |
| 5 | NOAA Climate at a Glance / NSIDC / NOAA GML | third global series, sea ice, CO2 | monthly / daily | as src1 | none | see #6 | **DEFERRED**: no listed question reads sea ice or CO2 (grep of the bet lists) |
| 6 | (finding, not a new host) Kalshi's global temperature question KXGTEMP is a listed question with no model: its card says no finished global temperature is wired in, yet the site already keeps NASA GISTEMP (feed:s4-gistemp, monthly) and ERA5 daily means (feed:s4-era5-daily) | the year-to-date anomaly the question resolves on | monthly | as src4 | none | **G1** | **RANKED FIRST FOR ROUND 7**: needs the market's own rules (which series and threshold it settles on, read by the site's code, never from this machine) and a registered model version with its expected answer first, so it is not built here |

## Ranked list for round 7

1. **KXGTEMP from the store** (G1): the global temperature card shows only the crowd although GISTEMP and ERA5 are kept.
   Read the series' settlement rule through the site's Kalshi queue (the market's `rules_primary`, already in the market
   list the card reads), then register a year-to-date anomaly model (monthly GISTEMP to date plus ERA5's month in
   progress), expected answer first. If the settlement source is NOAA's global series, NOAA Climate at a Glance
   (www.ncei.noaa.gov, declared) becomes the source to add.
2. **Sleeper's injury status as a second Props injury source** (G1), once sleeper-props-v1 has one whole graded week
   (week 16: from 12-29). Design: a registered forward version of the late Props injury write (inj-props-late-v2's
   inputs plus Sleeper's `injury` copied at the same write, Out/IR/Doubtful agreeing or not with nflverse's report),
   from the store only; no new request.
3. **Switch the exam injury read on** after its dry route passes (integrator), and check after week 16's last game
   (about 12-29) that week 16 is kept and no exam unit waits.
4. **Kalshi `/events/{event}`** only if src3's daily check ever shows stuck markets the archive does not hold.

## Owner list: free sources that need a key or account (never signed up, never asked for a value)

Unchanged from src1 to src5 (none new this round): FINRA API credential, BEA UserID, Census API key, ERCOT subscription
key, ISO-NE account, USDA AMS MyMarketNews key, NCEI CDO token (not needed), OpenWeatherMap, WeatherAPI.com, Visual
Crossing, CourtListener, OpenAQ, NASA FIRMS, Etherscan (personal plan), YouTube Data API, Twitch, Trakt, OMDb,
Artificial Analysis; RocketLaunch.Live's full API (paid; not used, not asked).
