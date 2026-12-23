# audit15: data, formulas and edges (audit track round 4 of 20)

Read 2026-12-23 07:01Z and 07:32Z through the site's read-only routes (deployed build before audit14: audit13's
header route and dayByPath live, audit14's rates route live). No model, registered test, pass bar or verdict was
changed; nothing in the register was added or re-scored; no hold was lifted; lanes mode was not touched; no outside
host was asked from this Mac. Every test run this round ran under scripts/no-real-fetch.mjs (any request to a host
other than this machine throws).

What the owner can now trust, in one sentence: the bet cards' record and break-even are checked against the
exchanges' published fees by a second computation, the edge page is checked against its results files, the
collector's outside record stops spending about two thirds of its Kalshi requests on figures it never uses, the
health page's "waiting on us" figure is checked against the grading queue, listings stop showing $0.0001 placeholder
closes as prices, and no test can reach a real host from a builder's Mac without failing.

## The upgrades (10), by part, before and after

| # | Part | Upgrade | Before | After (evidence) |
|---|------|---------|--------|------------------|
| 1 | Data | Every-stock listings leave out a stored close of $0.001 or less (universe-wide.ts PLACEHOLDER_CLOSE), with the reason in the row, and a placeholder previous close is no base for a day change | universe-impossible: 2,207 of 33,396 listings at 07:32Z (CGAM, CNGT, ... at $0.0001, Marketstack OTC); the directory showed them as prices, the price filter's low end was full of them, and a real close after one read as a 249,900% day change | audit15 data test: SHELL ($0.0001) has no price and says why; PENNY ($0.0015) and AAPL unchanged; JUMPS ($0.25 after a $0.0001 close) has no day change; maxPrice 0.01 returns PENNY only; the stored row is kept, so the standing check still counts it |
| 2 | Data | Server functions return their plain sentence as "unavailable" and log the error's text on the server (plain-unavailable.ts) | 83 `unavailable: error.message` returns in 61 server-function files changed (tabs34's fault 1): the hover title could carry a raw database or network error naming a table, column or host | 0 left outside the 13 files listed by name (other builders' this round, and the four status readers whose detail the Site status page shows the owner on purpose); a repo test fails on a new one; the log line keeps the detail |
| 3 | Grading | The collector's outside record reads a Kalshi question with one request, not three (bet-detail.server.ts: the month of candles and the book only for a person opening it) | dayByPath 07:10Z, Kalshi "other": orderbook 32, tickers 30, candlesticks 20 of 156 counted; markOutside reads 10 Kalshi questions a run, each a tickers read plus candles plus the book, and uses only the quotes, rules and close | audit15 grading test: the collector path asks ["/markets"] only (before the change the same test read three paths); a page open still reads all three. Expected: up to about 1,340 fewer Kalshi "other" requests a day (67 runs x 10 questions x 2) |
| 4 | Grading | The backlog route reads health's own "waiting on us" figure beside its rows, by health's own SQL (bets-health.server.ts waitingSql, exported), and says per exchange whether they agree | Nothing tied the two together; audit14 found them on different rules (earliest against latest close) only by reading code | Each exchange's counts carry `health: { waitingOnUs, expected, agrees }`; test: 3 rows, 1 "latest close ahead", health 2, agrees; a planted 3 reads agrees false; an exchange only health counts gets a row. Live 07:32Z: both 0 (no Kalshi or Polymarket bet waits on us; 10,699 and 2,233 graded in the last day) |
| 5 | Formulas | Recompute route for the bet cards' "record at this price": `?only=audit1&family=value` (audit15/value-recompute.ts) | The record figures (sides, share won, paid with the fee, result after the fee, per exchange and band) had one computation (recordCells) | Plain SQL with Kalshi's published fee (the order's fee rounded up to the cent, 100 contracts, the series rate or 0.07) and Polymarket's rate x c x (1 - c) (listed rate, 0, or the 5% ceiling), banded as the cards band; mismatches named with both values; the kept record (kv bet-value-record) compared apart as drift. Test on stored rows (2c and 98c edges, a series at half rate, a listed rate of 0, a one-sided quote): 0 mismatches; a planted one-cent error is named |
| 6 | Formulas | The same route checks the break-even (cost plus fee) of the 2,000 most traded stored quotes both ways | The cards' break-even (marketPick: ask + feePerShare) had no second computation | 13 of 13 sides agree in the test (both sides of 7 quotes, less a No that costs a dollar); a half-cent difference is named |
| 7 | Edges/records | The edge page's inputs are rebuilt in a test from today's results files and register (scripts/edge-ledger.mjs build, no network) and compared row by row | The page's lines, verdicts and false-discovery family were checked only for the first register entry's verdict | Fresh build equals the page for every row and for the family (214 cells, 13 tests, 1 BH survivor); the two rows recomputed from caches only the generating machine holds are set aside when those caches are absent (they then read "not recomputed") |
| 8 | Edges/records | Repo-wide test hygiene guard: scripts/fetch-guard.test.mjs fails when a new src test imports an outside reader (a module calling fetch) and installs no fake network | audit14's 429 test may have reached Kalshi from this Mac; nothing stopped the next one | 931 tests scanned in about 0.5 s; 50 that do not stub fetch on 2026-12-23 (tabs34's new test among them) are listed by name and the list may only shrink; the rule is tested on made-up files |
| 9 | Edges/records | scripts/no-real-fetch.mjs: a preload that makes any request to a host other than this machine throw, naming the host | A test that forgot its fake network sent real requests | The audit15 suite's children run under it; any builder can run tests with NODE_OPTIONS="--import ./scripts/no-real-fetch.mjs"; test: example.invalid is refused without being sent |
| 10 | Formulas | Live recompute runs, in the 07:32Z window | audit14 could not run the header route (not deployed) | header (CCL, AAPL, NVDA, BRK-B, XOM, 273-274 sessions each): 0 mismatches; rates: 0 mismatches over 110,022 record rows and 10,292 cells, kept table 4 h old with 100 cells moved over a point (largest KXNBA2DPROT band 5, kept 1.00, fresh 0.60: age, not a fault); f-scan-returns 0 of 27,119 (datacheck2's split-basis fix is live; EMBJ no longer flagged) |

## Each brief item's result

1. Formulas: bet panel numbers (upgrades 5, 6) and edge page inputs (7) done; header and rates run live with no
   mismatch (10). Nothing to fix.
2. Grading: dayByPath read (156 "other" requests counted since it went live): the largest named shapes were the
   collector's outside-record reads (upgrade 3). waitingOnUs == backlog - "latest close ahead" verified live (0 = 0 - 0)
   and now checked by the route itself (upgrade 4).
3. Data: the 2,207 $0.0001 rows (upgrade 1). EMBJ ret20: f-scan-returns is 0 of 27,119 at 07:32Z, so datacheck2's fix
   is live; nothing left. Lanes: see the readout below.
4. Edges/records: records paused by refusals, the weather hold and records off schedule are listed below; no hold
   cleared. Text overstating results: a search of every component for claim words (proven, guaranteed, risk-free,
   locks in, sure) found only hedged uses ("a lead, not proven", "not a proven edge"); nothing changed.
5. tabs34's data fault: done (upgrade 2).
6. Test hygiene: done (upgrades 8, 9); weak1's branch adds conflict-marker, narrow-tsc and zero-rows guards but no
   fetch guard.

## Lanes readout (report only; mode not changed)

- 07:10Z health copy: "Lanes are off". 07:32Z: mode `{ lanes: true, grading: "collector", at: 2026-12-23T07:31:26Z, by: api/jobs }`,
  switched about a minute before the read.
- Per lane (grade, stocks, feeds, bets, house): last null, week runs 0, failed 0, killed 0, withSkips 0. The amber
  "has not run for over 65 minutes" lines are the minute-old switch, not a fault.
- hostLocks: rows 0, requests 0, takeovers 0, timeouts 0, no hosts; no maxWaitMs figure in the health copy yet.
- Shadow: 0 windows compared, readyToSwitch false.
- Baseline to compare next round: 190 of 341 single-collector runs (55.7%) skipped steps for time (audit13).
  Nothing to judge yet; re-read after a day of lane runs.

## Records paused by refusals and their state (daily copy of 2026-12-22 20:00Z; the 12-23 copy was not yet written)

- Weather forecast readers (weather forward record): paused itself after Open-Meteo 429, until a person clears it.
  Left in place (owner question 1). audit14's kept inputs and 30-minute cool-off are now deployed.
- api.nasdaq.com (refused since 2026-12-08), held by a standing refusal in 51 runs a day: grade earnings beat (1 due,
  not graded), cheap growth, growth any, analyst-insider (red: newest row 14 days old, limit 4), options flow.
- news.google.com (429; paused until 2027-01-05): nfl role news, supply shock (both stopped short every run).
- News pipeline feeds (www.nasdaq.com, www.coindesk.com, www.federalregister.gov only): one more try 2026-12-26.
- Kalshi cooling-off: props-book grading 5 and props agree grading 6 "failed" runs on 12-22, before audit13's
  partial-note rule was deployed; expected to read "partial" now.
- Not graded on schedule: crowd, 156 past due by over 3 days (12-22 20:00Z, before audit13's batched grader went live);
  re-read on the next daily copy.

## Dry-run routes after deploy (read-only, in the database window, with the cron secret)

- `GET /api/collect?only=audit1&family=value`: `check.mismatches` `[]` and `check.quotes.mismatches` `[]`;
  `check.rows` about 110,000 (the record rows), `check.cells` about 12 (2 exchanges x 6 bands), `check.quotes.checked`
  up to 4,000; `check.drift.cellsMoved` small (the kept record is at most six hours old). Any mismatch is a formula
  fault with both values.
- `GET /api/jobs?bets=grading-backlog`: each `counts[]` entry carries `health: { waitingOnUs, expected, agrees: true }`.
  With no rows, `counts` lists only an exchange health counts as on us (then agrees false names a rule split).
- `GET /api/health?detail=1`, a day after deploy: Kalshi `dayByShare.other` falls by up to about 1,340 a day; in
  `dayByPath`, "other /markets/*/orderbook" and "other /series/*/markets/*/candlesticks" fall the most; the outside
  record's notes and written marks are unchanged in count.
- The every-stock directory (Every stock tab): the rows of universe-impossible show no price with the line "Its stored
  close is $0.001 or less …"; `GET /api/collect?only=audit1&family=listings` still counts them (2,207).
- Server log: a failed server-function read writes one `[unavailable] <file>: <error>` line.

## Owner questions

1. The weather forward record is still paused after Open-Meteo's 429 (hold left in place, as audit14 asked). With the
   kept inputs and cool-off now live, clear it to run again, or keep it paused?
2. api.nasdaq.com has refused since 2026-12-08; analyst-insider is red and four more steps are held every run. Keep
   holding, or retire those records? (Unchanged from audit13.)

## Not verified

- Live effect of every change: nothing here is deployed. The Kalshi request fall is an estimate from the run count
  and the shapes counted so far (156 "other" requests in dayByPath, a small sample).
- The value route's run time on the live record (110,000 rows): the rates route over the same rows took 3.4 s.
- The 50 tests on the fetch guard's known list were not each checked for whether they really reach a host; all 53
  touched tests ran under the no-real-fetch preload and passed, so none of those did.
- Tests: 53 files (360 tests) pass normally and with the clock ahead (one test, client-errors, failed until its file's
  change was dropped: that block is a status reader); narrow tsc on the 75 changed .ts files clean. No full typecheck,
  build or npm test on this Mac.

## Ranked next-round list, by part

Data
1. The Screener's every-stock rows also carry placeholder closes (screener-every.server.ts; sig1's file this round):
   apply PLACEHOLDER_CLOSE there.
2. The 13 files left with raw unavailable text: sweep them once their builders are done (signals, ratings, screener,
   picks, plays, value).
3. Lanes: after a day of lane runs, per-lane failures, hostLocks takeovers and timeouts, and withSkips against 190/341.
Grading
1. Re-read dayByPath with a full day of counts and cut the next named "other" shape (/markets?series_ticker&cursor and
   /markets?event_ticker, likely the weather and props walks audit14 already cut; confirm).
2. tracked_bets: the backlog route counts their close in "latest close ahead" but health does not; check gradeBets and
   align the one that differs (upgrade 4 will show it as agrees false).
Formulas
1. Run `family=value` live and fix any mismatch.
2. Recompute the cross-exchange gap after fees (pairBest) on the kept gap pairs, the remaining bet panel figure.
Edges/records
1. Shrink the fetch guard's known list: give each of the 50 tests a fake network or the preload.
2. Read the 12-23 daily copy: crowd past-due count after audit13's grader, props graders "partial" instead of failed.
3. The register-wide false-discovery file (2026-12-14, 322 entries) is behind the register (474): a new registered
   run, not a re-score, if the owner wants the edge page's family current.

## Skipped as low value

- Labelling each caller's Kalshi requests by name in the pacer: the shape counts were enough to find the largest one.
- Changing health's "priced" listing counts: monitoring figures are left as they were; only the pages' price changes.
- Re-running the register-wide false-discovery script: that would re-score a registered run.

## Changelog lines

- fix: The every-stock list no longer shows a $0.0001 placeholder close as a price or a day change; it says why the price is left out.
- fix: A page that cannot read its data now shows a plain sentence instead of the raw error; the detail goes to the server log.
- data: The outside-sources record reads each Kalshi question with one request instead of three, so the site asks Kalshi about a thousand fewer times a day.
- data: The grading backlog check now shows whether the health page's "waiting on us" count agrees with the grading queue.
- data: A new check recomputes the bet cards' record at each price and their break-even with the exchanges' published fees and names any mismatch.
- data: The edge page's verdicts and lines are now checked against a fresh build from the results files.
- fix: Tests can no longer reach a real outside host from a builder's machine without failing.
