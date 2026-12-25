# audit25: data, formulas and grading (audit track round 14 of 40)

Focus (briefs/focus-1225.md): G2 (buy records graded right) and G4 (every shown figure traced and tested). UI/UX is
ranked last; this round changes no page, no record, no model, no schedule and no migration.

I read the site on 2026-12-25 at 19:00Z, 19:30Z and 20:00Z, inside the database windows (`date -u` before each call), through
its read-only routes with the cron secret. The deployed build was 714f2a33 (e2e6) at 19:00Z and 4fd060b2 (audit24 and sig12
in) at 20:00Z, so audit24's `step=bars` (brief item 3) was read at 20:00Z; e2e7 had not reached main, so
`mode=e2e7-spells` (brief item 1) waits for its deploy. No pause or hold was lifted, no outside host was asked from this Mac, and every test ran with
scripts/no-real-fetch.mjs loaded. No entry was registered or scored.

What the owner can now trust:
- The deploy gate's host-lock test no longer fails on a loaded machine while proving the same rule: the 250 ms gap
  between Coinbase requests is now judged on the database clock that keeps it, and a second test holds requests late
  inside their turn (as a loaded machine does) and still passes, while removing the gap still fails both.
- When Kalshi refuses a request, the health counts now say whose request it was (the Weather board, the props book or
  the props gate) beside its shape. At 19:00Z the day's refusal at 18:38Z was a `/markets?event_ticker&status` request,
  a shape both the props book (209 that day) and the Weather board (20) ask, and nothing could say which.
- Every graded BUY verdict (30,606) and Best bets row (14) still grades the same from today's results after 22 grading
  runs on the audit23 build, Kalshi's settled results agree with the exchange's other field 392 of 392, and no result
  asked again a day later has changed (276 of 276).
- The stock bar reader drops no session inside any stored Under $10 chart (0 of 6,180 breakout sessions and 0 of 10,301
  volume sessions), so the registered second reader (b2) is not worth running: its proposal closes as low value.

## Live readouts

| Item | Read | What it says |
|---|---|---|
| Build | 19:00:13Z `/api/version`: 714f2a33 | main (e2e6). audit24, e2e7, sig12, src4, src5 not deployed. |
| 2. `step=settle` (audit23) | 19:00:14Z: tally since 16:03:18Z, **runs 16** (last 18:33:24Z); Kalshi settled 249, **value agree 249, status agree 249**; Polymarket settled 280, **exact agree 280, status no field 280**; recheck Kalshi 59 same, Polymarket 71 same, **flipped 0**, not returned 0; last run's free places Kalshi 19, Polymarket 0; verdicts 30,448 rows, 30,448 same, **differ 0**; best 12 of 12 same; storedVoids Polymarket exchange-void 94 only | Against audit24's 16:30Z read (5 runs): every count rose and every disagreement stayed 0. **No Polymarket grading reply has carried a resolution status (0 of 280 in 16 runs)**. Not yet a full day (due 16:03Z on 12-26). |
| 2. `refusedByPath` | 19:00:49Z `/api/health?detail=1`: Kalshi `[{share: other, path: /markets?event_ticker&status, n: 2}]`, refusedDay 5, refusedHour 1, lastRefusalAt 18:38:34.801Z (api.elections.kalshi.com), retry-after none; Polymarket `[]` | The first refusal since audit22's shape count went live. The refused shape is a list of one event's markets, not the book walk (`/markets/*/orderbook`, 983 that day, 0 refused) and not the list pass. The 18:39Z bets run stored 0 Kalshi bets and skipped the gap check ("Kalshi refused a request a short while ago"). |
| 2. `dayByCaller` (Kalshi) | 19:00:49Z (about 8 h 20 min after audit22's deploy, not a day): props book `/markets?event_ticker&status` 209, `/events?series_ticker&status` 48, `/markets?tickers` 7; Weather board `/markets?tickers` 33, **`/markets?event_ticker&status` 20**, `/events?series_ticker&status` 16; props gate `/events?series_ticker&cursor` 5, `/events?series_ticker&status` 3. Last hour: props book 11 and Weather board 10 on `/markets?event_ticker&status` | At 13:30Z the Weather board asked the event shape 0 times (audit24); by 19:00Z it had asked it 20 times, 10 in the last hour, so its batched read (audit20) falls back to the per-event list for part of the day (new events, a copy due again, or a failed batch). Which of the two callers was refused at 18:38Z cannot be read on this build (upgrade 3). A full day is due after 10:40Z on 12-26. |
| 2. Item D's field rows (`family=gap`) | 19:00:40Z: record.lastCheckAt 18:09:35Z; kinds: cross only, 30 rows, $8.17, max outlay $99.99, overCap 0; check: 103 pairs, 43 gapped, mismatches [], oneFigure checked 43, differ 0 | Still no ladder or field row open at a check, so item D's field rows cannot be read yet. |
| 1. The current cross rule (`step=rules`, audit23) | 19:30:36Z: audit22 at-100: **99 spells, 63 seen once**, median 0 min, spans 0, `fleeting`; in transition 57 (5 seen once); older cross rules unchanged (original 3,998 / 112.3 min; audit20 53 / 59.8; audit21 126 / 59.0) | At 16:01Z the same rule read 64 spells, 61 seen once (95%); six hours on it reads 64%. Part of the seen-once count was spells first seen at the last check (right-censoring), but 63 of 99 still is not, and e2e7's route (not deployed) is what splits restarts from flicker. This is the count owner question 1 (e2e7) is about; the rule was not changed. |
| 2. 19:30Z re-read (`/api/health?detail=1`, 19:30:37Z) | Kalshi day 6,308; refusedByPath unchanged (2, 18:38Z), refusedHour 0; Weather board `/markets?event_ticker&status` 24 a day (4 in the last hour), props book 221 (12) | No new refusal; the 19:09Z bets run stored 30,961 Kalshi bets after the cool-off. |
| 2. `step=settle` at 20:01:06Z | **runs 22** (last 19:33:38Z); Kalshi 392 settled, value agree 392, status agree 392; Polymarket 396 settled, exact agree 396, **status no field 396**; recheck Kalshi 172 same, Polymarket 104 same, flipped 0; verdicts 30,606 of 30,606 same; best 14 of 14 same; storedVoids unchanged (Polymarket exchange-void 94) | Still 0 disagreements and 0 flips; still no Polymarket grading reply with a resolution status. Two more Best bets rows are graded since 19:00Z and both grade the same. |
| 3. `step=bars` (audit24, live in 4fd060b2) | 20:00:40Z: 207 Under $10 stocks; breakout digests 206 lists, 6,180 sessions, **missing 0**, lists with missing 0; chart volumes 207 lists, 10,301 sessions, **missing 0**; newestBehind 10 and 10 (newest bar 12-24 absent while the read was for 12-24); second store: span withClose 0, newest withClose 3 (NN, HOS, IQMX, yahoo-spark), noClose 7; fedRecords 9 | Registered expectation (missing under 0.5% of sessions and in under 5% of lists) holds at 0 and 0. Inside the spans the parser drops nothing, so b2 closes as low value. The 10 lists whose newest bar is behind are a different shape (the read came before 12-24's half-day bar was final, or Yahoo had no 12-24 bar yet); 3 of the 10 have a 12-24 close in the second store. Not counted as drops by the registered reading. |
| Kalshi day | 19:00:49Z | 6,191 requests (dayPathed 6,191), peak 0.307 a second against the pacer's 2.5; Polymarket peak 0.557. |
| 5. Register size | research/register.json: 547 entries (after the rebase onto audit24) | audit22's rule waits for about 700 before the next whole-register count: skipped. |

## Upgrades by part

### Grading (G2)

1. **The host-lock gap test judges the gap on the database's clock** (src/lib/jobs/host-lease.test.ts, test only).
   - Before: "the host's published gap holds across lanes" measured the 250 ms Coinbase gap between the fake host's
     start times, which trail each grant of the lease by a statement and a few awaits; under load these stretch by tens
     of ms either way, so the test failed with no rule broken (three preship runs on 12-23 and 12-24, at 4,290 ms and
     9,020 ms; audit24 and src2 saw it in their batches), and preship had to list it among the known load-timing failures. Main's test fails on a deterministic
     reproduction (requests 1 and 3 held 200 ms inside their turn): "starts 45 ms apart"
     (research/audit25/failing-first.log).
   - After: a test-only trigger on the in-memory host_lease table writes down every grant (last_start) on the
     database's own clock. The test asserts that each grant is at least 250 ms after the one before (exact: the
     statement compares last_start + 250 ms with now()), that each request leaves after its own grant and before the
     next one (1 ms for the two clocks' rounding), and so that each start is at least 249 ms after the grant before it.
     The same function runs twice: as before (no delay) and with requests 1 and 3 held 200 ms inside their turn.
   - It still proves the rule: with the gap set to 0 in polite-fetch.ts both tests fail ("grants 20.000 ms apart",
     "grants 131.000 ms apart"); with the delays main's assertions fail and the new ones pass. Production code is
     unchanged.
   - Value: one of the four load-timing failures that block or redden deploy checks is gone without weakening what it
     proves (G2: the grading lane's shared-host lock is what keeps grading requests from being refused).
2. **Owner question 2 sized again, with 22 runs** (no code): 0 of 396 Polymarket grading replies carried a resolution
   status; 396 of 396 paid exactly 1 and 0; 104 of 104 asked again a day later were the same. Kalshi 392 of 392 agree on
   value and status, 172 of 172 re-asked the same. BUY verdicts 30,606 of 30,606 and Best bets 14 of 14 grade the same.
   So "wait for resolved" would still hold every Polymarket grade for good, and nothing it would guard against has
   been seen.

### Data (G4)

3. **A refusal is counted by who asked, beside its shape** (exchange-pacer.ts `%<caller> <shape>` key and
   `refusedByCaller`; bets-guard.ts noteRefused passes the caller the request already carries).
   - Before (live 19:00Z): `refusedByPath` held `/markets?event_ticker&status` 2 (the 18:38Z refusal) while the props
     book (209) and the Weather board (20) both asked that shape that day, and the untagged callers (the Economy and
     Climate cards) ask it too: whose request Kalshi refused could not be read.
   - After: `bets.picture.requests.kalshi.refusedByCaller` lists the day's refusals of the named callers (CALLERS:
     weather board, props book, props gate) by caller and shape, at most 15, most first; each is at most its shape's
     `refusedByPath` count, and the rest of the shape is the untagged callers'. Sent counts, shape counts, `day`,
     `dayPathed`, `dayByCaller` and `refusedDay` are unchanged (tested).
   - Tests: src/lib/audit25/audit25.test.ts (2, through scripts/audit25-suite.test.mjs): both fail on main
     (failing-first.log), pass after; audit22's pacer tests pass unchanged.
4. **The Weather board's event-shape reads measured** (no code): 0 at 13:30Z, 20 by 19:00Z (10 in the last hour)
   against 33 batched `/markets?tickers` reads. Its batched read covers most events but not all of the day; whether its
   per-event reads are what Kalshi refuses is what upgrade 3 answers after the next refusal.

5. **The b2 bar-parser proposal closes as low value, with its count** (no code; audit24's registered descriptive
   reading): 0 of 16,481 stored sessions missing inside the Under $10 charts' spans, against a registered bar of under
   0.5%. Owner question 3 of audit24 (run b2 as a shadow) is answered by its own condition: no drops, so no shadow.
   The only residue is the newest bar: 10 of 206 lists end a session early, 3 of them with a stored close that session;
   ranked next, not acted on.

### Formulas (G4)

6. **The gap check's one figure still agrees** (no code): 43 gapped pairs checked, 0 differ; 103 pairs, 0 mismatches;
   overCap 0 on the 30 open cross rows (largest outlay $99.99 at the 100-contract cap).
7. **The open spell-rule question sized with what is live** (no code): under the current cross rule 63 of 99 spells
   were seen once at 19:30Z (61 of 64 at 16:01Z), against 5 of 53 and 60 of 126 under the two rules before it. The
   split into restarts after one missed check and real flicker needs e2e7's route (not deployed); the rule was not
   changed.

### Edges and test records

8. **No registration this round**: no record, model or pass bar changed, so there is no audit25-a. The register holds
   547 entries; the whole-register false-discovery count waits for about 700 (audit22's rule).
9. **One no-real-fetch suite for the round** (scripts/audit25-suite.test.mjs runs src/lib/audit25/audit25.test.ts; the
   child env drops NODE_TEST_CONTEXT). The host-lease test runs where it ran (scripts/ownerdec1-suite.test.mjs).

## Checks

- The related tests (scripts/related-tests.mjs: 307 files with the importers' tests of bets-guard.ts and
  exchange-pacer.ts and the always-run tests, test-list, test-figures, test-ledger, the migration tests, fetch-guard and
  every scripts/*.test.mjs among them), in 26 batches of 12 under nice, before the rebase: normally 1,840 passed and 1
  failed; ahead (scripts/clock-ahead.mjs) 1,841 passed and 0 failed. The one failure, src/lib/bets-grade.test.ts "the
  grading queue: never asked first, then the longest ago", came at a load average near 100; it passed alone three times
  (7 of 7 in the file) and in the ahead batch, and reads no line this round changes: timing under load, not this round's.
- An earlier pass over the 206 files related before the pacer change: 954 passed, 0 failed, both modes.
- After the rebase onto main (audit24 and sig12, 4fd060b2): 18 files (this round's suite and test, audit22's test,
  host-lease and the ownerdec1 suite, audit24's and sig12's suites, migrate-gate, test-list, test-figures, test-ledger, edge-ledger, flaky-ledger, fetch-guard,
  migration-plan, migration-safety-lib, bets-grade, route-policy) 103 passed, 0 failed, normally and ahead; every
  scripts/*.test.mjs: 203 files, 915 passed, 0 failed, normally and ahead.
- The host-lease file alone: 8 of 8, normally and ahead. Controls: the gap set to 0 fails both gap tests; main's test
  with the delays fails (failing-first.log).
- The narrow typecheck on the 4 changed TypeScript files: exit 0.
- The personal-information grep on the diff: 0 hits. No secret, key or local path in the diff.
- No migration, no dependency, no workflow, no package.json edit, no changelog.ts edit, no other builder's file.

## Dry-run routes (for the integrator after the deploy; all read-only, database window only)

- `/api/health?detail=1` should print `bets.picture.requests.kalshi.refusedByCaller` (and `.polymarket.refusedByCaller`):
  `[]` while no named caller's request was refused that day; after a refusal of a Weather board, props book or props
  gate request, one entry per caller and shape, for example `{caller: "weather board", path:
  "/markets?event_ticker&status", n: 1}`, each `n` at most the same shape's `refusedByPath` count. `refusedByPath`,
  `dayByCaller`, `hourByCaller`, `day`, `dayPathed` and `refusedDay` read exactly as before. Refusals counted before the
  deploy have no caller key, so the first day after the deploy can show a shape in `refusedByPath` with no caller entry.
- `/api/collect?only=audit23&step=settle` (live): `tally.runs` rising from 22; Kalshi `value disagree` and `status
  disagree` absent (0); Polymarket `status no field` equal to `settled` unless a reply ever carries the field;
  `recheck` `flipped` absent (0); `verdicts.differ` 0 and `best.differ` 0. A full day is due after 16:03Z on 12-26.
- After e2e7 deploys: `/api/bets14?mode=e2e7-spells&since=2026-12-25T13:31:48Z` (its registered expected answer is in
  research/e2e7/audit.md): `seenOnceRestarted` with `restartedThin` most of it would size owner question 1.

## Owner questions

1. (audit23 Q2, counts after 22 runs) Should a Polymarket result wait for "resolved"? **0 of 396** grading replies
   carried a resolution status, **0 of 396** paid inexactly, **0 of 104** changed a day later. Waiting would stop every
   Polymarket grade. I suggest no change and one more read after a full day (16:03Z on 12-26). Not changed.
2. (e2e7 Q1) A spell ending only after two missed checks: the current cross rule holds **99** spells, **63** seen once
   (19:30Z); how many of the 63 are restarts after one missed check needs e2e7's route after its deploy. Not changed.
3. (audit23 Q1) BUY verdicts graded void on a ceiling void: **0** ceiling voids stored (94 Polymarket exchange voids
   only), so 0 rows affected. Not changed.

## Not verified

- Every new field live: `refusedByCaller` needs a deploy and then a refusal of a named caller's request.
- A full day of the settle tally (22 runs read), a full day of `dayByCaller` (after 10:40Z on 12-26), item D's field
  rows (no field or ladder row open at any check read), and which caller the 18:38Z refusal hit.
- e2e7's `mode=e2e7-spells`: not deployed. Why 10 Under $10 charts end before 12-24 (`step=bars` newestBehind): not
  traced.
- That the host-lease test never fails under any load: it passed in every batch run here, normally and ahead; the
  remaining timing assumption is that PGlite's now() and Date.now() read one clock (scripts/clock-ahead.mjs relies on
  the same), with 1 ms for rounding.

## Skipped (low value)

- The whole-register false-discovery count: 547 entries, rule waits for about 700.
- The other load-timing tests preship lists (bets.test.ts "a short grading share", tabs7 "a slow central-bank read",
  ux1 "replay in well under a second"): ranked next, not done here (the first needs a virtual clock through the pacer;
  the last is a speed claim whose bound is the point).

## Ranked next-round list

1. Grading (G2): read `step=settle` after a full day (16:03Z on 12-26): flipped, unsettled, differ; whether any
   Polymarket reply carries a resolution status; then the Best buys first grade (12-31 13:03Z) through e2e3's
   best-grade route and sig4-best-first-grade.
2. Data (G4): after this deploys and the next Kalshi refusal, read `refusedByCaller`; if the Weather board's per-event
   reads are refused, size how many of its 20 a day the batched read could carry.
3. After e2e7 deploys: `mode=e2e7-spells` against its registered expected answer; size owner question 1 with counts.
4. Data (G4): the 10 Under $10 charts whose newest bar is a session behind (3 with a stored close): whether the
   readers that take the newest bar (squeeze up5, Explosive H2/H5) score those rows on a stale session.
5. Test gate: bets.test.ts "a short grading share asks both exchanges in turn" with a virtual clock through the
   pacer (same assertion, no wall-clock budget), the next preship-listed load failure.
6. The next whole-register count near 700 entries.

## Changelog lines

- fix: The deploy check's host-lock test now judges the 250 ms gap between Coinbase requests on the database clock that keeps it, so a loaded machine no longer fails it while a missing gap still does.
- data: When Kalshi refuses a request, the health counts now say whether it was the Weather board's, the props book's or the props gate's request, beside the request's shape.
- data: A count over every stored Under $10 chart found no trading session left out by the stock bar reader (0 of 16,481), so the registered second bar reader stays unused.
