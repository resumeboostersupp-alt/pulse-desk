# audit14: data, formulas and edges (round 3 of 5)

Read 2026-12-23 06:00Z and 06:30Z through the site's read-only routes (deployed build 15612001, tabs32: audit13 and
models8 are not live yet). The weather and c5-cal findings also use the models8 estimates export (2,000 weather crowd
rows, 302 c5-cal rows). No model, registered test, pass bar or verdict was changed. Nothing in the register was
re-scored. No hold was lifted. No outside host was asked from this Mac.

What the owner can now trust, in one sentence: the weather cards' "ours" chance stops silently falling back to the
uncorrected model (or going blank) when Open-Meteo refuses, the health page's "waiting on us" count matches what the
grader will really pick up, the daily check stops calling the weekly World Bank and Our World in Data sources stale,
and two cheap reads (weather and props) ask Kalshi, Open-Meteo and the Weather Service several thousand fewer times
a day.

## The upgrades (11), before and after

| # | Upgrade | Before | After (evidence) |
|---|---------|--------|------------------|
| 1 | Health counts a bet as waiting on our grading by its LATEST close, as the grader (gradeBets) takes it | The health query took the earliest close of a market's records, so a market whose later record closes ahead was counted "on us" though the grader will not take it yet | audit13 grading test: the backlog's waitingOnUs is 2 and equals the backlog rows less "latest close ahead" (was 3); audit14 data test: K-PAST waiting, K-LATER and K-LISTED not (waiting 2, waitingOnUs 2) |
| 2 | The same query filters by close before its bet_results lookup | The not-exists ran for every market with any old record | The result lookup runs only on rows already past their latest close plus two hours (the query was 2,784 ms a call in db-audit) |
| 3 | The weather board keeps its three-model forecast for an hour per city | Each 10-minute board read asked Open-Meteo for every city: 732 forecast reads a day, 67 refused (06:00Z network table) | Second read inside the hour asks Open-Meteo nothing (test: 7 forecast reads first read, 0 second); expected about 170 a day |
| 4 | The station correction (previous-runs misses) is kept 6 hours, used up to 48 hours old | 721 previous-runs reads a day, 78 refused; a refusal made "ours" the raw model: 18 of 756 rows since oursRaw was recorded were uncorrected, 14 of 84 on 12-22 empty or uncorrected | A refused read uses the kept correction (test: 429 → source "stale", ours kept); expected about 30 previous-runs reads a day |
| 5 | A 403/429 from Open-Meteo cools the board off that host for 30 minutes | Every refused city was asked again on the next read, and the next city right away | Test: after the 429 no Open-Meteo request while cooling; kv `weather-board-inputs` holds the cool time |
| 6 | Kalshi's weather event lists are kept an hour | Every read listed each series' open events again (part of Kalshi "other", 6,140 of 7,320 a day) | Second read asks Kalshi's /events nothing and still reads every price (test); roughly 500 fewer Kalshi "other" requests a day |
| 7 | The Weather Service grid figure is kept an hour per station day | api.weather.gov 2,253 requests a day, 924 from the page function, 27 failures | Second read asks the grid nothing (test: nws figure 50 kept); expected under 200 a day from the board |
| 8 | Weather crowd rows record when their forecast and correction were read (forecastAt, correctionAt) | A row could not show whether its chance came from a fresh or a kept forecast | Every new weather crowd row carries both times, so a stale-input row can be told apart in the record |
| 9 | The daily check reads a kept copy's ISO read time (feedStoreAt) | model-worldbank, model-owid and the other weekly model sources were named stale every day though the collector says "model sources: all fresh" (their `at` is an ISO string the check read as no time) | Test: ISO rows read fresh, the feed-stores item green and not naming them; also fixes news groups, NFL injury heartbeat and sec-history stores |
| 10 | A recompute route for the bet cards' base-rate rung: `?only=audit1&family=rates` | The outside-view rung (share won of settled sides in the series/band) had no second computation | buildBaseRates on the record rows against plain SQL per exchange-band and Kalshi series-band; mismatches named with both values; kept table drift reported apart with its age. Test on stored rows (2c and 98c edges, both sides, lower-case series, marks on the close day left out): 0 mismatches; a planted one is named |
| 11 | The props board reads Kalshi's open props 1,000 contracts a page | 200 a page: a 3,000-contract slate was 15 requests a stat, three stats, every 10 minutes; a slate past 4,000 was cut at 20 pages and, being partial, asked again a minute later | 3 requests for 3,000 (5 for 5,000, not cut); same contracts and pacing (bets13's maker walk already uses 1,000) |

Also: the audit14 tests run on a fake network only and any real request fails the test. Before this fix the 429
test's first board read ran without the fake network in place, so during my local test runs it may have sent real
requests from this Mac (Kalshi markets, possibly Open-Meteo); it failed its assertion rather than reading anything
useful. Fixed; no request rate was raised and no host switched.

## Each brief item's result

1. Kalshi "other" by name from dayByPath: blocked; dayByPath is audit13's and not deployed (live build is tabs32). From
   the code paths that feed "other", the weather board's event lists were the largest repeat reader I could cut without
   it, and the props walk the second (upgrades 6 and 11). Re-read dayByPath after audit13 deploys.
2. Formulas section B: the outside-view rungs route is built (upgrade 10). The bet panel numbers and edge page inputs
   are not done this round (next-round list 1). The header route (audit13) is not deployed, so it was not run on CCL,
   AAPL, NVDA, BRK-B, XOM; the symbols family returns only about 15 recent closes per stock, too few to recompute it
   from here. Run it after deploy (routes below).
3. Health counts "on us" by latest close: done (upgrades 1 and 2).
4. Named stale feeds: World Bank and OWID were not stale; the daily check misread their ISO read time (upgrade 9). No
   cadence change and no hold needed.
5. Largest c5-cal-voids cause: of 186 voids in 302 graded, 152 are "superseded" (closed by design, already left out by
   FORWARD_CLOSED_BY_DESIGN) and 34 are "date moved or no close around it", all graded 12-16 to 12-18, before jobs1's
   close-wait fix (12-20): 21 normal stocks graded before the nightly closes, 13 new X-suffix split tickers (ARCX, COHX,
   ...) with no stored closes. Since 12-20: 0 voids of 87 closed. No code change; past rows not re-scored.
6. Inputs of the bet cards' own chance: weather stations (KMDW, KMIA, KAUS, KBOS, KDCA, KLAX, KNYC), coordinates,
   standard-time day boundaries and the NWS grid day all checked correct. The fault found is refused inputs: the model
   silently fell back to uncorrected or empty (upgrades 3 to 8). Props lines: the walk is fine but costly (upgrade 11);
   no stale-line fault found. Model, registered tests and the "or below" calibration (said 7.2%, happened 4.1%) untouched.
7. Standing data check and audit1 families at 06:30Z: 0 new, 11 standing, all known. Better since 12-21: closes-gaps
   232 to 1 (SENEB), closes-vs-screen 74 to 4, screen-ret1 115 to 4. Unchanged and known: universe-impossible 2,207
   (Marketstack $0.0001 OTC rows), div-event-yield 113, ms-splits-vs-adjustments, f-scan-returns 15 (EMBJ ret20 -75%
   against -1.6% from the closes: a scan-side split, datacheck2's item), dropped-days 559 judged / 553 on the line.

## Dry-run routes after deploy (read-only, in the database window, with the cron secret)

- `GET /api/health?detail=1`: Kalshi `waitingOnUs` equals the grading backlog rows less those "latest close ahead";
  network rows: api.open-meteo.com page-function requests fall from about 392 a day toward under 100, previous-runs
  likewise, refusals fall; api.weather.gov page-function requests fall from 924; Kalshi "other" falls by several
  hundred a day.
- `GET /api/jobs?bets=grading-backlog`: every row listed "on us" has its latest close at least two hours past.
- `GET /api/health/daily?stored=1` (next stored copy): the feed-stores item no longer names model-worldbank,
  model-owid or the other weekly model sources.
- `GET /api/collect?only=audit1&family=rates`: `check.mismatches` should be `[]`; `check.drift.cellsMoved` small
  (the kept table is at most six hours old); a non-empty mismatches list is a formula fault, both values named.
- `GET /api/collect?only=audit1&family=header&s=CCL,AAPL,NVDA,BRK-B,XOM` (audit13's): no mismatches.
- kv `weather-board-inputs` present with per-city kept forecast/misses/events/nws, and `cool` empty except after a refusal.
- New weather crowd rows in estimates carry `forecastAt` and `correctionAt`.

## Owner questions

1. The weather forward record paused itself after an Open-Meteo 429 (hold left in place). The board now keeps its
   inputs and cools off on a refusal. Should the forward record be cleared to run again once the board's refusals are
   near zero, or stay paused?
2. The collector lanes (audit13's question) are still pending; several daily-check steps are skipped for time.

## Not verified

- Live effect of every change: nothing here is deployed. Request falls are estimates from the read counts.
- The health query's run time after upgrade 2 was not measured live (db-explain after deploy).
- That Kalshi's markets list honours limit=1000 for props series: it does for the maker walk's series; if it caps
  lower the walk still completes through cursors, just with more pages.
- Tests: the touched tests and the greps-a-changed-file tests pass normally and with the clock ahead (counts in the
  hand-back). No full typecheck, build or npm test.

## Ranked next-round list

1. Recompute routes for the bet panel numbers (edge, fee-adjusted value) and the edge page inputs, on the rates route's pattern.
2. Read dayByPath after audit13 deploys and cut the largest named Kalshi "other" path.
3. Run the header and rates routes live; investigate any mismatch.
4. Universe-impossible 2,207 Marketstack $0.0001 rows: keep them out of every listing figure at read time.
5. EMBJ-type scan ret20 faults: find the scan's split basis (datacheck2's item, 15 rows).
6. Weather: after a week of kept inputs, compare first-day Brier of ours (0.1255) against price (0.1001) on rows with
   fresh versus kept forecasts (record only; no model change without a registered test).
7. "or below" weather buckets said 7.2% and happened 4.1%: a registered recalibration test, if the owner wants one.

## Skipped as low value

- Softening the FX "late" alarm off-hours: not done; alarms are not weakened.
- google_news_cache 92% dead rows: vacuum runs; size is small.
- Unused marketstack_tickers indexes (5.7 MB): drop only with the integrator's migration round.
- ms-eod-impossible 17,094 to 19,691: known, left by audit1; read-time filtered.

## Changelog lines (for the integrator; changelog.ts untouched)

- fix: The weather cards keep their station correction when the forecast service refuses, so their chance no longer falls back to the uncorrected model.
- fix: The weather board keeps its forecast for an hour and backs off for half an hour when refused, so fewer cards go blank.
- data: The weather board asks the forecast, exchange and Weather Service a few thousand fewer times a day.
- data: Each weather record row now shows when its forecast and correction were read.
- fix: The health page counts a bet as waiting on the site's grading only once its last close has passed, as the grader does.
- fix: The daily check no longer calls the weekly World Bank and Our World in Data sources stale.
- data: A new check recomputes the bet cards' base rates from the settled record and names any mismatch.
- data: The player-props board reads the exchange in about a fifth of the requests and no longer cuts a large slate short.
