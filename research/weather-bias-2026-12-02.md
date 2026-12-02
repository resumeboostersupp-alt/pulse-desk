# Weather bias correction: design and build plan (2026-12-02)

```
Script: scripts/backtest-weather-bias.mjs (new). It writes src/lib/weather-bias-results.ts and a "weather-bias" line in package.json. Neither file may be created until the entry is in register.json.

1) Contracts. Read data/cache/accuracy-kalshi.json 'picked', keep the KXHIGH entries, parse and classify each ticker, and run the pattern and one-yes checks. No network.

2) Settled highs. Send 8 ACIS StnData POSTs (KNYC, KPHL, KMIA, KMDW, KORD, KAUS, KDEN, KLAX), each for 2010-01-01..2026-09-30 with elems maxt, one at a time and at least 6 s apart. Cache each to data/cache/weather-bias-acis-<STATION>.json and never fetch a cached file again. On the first 429, 403 or challenge, stop, keep the cache and mark the test VOID-pending. Never request the IEM mesonet host.

3) Consistency check. Compute the per-station rate, choose KMDW or KORD for Chicago, and list excluded stations and dropped series-dates. Write all of it to the results draft before step 4 runs.

4) Forecasts. For each station (Chicago at the chosen site), make 3 yearly-chunk requests to the Open-Meteo Previous Runs API (2024-02-06..12-31, 2025, 2026-01-01..09-30): hourly temperature_2m_previous_day1 and temperature_2m_previous_day2, models gfs_seamless, ecmwf_ifs025 and icon_seamless, °F, timezone Etc/GMT+N. That is 21 requests, 3 s apart, cached to data/cache/weather-bias-om-<STATION>-<YEAR>.json.

5) Optional crowd prices. Only after the Becker download's owner has verified it complete, stream KXHIGH trades read-only into data/cache/weather-bias-crowd.json.

6) Score. Refit monthly; score CORRECTED, UNCORRECTED, CLIMATOLOGY, PLACEBO, POOLED and the reported variants; compute the HAC SE (lag 7, plus lags 3 and 14 reported); write the results file with a generatedAt stamp.

Use Phi from the erf approximation events.ts already uses. No new dependencies. The first run takes about 3 min of network, then seconds from cache.

Forward collector, starting now whatever the outcome: at 18:00 local standard time each day, for each station, save the next day's GFS025 and IFS025 ensemble members' daily max (the reader's own request) and the three-model hourly-max blend. This builds the only as-of archive for a later ensemble test.

SITE USE
ON PASS:
- Generate the station-by-season offset and sd table from the final refit (all days to 2026-09-30) into src/lib/weather-bias-results.ts. Nothing is typed by hand.
- In src/lib/outside/weather-models.ts, add an "open-meteo-corrected" row for days wholly ahead (chanceAllowed). It must compute exactly the tested blend: hourly temperature_2m from gfs_seamless, ecmwf_ifs025 and icon_seamless, max over the standard-time day, averaged, plus the station-season offset. Do not use the six-model daily temperature_2m_max average. Chance per range = Phi((hi+0.5-mu)/sd) - Phi((lo-0.5-mu)/sd), clipped to 1%-99%, a clip the results also score.
- Wording, with every number read from the results file: "The three models' average, shifted by how far this station's reading has run from it in this season (+o°F), with a spread of ±sd°F from past misses. Tested on {kept contracts} settled contracts, 2025-05 to 2026-09: better than the uncorrected forecast."
- Add "specific to this station" only if CORRECTED also beat POOLED. Otherwise say "the shift is about the same at every station".
- Add the crowd line exactly as the result reads ("did not beat the market's price" / "not enough market prices to compare").
- The raw ensemble row stays context only. Its detail may cite the table's offset, but its shares are never shifted.
- Re-admission to the forward record needs a further amendment, registered before the first admitted mark, that reports the previous_day1 offsets beside the previous_day2 ones.
- If the check picks KMDW, fix Chicago in weather.functions.ts, market.functions.ts and backtest-crowd.mjs. That is a separate task, and the owners of those files must do it.

ON FAIL:
- No new row; open-meteo-ensemble stays context only. Its detail says "This site's test of a per-station correction did not beat the uncorrected forecast", or, if only the placebo failed, "a correction helped, but not specifically per station".
- Keep the forward collector running.

ON VOID: no wording change, and the reason goes in the research log.

NOTES
Verdict: the design as delivered is not sound to register. The main reason is that its settled highs and climatology depend on IEM, a host that already returned 429 to this machine; there were also smaller faults. The corrected entry above folds in every fix and is ready to register.

Fixes in the entry:
- ACIS replaces IEM. I confirmed it with three light requests (KMDW, KNYC, KORD): HTTP 200, whole-degree maxt, valid to 2026-11-30.
- The crowd line is judged on halves of the priced span itself, with at least 100 station-days in each.
- The Bartlett lag is 7, with lags 3 and 14 reported beside it.
- A POOLED offset comparison now decides whether the site may call the correction "station-specific".
- A station that fails the 97% check is excluded.
- Previous_day2 is now described correctly: about 48 h before each hour, so the afternoon high comes from a run about two days old.
- The test is labelled as differing from the live six-model daily-max average.

I computed no score, bias or result. The only weather values I looked at were endpoint shape checks.

Endpoints confirmed with one light request each:
- previous-runs-api.open-meteo.com: 200. ECMWF previous_day2 first non-null 2024-02-04T18:00 at KMDW (GMT+6); GFS and ICON earlier.
- ensemble-api: 400, range 2026-08-31 to 2027-01-06.
- historical-forecast-api: 200, gfs_seamless equal to HRRR.
- data.rcc-acis.org: 200.
- open-meteo.com previous-runs docs page: fetched once to confirm the "predicted 24/48 hours before valid time" definition.

I sent no request to IEM, Kalshi or any forbidden host, and did not touch data/cache/becker/.

I did a ticker shape check over all 3,493 KXHIGH series-dates and found no anomalies.

I edited no repo files. Scratch files: /private/tmp/claude-501/-Users-campbellaabbott-Documents-GitHub-resume-signal-pro-New-Folder-With-Items/6f30db3c-00d4-41c6-8fd4-b280238275aa/scratchpad/entry.json (the entry, validated as JSON) and /private/tmp/claude-501/-Users-campbellaabbott-Documents-GitHub-resume-signal-pro-New-Folder-With-Items/6f30db3c-00d4-41c6-8fd4-b280238275aa/scratchpad/prdoc.html (the docs page).

Not my files, so left alone and noted:
- weather.functions.ts and market.functions.ts use KORD for Chicago.
- backtest-crowd.mjs calls the now-forbidden Kalshi host.
```
