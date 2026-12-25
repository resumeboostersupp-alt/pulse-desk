# e2e7: data and formulas end to end, round 7 of 40 (2026-12-25)

Focus (briefs/focus-1225.md): G4 (data and formulas correct end to end) and G2 (buy records graded right) first.
Started from research/e2e6/audit.md's ranked list (e2e6 not yet merged; read from its branch) and the brief's four items.

How it was checked:
- Live reads, read only, inside the 17:00Z window through cron-secret routes (deployed build a76daf36, main's head):
  `/api/bets14?mode=src3-archive&read=1` (17:00:13Z), audit23 `step=rules` (17:00:13Z), audit1 `family=gap`
  (17:00:14Z), `/api/health?detail=1` (17:00:43Z, the collector's last five bets notes), `only=db-audit`
  (17:02:12Z, table growth and oldest rows), audit1 `family=dividends` (17:02:58Z) and `family=formulas` (17:03:26Z).
  At 17:30:13Z audit23 `step=rules` and `/api/health?detail=1` again.
- Code read hop by hop: src3's old-result sample (bet_results -> OLD_SQL -> the archive and live requests -> kv
  src3-archive-check -> the route's note); the regular gap check (collector -> watchGaps -> betGaps -> checkLive ->
  recordGaps -> gap_log -> keepGapSpells -> arb_sightings -> audit23's per-rule reading -> the gaps page); the
  Dividends tab (Yahoo monthly chart -> parseChart -> dividend_profiles -> summarise -> buildRow -> dividends-view ->
  the tab; dividend_marks).
- Pure functions and hand-made rows (PGLite for the store reads); before figures from main's own code
  (research/e2e7/failing-first.log). No outside host was asked from this machine; every test ran with
  scripts/no-real-fetch.mjs. Nothing was re-scored; no verdict, pass bar or scored entry changed.

## Live readouts (17:00Z, 2026-12-25)

- **src3 archive check** (`read=1`): one run, 16:31:15Z, not dry; Kalshi archive cutoff **2026-11-11** (src3 guessed
  "two to three months back"; it is six weeks); stuck 0; old results asked: Kalshi 0, Polymarket 0; 1 request (the
  cutoff). The note said only the zeros.
- **Why 0 old results** (brief item 1): db-audit at 17:02Z, `bet_results` oldest `checked_at` **2026-12-01
  13:36:56Z**, 6,914 written in the last day, 56,789 in seven. The registered sample is results written 30 to 200 days
  ago (OLD_SQL on `checked_at`), so the window holds nothing until **2026-12-31 13:36:56Z**. Not the query, not the
  kinds (`yes is not null` keeps every settled result) and not the dates' arithmetic: the store is 24 days old. The
  archive check runs on the first bets-grade call of each UTC day (cron :02 and :32), so its first non-empty sample is
  the 2027-01-01 00:03Z run, drawn from results written 2026-12-01 13:37Z to 2026-12-02 00:03Z. And since every stored
  result was written after the cutoff (2026-11-11), the Kalshi archive will hold none of them until the cutoff passes
  2026-12-01: `kalshiArchive` stays 0 and the live list answers, as the registered rule allows. Fix 1 makes the run say
  this.
- **Gap record by rule** (audit23 `step=rules`, 17:00:13Z): cross pairs, original 3,998 spells (320 seen once, median
  112.3 min, lasting); audit20 53 (5, 59.8); audit21 126 (60, 59.0); **audit22 at-100 69 spells, 35 seen once, median
  0, fleeting, total $17.62**; in transition 57 (5, 60.2). At 16:01Z audit24 read 64 and 61 seen once: an hour later
  26 of those had a second sighting. **17:30:13Z** (after the 17:10Z check, "gaps: 32 open, Kalshi books 55 of 55",
  no new spell): the same 69 spells, **33 seen once, median 29.9 min** (still "fleeting", 0.1 minute under the bar).
  The count falls and the median climbs with every check that sees the restarted spells again: the 16:01Z figure was
  censoring of spells restarted at 15:40Z, not gaps that last no time.
- **The check's cadence** (db-audit): gap_checks 43 in the last day, **305 in seven** (one every 33 minutes); oldest
  2026-12-01 17:41Z. The collector's bets notes: checks at 14:39:45, 15:09:31, 15:40:36, 16:09:42 and 16:39:53Z, with
  "gaps: 33 open, Kalshi books 54 of 54", **"gaps: 4 open, Kalshi books 10 of 10"** (gap check 6 s, Kalshi bets
  stored 8,935, 18 pages, partial), "29 open, 43 of 43", "31 open, 51 of 51", "32 open, 55 of 55".
- **Gap record rows** (audit1 `family=gap`): last check 16:39:23Z, cross 32 rows open, $8.33 in all, largest outlay
  $99.99, overCap 0; the gap list's pairs 133, gapped 56, mismatches 0; fields 34 checked, eatenOnOne 0.
- **Dividends** (audit1 `family=dividends`): 5,631 listings, 0 not in US dollars; 90,192 payments, 0 duplicates, 0
  impossible; 124 payments over 25% of the month's close (73 Marketstack lists the same, 49 Marketstack lists another
  amount, 2 no second source); 2,129 payers, 0 past their re-read; Marketstack 227,180 rows, 32 date oddities, 0 near
  duplicates; marks: 20 of the month's marks impossible (19 stocks, 1 fund; e.g. PARA trailing yield 589.97 on a close
  of 1.695, ABR 1.024, VISN 3.98), already left out of every arm by 2026-12-21-audit1-dividend-marks-impossible-excluded.
- **Formulas** (audit1 `family=formulas`): the scan's 5- and 20-session returns and 63-session breakout flags against
  the long closes, 27,083 rows each, 0 bad.
- Kraken's 24-hour basis (brief item 4): not readable before 2026-12-26 09:00Z.

## Pipelines traced, and where values broke

1. **src3's old-result sample** (G2). Source rows: bet_results written from 2026-12-01 13:36Z. The selection is right;
   the registered window (30 to 200 days on the write time) is empty until 12-31 13:37Z, and the run printed bare zeros
   (fix 1). The Kalshi half goes to the archive first: every stored result post-dates the 2026-11-11 cutoff, so it
   costs one request a day that cannot find anything until the cutoff moves past 12-01 (kept: the registered order).
2. **The regular gap check to the gap sightings record** (G4; brief item 2). Each check writes gap_log (a spell
   continues while seen again within SPELL_MINUTES, 50) and copies to arb_sightings. The 50 minutes were set when the
   check ran every quarter of an hour (bets.server.ts's comment, the gaps page's text), to ride out two missed checks.
   It now runs inside the database windows, every 30 minutes (305 checks a week). **One check that misses a gap, or
   one check that does not run, ends every open spell**, and the next sighting starts a new spell counted once. The
   15:09Z check found 4 gaps where its neighbours found 33 and 29; every pair open at 14:39Z was next seen at 15:40Z,
   61 minutes later, so it restarted there, after audit22's 3-hour transition: those restarts are the current rule's
   new spells, and at 16:01Z most had not yet been seen a second time (right-censored). So the answer to "censoring or
   flicker": both, driven by the cadence, not by the 100-pair cap or by the books: every one of the five runs read
   every book it wanted (10 of 10 to 55 of 55); the thin check had few pairs with a live gap to begin with. The cap's
   own flicker (a 100-pair figure near zero: $17.62 over 69 spells, 26 cents each, against $72 a spell under audit21)
   cannot be separated without the rows; fix 2 counts it. Where the thin check's pairs went is not in any stored note
   (fix 3 adds it). No logged row is changed; the joined reading is registered (e2e7-a) beside the registered one.
3. **The gaps page** (G4). "Checks were written down, about one every quarter of an hour" and "the check that runs
   about every quarter of an hour": one every 33 minutes this week (fix 4). The browser alert raises again for the
   same gap when a spell restarts (its `first` changes): not changed (below).
4. **Dividends, pipeline 20** (first e2e trace; brief item 4). Re-derived from the stated definitions: trailing yield
   (payments with an ex-day in the 365 days to the read day over the stored close), forward (latest regular payment
   times the usual count, fixed-rate payers only), specials (twice the median of up to four either side and off the
   rhythm, judged twice), a year's rate with the New-Year slip put on the usual count, streaks and no-cut runs capped at
   the window, total return (month close plus the month's dividends over the previous close, through the last complete
   month, a gap in months or a sixfold jump returning nothing), price return, yield on cost, the SEC payout ratios and
   the 30% agreement band, the next ex-day estimate (re-judged against today on the page: upcomingEx). The live
   recompute routes agree (0 bad on duplicates, impossible values, staleness; impossible marks excluded by rule). No new
   defect found. Open: 49 payments over 25% of the month's close that Marketstack lists at another amount (e.g. CMBT
   2024-05-22 $4.57 against $1.08; ORKA 2024-08-29 $19.356 against $1.61): which source is right is not knowable from
   here; the tab's "check the figure" flag covers yields at or over 25%, not a payment that inflates a 10-year return.

## Fixes with before and after

| # | Gap | Fix | Before (main) | After |
|---|-----|-----|---------------|-------|
| 1 | G2 | src3's run keeps, per exchange, the oldest settled result's write time, how many sit in the 30-to-200-day window and when it opens (src3/archive.ts oldPool, emptyPoolWhy; archive.server.ts POOL_SQL), and an empty sample says why in the note | 16:31Z run: "old results checked: Kalshi 0 (...), Polymarket 0 (...)", no reason | "old sample empty: Kalshi: none 30 days old yet (the oldest was written 2026-12-01 13:36Z; the sample opens 2026-12-31 13:36Z); Polymarket: ..." (hand-made: oldest 24 days, opens in 6 days); no request added |
| 2 | G4 | Read-only route `/api/bets14?mode=e2e7-spells[&since=]` (e2e7/spells.ts, spells.server.ts): the cadence (median minutes, gaps over 50 min, thin checks, checks with Kalshi books read short), each spell's end (open at the last check, restarted after one missed or a skipped check, ended), seen-once spells split the same way, restarts after a thin or short-books check, seen-once ended spells near zero dollars, and the registered word raw and on spells joined across one missed check, per source, kind and rule. Registered first: 2026-12-25-e2e7-gap-spells-joined-reading | "61 of 64 seen once" with no way to tell censoring, a missed check and real flicker apart | The 12-25 shape by hand: 6 checks 30 min apart, one thin (4 against about 30): 20 pieces restarted after the thin check, 22 open, 3 ended (near zero); raw median 30 min, joined 25 spells, median 150 min |
| 3 | G4 | The collector's gap note also says how many listed pairs the live check read, of how many gapped in the store (bets.server.ts watchGaps) | "gaps: 4 open, Kalshi books 10 of 10": where the other pairs went is not kept | "gaps: 4 open, Kalshi books 10 of 10, 12 of 60 listed pairs read live (56 gapped in the store)"; noteState still "ok"; the books count still parses |
| 4 | G4 | The gaps page and the "wrong" board say the check's cadence from the week's own checks, and that a gap one check misses is counted as closed at that cadence (e2e7/check-cadence.ts; bet-gaps.tsx, bet-wrong.tsx) | "about one every quarter of an hour" (305 checks a week: one every 33 minutes) | "about one every 35 minutes; a gap one check misses is counted as closed and starts again" (to the nearest 5 minutes; at a quarter-hour cadence the clause is left out) |

On main, three of src/lib/e2e7/e2e7.test.ts's tests fail (with main's src3 archive files and bets14 route: the pool,
the empty-sample note and the spells route do not exist); research/e2e7/failing-first.log.

## Weaknesses not fixed, and why

- **The spell rule itself** (50 minutes at a 30-minute cadence). Restoring the designed tolerance (one or two missed
  checks) changes what the registered record logs; the joined reading recovers it from stored rows, so nothing is
  lost meanwhile. Register a logging amendment only with the route's counts in hand (corpus first): owner question 1.
- **Repeated browser alerts for one gap**: bet-gaps.tsx raises a notification when a gap's `first` differs from the
  one this browser saw, so a restart after a thin check alerts again. A display and alert change (G3, ranked last);
  it goes away with the spell rule fix.
- **Why the 15:09Z check found so few live gaps**: not in any stored note; fix 3 keeps it from the next deploy.
- **The Futures tab's roll joins from e2e6's kept log** (brief item 3): the tab's rows feed two registered forward
  records (2026-12-07-explosive-direction-commodity-forward and 2026-12-14-m6-commodity-direction-roll-clean-forward,
  through loadFuturesExtra), so laying kept joins on their closes is an input amendment of both, and e2e6's
  roll-log.ts is not on main yet. Next round, after e2e6 merges, with both amendments registered first.
- **Spreads through cleanBars**: outside/commodities.ts is in e2e6's change set (merging); no stored bars show a spike;
  next round on top of e2e6.
- **Kraken's 24-hour basis**: due after 2026-12-26 09:00Z.
- **Dividends**: the 49 payments the two sources give different amounts for (above); a payment that inflates a 10-year
  total return is not flagged. No second free source to settle them.
- **The Kalshi half of src3's old sample asks the archive first** although no stored result can be there until the
  cutoff passes 2026-12-01: one request a day, as registered; left.

## Registrations (e2e7-a, alone, before the code)

- `2026-12-25-e2e7-gap-spells-joined-reading` (clarifying amendment of 2026-12-06-h10-gap-sightings, as amended by
  audit23's reading by rule; descriptive). The registered reading and audit23's rows unchanged; beside them the same
  word on spells of one key joined when at most one regular check ran between them, each row's seen-once spells by how
  they ended, restarts after thin or short-books checks, near-zero ended spells, and the cadence. Expected first (from
  aggregates only, disclosed): median 30 minutes between checks with 3 to 10 gaps a day over 50; at least 60% of the
  current rule's seen-once spells open or restarted on the first read; joining leaves 15% to 50% fewer cross spells
  since 12-05 and never lowers a rule's median; the current cross rule 'lasting' joined once it has 30 joined spells;
  under 10% of restarts after short books; over half of the ended seen-once spells near zero (low confidence).

## Read-only checks for the integrator (inside the window, cron secret, after this branch is deployed)

- `GET /api/bets14?mode=e2e7-spells`: `cadence.checks` about 43 a day of rows read (all since 2026-12-05, about
  900), `cadence.medianMinutes` about 30, `cadence.over` a few a day, `cadence.thin` above 0 (15:09Z 12-25 is one);
  `rows` for source gaps, kind cross: the audit22 at-100 row with `seenOnce` split into `seenOnceOpen`,
  `seenOnceRestarted`, `seenOnceEnded`, `ends["restarted-missed"]` well above 0 with `restartedThin` most of it and
  `restartedShortBooks` 0 or near it, and `joined.spells` under `spells` with `joined.medianMinutes` at or above
  `raw.medianMinutes`. `note` gives the same in one line. Compare with the registered expected answer.
  `&since=2026-12-25T13:31:48Z` limits it to spells last seen since the current rule.
- `GET /api/bets14?mode=src3-archive&dry=1` (asks the exchanges: at most one request until 12-31, the cutoff): `note`
  ends "old sample empty: Kalshi: none 30 days old yet (the oldest was written 2026-12-01 13:36Z; the sample opens
  2026-12-31 13:36Z); Polymarket: none 30 days old yet (...)"; `run.cross.pool.kalshi.inWindow` 0. The plain daily run
  writes the same into kv src3-archive-check (`read=1`). From 2027-01-01 00:03Z: `pool.kalshi.inWindow` above 0, the
  "old sample empty" part gone, Kalshi asked up to 60, `kalshiArchive` 0 and `kalshiLive` the rest.
- The collector's next bets note after the deploy (`/api/health?detail=1`, `bets.picture.notes[0].note`): "gaps: N
  open, Kalshi books R of W, L of M listed pairs read live (G gapped in the store)".
- The gaps page (not opened from this machine): "N checks were written down, about one every 35 minutes; a gap one
  check misses is counted as closed and starts again."

## Owner questions

1. The gap record's spell rule: a gap not seen for 50 minutes is closed, set for a check every 15 minutes; the check
   now runs every 30, so one missed check ends every spell. After the route's first counts, should a registered
   amendment make a spell end only after two missed checks (from its deploy on; spells already written stay as they
   are)? The joined reading answers the same question for the past without changing it.

## Not verified

- Every new field live: they need the deploy.
- Which share of the current rule's seen-once spells are restarts and which are the cap's near-zero flicker: the
  route's first read gives it.
- Why the 15:09Z check had 10 pairs with a live gap: fix 3's note from the next thin check.
- That the 2027-01-01 00:03Z run is the first with old results (it needs the bets-grade call to run then).
- No page was seen.

## Ranked next-round list

1. Read `mode=e2e7-spells` against the registered expected answer (G4); if restarts carry the current rule's seen-once
   count, register the spell-rule amendment (owner question 1).
2. src3's first old sample (2027-01-01 00:03Z run): flipped, unsettled, not returned on both exchanges (G2).
3. e2e6's items once deployed: write-counts for 12-28 (G2), ttm-past-year's upper bound, the squeeze session parts.
4. The Futures tab's kept roll joins and the spreads through cleanBars, after e2e6 merges, with the two forward
   records' input amendments registered first (G4).
5. Kraken's 24-hour basis after 2026-12-26 09:00Z.
6. The 49 dividend payments the two sources disagree on: count how many sit inside a shown 5- or 10-year return.

## Skipped as low value

- A Dividends-tab line for the 49 disagreeing payments: no way to settle them, and the yield flag already covers the
  shown yields.
- The browser alert's restart dedupe: UI, and the spell rule fix removes the cause.

## Checks run

- Related tests (scripts/related-tests.mjs: 483 files before the rebase, 486 after it, the always-run tests included),
  in batches of 10 under nice, load average 56 to 116: normally (before the rebase) 3,428 passing and 0 failing; under
  the clock-ahead import (after the rebase) 3,438 and 1: src/lib/ux1.test.ts "ten years of daily closes replay in well
  under a second", 4,746 ms under load, 18 and 0 alone under the same import (timing only, not this round's; the same
  test e2e6 and audit24 saw). After the rebase onto main (models5 and sig11; register.json and test-ledger.ts appends
  kept on both sides), normally: the models5, sig11, e2e7 and src3 suites, the ledger, list and figures tests and
  scripts/fetch-guard.test.mjs, 31 and 0.
- narrow-tsc on the 11 changed TypeScript files: exit 0 (after one fix to joinSpells' types). Failing first:
  research/e2e7/failing-first.log. Secret scan: 0 findings. The personal-information grep: 0 hits.
- No migration, no dependency, no workflow, no changelog.ts edit.

## Changelog lines

- fix: The archive check of old graded results now says why its sample is empty (no stored result is 30 days old until 2026-12-31) instead of showing bare zeros.
- data: A read-only check splits the gap record's short sightings into those still open, those cut by a missed check and those that really ended, and reads how long gaps last with the cut pieces joined.
- fix: The gaps page now says how often the regular check really runs (about every half hour, not every quarter hour) and that a gap one check misses is counted as closed.
- data: The collector's gap note now says how many listed pairs the live check read, so a check that finds few gaps shows where they went.
