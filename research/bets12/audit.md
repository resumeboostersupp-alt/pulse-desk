# bets12 audit: the bet tabs, back end to front end

Builder bets12, branch builder/bets12, base refs/remotes/origin/main (tabs31 merged, 5163138f). Owner 12-22: "Let's continue
upgrading our bet tabs". Reads went through the site's secret-guarded read-only routes only; nothing was asked of Kalshi or
any refused host from this Mac, and the site was not opened in a browser.

**A window slip, stated:** at 16:54-16:59 UTC, before the 17:00 window, six read-only calls ran outside it (`/api/jobs?bets=record`,
`/api/health`, `/api/collect?only=db-audit`, `/api/jobs?nfl=clv`, and `timing=value-board` for both exchanges). The three
`timing=` page reads refused (409, they guard the window). Everything else below was read inside 17:00-17:09 or 17:30-17:39.

## No bets12-a: the NFL exchange closing line was already registered and built

Brief item 4 asked to register bets11 Item 3 before any close is captured. It was done in bets11-b, which is on main:
entry `2026-12-21-bets11-nfl-exchange-closing-line` (registeredAt 2026-12-21T08:51Z, before any close), the capture
(`nfl-data.server.ts captureExchangeCloses`, kv `nfl-exchange-close`) and `/api/jobs?nfl=clv .exchange`. Read 16:54Z: 17
games learnt, one close captured per exchange, 1 joined row in each of the four cells (model/anchored x Kalshi/Polymarket),
closing quote 11-12 minutes before kickoff, 46 (Kalshi) and 39 (Polymarket) rows waiting. Nothing to register; the scorer
(CR1) was not touched. G/(G-1) for the two older NFL entries stays the owner's call.

## Value ranking (done in this order)

1. The props-agree failure's cause (a red /api/health for a refusal the site already handles) and the fix.
2. The likeliest-winner picks: the first list on each exchange tab showed a before-fee hit rate and no tested status.
3. The Kalshi lap: /api/health could not say how far round Kalshi's list is.
4. Coverage and cross-venue pairs: a read so the 50-pair hand check can be done on the live rows.
5. Measured, not changed: server and settle times (visitors are already served kept copies), the weather grader and NCEI.

## Item 1: fresh and right

### The props-agree step that failed "for a new reason": cause found

The collector keeps each run's note in `collector_runs` (7 days, read through `/api/collect?only=db-audit`). The 14:39Z run
of 12-22 (id 2641, via the Watch) says `props agree grading failed: Kalshi 429 (3.1 s)`. Over 7 days the same note appears
4 times; `props-book grading failed: Kalshi is cooling off after a refusal` once; `props-book failed: Kalshi 429` once.

Why: `gradePropsAgree` asked Kalshi (from the deployed server, through the site's queue) about EVERY open unit on EVERY
run, about 3 s and "graded 0" each time, and it runs after the crowd grader's 24 s of Kalshi asks. When Kalshi answered 429,
the throw became "grading failed", and health's step check (collector-budget.ts splitFailures) treats any failed note that
does not name a gated host as a new failure. The next run recovered because Kalshi's pause had ended: that is the "recovered
with no cause" ratings4 saw.

Fix (src/lib/kalshi-grade-pace.ts, used by props-agree.server.ts and props-book-line.server.ts): a unit checked within the
hour is not asked again (the crowd grader's own rule, ledger.server.ts M5); Kalshi's own wait signals (429, the guard's
cooling-off, a full queue) end the run's asking with `props agree graded N; partial: Kalshi asked us to wait (429), the
rest wait for the next run`, which is a step cut short (degraded), not a failure. Any other error still reads "failed". A
long Kalshi refusal still turns health red through its own check (Kalshi's list age, 120 minutes). Settlements, the 14-day
close and every scored figure are unchanged; only when the exchange is asked changes.

Tests (src/lib/bets12.test.ts, in-memory Postgres, fake exchange): the 14:39Z note is a new failure before and the partial
note is not; a 429 part-way keeps what was graded; a unit asked a minute ago is not asked within the hour, and is after it;
"Kalshi 500" still fails; props-book the same.

### Pending verdicts (bets11 Item 4, read again 16:54Z, `/api/jobs?bets=record`)

| Venue | State | n | Under 6 h | 6-24 h | 1-3 d | 3-7 d | Over 7 d | Oldest |
|---|---|---|---|---|---|---|---|---|
| Kalshi | never asked | 276 | 276 | 0 | 0 | 0 | 0 | 2.1 h |
| Kalshi | pending | 64 | 3 | 38 | 22 | 1 | 0 | 77 h (mean 20.9 asks) |
| Polymarket | open | 266 | 258 | 1 | 6 | 1 | 0 | 84 h |
| Polymarket | never asked | 22 | 22 | 0 | 0 | 0 | 0 | 1.9 h |
| Polymarket | pending | 14 | 0 | 3 | 3 | 8 | 0 | 112 h (mean 32.6 asks) |

None missing, none over 7 days. The oldest Polymarket pending are the same markets bets11 named (7869564, 7869565 twice,
7869567) plus 7865142; Polymarket still reports them not final. At this rate 7869565 reaches 7 days on 12-24; what the
void rule then does is for the next read to confirm. Totals: 31,655 written, 10,142 graded, 642 waiting.

### Ages

At 16:54Z both lists' newest rows were 22 minutes old (health). The OLDEST open row was not readable through any route,
so bets12 adds it to `/api/health`'s per-exchange block (`oldestAgeMin`, and `seen: {m30, m120, m1440}`, from the
picture health already builds). bets11's target: Kalshi's oldest about 2.5 h. Not verified until deployed.

## Item 2: fast and steady

Timing reads at 17:00Z (`/api/jobs?timing=kalshi|polymarket|today`), each stage built fresh:

| Stage | Kalshi | Polymarket | What a visitor waits for |
|---|---|---|---|
| questions | 734 ms (one 703 ms read, 50 rows) | 66 ms | memory-only 1-minute copy per server: a cold server pays it |
| record | 1,046 ms (850 ms, 75,852 rows, 8.1 MB) | 376 ms | the kept `page:bet-record-*` (tabs26): a kv read |
| picks, built | 1,132 ms (955 ms, 900 rows) | 140 ms | the kept `page:bet-picks-*`, priced, rebuilt behind the answer from 5 min |
| prices checked | 543 ms | 218 ms | read per visit |
| market board | 1,333 ms (20,000 rows) | 830 ms | read per visit, shared five minutes per server |

The record's and picks' times are the collector's cost behind kept copies (page answers, about 20 s a run), not a visitor's.
The question marks (verdicts on a page of questions) are the slowest Kalshi request a visitor waits for (1,686 ms in
tabs31's check): a cold server builds the whole board (20,000 bets, 75,000 record rows) to find them. Left (below).

Phone heights: kalshi/markets 18,051, bets/markets 18,865, polymarket/markets 16,839 px were tabs29's MarketLine putting the
price and verdict beside the question; tabs31-a (on main) stacks them on a phone. The Kalshi picks list already starts with
three. Re-measure on the next live check.

## Item 3: honest record

Where it already held: every bets verdict badge is drawn beside its record line (bet-verdict.ts recordLine: "tested: <state>"
or "not tested yet: ... a share so far, judged 2027-06-30"), and the event cards print the band's after-fee record and the
site's pick with its test (bet-value.tsx sections 2 and 3).

Where it did not: the likeliest-winner list (bet-picks.tsx), the first list on each exchange tab, said "Picks priced like
this came true N times in 100", a before-fee hit rate with no tested status. Now each pick carries one line from
src/lib/bet-evidence.ts, built by the picks board from the kept value record:
"Untested as an edge: its price-band test is collecting, judged 2027-06-30. Our record: sides priced 90 to 97¢ on Kalshi
Sports made −1.1¢ a share after the fee on 412 settled." (the figures here are the unit test's, not a live read; test 2026-12-08-favourite-longshot-bands-forward; firm wording only
when that test has passed the pick's own cell). A board kept before this change shows the old line, now saying "before the
fee; untested as an edge". Test: no component names a market's pick without a line, and every file that draws a bets verdict
badge prints its record line.

### The Kalshi 91-99¢ maker forward test

Entry 2026-12-08-kalshi-dear-maker-tapes-forward: **n = 0**. No paper order has ever been written; the test ledger says
"not yet run". It is NOT on track: judged at 1,000 trade-through fills in 40 series-days, or on 2027-12-31 (the first and
only grade date); fewer than 300 then is TOO FEW TO TELL. The nearest stored figure, not this test: learn7's
described-only mark-fill study on the same tapes (`/api/jobs?bets=mark-fill`, read 17:30Z) has, for Kalshi 90-98¢ since
2026-12-06, 198 settled fills on 30 markets, 168 of them trade-through, mean −3.3¢ a contract after the fee (t −0.43;
early half −9.8¢, late half +3.7¢). About 10 trade-through fills a day across the 197 quoted markets the tapes cover:
even if the writer started today, 1,000 fills would take about three months, and the test's own rule (91-99¢, at least
24 hours before the close, one order per market per day, H9's series only) takes fewer. Building the writer is left
(below); nothing here grades or re-scores either entry.

## Item 5: coverage and cross-venue pairs

What the lists leave out, by rule (bets.server.ts):
- Kalshi: nothing by category or volume. Every open event, 200 a page, up to 120 pages a refresh; the list comes round in
  parts (99,848 open markets stored at 16:54Z).
- Polymarket: only the 600 events most traded in the last day are read each refresh (12 pages of 50, ordered by 24-hour
  volume). An event outside them is listed only while an earlier read stored it (23,981 open stored). A quiet Polymarket
  question is the class the site does not list.
- The question list's default view hides questions all but decided (sure at 98.5% or more), and its ranked sorts apply
  volume floors; a finished Kalshi game goes last.
- Settled with no verdict: none (the pending table above has no missing row).

Pairs: matched by bets.ts matchKey (every word of question and outcome equal; games and named sides left out). A wrong pair
can only be the same words for a different bet: a different deadline, or rules that differ. New read
`/api/collect?only=bets12-pairs` (window only): pair count, keys, flags (several on one side; closes more than 3 days apart;
prices more than 20 points apart) and a fixed sample of 50 (by md5 of the two ids) for the hand check. **The pair count and
the 50-pair hand check are not done**: the read needs the deploy.

## Item 6: weather questions and NCEI

The forecast-vs-crowd record is settled by settleWeatherForward (weather-forward.server.ts) on the NWS climate report
(api.weather.gov CLI), the report Kalshi settles on. It never reads NCEI, so NCEI running 16 days behind cannot move a
grade. NCEI fills only the station history card (climate-days.server.ts: days older than the NWS list, CLI first,
`nceiDiffers` when they disagree) and the archive fold (pipeline13's 60-day window, newest 14 kept). With the archive 16
days behind, the history card's days 7-16 back stay missing until NCEI catches up: shown as fewer days, never filled in.

## Left, and why

- The maker test's paper-order writer: a forward recorder of its own (collector step or job, fills read from bet_trades),
  with its grade lane cost; worth one round to itself. Until then the entry reads "not yet run" honestly.
- The question marks (verdicts on a page of questions, 1.7 s on a cold server): a kept verdict map (kv, priced, rebuilt by
  the collector) would make them a kv read; it needs a size and freshness design (20,000 bets), so not rushed here.
- The record's recompute (850 ms, 8.1 MB) is behind a kept copy; no visitor waits on it. Skipped as low value.
- The other "likeliest" surfaces (Today's board rows, bet-tab-leads, bet-detail, the NFL desk) were not re-traced this round;
  the source test covers the two that name a market's pick.

## Owner questions (not acted on)

BET_NEWS_ON for Emerson College Polling and Ballotpedia News; G/(G-1) for the two older NFL entries.

## For ratings5's What works page (note for the integrator; not edited here)

- Kalshi 91-99¢ resting buys: passed in part on the 2025 archive only (H9, after May 2025, BH did not survive); its forward
  test of a newcomer's fills has no paper order yet (n = 0), judged 2027-12-31.
- Buying a side by price band at the ask after the fee (2026-12-08-favourite-longshot-bands-forward): collecting, judged
  2027-06-30.
- Bets history edge v2: no hours band passed after fees; no history BUY is shown.
- NFL exchange closing line: running, 1 joined row per cell, judged 2028-01-10.

## Integrator after deploy

1. `/api/health` (no secret): `.bets.exchanges.kalshi.oldestAgeMin` about 150 or less two hours after deploy;
   `.seen.m30` well below `.seen.m1440`. Polymarket's `oldestAgeMin` is large by design (rows of events outside the top 600
   stay until swept).
2. The next collector notes (db-audit `collectorRuns`): `props agree graded N` or `props agree graded 0 (nothing due)`, never
   `grading failed: Kalshi 429`; when Kalshi refuses, `partial: Kalshi asked us to wait (429)`. `/api/health` steps stays ok.
3. Inside the window: `curl -sS -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/collect?only=bets12-pairs" | jq '{summary, open, capped, sample: [.sample[] | {kEvent, kOutcome, pEvent, pOutcome, kCloses, pCloses, flags}]}'`.
   Expected: pairs in the hundreds to low thousands, `capped` false; then hand-check the 50.
4. Kalshi tab after the picks board's next rebuild (10 minutes): each likeliest winner ends with "Untested as an edge: its
   price-band test is collecting, judged 2027-06-30. Our record: ...".

## Checks

See the hand-back for exit codes and the CI run.

## Changelog lines (for the integrator; English only)

- fix: The site's health check no longer turns red when Kalshi asks the props graders to wait: they stop and pick up on the next run, and they ask Kalshi only about props not checked in the last hour. You can trust a red health check to mean something new broke.
- feature: Each likeliest winner on the Kalshi and Polymarket tabs now says whether buying at its price has been tested and what sides at that price have made after the fee, in place of how often they came true before the fee.
- data: The health check now says how old each exchange's oldest open row is, so you can see how far round Kalshi's list has come, not only when its last part was read.
- data: A new read counts the questions matched across Kalshi and Polymarket and flags pairs whose close dates or prices are far apart, with a fixed sample of 50 to check by hand.
