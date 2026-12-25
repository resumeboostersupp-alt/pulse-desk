# src4: free sources, round 4 of 10 — candidates (2026-12-25)

Owner, 2026-12-24: "10 rounds of trying to add as many free sources as possible". Focus 2026-12-25: model, data and
formula gaps first (G1 beat the price, G2 buy records graded right, G4 figures correct end to end); UI last.

Read first, so nothing already judged is proposed again: `research/src1/`, `research/src2/` and src3's
`research/src3/` (on its branch), the lane map (`src/lib/jobs/lanes.ts`), the refused-host file kept outside the
repository, and the integrator's src2 probe answer (2026-12-25T13:01Z). No refused host was contacted by any route.

Requests from this machine (docs only, one each, plain request, User-Agent `PulseDesk-sources-check/1.0`, no personal
data; no data fetched): `api.weather.gov/openapi.json` (200; the API's own description, read-only, already allowed),
`docs.kalshi.com/llms.txt` (200, the docs index), and two docs pages as Markdown:
`api-reference/historical/get-historical-market-candlesticks.md` and
`api-reference/historical/get-historical-markets.md` (200 each). No 403, 429 or challenge.

## Candidates

| # | Host | What it gives | Cadence | robots / terms (exact clause) | Rate limit | Feeds (gap) | Verdict |
|---|---|---|---|---|---|---|---|
| 1 | api.weather.gov MOS / blend text (brief item 1) | station-tuned model guidance | 4 runs a day | as src2 | none published | G1 (Weather centre) | **DEAD ON THIS HOST**: the src2 probe read `/products/types` (338 types) and none is MAV, MEX, MET, NBS, NBE, NBH, ECS or ECX; the API's OpenAPI document has 71 routes and none other is model guidance (products, gridpoints, stations, observations, TAFs, zones, alerts, radar, aviation). The brief forbids another host: the reader is retired (src2 catalog `MOS_RETIRED`), the job asks nothing |
| 2 | api.elections.kalshi.com `GET /historical/markets?event_ticker=`, `GET /historical/markets/{ticker}/candlesticks` (brief item 3; host already read and declared) | an archived event's markets (same Market fields as `/markets`) and an archived market's hourly candles (yes bid and ask OHLC in dollars) | as asked | Kalshi docs, Get Market Candlesticks: "Candlesticks for markets that settled before the historical cutoff are only available via `GET /historical/market…`"; the archive page's OpenAPI carries `security: []` (no key); docs robots as src3 quoted (`Content-Signal: ai-train=yes, search=yes, ai-input=yes`) | "The default cost is 10 tokens per request" (docs RateLimitError); the site's Kalshi queue as for every read | **G2, G4: the props gate** (register 2026-12-02-props-model-gate). Its freezer wrote any event whose live market list came back empty as "done" with 0 players, for good; the EXAM weeks (from 2026 week 13) are read only after b is frozen, by which time they settle into the archive | **BUILT** (src4-b), off until the dry probe; at most 6 archive events a run inside the existing 100-candle cap |
| 3 | Sleeper trending as a Props forward test (brief item 4; api.sleeper.app already read by src1, ON since 13:01Z) | the 24-hour add and drop top 25, laid on every Props line 1 to 4 hours before kickoff | lists every 2 h | as src1 (non-commercial use only; the reader switches off when the site is marked commercial) | as src1 | **G1: Props late news** | **BUILT** as a registered descriptive forward record (sleeper-props-v1), store only: no new request. The models track had no Props round running (models5 finished; its files untouched) |
| 4 | Kalshi `/events/{event}` for stuck markets (brief item 2) | the event's state when the archive holds no market either | as asked | as #2 ("All events are accessible through this endpoint, even if their associated markets are older than the historical cutoff") | as #2 | G2 | **WAITING**: src3's archive dry probe has not run yet (queued after e2e5); the brief makes this conditional on its answer. Round 5 |
| 5 | Kalshi `GET /series/{s}/events/{e}/candlesticks` (event candlesticks, same host) | every market's candles of one event in one request | as asked | as #2 ("Endpoint for returning candlesticks for every market in an event") | as #2 | G2: the gate needs a handful of candle reads per player; one request per event and hour range would freeze the EXAM weeks many times faster once b is frozen | **ROUND 5**: a change to the freezer's read pattern with its own registered check that the quote is the same; not needed until b is frozen |

## Ranked list for round 5

1. **Freeze b for the props gate, or say why not** (G2, models track and owner): nothing in the code base writes kv
   `props-gate-frozen`, so the gate's EXAM weeks (2026 week 13 on, about 480 units a week by the LEARN rate) are never
   read; its pass rule needs 2,850 units and voids under 2,000. The LEARN units are all frozen (1,912 units, weeks 9 to
   12, the last on 2026-12-20; read 2026-12-25T15:30Z from `/api/collect?only=props-gate-export`). Not a source; listed
   first because the archive route of this round only matters once the exam is open.
2. **Kalshi event candlesticks** (#5): one request per event for the gate's T-6h quotes, with a registered check that
   each quote equals the per-market read.
3. **Kalshi `/events/{event}`** (#4) once src3's archive probe has answered, for stuck markets the archive does not hold.
4. **Sleeper's injury status as a second injury source** for the Props injury challengers (models track), only after
   the sleeper-props-v1 record has a few graded weeks to say whether the drop list holds news the price lacks.
5. NSIDC sea ice and NOAA GML CO2, only if such questions are listed (carried from src3).

## Owner list: free sources that need a key or account (never signed up, never asked for a value)

Unchanged from src1 to src3 (none new this round): FINRA API credential, BEA UserID, Census API key, ERCOT subscription
key, ISO-NE account, USDA AMS MyMarketNews key, NCEI CDO token (not needed), OpenWeatherMap, WeatherAPI.com, Visual
Crossing, CourtListener, OpenAQ, NASA FIRMS, Etherscan (personal plan), YouTube Data API, Twitch, Trakt, OMDb,
Artificial Analysis; RocketLaunch.Live's full API (paid; not used, not asked).
