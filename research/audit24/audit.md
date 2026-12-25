# audit24: data, formulas and grading (audit track round 13 of 40)

Focus (briefs/focus-1225.md): G2 (buy records graded right) and G4 (every shown figure traced and tested). UI/UX is
ranked last; this round changes no page.

I read the site on 2026-12-25 at 13:00Z, 13:30Z, 14:00Z, 14:30Z, 16:00Z and 16:30Z, inside the database windows, through its
read-only routes. audit23 reached main at about 15:45Z and was live by 16:00Z (build 5b2d94fe, with e2e5). No pause or
hold was lifted, no outside host was asked from this Mac, and every test ran with scripts/no-real-fetch.mjs loaded. No
model, pass bar, verdict or scored entry was changed. No entry was scored.

What the owner can now trust:
- The feeds list no longer says a feed the owner paused was "paused after a refusal" and will be "asked again a day
  after it": its words now say what its reason line says (not asked until the owner clears it), and the header sentence
  counts the owner's pauses apart from real refusals.
- How often the stock bar parser drops a session (a bar Yahoo left without a volume) can be counted on the stored charts,
  each drop judged by the second price store, with the registered records those bars feed listed and tested. A second
  parser that keeps those bars is registered with its expected answer and wired to nothing, so no record changes until
  the owner says yes.
- Every graded BUY verdict (30,132 rows) and Best bets row (12) grades the same from today's stored results, and no
  ceiling void is stored, so owner question 1 (verdict void timing) affects no row today.
- In the first five grading runs on the new build, every settled market agreed with the exchange's other field (Kalshi
  105 of 105 on value and status; Polymarket 188 of 188 paid exactly 1 and 0) and every result asked again a day later
  was the same (56 of 56). Polymarket sent no resolution status on any of them.

## Live readouts

| Item | Read | What it says |
|---|---|---|
| 1. `step=settle` (audit23, live from 16:00Z) | 16:01Z: `tally: null`; `verdicts` 30,132 rows, 30,132 same, **differ 0**; `best` 12 rows, 12 same, **differ 0**; `storedVoids`: Polymarket exchange-void 94, nothing else | No grading run had finished on the new build yet, so the cross-check and the day-old re-ask have no counts. Every graded record grades the same from today's results. No ceiling void and no Kalshi void is stored at all. |
| 1. `step=settle` after five grading runs | 16:30Z (runs since 16:03:18Z: 5): Kalshi 105 settled, **value agree 105, status agree 105**; Polymarket 188 settled, **exact agree 188**, **status no field 188**; recheck Kalshi 37 same, Polymarket 19 same, **flipped 0**; last run's free places Kalshi 0, Polymarket 20; verdicts 30,159 of 30,159 same, best 12 of 12; storedVoids unchanged | Kalshi and the day-old re-ask read as audit23 expected (0 disagree, 0 flipped). Polymarket: 0 inexact payouts (audit23 expected a few percent) and 100% without a resolution status (expected a few percent): the field is absent from every grading reply, so the "wait for resolved" rule of owner question 2 could never be met as the replies stand. |
| 2. `step=rules` (audit23) | 16:01Z: 4,620 spells since 2026-12-05T18:41Z; **in transition 58 (1.26%)** | "A few percent" holds. Pooled words: cross lasting (4,298, median 90.4 min), ladder lasting (110, 178.5), field-yes lasting (171, 30.6), field fleeting (26, too few), deadline fleeting (14, too few), threshold (1). |
| 2. The current cross rule | audit22 at-100: 64 spells, **61 seen once**, median 0 min, `fleeting` | Every older cross rule reads `lasting` (original 3,998 spells, 112.3 min; audit20 53, 59.8; audit21 126, 59.0, 60 seen once). The newest rule has had about 2.5 hours outside its transition (about five checks), so part of this is right-censoring, but 61 of 64 seen once is more than censoring alone gives. Next round (below); not changed here. |
| 3. `dayByCaller` (Kalshi) | 13:00Z and 13:30Z, about 2 h 50 min after audit22's deploy (not a day) | 13:30Z: props book 63 `/markets?event_ticker&status`, 15 `/events?series_ticker&status`, 1 `/markets?tickers`; Weather board 8 `/markets?tickers`, 3 `/events?series_ticker&status`, **0** `/markets?event_ticker&status`. The Weather board still asks no event shape. A full day is due after 10:40Z on 12-26. |
| 3. `refusedByPath` | 13:00Z and 13:30Z: `[]` (Kalshi and Polymarket) | `refusedDay` 3, `lastRefusalAt` 09:38:23Z, before audit22's deploy: no refusal since, so no shape yet. |
| 3. `record.kinds` (item D's field rows) | 13:00Z (check 12:39Z): cross 31 rows, $8.36, max outlay $99.99, overCap 0. 13:30Z (check 13:09Z): cross 30 rows, $8.42, overCap 0 | Still no ladder or field row open at a check, so item D's first field rows cannot be read yet. Gap check: 136 and 121 pairs, 52 and 49 gapped, mismatches [], fields 30 and 29 checked, eatenOnOne 0, oneFigure.differ 0. |
| 4. Bar parser drops, Under $10 (e2e4's `squeeze-sessions`, live from 13:30Z) | 14:00Z and 14:30Z: 171 Under $10 rows with session parts, above20 and up5 **171 agree, 0 differ**; 142 Explosive rows have no session parts yet (the board is rebuilt on the next session) | Over each Under $10 stock's last 21 bars no session is missing at all. This was read before this round's registration and is disclosed in it. |
| 5. `/api/feeds?state=paused` (before the fix) | 13:00Z: 9 paused warmed feeds, header "9 paused after a refusal" | 6 of the 9 are owner-paused (`status: paused-by-us`): feed:eia-weekly, feed:s4-eia-retail, feed:sweep-eia930, macro-extra:eia, macro-extra:stocks (api.eia.gov) and feed:commod-eia-days (www.eia.gov), each with text "paused after a refusal N hours ago; asked again a day after it" beside "no request is made until the owner clears it". 3 are real refusals: feed:commod-eia-petroleum, macro-extra:bls, macro-extra:claims. |
| Kalshi day | 13:30Z | 5,456 requests, peak 0.268 a second against the pacer's 2.5. |

## Upgrades by part

### Data (G4)

1. **Owner-paused feeds say what their reason line says** (feed-cadence.ts judgeBase).
   - Before (live 13:00Z): feed:eia-weekly, last read 12-18, said "paused after a refusal 3 hours ago; asked again a day
     after it." The gate re-stamps the pause each day, so the hours were the gate's, no request was ever going to be
     made, and the reason line beside it said "api.eia.gov paused (owner 2026-12-24); no request is made until the owner
     clears it." 6 of the 9 paused feeds read this way.
   - After: a feed whose every host is gated (the owner's pause, or the refused list) says
     "feed:eia-weekly: not asked: api.eia.gov paused (owner 2026-12-24); no request is made until the owner clears it;
     last read 7 days ago." Its state stays `paused` (filters and counts unchanged). A real refusal reads as before.
   - Test: fails on main (research/audit24/failing-first.log), passes after.
2. **The feeds header counts the owner's pauses apart from refusals** (feed-cadence.ts judgeFeeds `pausedByUs`,
   feedsSentence).
   - Before (live): "Of 183 feeds the collector keeps warm: 172 on time, 2 late (past twice their cadence), 9 paused
     after a refusal."
   - After (expected on the same rows): "... 3 paused after a refusal, 6 not asked until the owner clears them (an owner
     pause or the refused list)." A caller that passes no `pausedByUs` reads as before.
   - Test: fails on main, passes after.
3. **The bar parser's drops measured on the stored charts** (audit24/bar-gaps.ts, bar-gaps.server.ts;
   `/api/collect?only=audit24&step=bars`; register 2026-12-25-audit24-bar-volume-gaps).
   - Before: e2e5 found that parseYahooBars (and cheap-context.ts parseChart) drop a whole stock bar whose volume Yahoo
     left empty, but nothing counted how often, or which records read those bars.
   - After: the route counts, for every Under $10 stock's stored breakout digest (30 bars) and chart digest (50
     volumes), the NYSE sessions missing inside its span and whether its newest bar is behind the session its read was
     for, and looks each missing (stock, session) up in closes_daily: a stored close means the stock traded and the
     chart's bar was left out or blank. Selects only, database window only.
   - Tests: the calendar (weekends, Christmas), the settle rule of the newest bar, the per-store tally, the second-store
     judgement, the route on PGlite, the window guard, selects only.

### Formulas (G4)

4. **Which registered records read the dropped bars, traced and tested** (bar-gaps.ts FED_RECORDS).
   - Breakout rules forward (readChart, stocks); the Explosive board v1 and v2 (the shortlist's charts); explosive H2
     and H5 forward (stockSession: a dropped session D leaves the row without its move, gap and cost tier, because
     `bars.days.indexOf(D)` is -1); explosive H3 forward (explodeAfter: the 21-bar horizon reaches one session further
     per dropped bar); squeeze v1, v2 and v3 (the chart parts above20, rvol2 within 5 and up5, counted by bar; v3 also its
     20-bar close window). Coins, futures and currencies read no volume (VOLUME_KINDS), so they drop nothing.
   - Test: every id is in research/register.json, and every reader named still calls the parser.
5. **A second parser registered with its expected answer and wired to nothing** (audit24/bars-b2.ts parseYahooBarsB2;
   register 2026-12-25-audit24-bars-b2-proposal, "not yet run").
   - b2 keeps a stock bar with a good close and no volume, its volume marked not known (NaN, the day in `noVolume`);
     a b2 reader must read a volume figure as not known when its window holds such a bar. parseYahooBars is unchanged
     in place.
   - Tests: b1 drops the bar and b2 keeps it; b2 equals b1 byte for byte when every bar has a volume and for kinds that
     need none; nothing but this round's test imports b2; b1's drop line is still there.
6. **The gap record's rule split reads as registered** (no code): 58 of 4,620 spells in transition (1.26%), against
   audit23's expected "a few percent at most".

### Grading (G2)

7. **Every graded buy record grades the same from today's results** (no code, audit23's route on the first read after
   its deploy): BUY verdicts 30,132 of 30,132 the same; Best bets rows 12 of 12. Expected 0 differences; 0 found.
8. **Owner question 1 sized** (no code): the stored voids are 94 Polymarket exchange voids and nothing else: no ceiling
   void (the 120-day one) and no Kalshi void. So no BUY verdict is graded void on a void that could later be replaced;
   the question affects 0 rows today.
9. **Owner question 2 sized** (no code, audit23's route after five grading runs): of 188 Polymarket markets settled by
   our verdict, 188 paid exactly 1 and 0 and 188 carried no resolution status; 19 day-old results asked again, 19 the
   same. So "wait for resolved" would hold every Polymarket result for good on these replies, while no inexact payout and
   no flip has been seen. Kalshi: 105 of 105 agree on value and status, 37 of 37 re-asked the same.

### Edges and test records

10. **Both entries came before the code**, in one registration commit with two test-ledger rows (one "running", one
    "not yet run") and their expected answers. The one count seen before the entry (e2e4's 171 agree, 0 differ) is
    disclosed in it.
11. **One no-real-fetch suite for the round** (scripts/audit24-suite.test.mjs runs src/lib/audit24/audit24.test.ts; the
    child env drops NODE_TEST_CONTEXT): 10 tests; the two feed tests and the route test fail first on main (the other seven test new pure code).

Each part has at least two upgrades: data 1-3, formulas 4-6, grading 7-9, edges 10-11.

## Checks

- The related tests (scripts/related-tests.mjs: 419 files with the importers' tests and the always-run tests), in 14
  batches of 30 under nice: normal 2,941 passed, 0 failed; ahead (scripts/clock-ahead.mjs) 2,939 passed, 2 failed, both timing tests at a load average of about 23 that pass
  alone in ahead mode: src/lib/ux1.test.ts "ten years of daily closes replay in well under a second" (3,021 ms in the
  batch, 591 ms alone) and src/lib/jobs/host-lease.test.ts "the host's published gap holds across lanes" (3,160 ms in the
  batch, passed alone). Timing-only, not this round's: neither reads a file this round changes.
- After the rebase onto src3 (500e636f): 19 files (this round's suite and test, src3's suite, audit23's test, the feeds
  tests, route-policy, test-ledger, test-list, test-figures, edge-ledger, the register-wide FDR test, fetch-guard,
  migration-plan, migration-safety-lib, flaky-ledger) 144 passed, 0 failed, normally and ahead.
- The narrow typecheck on the 7 changed TypeScript files: exit 0 (before and after the rebase).
- The personal-information grep on the diff: 0 hits.

## Dry-run routes (for the integrator after the deploy; all read-only, database window only)

- `/api/collect?only=audit24&step=bars` should print `ok: true`, `symbols` (the Under $10 context's stocks), `byStore.breakout` and `byStore.volumes` (`lists`, `sessions`, `missing`, `listsWithMissing`, `newestBehind`,
  `examples`), `secondStore.span` and `secondStore.newest` (`withClose`, `noClose`, `bySource`, `withCloseExamples`), and
  `fedRecords` (9 rows). Registered expectation: `missing` under 0.5% of `sessions` and in under 5% of lists; e2e4's
  count makes 0 likely for the breakout digests' last 21 bars. Outside the window: 409 "outside the database window";
  another step: 400 "step is bars".
- `/api/feeds?state=paused` should print, for feed:eia-weekly, feed:s4-eia-retail, feed:sweep-eia930,
  macro-extra:eia, macro-extra:stocks and feed:commod-eia-days, text "<key>: not asked: <host> paused (owner
  2026-12-24); no request is made until the owner clears it; last read N days ago.", the same `state: paused`,
  `status: paused-by-us` and `nextTry: null` as now; the three refused feeds' text unchanged. The header `text` should
  read "... 3 paused after a refusal, 6 not asked until the owner clears them (an owner pause or the refused list)" while
  the same 9 are paused; `counts.paused` stays 9.
- `/api/collect?only=audit23&step=settle` (live since 16:00Z): `tally.runs` rising from 5 (16:30Z); Kalshi `value
  disagree` 0 and `status disagree` 0; Polymarket `status no field` equal to `settled` (188 of 188 at 16:30Z) and `exact
  disagree` 0 so far; `recheck` `flipped` 0; `verdicts.differ` 0 and `best.differ` 0.

## Owner questions

1. (audit23 Q1, now with a count) Should a BUY verdict graded void on a ceiling void wait like the Best bets rows? Count
   today: **0** ceiling voids stored, so 0 verdict rows are affected (94 stored voids, all Polymarket exchange voids).
   Not changed: a grading rule of a registered record.
2. (audit23 Q2) Should a Polymarket result wait for "resolved"? Counts (five grading runs, 16:03Z to 16:30Z): **188 of
   188** settled markets came with no resolution status, **0 of 188** at an inexact payout, **0 of 19** flipped a day
   later. Waiting for "resolved" would stop every Polymarket grade as the replies stand; I suggest no change, and a
   re-read after a day of runs. Not changed.
3. Should the proposed second bar parser (b2) run as a shadow beside b1 on the stocks' charts? It changes no record; it
   would add one shadow count per chart read. Only worth it if the bars count shows drops (e2e4's read shows 0 of 171
   Under $10 rows). Not acted on.
4. From audit22, still open: the book walk rule's rewording, and a cross-process Kalshi count. Not acted on.

## Not verified

- Everything `step=bars` prints: it needs a deploy of this branch. The Explosive board's charts cannot be counted from
  the store (its rows keep no days); e2e4's session parts for the board come with the next session's board.
- The new feeds words on the live page: they need a deploy. The status page's own line (data-status.tsx, "paused after
  a refusal, asked again ...") reads the schedule rows, not this text, and is left as it is (display only, ranked last).
- A full day of audit23's settle tally (five runs read), a full day of `dayByCaller` (after 10:40Z on 12-26),
  `refusedByPath` after a refusal, and item D's field rows (no field was open at any check read today).
- Why the current cross rule's spells are almost all seen once (below).

## Skipped (low value)

- Changing the bar parser in place: it feeds registered records; the proposal is registered instead.
- The whole-register false-discovery count: 540 entries; audit22's rule waits for about 700.

## Ranked next-round list

1. Grading (G2): read `step=settle` after a day of grading on the new build (five runs read: 0 disagree, 0 flipped,
   Polymarket no status on 188 of 188): `flipped`, `unsettled`, `differ`, and whether any Polymarket reply ever carries
   `umaResolutionStatus` on the grading request's shape (if never, say so in owner question 2's record). Then the Best buys first grade
   (12-31 13:03Z) through e2e3's best-grade route.
2. Formulas (G4): the current cross rule's spells: 61 of 64 seen once, median 0 minutes, against 59 to 112 minutes under
   every older rule. Split censoring (spells first seen at the last check) from flicker (a pair paying at 100 on one
   check and not the next) with a read-only count over arb_sightings by first_seen and checks; if flicker, say whether
   it comes from the 100-pair cap or from the books read that run. Do not change the record without a registration.
3. Data (G4): read `step=bars` after this deploys; if any drop is found, size it per registered record; else close the
   b2 proposal as low value.
4. Data: a full day of `dayByCaller`; `refusedByPath` after the next refusal; item D's first field rows.
5. Edges: the next whole-register count near 700 entries.

## Changelog lines

- fix: The feeds list now says a feed whose source the owner paused is not asked until the owner clears it, instead of "paused after a refusal, asked again a day after it", and the header counts those apart from sources that refused a request.
- data: A read-only check counts how often a stored stock chart is missing a trading session that the stock bar reader left out for an empty volume, judges each against the second price store, and lists the registered records those bars feed.
- data: A second stock bar reader that keeps a session with a good close and no volume is registered with its expected answer and used by nothing yet, so every record keeps reading bars as registered.
