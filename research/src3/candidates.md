# src3: free sources, round 3 of 10 — candidates (2026-12-25)

Owner, 2026-12-24: "10 rounds of trying to add as many free sources as possible". Focus 2026-12-25: model, data and
formula gaps first (G1 beat the price, G2 grading, G4 figures correct end to end); UI last.

Read first, so nothing already judged is proposed again: `research/src1/` and `research/src2/` (candidates and audits),
the lane map (`src/lib/jobs/lanes.ts`), the refused-host file kept outside the repository, and audit23's branch (its item 6
is the other half of this round's settlement work). No refused host was contacted by any route.

Requests from this machine (docs only, one each, plain request, User-Agent `PulseDesk-sources-check/1.0`, no personal
data; no data fetched): `docs.kalshi.com/robots.txt` (200), `docs.kalshi.com/llms.txt` (200, the docs index), and three
docs pages as Markdown: `getting_started/historical_data.md`, `api-reference/historical/get-historical-markets.md`,
`api-reference/historical/get-historical-cutoff-timestamps.md` (200 each). No 403, 429 or challenge.

## The settlement half audit23 had not started

audit23 (item 6) checks every grading reply on a second field and asks stored results again 24 hours later, in the
grading requests already sent (`GET /markets?tickers`, gamma `/markets?id&closed=any`). It never reads Kalshi's archive
and never reads a result older than a day. That is this round's half: no file of audit23's is changed.

## Candidates

| # | Host | What it gives | Cadence | robots / terms (exact clause) | Rate limit | Feeds (gap) | Verdict |
|---|---|---|---|---|---|---|---|
| 1 | api.elections.kalshi.com `GET /historical/cutoff`, `GET /historical/markets?tickers=` (host already read, declared in the lane map as an exchange host) | the archive cutoff (`market_settled_ts`) and archived settled markets, same Market fields as `/markets` (`result`, `status`, `settlement_value_dollars`) | cutoff "regularly updated, advancing forward over time" | Docs: live endpoints stop returning archived records: "Settled markets and their candlesticks older than the cutoff will not appear"; migration guide: "Fetch the cutoff ... Route queries accordingly". The endpoints' OpenAPI entries carry `security: []` (no key). docs robots: `Content-Signal: ai-train=yes, search=yes, ai-input=yes`, only `/cdn-cgi/` and `/_next/` disallowed | none published for unauthenticated reads (Basic tier 20/s) | G2: the grader's "missing" Kalshi tickers can never settle once archived; old results unchecked | **BUILT** (src3-b), off until the dry probe; at most 4 Kalshi requests a day |
| 2 | gamma-api.polymarket.com `/markets?closed=any&id=` (already read) | closed markets with their payouts | as asked | as the grader (bets-guard.ts polymarketGradeUrl) | 5/s site cap | G2: stored Polymarket results 30 to 200 days old never re-read | **BUILT** into the same check, 1 request a day |
| 3 | gamma `/events?closed=true` ("closed events") | closed events with nested markets | | as #2 | | G2 | **NOT NEEDED**: Polymarket does not archive; #2 returns closed markets by id, which is what a stored result names |
| 4 | api.sleeper.app trending as a Props forward test | add/drop counts before kickoff | 2 h | as src1 | as src1 | G1 (Props late news) | **DEFERRED to round 4 (models track)**: needs a player-to-contract map for Kalshi's player props and a pre-kickoff snapshot; models4 (Props files) was still merging this round |
| 5 | www.ncei.noaa.gov Climate at a Glance (declared) | NOAA global and US monthly anomalies | monthly | not read | | | **SKIPPED**: no listed question or model reads NOAA's anomaly (global questions settle on GISTEMP, already read); a cross-check only |
| 6 | raw.githubusercontent.com openfootball (declared, CC0) | soccer fixtures | weekly | not read | | | **SKIPPED**: no model, formula or grade reads a soccer schedule |
| 7 | www.federalreserve.gov speeches RSS (declared) | Fed speaker calendar | daily | not read | | | **SKIPPED**: no listed question or model reads Fed speeches |
| 8 | NWS MOS as a registered Weather voice | station MOS high/low at the write hour | 4 runs a day | as src2 | | G1 (Weather centre) | **WAITING**: src2's MOS reader is on main but off, and its dry probe has not run; registering a voice before the probe shows MAV is carried would register on a source that may not exist |

## Ranked list for round 4

1. **MOS as a registered Weather voice** (G1), once src2's probe shows MAV is carried: a forward version that takes the
   station's MOS high (or low) at the forward record's write hour with its own station shift; expected answer first.
2. **Sleeper trending as a registered Props forward test** (G1, with the models track): players in the 24-hour add top
   25 at the pre-kickoff read against their props' price; descriptive first.
3. **Kalshi archive candlesticks** (`/historical/markets/{t}/candlesticks`, same host, already read in this round's docs):
   the crowd's price path for archived markets, so a record graded against the price at its write time can still read
   that price after Kalshi archives the market (G1 measurement, G4).
4. **The archive check's findings**: if the probe shows stuck markets the archive does not hold either, read Kalshi's
   `/events/{event}` (never archived, per the docs: "Old Events and Series will always still be available") for their
   event's state before any rule changes.
5. NSIDC sea ice and NOAA GML CO2, only if such questions are listed.

## Owner list: free sources that need a key or account (never signed up, never asked for a value)

Unchanged from src1 and src2 (none new this round): FINRA API credential, BEA UserID, Census API key, ERCOT subscription
key, ISO-NE account, USDA AMS MyMarketNews key, NCEI CDO token (not needed), OpenWeatherMap, WeatherAPI.com, Visual
Crossing, CourtListener, OpenAQ, NASA FIRMS, Etherscan (personal plan), YouTube Data API, Twitch, Trakt, OMDb,
Artificial Analysis; RocketLaunch.Live's full API (paid; not used, not asked).
