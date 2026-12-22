# bets13: the forward records that could not grade (2026-12-22)

The owner asked on 2026-12-22: "Please continue upgrading everything" and "Find edges". The brief is bets13-brief.md.

This round finds no edge. It makes four records able to produce one, or able to say why they cannot.

## Value order

1. **The Kalshi 91-99¢ maker recorder.** This is the only bets idea that passed in part on history (H9 after May 2025, edge
   ledger 2026-12-08). Its forward test, which is also its only route to an edge a newcomer could use, had written no
   paper order. Until the recorder exists, the test cannot reach a verdict at all.
2. **The coverage-spike grader.** 12 records are written and 3 are overdue, and nothing graded them. That record was
   dead weight on the Track record.
3. **The earnings-beat refusal line.** The Track record said "held off since 2026-12-21". The real date is 2026-12-08. The
   stock page's card said "will not ask again for a day", which is also wrong.
4. **The sweep of "waiting" records.** It is a check only. It changes nothing unless it finds a record with no grader.

## Order of commits (builder/bets13)

| Commit | What |
|---|---|
| a (`bets13-a.mbox`) | Two amendments, append-only, plus their test-ledger mappings. Nothing else is in it. They were registered before any recorder code existed, before any paper order, and before any coverage record was graded. |
| b (`bets13-b.mbox`) | Migration 0348 (four new tables); the recorder, grader, route and workflow calls; the earnings-beat surfaces; this audit |

### Registered in a (append-only; no rule, verdict or bar changed)

- **2026-12-22-bets13-kalshi-dear-maker-recorder-rules** amends 2026-12-08-kalshi-dear-maker-tapes-forward. It fixes only
  what the entry left open:
  - **Series.** H9's fixed list of 105 series: the list in src/lib/kalshi-fills-results.ts, built by the same rule from
    the same archive. In crypto series, only events that close at 17:00 New York count.
  - **Quote sampling.** Once per New York day, at the first run at or after 14:00 New York, from Kalshi's public market
    list. The cap is 300 orders a day, taken by lowest SHA-1 of ticker and day.
  - **Fills.** Read from each market's tape after its close. The tape is stored in its own table, so the other registered
    tests' tracked sets are unchanged.
  - **Settlement.** From bet_results, with the markets added to the site's grading queue.
  - **Fee.** The series' published schedule, read and stored by New York day. The fee is 0.0175 × max(1, multiplier) ×
    P(1−P) on series designated for maker fees and 0 elsewhere. When the schedule is unknown, the higher case is charged.
    The fee is unrounded, with a one-contract rounded figure reported beside it.
  - **Halves.** Split by close day.
  - **Events.** Each event weighs the same.
- **2026-12-22-bets13-coverage-spike-grader-readings** amends 2026-12-08-coverage-spike-forward. It fixes:
  - **Write time.** made_at.
  - **Sessions.** SPY's stored days, each closing at 16:00 New York.
  - **Returns.** close × adj_factor.
  - **Halves.** floor(n/2).
  - **BH.** p = 1 − Φ(t), and the attention test's t is read from kv sentiment-v2-tally.
  - **Placebo.** It shuffles among companies that have closes. VOID when more than 20 of 200 draws pass.
  - **When graded.** Once exit5 and 2 days have passed.

## 1. The Kalshi 91-99¢ maker recorder

**Code:**
- src/lib/bets13/maker.ts (pure);
- src/lib/bets13/maker.server.ts;
- migrations/0348_bets13_maker_paper.sql: maker_orders, maker_markets, maker_tape, maker_series_fees;
- `/api/jobs?mode=bets13-maker`, write window only.

bets-grade.yml calls it after its hot-quotes call and before grading, at :02 and :32 plus the window wait. That keeps the
site's jobs from ever asking Kalshi at the same moment. No new schedule was added.

**What a call does.** Each call has a 20 s budget and makes at most 40 requests. It asks only
api.elections.kalshi.com, through bets-guard's paced, refusal-aware reader, and shares the exchanges' refusal record. A
refusal stops the call, and it never switches host. In order, a call:
1. **Writes the day's sample.** On the first call at or after 14:00 New York, for each H9 series that has an open stored
   row closing at least 24 h away, it reads `/markets?series_ticker=…&status=open` and `/series/…` for the fee. It then
   writes one paper order for each qualifying market: one contract at the yes bid, with placed_at equal to the read time.
   A series not finished in one call is picked up by the next call that day. Series still unread when the New York day
   ends are counted as missed.
2. **Reads fees.** Once a New York day, for each series with an order still open.
3. **Checks closes.** For markets past their stored close, it reads `/markets?tickers=` (100 per request) for the actual
   close.
4. **Reads tapes.** It pages each closed market's tape (`/markets/trades?ticker&min_ts=first order&max_ts=close`) into
   maker_tape. The read can resume across calls. A tape not read within 14 days is marked incomplete.
5. **Keeps the status.** It writes kv bets13-maker-status every call, and kv bets13-maker-verdict once, when judged.

**The ordering rule.** No trade is read before an order is written. The tape is read only after the close, so it is always
read after every order on that market. The end-to-end test asserts this.

### Dry run for the integrator (after deploy, inside the window)

`curl -H "Authorization: Bearer $(cat ~/.config/pulse-desk/cron-secret)" "https://pulse-desk-kappa-two.vercel.app/api/jobs?mode=bets13-maker&dry=1"`

It reads the store only. It asks no exchange and writes nothing. Expected output:
- `ok: true, ran: false, dry: true`;
- a note that begins `dry run, nothing asked or written: No paper order written yet…`;
- `nextSample`:
  - `due now (New York day …)` from 14:00 New York (19:00Z in winter);
  - before that, `today at 14:00 New York (…)`;
- `storedCandidates: { series, markets, byCategory }`.

`storedCandidates` is the first live estimate of orders per day. It is drawn from the stored list, whose quotes can be
hours old. Please report it. If `markets` is 0, the test would collect nothing, and the owner should know that.

Outside the window the call answers 409.

### First live write

The first non-dry call after deploy at or after 19:0x UTC (14:00 New York) writes the first paper orders. That is the
bets-grade.yml run at 19:02 or 19:32 UTC. Its summary shows a "maker paper" line.

### When the first grade can exist

- **First graded order.** About 2 days after the first orders. Weather markets close about 1.5 days after a 14:00 order;
  then the tape is read and bet_results settles them.
- **Judged.** At 1,000 filled-through, settled orders in at least 40 series-days, or on 2027-12-31.
- **Timing.** At bets12's rough 10 trade-through fills a day, that is about 100 days, so early April 2027 at the
  soonest. This band, side and series set may fill fewer. The dry run's candidate count and the first week's fill-through
  rate will tell.

### Not verified

- **Against Kalshi.** Nothing has been checked against Kalshi itself; Kalshi is refused from this Mac. The field names
  are the ones the site already parses: yes_bid_dollars or yes_bid, close_time, status, cursor, trades, and
  fee_type / fee_multiplier.
- **Trade-tape history.** Whether Kalshi's trades endpoint returns a closed market's whole history with min_ts/max_ts
  and cursor is assumed, not checked.
- **Fee type.** The designation is read as "the fee type names maker fees". If Kalshi publishes designation some other
  way, every fill is charged the higher case and counted as "fee assumed". That case is shown, never hidden.

## 2. The coverage-spike grader

**Code:**
- src/lib/bets13/coverage-grade.ts (pure);
- src/lib/bets13/coverage-grade.server.ts;
- `/api/jobs?mode=bets13-coverage-grade`, write window only, store only.

signals1-grade.yml calls it after its own call, daily at 22:03 UTC. That adds a call to an existing workflow, not a new
schedule.

**What it does:**
- Each record is graded once, after its 5th session's SPY close plus 2 days. The outcome holds signed r1 and r5 for every
  judged company with closes, and counts the missing.
- It keeps the tally in kv coverage-spike-tally.
- It judges once, into kv coverage-spike-verdict, at 120 counted days or on 2027-12-31.

**Records so far.** 12 are written: 2026-12-08 to -16 and -19 to -21, so the 17th and 18th are missed. The judged counts
run from 3 to 198 companies, and the spikes from 0 to 7. A day counts only with at least 3 flagged and at least 30 judged.
Most days so far will not count: of the 12, only 12-09, 12-10, 12-11 and 12-15 have 3 or more spikes. As the entry's
power line says, 120 counted days will take most of 2027, and "TOO FEW TO TELL" on 2027-12-31 is the likeliest outcome.
I read only the records' flags and counts, never a close after a write.

**Dry run:** `/api/jobs?mode=bets13-coverage-grade&dry=1` should print `ok: true` and a note such as `dry run, nothing
written: N graded now, M waiting; coverage spikes: 12 written, …`. N should be about 3 (the records of 12-08 to 12-10, the three overdue), those whose exit5 plus 2
days has passed, if SPY's closes are stored. A non-dry call writes each record's outcome once.

## 3. Earnings beat: "not grading: source refused since 2026-12-08"

**What was wrong:**
- The Track record said "held off … since 2026-12-21". The gate's own synthetic 403 for api.nasdaq.com had re-written kv
  analyst-insider-refusal on 12-21 through a stock-page read. Nasdaq itself was not contacted: the host is gated.
- The stock page's card said "will not ask again for a day".

**Now every surface says the same thing:**
- **Stock page earnings card** (loadEarningsOutlook). With the real fetch and a gated host, it asks nothing and writes
  no refusal record. Its note reads "Not grading: source refused since 2026-12-08 (… does not ask again or switch to
  another source). 13 stored chances wait to be graded, 0 graded; …".
- **Grader note** (gradeEarningsBeat): "grade earnings beat stopped: not grading: source refused since 2026-12-08
  (api.nasdaq.com); … never switched to another host".
- **Track record line** (call-scorecard KIND_LINKS `refused`): "Not grading: source refused since 2026-12-08
  (api.nasdaq.com); it is not asked again, and the site never switches to another host on a refusal." The date comes from
  the refused list (ingest/refused-hosts.ts), not from a kv write.
- **Leaderboard.** Its earnings row has no forward column (forward: null), so it shows no state to correct.

No host was switched. Owner question 1 below lists what an allowed source would need.

## 4. The sweep of forward records marked "waiting"

Sources:
- the Track record's scorecard, read once at 19:30Z on 2026-12-22 inside the window: 84 records; 28 grading, 49 nothing
  due yet, 2 not grading (coverage-spike-day, earnings-beat), 2 stopped (analyst-insider, exam), 3 bookkeeping;
- a code trace of each grader.

| Record (kind) | Grader | Job | Schedule | Runs? |
|---|---|---|---|---|
| signals1-day | signals/grade.server.ts runSignalsGrade | mode=signals1-grade | signals1-grade.yml 22:03 daily, window wait | yes |
| screener2-wide-day | screener-forward.server.ts runScreenerGrade | screener=grade | screener-grade.yml 13:03 daily | yes |
| screener3-opps-day | screener-opps.server.ts gradeOppsRecords (inside runScreenerGrade) | screener=grade | same | yes (shares a 40 s budget) |
| screener4-best-day | screener-best.server.ts gradeBestRecords (inside runScreenerGrade) | screener=grade | same | yes (same shared budget) |
| learn1-wl-day | learn/wl-grade.server.ts runWlGrade | mode=learn1-grade | learn1-ratings.yml 23:03 Mon-Fri, 13:03 Tue-Sat | yes |
| learn2-laggard-list | learn/laggard.server.ts runLaggardGrade | mode=learn2-laggard-grade | learn2-laggards.yml 23:33 / 13:33 | yes; nothing to grade before the first list (2027-01) |
| value1-month | value/grade.server.ts runValueGrade | mode=value1-grade | value1-grade.yml 23:03 daily | yes |
| buying-window | buying-windows.server.ts gradeDue (inside "buying windows") | collector step, stocks lane | collect.yml :07/:37 | yes (held a day after a Yahoo refusal) |
| explosive4-day | explosive4.server.ts gradeExplosive4 | step "grade explosive4", stocks lane | collect.yml | yes, unless the Yahoo hold is set |
| explosive-top-day, explosive-spark-day | explosive-today.server.ts gradeTopRecords / gradeSparkRecords | step "explosive today", stocks lane | collect.yml | yes, after explosive4-day grades |
| explosive-board-day | explosive-board.server.ts gradeExplosiveBoard | step "grade explosive board", stocks lane | collect.yml | yes |
| c4-explode | catalyst-explode.server.ts gradeExplodeForward | step "grade catalyst explode", grade lane | collect.yml | yes |
| pick (stocks, movers, bets) | top-picks.server.ts gradeTopPicks (inside runBets) | the bets step, bets lane | collect.yml | yes (at most every 10 min) |
| ratings4-challenger-day | written already closed by signals/today.server.ts; judged when the report is read (ratings2/screener-audit.server.ts challengerReport) | step "signals today" | collect.yml | by design, no per-row grader |
| ratings6-lag-short, ratings6-insider-cluster | ratings6/lag-short(.server).ts, insider-grade(.server).ts | mode=ratings6-lag-short-grade / -insider-grade | learn2-laggards.yml loop | **only on builder/ratings6**, not yet on main; they run once that merges |
| coverage-spike-day | **was none**; now bets13/coverage-grade.server.ts | mode=bets13-coverage-grade | signals1-grade.yml 22:03 daily | **yes, after this deploy** |
| Kalshi 91-99¢ maker (kv) | **was none**; now bets13/maker.server.ts | mode=bets13-maker | bets-grade.yml :02/:32 | **yes, after this deploy** |
| earnings-beat | earnings-outlook.server.ts gradeEarningsBeat | collector step | collect.yml | **no: source refused since 2026-12-08**; it now says so everywhere |

**Bugs found.** Only two records had no grader: coverage-spike-day and the maker test. Both are fixed here.

**Scorecard gaps.** These kinds have no KIND_LINKS line, so a stall would read "the database does not say why":
buying-window, value1-month, screener4-best-day, pick, ratings4-challenger-day, and the ratings6 kinds. They are not
stalled today, so I left them alone. The scorecard's tables belong to datacheck1's area.

**The four "behind" records** (crowd 156 overdue, game 15, props-book 13, props-agree 6) graded on 12-22. Their steps were
not skipped for time. Their wait is the exchange's settlement, not a missing grader.

## Owner questions

1. **Earnings beat source.** The record has not graded since Nasdaq refused the server on 2026-12-08, and the site will
   not switch hosts on its own. To grade, an allowed source would need, for every company:
   - each reported quarter's EPS;
   - the consensus EPS forecast just before the report, from the same provider for every company (the beat rule is
     reported > consensus);
   - the report date;
   - a licence that lets derived figures appear on a public page;
   - about 600 companies a quarter within the site's request limits.

   Candidates the owner could allow:
   - Alpha Vantage's EARNINGS endpoint (it has reportedEPS and estimatedEPS). It costs one request a company against the
     owner's 25 a day, so roughly 24 days a quarter for 600, unless the plan changes.
   - A paid estimates feed.

   SEC filings carry no consensus, so they cannot grade a beat. Until a source is allowed, the 13 stored chances wait.
2. **Maker fee designation.** If the first fee reads show no "maker" fee type on any H9 series, should the fee stay the
   higher case (as registered), or should the owner look up Kalshi's published maker-fee list? A lookup would be a new
   amendment.

## Not verified, and left

**Not verified:**
- Any Kalshi shape or behaviour from the live exchange (see section 1).
- Both jobs against the live database. They are tested only on made-up rows in PGlite. Typecheck and the full tests run
  in CI only.
- How many orders a day the recorder will write. The dry run's storedCandidates is the first estimate.
- Whether SPY's closes are in closes_daily for every session. The coverage grader waits while they are missing.

**Left:**
- The integrator's two dry runs.
- The first live maker sample at 19:0x UTC.
- Reporting storedCandidates and the first week's fill-through rate.
- bets-health.server.ts's waiting count does not include the maker markets. It mirrors gradeBets's sources, and health is
  datacheck1's area, so I did not touch it.

## Deliberately skipped as low value

- A page for the maker test. Its register entry says "display: none until judged".
- KIND_LINKS lines for the records that are not stalled. They are datacheck1's area, and nothing is wrong with them today.
- A per-surface earnings line on the leaderboard. Its row has no forward column.

## Changelog lines (for the integrator; kind, English, one per line)

- feature: The Kalshi 91-99¢ resting-buy test, the one bets idea that passed in part on history, now records a paper order every New York afternoon and grades it from the trade tape after each close, so it can finally reach a verdict.
- feature: The news coverage-spike record is now graded every day from stored closes, so its 1- and 5-session result fills in instead of sitting overdue.
- fix: The earnings-beat record now says "not grading: source refused since 2026-12-08" on the stock page and the Track record, in place of a wrong date and "for a day", and the stock page no longer asks the refused source.
- data: Every forward record marked waiting was checked for a grader and a schedule; the only two without one (coverage spikes and the Kalshi maker test) now have them.
