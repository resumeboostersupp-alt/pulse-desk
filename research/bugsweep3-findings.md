# Bug sweep, round 3: findings (2026-12-08 night / 2026-12-09 UTC)

Base: `a350106` (picks), rebased onto the newest origin/main before export. Live build crawled: `a350106`.

How it was done:
- One crawl of the live site: every tab at 1440 px dark and 390 px light (88 page loads, one at a time), recording
  console errors, failed requests, sideways overflow, anchors with no target, and the display-audit checks.
- `/api/health?detail=1` read at 01:34 and 02:13 UTC; the Track record page read once for the last six run logs
  (the public pages show six runs, about 1.5 hours; a 48-hour read needs the cron secret, which this sweep did not use).
- Code read of the 2026-12-08 modules (three read-only reviewers; every fix below was re-traced before it was made).
- Not done: the full suite under `TZ=UTC` / `TZ=America/Los_Angeles` and a month-end clock. The machine's load average
  was 24 to 35 from other builders' runs, and the rule is one test run at a time. The touched test files were run.

Severity counts: critical 1, high 9, medium 14, low 10. Fixed here: 16. Left with the fix described: 18.

## A. Fixed in this patch

| # | Sev | Where | What was wrong, and the evidence | Fix | Test |
|---|-----|-------|----------------------------------|-----|------|
| A1 | high | `src/lib/health.ts`, `src/routes/api/health.ts`, `src/lib/collector-budget.ts`, `src/lib/feed-chip.ts`, `src/lib/health-daily.ts`, `desk.tsx` run list | `/api/health` 503 and the header's "1 check failing" around the clock. All six runs read (23:45 to 01:16 UTC) were stored `ok=false`; every failed note was an api.nasdaq.com refusal (cheap growth figures, growth any, analyst-insider, options flow; explosive board until the movers deploy). No new failure was hidden, but one would have changed nothing. | `splitFailures()` separates a failed note that names a gated host (standing refusal) from any other failed note (new). Only new failures fail the `steps` check; standing ones are a separate always-ok check `standing-refusals`, shown amber in the header list, on the Track record run list ("no new failure (4 steps held by a standing refusal)") and in the daily check. A note with a real failure beside a refusal is still new. | `collector-budget.test.ts` (3), `health.test.ts` (2), `feed-chip.test.ts` (1), `health-daily.test.ts` (1) |
| A2 | critical (registered record `2026-12-07-crypto-drivers-forward`) | `src/lib/crypto-drivers.server.ts` `gradeCoinDrivers` | A read that was not answered (Coinbase paused, or the pass out of time) came back as "no candles" and the row was still moved to its next horizon. Live: "118 rows over 2 days, graded 1d 19" at 01:16 UTC 12-09, when about 62 one-day prices were due. The rest would not be asked for six days, and one more cut pass then gives the horizon up for good. | A row is judged only when every read it needs was answered; the loop stops when the host is paused or time is up; prices already kept are not asked again; rows an earlier pass moved on without a price are picked up again (`missedHorizon`). The grading rule (first hourly open at or after the time, within 2 hours; given up after 3 days with no candle) is unchanged. | `crypto-drivers.server.test.ts` (2 new) |
| A3 | medium | same file, `collectCoinDriversDay` | With Coinbase paused at the day's first pass, every coin was skipped and the kept strip was replaced by an empty one: no driver chips on the Crypto tab or Explosive coin rows. Live now: every run since 00:10 UTC says "nothing formed for BTC, ETH, … ; paused: api.exchange.coinbase.com". | The strip starts over only when a coin of the new day is formed. | `crypto-drivers.server.test.ts` |
| A4 | high | `src/lib/explosive4.server.ts`, `explosive4.ts` | The stock list of "Most likely to move big" is rebuilt every run from the board's stage, which starts each session with no charts: empty, then partial with no note, for the hours the board takes; empty for a whole session if the listing fails. | `stocksToKeep()`: the last finished list stays, with a note naming its session, until the board finishes the new one. The forward record is untouched (it was already written only from a finished session). | `explosive4.test.ts` |
| A5 | medium | `src/components/accuracy-charts.tsx` | 238 dots on "How the model works" linked to `#<test id>`; entries have been `#test-<id>` since UI round 4. Crawl: 238 anchors with no target on the model tab at both widths. | Link through `testAnchor()`. | live check |
| A6 | medium | `explosive-assets.tsx` (3), `explosive-v2.tsx`, `after-hours.tsx`, `family-badge.tsx` (4) | Colour classes the theme does not define (`text-foreground`, `text-text`, `bg-background/90`, `text-muted-foreground`): Tailwind writes no rule, so the bold labels were plain grey and the badge had no background. | Theme classes; new `theme-classes.test.ts` reads the tokens from `styles.css` and fails on any colour class that is neither a token nor a Tailwind palette colour. Verified it flags the old files. | `theme-classes.test.ts` |
| A7 | low | display-audit leftovers | Signed or coloured zeros seen in the crawl: futures premium table "-0.0%" (`free-sweep-2.tsx`, also `free-sweep.tsx`), crypto developer "+0%" and sector tile "−0.0%" (`crypto-dev.tsx`), Polymarket "week +0 pts" / "week −0 pts" (`polymarket-history.tsx`), "gap after fees +0.0¢" (`bet-board.tsx`), "▶ +0.0% vs prior qtr" (`cash-pile.ts`), collector note "put/call +0" (`sentiment-gauges.server.ts`), coloured "0.0%" on Screener, Volume spikes, Under $10 price lines and the $1K challenge tables. | Shared `fmtSigned` / `toneOfText` at each site. | `cash-pile.test.ts`; live re-run of `scripts/display-audit.mjs` |
| A8 | low | `src/lib/earnings-outlook.server.ts` | The run log line "0 due, 0 graded; 0 graded in all (0 beat), 13 waiting" names no step. And once one of those 13 is past due the step would delete a kept copy and report "stopped: the source is paused" on every run, a NEW failure by its words (the reader's host is gated). | Note named "grade earnings beat: …"; with the host gated nothing is deleted and the note names the host, so it is a standing refusal. | `collector-budget.test.ts` |
| A9 | medium | `src/lib/collector-budget.ts` `noteState` | "warm feeds partial: 1 of 4 due jobs read; 3 wait for the next run" and "db upkeep waits its turn (too little time left in this run)" were classed ok because "wait" was tested first. A starved warm lane never showed. | "partial" and "too little time" are degraded even with "wait" in the note. | `collector-budget.test.ts` |
| A10 | medium | `package.json` "test" | `src/lib/feed-freshness.test.ts` and `src/lib/price-quality.test.ts` (13 tests) were never on the list `npm test` runs. | Added; new `test-list.test.ts` fails when a `src` test file is not listed (one file is left out by name: `exploder-forward.study.test.ts`, a one-minute study). | `test-list.test.ts` |

## B. Found, not fixed (fix described)

### Records and grading (reported, not edited: these change how a registered record is graded, or sit in files another builder holds)

| # | Sev | Where | What | Fix |
|---|-----|-------|------|-----|
| B1 | high | `src/lib/swing.server.ts:319-321`, `swing2.server.ts:326-328` | A session is closed as graded as soon as any one row grades; rows whose window is not covered yet (a short scan, SPY missing) are counted "no close" for good. The loss is not random: full-window rows drop out, early stops and targets stay. Nothing is graded yet (live: "swing setups graded 0 sessions"). | Close a session only when no row is missing, or after about 5 sessions' grace. Do it before the first grade. |
| B2 | high | same files, `:305-313` / `:313-321` | Both swing graders read `screen_days` closes unadjusted across a split (math3 decision 4, still open). | Grade from `closes_daily` × `adj_factor`, or leave a row ungraded when its window holds a split. |
| B3 | high | `src/lib/explosive4.server.ts:310-344` | The grader keeps no progress between runs: a 150-stock record needs 8 chunks with a 1 s pause each inside at most 12 s, so it can restart from zero every run and block coins and futures behind it. First due about 2026-12-24. A failed chunk is also counted as tried, so its rows end "missing" for good. | Keep the labels and the position in a kv stage (as `gradeExplosiveBoard` does); do not advance on an error. |
| B4 | high | `src/lib/bet-models/reference.server.ts:150-151`, `top-picks.ts` (betsmedia area) | For the fed, econ, weather and sports families the "live" quote is the day's first outside mark (written once a UTC day, kept 26 hours) and `staleQuote` is hard-coded false. A pick can be ranked, and its forward-record cost stored, at a price up to a day old. | Take `bid/ask/seen_at` from the `bets` join `MARKS_SQL` already has; set `staleQuote` from `seen_at`; refuse on quote age in `betRow`. |
| B5 | high | `src/lib/bets.server.ts:409-411` `gradeBets` | Results are only fetched for bets in `bet_marks` or `outside_marks`. Crypto ladder levels priced straight from `bets` get a reference, perhaps a flag and a pick, but can never get a result; picks are voided 30 days after the close. Count in production not verified (needs a database read). | Add `bet_ref_flags` and `bet_refs` to the due list's union. |
| B6 | medium | `top-picks.server.ts:153-158` `PAIRS_SQL`, `reference.server.ts:101-104` `CROSS_SQL` | The best-price table and the cross-venue gap pair quotes with no age condition (rows live two days after last seen), so the stalest pairs sort first. `bet-gap-sql.ts` already guards this. | Add the 12-hour / 7,200-second conditions from `bet-gap-sql.ts`. |
| B7 | medium | `src/lib/nfl-injury.ts:563-565` | `throughWeek` is a league-wide maximum; after Thursday's game is in the file, Sunday teams' rows can be graded "team did not play" for good. | Return null (stay due) for 21 days before deciding a team did not play. |
| B8 | medium | `src/lib/nfl-injury.ts:422-423, 528-538` | Early in the week, rows for week N are written from the week N−1 report. The board says so; the record does not. | Skip non-reserve cases when `reportWeek !== week`. |
| B9 | medium | `src/lib/bet-value.server.ts:50-55`, `bet-value.ts` `driftScore` (betsmedia area) | A one-sided exit read (bid 0) scores as a near-total loss, and a later read with no quote overwrites a good one. | Require a two-sided quote in `LATE_EXIT_SQL`; `sell > 0 && sell < 1`. |
| B10 | medium | `src/lib/revgrowth-forward.server.ts:34-36` | Rows are written from the Nasdaq-fed card copy, frozen since the refusal, and graded from SEC quarters: a row can be written after its outcome is on file, and each company gets at most one row. | Skip a company when SEC already holds the next quarter; writing later quarters from SEC figures is an owner decision. |
| B11 | low | `src/lib/revgrowth-forward.ts:58,61` | A row with no year-ago quarter never closes and is re-read every pass. | Give it the same give-up exit with its own outcome. |

### Collector, feeds and health

| # | Sev | Where | What | Fix |
|---|-----|-------|------|-----|
| B12 | medium | `sec-figures.server.ts` | "sec figures read 4 with figures, 2 without; 3781 due (21 s)": six companies a run, about 3.5 s each; at two runs an hour the first pass takes about two weeks. The kv read of every kept filing's `at` runs before the clock starts. Flagged to revgrowth2 earlier; left to them. | Keep `at`/`ok` in a small index key; start the clock at entry. |
| B13 | medium | `src/lib/store/collect.server.ts:286-315` | The "feature store" step checks its deadline only before its three outside reads, then makes several hundred sequential database calls and saves its pause/day state last. Live it took 1.5 s, so no harm today. | Save state after the reads; batch the writes; check the deadline between parts. |
| B14 | medium | `src/lib/store/pit.ts:88` | A revision written later is given the original release time as `known_at` (look-ahead in the store). Nothing reads `features_daily` yet. | A revision's `known_at` is its fetch time. |
| B15 | medium | data-api.ecb.europa.eu | 44 of 54 requests in 24 hours failed (16 of 19 in the last hour), no refusal. Readers: `outside/central-banks.ts`, `data-quality.server.ts`, `price-audit.server.ts`. NEW; cause not traced (the host was not contacted from here). | Read the reader's error on the server; likely a timeout too short for the SDMX answer. |
| B16 | low | `ledger.server.ts:1178` after hours | Between 6 and 12 s left the budget is 0 and the note reads as a normal pass with "0 of 0 read". | Say "skipped: out of time" under 14 s. |
| B17 | low | `net-meter.ts:157-162` with `no-outside.ts` | After the daily check runs on an instance, fetch is wrapped twice and that instance's requests are counted twice. Not verified live. | Carry the meter's mark onto the no-outside wrapper. |
| B18 | low | `net-tally.server.ts:18` | "Last hour" covers the current hour and the whole one before. | Label it, or compare against the time itself. |
| B19 | low | `polite-fetch.ts`, `feed-cache.server.ts`, `feed-store.server.ts` | Host pacing and holds are kept per fetch wrapper; three wrappers exist, so "one at a time per host" holds only within each. | One exported wrapper. |
| B20 | low | `scripts/macro-snapshot.mjs:18`, `.github/workflows/macro.yml` | Reads `fred.stlouisfed.org/graph/fredgraph.csv` every weekday from the Actions runner; that host is on the refused list ("everywhere"). | Owner decision: move to the keyed API or retire the workflow. |
| B21 | low | `price-adjustments.server.ts:46-63`, `store/alfred.server.ts:114` | A symbol or series that fails for good is retried every run and can block the ones behind it. | Count failures and skip after three. |
| B22 | low | every page | The header's health read logs a console error ("503") on every page while the check is failing. After A1 it answers 200 unless something new fails. | None needed after A1. |
| B23 | low | `swing.server.ts:127-135`, `swing2.server.ts:144` | SPY is read once a session with no retry; one timeout drops two families and that session's round-2 list. | Retry while `swing-spy` lacks the day. |
| B24 | low | `day-listing.server.ts:155-164` | A Yahoo refusal on the gap read is not written to the shared refusal key, and the gap read is not retried that session. | Write the key; set `GAP_KEY` after a batch answers. |
| B25 | low | eslint | 7 errors, none a defect (prefer-const, a BOM regex, a hooks false positive in a test). No hook after an early return was found. | Optional tidy. |
| B26 | low | 38 local "signed" formatters in `src/lib` and `src/components` | Each takes the sign from the raw number, so each can print "+0.0". Only those seen live were changed (A7). | Route them through `fmtSigned` in a later pass; some texts are asserted in tests. |
| B27 | low | Today (fund rule card), Live movers (after hours), Under $10 list rows | Coloured "0.00%" cells still present in sub-components not traced in this round; Under $10 "Short squeeze watch" shows "+34%" in red, which may be deliberate (more short interest). | Use `toneOfText`; owner to say whether rising short interest should be red. |

## C. Known and expected, not bugs (listed once)

- Explosive board, explosive4 stocks, picks "Big movers": empty until the 2026-12-09 session completes on the new
  listing (live: "the listing is not whole: 42 of 3,950 list stocks read").
- Swing round 2 ranking: empty until the nightly scan fills `closes_daily` (live: "daily closes: none stored yet").
- Coin and futures big-move lists: empty until the 12-09 close.
- Revenue growth cards "not estimated yet": until the history run is scored (revgrowth2 landed while this ran).
- Alpha Vantage earnings calendar: off, no key. api.nasdaq.com: gated (0 requests in the last hour at 02:13 UTC).
- en.wikipedia.org: 145 requests in 24 hours, 0 in the last hour: the gate holds since the feeds4 deploy.
- news.google.com: paused 7 days after a 429 (nfl role news, supply shock: "degraded", not failed).
- Still read though on the refused list, an open owner decision: mesonet.agron.iastate.edu (252 a day),
  marketdata.theocc.com (9), cdn.cboe.com (2), data-api.binance.vision (45).
- Coin drivers day 2026-12-08: not written yet because of an old-style Coinbase pause record (a bare time, honoured
  for a day). It lifts during the 12-09 write window (00:05 to 12:00 UTC). Check the run log after 12:00 UTC: if it
  still says "paused", day 12-08 is a gap in the record.
- Daily check ambers `db-kv-growth` for `sec-history:` and `catalysts:`: both families are bounded (one key a stock,
  overwritten) and `retention.ts` already carries a keep rule for each; the stored daily check predates it.

## D. Health check list, before and after

Before (live, 02:13 UTC): `collector` ok, `steps` FAILING, `prices` ok, `scan` ok, `ranking` ok, `bets` ok,
`bets-kalshi` ok, `bets-polymarket` ok. Answer 503.

After this patch, with the same run notes: `steps` ok ("Its last run finished every step it may run."), plus
`standing-refusals` ok ("4 steps are held by a standing refusal (api.nasdaq.com; …): cheap growth, growth any,
analyst-insider, options flow."). Answer 200. Any step that fails for another reason turns `steps` red and is named.

## E. Collector budget

Last six runs took 120 to 205 s of the 270 s a direct call may use (the /api/tick route keeps 75 s back for the
exchanges, leaving 195 s). No step was skipped for time in the six runs read. Longest steps at 01:16: crowd grading
36 s, after hours 24 s, cheap context 24 s, explosive forward 22 s, sec figures 21 s, factor tilts 16 s. The explosive
board, swing round 2 and explosive4 grading are idle today and will add time from 12-09; lanes are still off. The
workflow runs the collector twice an hour (`7,37 * * * *`), not every 15 minutes as several comments say.

## F. Live checks after deploy

1. `/api/health` answers 200 with a `standing-refusals` check; the header chip is no longer "1 check failing" and its
   list shows the amber line. Track record: runs read "no new failure (4 steps held by a standing refusal)".
2. Run log, "grade coin drivers": "N of N due read" with N > 0 on the first pass after deploy (the missed 1-day
   prices), then the tally's "graded 1d" count rises toward the rows written two days before.
3. Crypto tab: driver chips present on coin rows after 00:10 UTC on a day Coinbase is paused (or simply still present
   the morning after deploy).
4. `?tab=model`: tap a dot on the registered-tests chart; the page jumps to that test's entry.
5. Explosive tab, "Most likely to move big": after the 12-09 close, once one session has finished, the stock list
   stays filled through the next evening with the note "This list is from the … session".
6. `node --experimental-strip-types scripts/display-audit.mjs --tabs crypto,futures,polymarket,bets,cheap,screener,spikes,challenge,cryptodev,record`
   reports none of the A7 items (the Track record note changes only for runs after the deploy).
7. Explosive and After hours: the bold labels in the method text read in the brighter text colour.
