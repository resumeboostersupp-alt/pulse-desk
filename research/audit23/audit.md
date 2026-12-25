# audit23: data, formulas and grading (audit track round 12 of 40)

Focus (briefs/focus-1225.md): G2 (buy records graded right) and G4 (every shown figure traced and tested). UI/UX is
ranked last and this round changes no page.

I read the site on 2026-12-25 at 09:36Z, 10:00Z-10:03Z and 11:30Z, inside the database windows, through its read-only
routes. audit22 reached main at 10:31Z (its code commit) and was live by the 10:40Z bets run (its caller counts and the
forced flush show in the 11:30Z read). No pause or hold was lifted, no outside host was asked from this Mac, and every
test ran with scripts/no-real-fetch.mjs loaded. No model, pass bar, verdict or scored entry was changed. No entry was
scored.

What the owner can now trust:
- Every settled market the grader reads is checked again on a field of the exchange's own answer that our verdict does
  not use, and stored results are asked again a day later, in the grading requests already sent. A stored outcome that
  disagrees with the exchange is listed, never applied.
- Every graded BUY verdict and Best bets row can be graded again, by its own rule, from the results as they stand now,
  so a record graded on a result that later changed is found.
- The 2027-03-06 reading of the gap record will say which rule logged its spells, beside the reading as registered.

## Live readouts

| Item | Before | After audit22's deploy (11:30Z read) |
|---|---|---|
| 1. Kalshi books in `hourByPath` against the run notes | 07:00Z: 0 counted, 61 read (audit22); 10:03Z: 8 counted, 8 read (09:10Z run) | **99 counted, 99 read** (10:40Z run "Kalshi books 48 of 48", 11:10Z "51 of 51"). The gap check's book reads are no longer lost. |
| 1. Other steps still losing counts | not measured | Not traced here: e2e4 owns it (net-meter.ts flushNetMeter writes the pacer's counts forced at each route's end; patch e2e4-b). I did not duplicate it. |
| 1. `refusedByPath` | did not exist | `[]`. The day's 4 Kalshi refusals all came before the deploy (last 09:38:23Z, the props book at the 09:30Z bets run, a 429), so none has a shape yet. |
| 2. `dayByCaller` (four hours of the deploy only, not a day) | did not exist | `/markets?event_ticker&status`: props book 12 of the hour's 38, Weather board **0**, the rest (cards, untagged) 26. Weather board: 2 `/markets?tickers` and 2 `/events?series_ticker&status`. audit20's saving holds: the Weather board no longer asks the event shape at all. A full day is needed for the day share. |
| 3. `record.kinds` | did not exist | cross: 33 rows open at 11:09Z, $9.21 in all, largest outlay $99.99, **overCap 0**. No ladder or field row was open at that check, so item D's field rows could not be read yet. |
| Gap check | 10:00Z: 34 pairs, 11 gapped (the 09:30Z run stored no Kalshi list) | 137 pairs, 51 gapped, `mismatches: []`, fields `mismatches: []`, `eatenOnOne` 0, `oneFigure.differ` 0. |
| 5. lanes-check | audit22: `reEnable.ok` false (02:00Z and 05:00Z refusals) | 10:00Z and 11:30Z: `reEnable.ok: true`, "no lane window would fail under today's rule", no new takeover (7). The 07:00Z bets window stored "failed" now replays degraded (weak8's lanes change). |
| 5. Whole-register count | 527 entries at audit22 | 533 entries. Not run: audit22's rule is the next count near 700 entries. |
| Kalshi day | 4,987 requests, refusedDay 3 (07:00Z, audit22) | 5,104, refusedDay 4, peak 0.268 a second against the pacer's 2.5. Grading share 258 a day. |

## Upgrades by part

### Grading (G2)

1. **Every settled reply is read again on a field our verdict does not use** (audit23/settle-check.ts kalshiCross,
   polymarketCross; bets.server.ts gradeBets keeps the due bets' replies).
   - Before: a result was written from one field of one reply (Kalshi `result`; Polymarket `outcomePrices` with
     `umaResolutionStatus` only when present) and nothing else was looked at. Polymarket settles a closed market with no
     resolution status at all, and takes 0.99 and 0.01 as paid.
   - After: Kalshi's settlement value (`settlement_value_dollars`, else `settlement_value` in cents) and status, and
     Polymarket's resolution status and exact 1/0 payouts, are counted per run as agree, disagree or absent, with
     examples of each disagreement. A field the exchange does not send is counted as absent, never as agreement.
   - Tests: the yes/no/value/status grid; a 0.995 payout with no status is counted twice (no status, inexact); a market
     our verdict does not settle is not counted.
2. **Stored results are asked again a day later in the free places of the last grading request** (settle-check.server.ts
   recheckPicks; bets.server.ts gradeBets).
   - Before: a stored result was never looked at again (except a ceiling void), so a result the exchange corrected later
     would grade every record wrong for good.
   - After: each exchange's last request of a run (60 Kalshi tickers, 40 Polymarket ids) is filled with results written
     24 to 24.5 hours earlier, those a BUY verdict names first. They are read into their own record: never graded, never
     queued, never rewritten. A full last request carries none. Same requests, same pace, same host.
   - Tests (PGlite, fake exchange): one Kalshi and one Polymarket request as before, the day-old results in them, the one
     written an hour ago not; a stored yes the exchange now calls no stays yes in bet_results and is counted `flipped`;
     a stored void now settled is counted `settled now`; the re-asked ids leave no grading-queue row; 60 due bets leave
     no free place. All three grader tests fail on main's bets.server.ts (research/audit23/failing-first.log).
3. **Every graded bet record graded again from today's results** (settle-read.server.ts regradeVerdicts, regradeBest;
   `/api/collect?only=audit23&step=settle`).
   - Before: a graded row is never rewritten, and nothing said whether today's stored results would grade it the same.
     bet_verdicts grades a row void as soon as a void is stored, ceiling voids included, and a ceiling void can later
     be replaced by a real result.
   - After: the route grades every graded BUY verdict (gradeRow) and Best bets row (gradeBestPick, with the 30-day late
     rule as it stood at grading) again and lists any that would change, and counts stored voids by reason per
     exchange. Selects only.
   - Test: three verdict rows, one same, one with a wrong result, one void now settled: two named.

### Formulas (G4)

4. **The gap record's reading by rule** (audit23/gap-eras.ts eraTable, ruleOf, GAP_RULES; gap-eras.server.ts;
   `/api/collect?only=audit23&step=rules`; register 2026-12-25-audit23-gap-reading-by-rule).
   - Before: arb_sightings has no rule column, and six rules have logged it (original, audit16 fields, audit20 cross,
     ladders and related rows, audit21 cross, audit22 cross and ladders, audit22 fields). The one reading on 2027-03-06
     would pool them.
   - After: the registered reading is kept as registered over every spell, and beside it the same word per source, kind
     and rule: a spell belongs to the rule in force at its first sighting (rule start = its code commit's time on main),
     the 3 hours after a start are `in transition`, a spell open across a later start is counted in `spans`, and each
     kind's newest rule is named `current`.
   - Tests: boundaries per kind (audit21 touches cross only, audit16 fields only, related rows audit20 only), the
     transition edge to the millisecond, a spanning spell; every GAP_RULES id is a registered amendment of the gap record
     and in time order; the pooled word unchanged beside the per-rule words; the route on PGlite.
5. **The record at 100 a side holds live** (item 3, no code): `overCap` 0 on 33 open cross rows, largest outlay $99.99.
6. **The gap check's books and the hour count agree** (item 1, no code): 99 and 99.

### Data (G4)

7. **Stored voids by reason** (settle-read.server.ts `storedVoids`): the route counts bet_results' voids per exchange by
   reason (exchange-void, ceiling, none), the figure behind "recorded as void" in the grading notes, for the first time
   in one read.
8. **audit20's Weather board saving holds** (item 2, no code): 0 of 38 `/markets?event_ticker&status` in the hour were the
   Weather board's; it asks `/markets?tickers` in one batch (2 an hour) and 2 event lists.
9. **The refusal record is ready for the next refusal** (item 1, no code): `refusedByPath` is `[]` with all 4 of the
   day's refusals before the deploy; the next one will name its shape.

### Edges and test records

10. **Both entries came before the code**, in one registration commit with two test-ledger rows "running" and their
    expected answers; test-ledger, test-list, test-figures and flaky-ledger tests 27 of 27 normally and ahead.
11. **One no-real-fetch suite for the round** (scripts/audit23-suite.test.mjs runs src/lib/audit23/audit23.test.ts; the
    child env drops NODE_TEST_CONTEXT): 13 tests. The grader tests fail first on main.

Each part has at least two upgrades: grading 1-3, formulas 4-6, data 7-9, edges 10-11.

## Checks

- The related tests (scripts/related-tests.mjs: 470 files with the importers' tests and the always-run tests): normal
  3,389 passed, 0 failed; ahead: see the report (run in batches of 30 under nice).
- The narrow typecheck on the 9 changed TypeScript files: exit 0.
- The personal-information grep on the diff: 0 hits.

## Dry-run routes (for the integrator after the deploy; all read-only, database window only)

- `/api/collect?only=audit23&step=settle` should print:
  - `tally: null` until the first grading run after the deploy; then `tally.since` (that run), `runs` rising each run;
  - `tally.cross.kalshi`: `settled`, `value agree` / `value no field`, `status agree`, and **`value disagree` 0,
    `status disagree` 0** (registered expectation);
  - `tally.cross.polymarket`: `settled`, `status agree` / `status no field`, `exact agree` / `exact disagree` (a few
    percent expected on the last two);
  - `tally.recheck.kalshi` and `.polymarket`: `same`, `not returned`, and **`flipped` 0**; `tally.last.spare` the free
    places of the last run (0 when the queue filled the last request);
  - `verdicts` and `best`: `rows`, `same`, **`differ` 0** (any `differ` names its rows in `examples`);
  - `storedVoids`: one row per exchange and reason.
- `/api/collect?only=audit23&step=rules` should print `rules` (the six), `transitionHours: 3`, `since` (the first
  spell, 2026-12-06 or after), and `table.pooled` (one row per kind: spells, median, word as registered),
  `table.byRule` (per source, kind and rule: spells, spans, seenOnce, median, word, tooFew), `table.current` (each
  kind's newest rule: cross and ladder `2026-12-25-audit22-gap-record-at-100`, field
  `2026-12-25-audit22-gap-fields-at-sets`, related rows `2026-12-24-audit20-gap-sightings-at-size`).
- Outside the window both answer 409 "outside the database window".
- The grading notes ("bets graded N of M closed") should read as before; the grading share of `dayByShare` should not
  rise from the round (same requests, longer URLs).

## Owner questions

1. bet_verdicts grades a BUY verdict void as soon as any void is stored, ceiling voids included (120 days after the
   close), and a ceiling void is later replaced if a result appears. Should such a verdict wait, like the Best bets rows
   do (a void read as "not yet" until 30 days late)? Not changed: it is a grading rule of a registered record. The
   settle route will show whether any row is affected.
2. Polymarket results are written for a closed market with no resolution status and at payouts of 0.99 and 0.01. If the
   cross-check finds any of those flipped a day later, should the rule wait for "resolved"? Not changed.
3. From audit22, still open: the book walk rule's rewording, and a cross-process Kalshi count. Not acted on.

## Not verified

- Everything the settle and rules routes print: they need a deploy. Whether Kalshi's market reply carries
  `settlement_value_dollars` or `settlement_value` at all (counted as absent if not).
- How many free places the last requests have on a normal run (`tally.last.spare` will say; when the queue fills them,
  the re-ask samples nothing).
- Item D's field rows (no field row was open at the 11:09Z check) and a full day of `dayByCaller`.
- Other steps still losing pacer counts (e2e4's round).
- Anything on a page: this round changes no page.

## Skipped (low value)

- The whole-register false-discovery count: 533 entries; audit22's rule waits for about 700.
- A per-minute Kalshi view across processes: owner question, needs a kv shape.
- Tagging the Economy and Climate cards: market.functions.ts was another builder's file; the remainder of the shape
  (26 of 38) is theirs.

## Ranked next-round list

1. Grading: read `step=settle` after a day of grading: any `flipped`, `unsettled` or `differ`, and the Polymarket
   no-status and inexact shares; answer owner questions 1 and 2 with counts.
2. Formulas: read `step=rules`: spells per rule and the current rule's spells; check `in transition` is a few percent.
3. Data: a full day of `dayByCaller` (Weather board share of each Kalshi shape) and `refusedByPath` after the next
   refusal.
4. Data: item D's first field rows in `record.kinds` (dollars at least the one-set figure times sets).
5. Edges: the next whole-register count near 700 entries.

## Changelog lines

- data: Every settled market the grader reads is now checked against a second field of the exchange's own answer, and stored results are asked again a day later in the grading requests already sent, so a stored outcome that disagrees with the exchange is listed for review.
- data: A read-only check grades every graded buy verdict and Best bets row again from today's stored results and names any whose grade would change.
- data: The gap record's March reading will also be given per logging rule, so a reading carried by spells logged under an old rule can be told apart.
