# src5: free sources, round 5 of 10 — candidates (2026-12-25)

Owner, 2026-12-24: "10 rounds of trying to add as many free sources as possible". Focus 2026-12-25: model, data and
formula gaps first (G1 beat the price, G2 buy records graded right, G4 figures correct end to end); UI last.

Read first, so nothing already judged is proposed again: `research/src1/` to `research/src3/` on main, src4's
`candidates.md` and `audit.md` (on its branch, not merged yet), sig12's audit (the 36 "scalar" units), the lane map,
the refused-host file kept outside the repository, and the integrator's notes up to 2026-12-25T17:21Z (src3's archive
dry probe: cutoff 2026-11-11, stuck 0). No refused host was contacted by any route.

Requests from this machine (docs only, one each, plain request, User-Agent `PulseDesk-sources-check/1.0`, no personal
data; no data fetched). All on `docs.kalshi.com`, a host src3 and src4 already read: `llms.txt` (200, the docs index)
and five pages as Markdown: `api-reference/market/get-market.md`, `api-reference/market/get-markets.md`,
`api-reference/historical/get-historical-market.md`, `api-reference/events/get-event-candlesticks.md`,
`api-reference/market/batch-get-market-candlesticks.md` (200 each). No 403, 429 or challenge. No new host was asked.

## Candidates

| # | Host | What it gives | Cadence | Terms / docs (exact clause) | Rate limit | Feeds (gap) | Verdict |
|---|---|---|---|---|---|---|---|
| 1 | api.elections.kalshi.com `GET /markets?tickers=`, `GET /historical/markets?tickers=` (brief item 2; host declared) | Kalshi's own settlement fields of a market: `settlement_value_dollars` ("The settlement value of the YES/LONG side of the contract in dollars. Only filled after determination"), `settlement_ts`, `expiration_value` ("The value that was considered for the settlement"), `result` (enum yes, no, scalar, blank) | once (36 units), then free with every freezer read | Get Markets: "Filter by specific market tickers. Comma-separated list of market tickers to retrieve."; "When `event_ticker` or `tickers` is the only filter ... every matching market is returned in one response"; both OpenAPI pages carry `security: []` (no key) | as every Kalshi read: the site's queue | **G2, G4: the props gate** (register 2026-12-02-props-model-gate keeps "non-playing contracts" and must report "non-playing contracts and their scores"; 36 LEARN units settled "scalar" are scored by neither yes nor no) | **BUILT** (src5-b): a one-off read route (at most 4 requests) keeps the fields in kv; a freezer patch copies them from the list it already reads (no request). Registered first (src5-a) |
| 2 | api.elections.kalshi.com `GET /series/{s}/events/{e}/candlesticks` (brief item 3) | every market's hourly candles of one event in one answer, the per-market candle schema (`yes_bid.close_dollars`) | as asked | Get Event Candlesticks: "Endpoint for returning candlesticks for every market in an event."; "One response covers at most 5,000 candlestick periods in total across the event's markets. A larger request is not rejected: the range is cut short at the end, and `adjusted_end_ts` gives the end timestamp that was used."; `security: []` | as #1 | G2: the gate's exam weeks need a handful of candle reads per player (about 33 units an event); one request an event once b is frozen | **BUILT behind a switch, OFF**: the reader, a dry same-quote check against the rungs already frozen (registered pass rule: 100 rungs over 2 events, 0 differences), and a freezer patch that uses it only when switched on and falls back per rung |
| 3 | api.elections.kalshi.com `GET /markets/candlesticks?market_tickers=` (batch, same host) | up to 100 markets' candles in one request | as asked | Batch Get Market Candlesticks: "Accepts up to 100 market tickers per request"; "The request may cover at most 10,000 candlestick periods in total ... A larger request is rejected"; live markets only (no archive form in the docs index) | as #1 | G2, as #2 | **NOT BUILT**: #2 already reads every rung of an event in one request with the same schema; the batch form adds nothing for the gate and has no archive route |
| 4 | Kalshi `GET /events/{event}` for stuck markets (brief item 4) | the event's state | as asked | as src3 | as #1 | G2 | **NOT NEEDED NOW**: the brief makes it conditional on src3's daily check finding stuck markets; the integrator's dry probe of 2026-12-25T16:31Z found stuck 0 |
| 5 | src3's old-results sample printed 0 on both exchanges (a fix to an earlier source) | why the sample was empty | daily | n/a | none | G2 | **ALREADY FIXED ELSEWHERE**: builder e2e7 (running, owns src/lib/src3/archive.*) adds the pool's oldest write time: the oldest stored result is from 2026-12-01, so the 30-to-200-day window is empty by design until 2026-12-31. Not touched here |
| 6 | NOAA Climate at a Glance (www.ncei.noaa.gov, declared) | a third global-temperature anomaly beside GISTEMP and ERA5 | monthly | as src1 | none published | G1 only if a hottest-year question is listed | **DEFERRED**: no listed question reads a third global series (grep of the bet lists this round); carried |
| 7 | NSIDC sea ice, NOAA GML CO2 | extent, Mauna Loa daily | daily | as src1 | as src1 | none listed | **DEFERRED**: no listed question; carried |

## Ranked list for round 6

1. **Run the two src5 routes, then decide the gate's scoring of part-value settlements** (G2, models track and owner):
   once `mode=src5-gate-settle` has kept Kalshi's settlement values, a further amendment of 2026-12-02-props-model-gate
   can say how a part-value unit is scored (the entry keeps non-playing contracts; a Brier against a fractional
   outcome is defined, the yes/no hit is not). Needs the description first; this round decides nothing.
2. **Switch the event candles on, if the dry check passes** (G2): `mode=src5-event-candles-probe&dry=1` then
   `mode=src5-event-candles-on`; only matters once b is frozen (owner question a/b of sig12 still open).
3. **Sleeper's injury status as a second injury source** for the Props injury challengers (models track), only after
   sleeper-props-v1 has a few graded weeks (first NFL window 2026-12-26).
4. **Kalshi `/events/{event}`** only if src3's daily check (with e2e7's pool line) ever shows stuck markets the archive
   does not hold.
5. **NOAA Climate at a Glance, NSIDC sea ice, NOAA GML CO2**, only if such questions are listed.

## Owner list: free sources that need a key or account (never signed up, never asked for a value)

Unchanged from src1 to src4 (none new this round): FINRA API credential, BEA UserID, Census API key, ERCOT subscription
key, ISO-NE account, USDA AMS MyMarketNews key, NCEI CDO token (not needed), OpenWeatherMap, WeatherAPI.com, Visual
Crossing, CourtListener, OpenAQ, NASA FIRMS, Etherscan (personal plan), YouTube Data API, Twitch, Trakt, OMDb,
Artificial Analysis; RocketLaunch.Live's full API (paid; not used, not asked).
