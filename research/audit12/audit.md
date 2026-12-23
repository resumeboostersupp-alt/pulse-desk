# audit12, round 1 of 5: data, formulas and edges

Owner 2026-12-22: "Audit everything. Data formulas and edges and upgrade any weakenesses." The owner's photo (CCL, 1D,
2026-12-22 9:17 PM ET) shows: Insider trades "off" (1 insider row with a negative price or a share count at or below
zero), "Next earnings: –", header "3 feeds late", "Health: 13 red", "2 to fix".

Base: refs/remotes/origin/main 75d4d675 (charts3). Reads, all read-only, in the database window, copies outside the
repo: 04:00Z and 04:03Z on 2026-12-23: `/api/health?detail=1`, `/api/health/daily?stored=1`, `/api/collect?only=datacheck`,
`/api/feeds?state=late`, `/api/feeds?state=paused`, `/api/sources?detail=1&quiet=1`,
`/api/collect?only=audit1&family=formulas|fundamentals|bets`. GitHub: run lists and three failed-run logs (Watch, Live
check, Senate PTR). No page was opened, no outside host asked, nothing written to live data, no register entry added or
changed. Failing-first output: research/audit12/failing-first.log.

## The upgrades (10), before and after

| # | Upgrade | Before (evidence) | After (evidence) |
|---|---|---|---|
| 1 | One bad insider row no longer switches the Insider trades card off | CCL card "off": the gate turned every red validity finding into "off" (photo; feature-gate.ts) | The reader leaves out exactly the rows the two row rules count; the card stays on with "Note: the site's data check found 1 insider trades …; that row is left out here". feature-gate.test.ts (5 pass; the new test fails on main: on=false) |
| 2 | The bad insider row can be read | No route lists it (data_status stores only the count) | `/api/collect?only=audit1&family=fundamentals` check `insider-bad-rows` lists each row with accession, shares, price and a cause (zero shares, negative, dated after filing). audit12/checks.test.ts |
| 3 | The Macro tab's EIA sections read "paused", not "late", while EIA refuses | Header "3 feeds late": macro-extra:eia (4 days), macro-extra:stocks (5 days), macro-extra:claims (2 days); EIA's other 4 feeds already "paused" | The EIA price reader reports its 403 so its section pauses; a section skipped for a host pause keeps its copy marked paused for the whole pause. audit12/feeds.test.ts (fails on main: "the EIA host is paused after the price reader's 403") |
| 4 | The dividend-profile check stops flagging payers the reader is not due to re-read | `dividends:div-profile-stale` red: 67 of 2,101 (59 half an hour before, "new"); the bar was 10 days, the reader re-reads payers at 14 | The bar is the reader's own 14 days + 3 days' slack. audit12/checks.test.ts |
| 5 | Kalshi's cooling-off pause makes the crowd step a run cut short, not a new failure | /api/health "3 steps failed in its last run for a new reason: crowd, props-book" (red), the Watch job failed at 01:38Z and 02:08Z (its "Ask again" step) | "crowd 105; partial: Kalshi is cooling off after a refusal; not read this run: …" is degraded. audit12/checks.test.ts (the old words are "failed") |
| 6 | The props-book writer, stopped by the same pause, reads as cut short | "props-book failed: Kalshi is cooling off after a refusal" (the graders were fixed in bets12, the writer was not) | "props-book partial: Kalshi is cooling off, the rest wait for the next run". audit12/checks.test.ts |
| 7 | The ticker header says when the company next reports | CCL "Next earnings: –": the header's chip reads the catalyst index (45 days) through a 30-day list, so a company that had just reported showed a bare dash | The header reads the stored date the list pages read: "Next earnings: none on the calendar ahead (read Dec 20)" or "Next earnings: Wed Mar 26 before open, in 94 days (expected)"; amber when the date was read over 3 days ago. audit12/earnings.test.ts |
| 8 | The earnings date's source line is true | "Nasdaq's per-stock date and earnings calendar" (hover, and the Undervalued column title); Nasdaq refused the site on 2026-12-08 | "the site's catalysts store (Alpha Vantage's earnings calendar since Nasdaq refused the site on 2026-12-08)" |
| 9 | The Senate trades card says up to when "none in a year" is true | "none in a year … No senator's reported trade" with no date, while eFD has refused the reader since 2026-12-15 13:30Z (stuck: "Senate trades: newest row 182 h old") | "… Reports filed after 2026-12-15 are not stored: the Senate's site refused the reader that day and it waits for the owner." audit12/earnings.test.ts |
| 10 | Four dead forward records read amber with the reason, not green | Daily check green: "analyst-target: newest row 14 days old.", big-calls-base, big-calls-event, earnings-beat (no cadence; only source api.nasdaq.com) | Amber: "… its source api.nasdaq.com refused this site on 2026-12-08 … a known refusal, not a new break". audit12/forward.test.ts (green on main) |

## A. Data

### The 13 red items of /api/health (04:00Z) and the 2 of the daily check

| Item | Cause | Fix or owner step |
|---|---|---|
| check:steps (crowd, props-book) | Kalshi's cooling-off pause after a 429 (11 refusals a day at a peak of 0.5 requests a second) was written as "could not be read" / "failed" | Fixed (upgrades 5, 6). Kalshi's refusals themselves: weakness 1 |
| bets:kalshi-grading (76 wait on us, oldest 20 days) | Kalshi graded 10,513 in the last day, so the grader runs; a set of 76 is never reached. Not found this round: the route that would list them does not exist | Next round 1 (a read-only list of the 76 with their last check) |
| daily:kind-analyst-insider | The stored daily result is from 20:00Z on 12-22; datacheck1's fix (amber with the refusal named) landed at 21:00Z | None: clears at the next daily run (13:40Z). Weakness 10 |
| sources:pyth-pro (429 for 9 days) | Pyth Pro refuses the deployed server | Owner: the key or plan |
| sources:eia, sources:eia-retail-fuel (403 since 12-19 04:58Z) | api.eia.gov answers 403 to the deployed server and to the source watch | Owner: check that the EIA key (env name EIA_API_KEY) is still valid; FRED's copy fills the five price series meanwhile |
| sources:ecb, sources:lmarena-dataset | Intermittent (14 of 20 and 10 of 17 checks in trouble); both "ok" at 03:10Z | None in code |
| sources:oecd-sdmx (down 14 days, HTTP 500) | OECD's own outage | None |
| actions:failed:ci (main, 1) | One run at 3:42 PM ET; not read this round | Next round |
| actions:failed:live-check (4) | Run 51215845405: "RED: 2 failing … (522 loads)"; the 03:11Z live check found nothing broken | Not fixed: transient, not identified |
| actions:failed:watch (3) | Watch's "Ask again" step fails whenever /api/health is not 200; at 02:08Z the collector answered "Another collector run is under way" and health was still red for check:steps | Upgrade 5 removes the cause seen |
| datacheck:dividends:div-profile-stale | Check bar (10 days) disagreed with the reader (14 days) | Fixed (upgrade 4) |

The daily check's "2 to fix": kind-analyst-insider (above) and sources watch (the six source alarms above).

### The three late feeds

- macro-extra:eia, last read 2026-12-18 18:29Z, and macro-extra:stocks, 2026-12-18 14:31Z. Cause: api.eia.gov answers 403
  (source watch, since 12-19). The price reader (outside/eia-energy.ts) kept the refusal to itself and returned null, so
  its section never paused; and a section skipped for a host pause wrote nothing, so a copy marked paused on one run read
  "late" a day later. Fixed (upgrade 3). The data still needs EIA to answer: owner step above.
- macro-extra:claims, last read 2026-12-20 23:05Z. Cause: oui.doleta.gov did not answer for two days (no stop status,
  so no pause), then answered 403 from 2026-12-23 01:09Z (source watch, dol-claims). With upgrade 3 the next read that
  gets the 403 pauses it and it stays marked paused. Not switched to FRED: the refusal rule. Weakness 9.

### The insider bad row

The parser (outside/sec-form4.ts) never stores a negative share count or price (it stores null), so the row the rule
finds is a Form 4 line reporting zero shares, a row kept from before that guard, or a trade dated after its filing.
Decision: not a parser bug to patch blind. The card leaves such rows out and says so (upgrade 1); the check stays red in
data status so the row is seen; audit1's `insider-bad-rows` lists it (upgrade 2). **Not verified:** which row it is.
The route that lists it exists only after deploy.

### CCL's missing earnings date

Carnival reports its fiscal fourth quarter in late December. Once that date passes, the catalyst index (kv
catalysts-next) holds no later date: it keeps 45 days, and the earnings calendar is walked 45 days ahead. The header's
chip list is cut to 30 days, so the header showed "–" as if the date were missing. Fixed in the header (upgrade 7). It
now says "none on the calendar ahead (read <day>)". Showing the March date needs the calendar walked further: next round 3.

### Freshness of every feed the ticker page shows (04:00Z)

| Feed | State |
|---|---|
| Closes | fresh; newest stored session 1 day old (limit 5) |
| Intraday | fresh; newest stored price 23 minutes old (limit 90) |
| News | news_items within 2 h |
| Sentiment | sentiment3-day 22 h old (daily) |
| Short interest | settlement 2026-11-30, the newest FINRA period published |
| Senate | **stale since 2026-12-15** (eFD 403, reader held): upgrade 9 says so on the card |
| Insider | Form 4 reads current (SEC); card fixed (upgrade 1) |
| Earnings date | upgrade 7 |
| Options activity | amber: written 23 h ago, one close missed (kv options-board; options flow held by the Nasdaq refusal) |

### Standing data check (04:00Z), unchanged items with known causes

These are amber with causes named:

- div-event-yield 113: real specials, plus spin-offs stored as cash.
- marks-impossible 18: the same rows.
- ms-div-dates 17: Marketstack's declared dates.
- universe-impossible 2,208: OTC closes at $0.0001.
- universe-step 11
- closes-gaps 1: SENEB.
- closes-step-no-cause 16
- closes-vs-screen 4 and screen-ret1 4: MGRT and AIIR copies.
- points-step 1: TON-USD.

f-scan-returns 15 (EMBJ and CBSH) is datacheck2's item 1. Its fix is deployed (75d4d67). The rows are put right by the
06:33Z remeasure, so this is not verified this round.

## B. Formulas

audit1's formulas family at 04:03Z (`/api/collect?only=audit1&family=formulas`) recomputed 13 shown figures from their
stored rows over every row. Mismatches: 0 in each.

| Figure | Rows checked |
|---|---|
| Trailing yield | 1,994 |
| Forward yield | 1,748 |
| Close vs the day's close | 2,068 |
| Close day is a session | 2,068 |
| 5-year and 10-year price return | 1,935 and 1,716 |
| One-year total return | 2,046 |
| Undervalued yield as judged | 1,078 |
| P/E sign and column | 1,619 |
| Undervalued close | 2,304 |
| Best-bets leg cost, leg fee and row cost | 200, 90 and 200 |

The standing check recomputes these from closes_daily, with these results:

| Figure | Disagreements |
|---|---|
| Scan returns | 15, above |
| Day return | 4 |
| 63-session breakout flags | 0 of 27,119 |

Mismatches fixed this round are formula-and-rule mismatches rather than arithmetic:

- The dividend staleness bar against the re-read rule (upgrade 4).
- The header's 30-day earnings list against the 45-day index (upgrade 7).
- The insider tally including rows the check calls impossible (upgrade 1). The card's sum of shares × price no longer
  takes a row the check rejects.

**Not done:** the brief's 25 figures × 5 tickers recomputed by hand from stored rows. No read-only route serves the
ticker header's bars, the bet panel or the edge page's inputs, and the chart files are off limits. Next round 2.

## C. Edges

The table of all 468 registered tests with a ledger row is research/audit12/edges.md. Each row gives the verdict (read
through test-ledger.ts verdictFor), the results file, a judge-date hint, and the estimate kinds the entry names with
their daily-check level.

| Verdict | Tests |
|---|---|
| running | 175 |
| did not pass | 109 |
| not yet run | 76 |
| descriptive record | 35 |
| passed in part | 31 |
| passed | 18 |
| void | 13 |
| too few to tell | 10 |
| withdrawn | 1 |

- **Forward records being written** (daily check 2026-12-22T20:00Z): 84 kinds, most written within a day.
- **Dead (no row since the Nasdaq refusal of 2026-12-08):**
  - analyst-insider, analyst-target, big-calls-base, big-calls-event and earnings-beat, all 14 days. The last four read
    green: fixed (upgrade 10).
  - options-card-day (14 days), unusual-cluster-day (15 days), revgrowth-est (14 days), cheap-growth-e (18 days),
    exam (19 days). Each is fed by the options flow or cheap-growth readers that Nasdaq's refusal holds, or written only
    in its season. Not yet given cadences: their sources are not proven to be Nasdaq alone. Next round 5.
- **Graded on schedule, overdue:**
  - crowd: 156 past due by over 3 days, not graded. This is the Kalshi grading backlog (weakness 1). It feeds the bet
    tests that read crowd rows, e.g. 2026-12-02-outside-forward, our-pick-rule, gas-weekly-3day,
    mortgage-treasury-conditional, weather-forward-nbm, bet-outside-view-forward and formulas2-crowd-gap-clustered.
  - props-book: 13. game: 15. props-agree: 6.
- **Voids:** c5-cal voided 34 of 142 graded in the last week. drivers-day voided 4 of 4. explosive-board-day voided 4 of
  4. opt-base voided 5 of 5. These are below the daily check's share-and-count bars, but a whole week voided is worth
  reading: next round 6.
- **Display text that overstated a result, fixed:**
  - The Senate card (upgrade 9).
  - The earnings source line (upgrade 8).
  - Four dead records shown green (upgrade 10).
- **Amended or scored:** nothing. **New tests:** none.

## D. The 10 biggest weaknesses, ranked

1. **Kalshi grading backlog.** 76 closed bets wait on our grading (the oldest closed 20 days ago), and 156 crowd rows are
   past due. Kalshi refuses 11 times a day at a peak of 0.5 requests a second. 6,380 of 7,498 requests a day are
   "other". Plan: a read-only list of the 76 with their last check, and a cut of the "other" share. Not done.
2. **Collector starvation.** About 80 steps read "skipped: out of time" in 8 to 10 runs a day (dividends, data status,
   warm feeds, catalysts, sec filings …). Lanes are off ("the single collector runs every step"). Plan: lanes on (an
   integrator switch, with its shadow readiness), or step budgets measured. Not done.
3. **api.nasdaq.com refused since 2026-12-08.** It holds 5 steps and 9 forward records. This is an owner decision,
   already written down. Upgrade 10 names it.
4. **EIA 403 since 2026-12-19.** Owner: the key. Upgrade 3 labels it.
5. **Senate eFD 403 since 2026-12-15.** The reader is held until a person clears kv senate-refusal. Owner decision.
   Upgrade 9 labels it.
6. **Pyth Pro 429 for 9 days.** Owner: the key or plan.
7. **Earnings dates past 45 days are not stored.** A company that just reported shows none. Plan: walk the earnings
   calendar 100 days for earnings only.
8. **f-scan-returns 15.** Awaiting datacheck2's remeasure. Plan: re-read after 06:33Z.
9. **DOL claims refused (403) since 01:09Z today, after two days of reads that timed out.** The section's fence is
   shorter than the request's own 8 s, so a slow answer drops even the FRED weeks the rule allows beside the
   department's. Plan: fence at least the request time.
10. **A stored daily result is re-read only for pause items.** A forward red fixed by a later deploy stays red on the
    header until 13:40Z. Plan: re-judge forward items against today's gated hosts in reconcileAccepted.

Also seen:

- The database grows 7.5% a day (filing_queue, filing_features).
- 75 kept-copy feeds have no figure inside their max age.

## Dry-run routes after deploy (read-only, in the database window)

| Route | What it should print |
|---|---|
| `GET /api/collect?only=audit1&family=fundamentals` (secret) | `insider-bad-rows` with `bad` ≥ 1 and an example with accession, seq, shares, price and `cause` (expected 'zero shares'; this is the row behind the CCL photo) |
| `GET /api/collect?only=datacheck&checks=dividends` (secret) | `dividends:div-profile-stale` with text "payers whose profile is past its 14-day re-read by more than 3 days" and `bad` near 0 (was 67) |
| `GET /api/feeds?state=paused` | macro-extra:eia and macro-extra:stocks listed as paused after the next macro-extra warm run that meets the pause; macro-extra:claims after its first 403 read. `GET /api/feeds?state=late` without them |
| `GET /api/health?detail=1` | `checks` "steps" ok on a run during a Kalshi cooling-off (the crowd note reads "partial: Kalshi is cooling off …"); `feeds.counts.late` 0 or 1 |
| `GET /api/health/daily?stored=1` after the 13:40Z run | kind-analyst-target, kind-big-calls-base, kind-big-calls-event and kind-earnings-beat amber, naming "api.nasdaq.com refused this site"; kind-analyst-insider amber |

## Owner questions

1. EIA has answered 403 since 2026-12-19: is the EIA key (EIA_API_KEY) still valid? Renewing it is free.
2. Senate eFD refused on 2026-12-15 (403). Clear kv senate-refusal to try once more, or keep it held?
3. Pyth Pro has answered 429 for 9 days: is the plan still active?
4. Lanes are off and about 80 steps are cut short in 8 to 10 runs a day. Switch the lanes on (integrator), or keep the
   single collector?

## Not verified

- Which insider row the rule finds: the listing route exists only after deploy.
- That the header's late count falls. It needs a deployed macro-extra run inside an EIA pause.
- The Kalshi 76: not listed.
- Live-check run 51215845405's two failures and CI main's 3:42 PM failure: not read.
- f-scan-returns after the remeasure.
- No page opened (the live site answers 403 to this Mac).
- No full typecheck: CI runs it.

## Ranked next-round list

1. A read-only list of the Kalshi bets waiting on our grading (the 76, with last check and endpoint), and the cause of
   the "other" share of Kalshi requests.
2. B in full: a read-only route that recomputes the ticker header's key figures, the bet panel's numbers, the outside
   views and the edge page's figures from stored rows for 5 named tickers or markets, with a test per mismatch.
3. Earnings calendar walked 100 days for earnings dates, so the header shows the next quarter's expected date.
4. Collector starvation: step budget measurements per run, then lanes or a cut.
5. Cadences and source hosts for options-card-day, unusual-cluster-day, revgrowth-est, cheap-growth-e and exam, once
   each one's source is proven.
6. Read the weeks where drivers-day, explosive-board-day and opt-base voided every graded row (4 of 4, 4 of 4, 5 of 5),
   and c5-cal's 34 of 142.
7. reconcileAccepted re-judging forward items against today's gated hosts.
8. The DOL claims fence (weakness 9).
9. The 75 kept-copy feeds with no figure inside their max age.

## Skipped as low value

- Splitting the insider "negative" rule into negative and zero-share rules: the card no longer depends on it.
- Changing the Watch workflow's exit: the cause was removed instead.

## Changelog lines (for the integrator; changelog.ts untouched)

- fix: The Insider trades card no longer switches off because one stored row breaks a rule. That row is left out and
  the card says so, so you keep seeing a stock's insider buys and sales.
- data: The site's data check can now list each insider row it rejects, with its filing, so a bad row can be traced to
  its source.
- fix: The Macro tab's EIA sections are counted as paused, not late, while EIA refuses the site. The header's late-feed
  count now means feeds the site failed to keep fresh.
- fix: The dividend-profile check counts a payer as stale only once its 14-day re-read is three days overdue. It no
  longer turns red every half hour for payers that are not yet due.
- fix: When Kalshi asks the site to wait, the crowd record and the props-book writer read as cut short, not failed. The
  health chip and the Watch job no longer fail on every Kalshi pause.
- feature: A stock's header now says when the company next reports, or that no date is on the calendar ahead (with the
  day that was read), instead of a dash.
- fix: The earnings date's source line names Alpha Vantage's calendar, which the site has used since Nasdaq refused it
  on 2026-12-08.
- fix: The Senate trades card says reports filed after 2026-12-15 are not stored while the Senate's site refuses the
  reader. "None in a year" is no longer shown as current.
- fix: Four forward records that have had no row since Nasdaq's refusal now show amber on the daily check, with the
  reason, instead of green.
