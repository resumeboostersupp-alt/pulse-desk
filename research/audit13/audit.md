# audit13: audit track round 2 of 5 (2026-12-23)

Owner's words: "Audit everything. Data formulas and edges and upgrade any weakenesses", five times, with meaningful
upgrades each time. This round starts from research/audit12/audit.md ("Next round, ranked") and edges.md. Reads were
taken through the site's read-only routes at 05:00Z on 2026-12-23 (/api/health?detail=1, /api/health/daily?stored=1,
the database audit and /api/feeds). Nothing was written to the store, no outside host was asked from this Mac, no
lane was switched on, no request rate was raised, and no scored entry, verdict or pass bar was touched.

## The upgrades (13), before and after

| # | What the owner can now trust | Before (evidence) | After (evidence) |
|---|---|---|---|
| 1 | The crowd record's Kalshi grading reaches every past-due row, not only the oldest 60 tickers | One GET /markets/{ticker} per ticker, 60 a run over the oldest 400 rows: the step took a median 24 s (7,660 s over 341 runs, the slowest step of the week) and its note read "crowd graded 0 (24 s)"; 156 crowd rows past due by more than 3 days | One list read per 60 tickers (`/markets?tickers=…`), up to 300 tickers over the oldest 1,500 rows: at most 5 requests a run instead of 60, under the same pacer and cooling-off rules (grading.test.ts, events.test.ts) |
| 2 | About 2,800 of Kalshi's 6,202 daily "other" requests are gone, and the rest can be named | 6,202 of 7,325 Kalshi requests a day were labelled "other"; the crowd grader alone sent about 60 x 48 runs = 2,880 of them, unlabelled | The crowd and props graders' reads are labelled "grading", and health now lists the 15 busiest request shapes a day (`dayByPath`, e.g. "other /markets/*"), so the remaining "other" can be cut by name next round |
| 3 | The two props graders no longer fail a whole run on one bad ticker, and use one request per run | One request per ticker (40 a run); a 404 for one ticker threw and failed the run ("props-book grading failed" in 5 runs) | One list read per 40 tickers; a ticker missing from Kalshi's reply is marked checked and waits; a 429 gives a partial note, not a failure (bets12.test.ts, props-context.test.ts) |
| 4 | Kalshi fee lookups for the gap pass no longer re-ask series the site already stored | kalshiRates asked Kalshi for every series on each cold start, though the fees sit in kv "kalshi-series-fees" | Fees are seeded from the store at most once an hour and only unknown series are asked (grading.test.ts: of two series, only the one not stored is asked) |
| 5 | A bet waiting on our grading for weeks is graded before newer ones | The due queue ordered by when it was last asked, then newest close first: a backlog of old bets starved behind each day's new closes (76 bets on us at audit12) | The 100 longest-overdue bets per venue go first, oldest close first; the rest keep the old order (grading.test.ts "late first"; bets-grade.test.ts) |
| 6 | The owner can list every bet health counts as "on us", and why it is still waiting | Only a count on the health chip; health counts a bet by its EARLIEST past close while the grader waits for its LATEST, so a bet with a later leg ahead read as "on us" | GET /api/jobs?bets=grading-backlog lists each bet with earliest, latest and live close, its check memory, and a state: "in the queue", "waits its recheck" or "latest close ahead" (grading.test.ts) |
| 7 | The collector has about 20 more seconds a run for the steps that were skipped for time | The crowd step's ceiling was 40 s and it used a median 24 s; 190 of 341 runs (55.7%) skipped steps for time | Ceiling 20 s in the collector budget and the grade lane (collector-budget.ts, jobs/lanes.ts); with upgrade 1 the step needs a few seconds; lanes.test.ts and collector-budget.test.ts pass |
| 8 | An earnings date up to about four months ahead is on the calendar (CCL's March report) | Alpha Vantage's 3-month calendar, kept 92 days: CCL's late-March date was never stored, so the header said none was ahead | The 6-month calendar (still one request a day), kept 120 days: a date 95 days ahead is stored and the header reads "in 95 days (expected)"; 150 days is still left out (data.test.ts, unlock.test.ts) |
| 9 | Six forward records go amber when they stop, instead of reading green for weeks | options-card-day, unusual-cluster-day, revgrowth-est, cheap-growth-e and exam had no cadence: 14 to 19 days without a row read green | Each has a cadence (100 h, 100 h, 21 d, 14 d, 14 d, 8 d) and the four fed only by api.nasdaq.com name that refused host (data.test.ts) |
| 10 | Weeks of drivers-day, explosive-board-day and opt-base records are no longer called all void | 4/4, 4/4 and 5/5 rows in the last week counted as voided: their graders write a whole-day outcome with no hit, which the daily check read as a void | Those three kinds count as graded unless the outcome says gaveUp or noPrice (data.test.ts, against the real SQL in PGLite) |
| 11 | A class share's catalyst event (BRK.B) is graded from its stored close; the c5-cal voids can be traced | 34 of 142 c5-cal rows voided; the grader looked up closes under "BRK.B" while closes are stored under Yahoo's "BRK-B" | The grader reads both spellings, preferring the exact one; a new audit1 check "c5-cal-voids" splits the last 30 days' voids by cause (dash spelling, no closes, a close missing beside the date) with examples (data.test.ts, audit1.test.ts) |
| 12 | The daily check's "75 kept-copy feeds stale" names the feeds that actually stopped | "423 kept-copy feeds: 75 with no figures read inside their own max age (model-worldbank, model-owid, coin-daily:FIDA, coin-daily:ALLO, …)": most were single-coin page copies that are read only when someone opens that coin | Copies of one item's page with no rule of their own are counted apart ("N single-item copies not refreshed for 7 days"); a named feed past its max age still turns it amber (data.test.ts) |
| 13 | The ticker header's figures are checked against plain SQL over the same stored closes | No check that the header's price, change, 52-week range, volume, 30-day average and year-to-date match the stored rows | /api/collect?only=audit1&family=header&s=… recomputes them two ways and names any mismatch with both values (formulas.test.ts: a 300-session history with a split and a missing volume, a 40-session one, and a stock with none all agree) |

## Each brief item's result

1. Kalshi grading backlog: done (upgrades 1-6). At 05:00Z the 76 bets on us had cleared on their own ("No Kalshi bet
   waits on this site's grading; 10,527 graded in the last day; 1,188 wait on Kalshi"); the cause of the earlier
   pile-up was the queue's order (upgrade 5) plus health's earliest-close rule (upgrade 6, exposed, not changed). The
   156 crowd rows were never reached because the crowd grader read only the oldest 60 tickers a run, one request
   each, and its reads failed together on a Kalshi pause (upgrade 1). The "other" share: the crowd grader's ~2,880 a
   day is now "grading"; the rest is named by `dayByPath` after deploy. Cooling-off respected; no rate raised.
2. Formulas section B: partly done. The ticker header is recomputed (upgrade 13). The bet panel, outside-view rungs
   and edge-page inputs are not: each reads live exchange state and its own stores, and a fair recompute needs one
   module per page; deferred to round 3 with the header route as the pattern.
3. Earnings calendar ~100 days: done (upgrade 8).
4. Collector step budgets: measured (190 of 341 runs starved; top skipped steps: nass quick stats 117, market wide
   feeds 113, feature store 92, features 92, warm exchange and stock feeds 89 each, macro vintages 85). Fixed in part:
   20 s a run freed from the crowd step (upgrade 7). Proposal (owner): see Owner questions.
5. Cadence and source check for five records: done (upgrade 9), with cheap-growth-g added (same source).
6. All-void weeks and c5-cal: done (upgrades 10, 11). Nothing re-scored; past rows keep their stored outcome and
   read correctly because the change is in how the check counts.
7. DOL claims time limit: investigated, no change. SECTION_TIMEOUT_MS is 9,000 ms against fetchClaims' own 8 s abort,
   and the section's fence (2 x 9 s + 1 s) covers DOL then FRED in turn. audit12's premise (a limit shorter than the
   read) does not reproduce. DOL now answers 403 and the reader is paused, so there is nothing to time.
8. The 75 kept-copy feeds: done (upgrade 12). The named feeds still stale after the split (model-worldbank and
   model-owid at 40 days, among others) are listed by the check itself after deploy.

## Dry-run routes after deploy (read-only, in the database window, with the cron secret)

- `GET /api/jobs?bets=grading-backlog` (optional `&venue=kalshi&limit=50`): `{ ok: true, counts: {…}, rows: [...] }`.
  Expect few rows; any "latest close ahead" row is a bet health counts as on us that the grader rightly waits on.
- `GET /api/health?detail=1`: `bets.picture.requests.kalshi.dayByShare.grading` rises and `other` falls by about
  2,800 a day within a day; `dayByPath` lists shapes such as "grading /markets?tickers". The collector note's crowd
  step reads "crowd graded N (about 2 s)" instead of 24 s.
- `GET /api/collect?only=audit1&family=ledger`: a "c5-cal-voids" check with its causes and examples.
- `GET /api/collect?only=audit1&family=header&s=CCL,AAPL,NVDA,BRK-B,XOM`: `mismatches: 0`; any non-zero names the
  figure with both values.
- `GET /api/health/daily?stored=1`: options-card-day, unusual-cluster-day, cheap-growth-e and exam amber (the first
  three naming api.nasdaq.com); drivers-day, explosive-board-day and opt-base with no voids; feed-stores naming only
  named feeds.

## Owner questions

1. Collector lanes (item 4): the live health reads "Lanes are off: the single collector runs every step." In the
   week read, 190 of 341 runs (55.7%) skipped steps for time; the run median is 179 s, p90 190 s, max 266 s. The
   slowest steps by total were the crowd grading (7,660 s, now cut to about 2 s a run), page answers (6,193 s),
   small deals (5,021 s), SEC figures (4,896 s) and the warm feeds (3,585 s). With the 20 s freed here the single
   collector still cannot run the skipped steps (nass quick stats skipped 117 times, market wide feeds 113, the
   feature store 92, warm exchange and stock feeds 89 each). Switching the five lanes on gives each window about five
   times the time (jobs/lanes.ts). Yes or no to switching lanes on? Not done here.
2. api.nasdaq.com has refused since 2026-12-08 and five records now read amber because of it. Keep them held, or
   retire them?

## Not verified

- No deploy: every after-figure above is from tests in in-memory Postgres, not the live site.
- Kalshi's `tickers=` list filter is used the same way the site's lists already use it; the 60-ticker batch size is
  under Kalshi's documented limit but not tried live from here (Kalshi is refused from this Mac).
- The size of the remaining "other" share by endpoint is unknown until `dayByPath` has a day of counts.

## Ranked next-round list

1. Cut the remaining Kalshi "other" requests by name from `dayByPath` (likely the live and gap passes' per-market reads).
2. Formulas section B, the rest: bet panel, outside-view rungs and edge-page inputs, on the header route's pattern.
3. Health's "on us" rule: count by the latest close (as the grader does), once the backlog route shows how many bets
   differ.
4. The lane proposal above, if the owner says yes; then re-measure starved runs.
5. The named stale feeds left after upgrade 12 (World Bank and OWID at 40 days).
6. c5-cal causes from the new check: fix the next largest cause.

## Skipped as low value

- Re-tuning RECHECK_HOURS: the late-first order fixes the starvation without changing how often a bet is asked.
- The DOL claims limit (item 7): the premise does not reproduce and the source is refused.

## Changelog lines (for the integrator; changelog.ts untouched)

- fix: The crowd record's Kalshi bets are graded in batches, so past-due rows are reached in a few runs instead of
  never, and the step takes about 2 seconds instead of 24.
- fix: The props graders no longer fail a whole run on one ticker Kalshi does not list; that ticker waits.
- fix: Bets waiting longest on the site's grading are graded first.
- feature: The site can list every bet it counts as waiting on its own grading, with why it is still waiting.
- data: The site's Kalshi request counts now name the busiest kinds of request, and grading reads are counted as grading.
- data: Earnings dates are read six months ahead and kept 120 days, so a report about four months out shows on the header.
- fix: Five forward records that stopped turn amber on the daily check and name the source that refused them.
- fix: Drivers, Explosive board and options-base day records are no longer counted as voided.
- fix: Catalyst events for class shares such as BRK.B are graded from their stored closes.
- fix: The daily check's stale-feed count no longer counts coin pages nobody opened as stopped feeds.
- data: A new check recomputes the ticker header's figures from the stored closes and names any mismatch.
