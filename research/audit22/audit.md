# audit22: data, formulas and edges (audit track round 11 of 40)

Focus (briefs/focus-1225.md): G4 first (every shown figure traced and tested), then G1 and G2. UI/UX is ranked last and
this round changes no page.

I read the site on 2026-12-25 at 07:00Z-07:01Z and 07:30Z, inside the database windows, through its read-only
routes. The deployed build was c837f056 (models2/e2e2 follow-ups), so audit21 (merged 01:10Z) was live for about six
hours. Jobs-mode was not touched, no pause or hold was lifted, no outside host was asked from this Mac, and every test
ran with scripts/no-real-fetch.mjs loaded.

Owner items (OWNER YES 2026-12-25):
- C. The gap record is capped at 100 contracts a side (upgrade 6). Register amendment
  2026-12-25-audit22-gap-record-at-100, in its own commit with a test-ledger row and the expected answer, before any code.
- D. Fields are logged at their sets (upgrade 7). Register amendment 2026-12-25-audit22-gap-fields-at-sets, in its own
  commit, the same way.
- E. The book walk stays as built. Its first day is not complete (it shipped about 01:10Z), so the readout below is of
  its first six hours. **Its condition did not hold: Kalshi's `refusedDay` was 3, not 0.** But it was never 0 before
  the walk either: the reads of 2026-12-24 (audit18 to audit21, 07:30Z to 19:30Z) held 11 to 16 Kalshi refusals in the
  day. Three refusals fell after the walk shipped (02:00Z, 05:08Z and 07:08Z), all on a list read, not on a book. I changed nothing in the walk; see owner question 1.

No model, pass bar, verdict or scored entry was changed. No entry was scored.

What the owner can now trust:
- The gap record and the gaps list show one size: a cross pair, a ladder and a field are logged at no more than 100 a
  side, as the page shows them.
- A field that pays when bought as one order a leg of its sets is logged, not missed.
- The exchange request counts on the health page include the requests made at the end of each step. Before, the
  gap check's book reads were lost from them.
- The next exchange refusal names the request shape it refused, so whether the book walk was refused can be read.
- A shared request shape says how much of it was the Weather board, the props book line and the props gate.

## E: the book walk's first six hours (07:00Z read)

| Figure | Readout |
|---|---|
| R of W (run notes kept, 04:40Z-06:40Z) | 59 of 59, (05:09Z not checked: Kalshi cooling off), 59 of 59, 15 of 15, 46 of 46. Every wanted book was read. |
| Gap check seconds | 25.2, 0.7 (the cooled-off run), 25.2, 7.5, 20.6. All under the 45 s share. |
| Kalshi `refusedDay` | **3** (`refusedHour` 0). Last counted refusal 05:08:24Z on the host, no Retry-After. |
| A refusal the counts missed (07:30Z read) | The 07:09Z bets run stored 0 Kalshi pages ("an exchange refused a request") and skipped the gap check. `venues.kalshi.refusedAt` (the kept refusal list) reads 07:08:11Z, but `refusedDay` stayed 3, `refusedHour` 0 and `lastRefusalAt` 05:08:24Z. The refusal was written to the refusal list and lost from the counts, the same loss as the book reads (upgrade 1). |
| Where the refusals fell | The 02:00Z and 05:00Z bets windows. Both failed with "bets stored 0 Kalshi (0 pages, partial) ... an exchange refused a request": the list read at the start of the run, not the book walk. The 05:00Z run's gap check was skipped ("Kalshi refused a request a short while ago"). The book walk before it ended about 04:40Z, 28 minutes earlier. |
| Orderbook per hour | Read in the run notes: 61 books in the 06:00Z hour (15 + 46), about 90 an hour at two full checks. Counted in `hourByPath`: **0**. `dayByPath` `/markets/*/orderbook`: 283 (191 at 19:30Z on 12-24). The counts were being lost (upgrade 1). |
| dayByPath (Kalshi, top five) | `/markets?event_ticker&status` 969, `/events?cursor&status` (lists) 713, `/events?series_ticker&status` 705, `/markets?tickers` (live) 444, `/markets/*/orderbook` 283. Day 4,987 requests, peak 0.223 a second, against the pacer's 2.5 and Kalshi's published 20. |
| Gap checks a day | 45 (`checksDay`). |
| Kalshi `refusedDay` before the walk | 16 (07:30Z and 08:30Z on 12-24, audit18), 13-14 (10:36Z-12:00Z, audit19), 14 (13:00Z, 13:33Z, audit20), 11 (19:30Z, audit21). Last refusals 05:37Z and 11:38Z on 12-24. |

Reading: Kalshi refuses this site a few times most days, with or without the walk. The day read at 07:00Z (07:00Z on
12-24 to 07:00Z on 12-25) is 18 hours before the walk and 6 after it, so its 3 cannot be split by the walk. Upgrade 1
also means refusals counted near a step's end could have been lost, like the book reads. The three refusals since the deploy came at the list read at the start of a bets run, not
in the walk; the 05:08Z one came 28 minutes after the nearest walk, at about 1% of Kalshi's published pace. That points away from the
walk. Nothing recorded which request was refused, or what else asked Kalshi in the same minute from the other lanes'
processes (the pacer paces one process). Upgrade 2 records the refused shape from the next deploy.

## Lanes readout (lanes on since 2026-12-24T10:02:45Z; windows 01:00Z to 06:30Z)

- `reEnable.ok: false`: "the back-off rule would still fire: bets 2026-12-25T05:00:00Z (bets) [bets: an exchange
  refused a request]; bets 2026-12-25T02:00:00Z (bets) [bets: an exchange refused a request]". This is audit21's
  `backOffWhy` on a real window, and it names the right clause: the bets step's own note.
- `jobs.sinceOn`: 42 runs per lane, 0 killed, 0 with skips. Bets has 3 failed runs (audit20's 11:30Z replay on 12-24 and
  the two refusals). `takeovers` `{real: 0, stale: 2}`; hostLocks takeovers 7, the same as the baseline; timeouts 6.
- Lane seconds over the last 12 windows:

  | Lane | Seconds | State |
  |---|---|---|
  | grade | 23.7-35.0 | ok in 10, degraded in 2 (06:00Z, 06:30Z: "17 coins skipped, the price source has no close for 2026-12-24", Christmas) |
  | house | 2.3-9.8 | ok |
  | feeds | 21.9-52.9 | degraded: the EIA pause, "fsi up to date" |
  | stocks | 21.6-80.8 | degraded: the SEC pause, the Nasdaq holds |
  | bets | 82.2-132.6 | degraded in 10 (news.google.com's 429 pause since 12-22, bet news cut short), failed in 2 (Kalshi refusals) |

- **Undeclared hosts.** One pair is new since audit21's 19:30Z read: warm feeds on clerk.house.gov, 14 requests (the
  House votes feed). Upgrade 3 declares it. www.alphavantage.co still shows its one request from before audit21's
  declaration (the list is cumulative since lanes-on); no new request was added.
- **Grading line adds up live** (audit21 upgrade 5): Kalshi waiting 1,457 = 0 on us + 1,333 on Kalshi + 124 closed in
  the last 3 hours; Polymarket 519 = 0 + 459 + 60.
- **The gap check** (`/api/collect?only=audit1&family=gap`): 116 pairs, 47 gapped, `mismatches: []`, fields 33 checked
  with `mismatches: []`, `fields.eatenOnOne` 0, `sizes` listPays 4, boardPays 31, disagree 27.

## Upgrades by part

### Data

1. **The exchange request counts keep the requests and refusals made at the end of a step** (bets.server.ts saveRefusals).
   - Before: flushCounts writes a process's counts to kv at most once a minute. A step that ended within a minute of the
     last flush was skipped, and a server process that ended before the next flush lost its counts. At 07:00Z the run
     notes of the last hour read 61 Kalshi books (06:09Z 15, 06:40Z 46), and `hourByPath` held no
     `/markets/*/orderbook` at all, while the refresh's list requests of the same runs were counted (40). At 07:30Z,
     Kalshi's 07:08:11Z refusal was in the kept refusal list (written by saveRefusals just after its skipped flush)
     and missing from `refusedDay`, `refusedHour` and `lastRefusalAt`.
   - After: saveRefusals, the call each step that reads an exchange ends with (betGaps' live check included), flushes
     regardless of the minute. That is one kv row a call, at the end of a step, not one a request.
   - Test: an unforced flush within the minute is skipped and a forced one writes. A grep pins the forced call in
     saveRefusals.
   - Moves G4: the request counts on the health page are the ones made.
2. **A refusal is counted by its request shape** (exchange-pacer.ts count `!` keys and sumCounts `refusedByPath`;
   bets-guard.ts noteRefused).
   - Before: a refusal was counted by share only. The 05:08Z refusal's note said "an exchange refused a request".
   - After: `refusedByPath` lists the last day's refusals by share and shape, so the next one says whether it was a list
     page, a book or a ticker batch.
   - Test: a fake 429 on a lists page is counted as `{share: "lists", path: "/events?cursor&status", n: 1}`. The day,
     share and shape totals are unchanged.
   - Moves G4 and owner item E.
3. **clerk.house.gov is declared on the warm feeds step** (jobs/lanes.ts STEP_PLAN["warm feeds"]).
   - Before: it was the one new undeclared pair since audit21 (14 requests).
   - After: it is declared in the feeds lane, which already owns it through "more keyless feeds". No sharing change.
   - Test: audit22 "clerk.house.gov is declared". lanes.test.ts passes.

### Bet grading

4. **A shared request shape is split by who asked** (exchange-pacer.ts CALLERS, `#` keys, `dayByCaller` and
   `hourByCaller`; bets-guard.ts hostTurn and getJson `caller`; odds.functions.ts kalshi; weather.functions.ts,
   props-book-line.server.ts, props-gate.server.ts).
   - Before: `/markets?event_ticker&status` was Kalshi's largest shape (969 a day at 07:00Z; 36 in the last hour,
     against a day's average of 40 an hour) and is asked by the Weather board, the props book line and the Economy and
     Climate cards. Nothing said whose it was, so audit20's weather saving could not be checked. In the quiet hour
     before 07:30Z (Christmas, 02:30 in New York) it read 20, about half its daily average. That is the before
     figure for the caller split.
   - After: the Weather board, the props book line and the props gate name themselves. Their requests are counted by
     caller beside the share count, never instead of it. The rest of a shape is the cards' and the other untagged
     callers'. Only the three fixed names are kept.
   - Test: through bets-guard getJson on a fake network, one tagged and one untagged request of the same shape give a
     shape count of 2 and a caller count of 1. An unlisted name is not kept. The day and hour lists keep their windows.
   - The card reader (market.functions.ts) is another builder's file this round, so it stays untagged and is the
     remainder.
   - Moves G4 (and G1 indirectly: the Weather board's request load is what decides how often it can be read).
5. **The grading line's parts add up live** (audit21's upgrade 5, verified, no code). Kalshi 1,457 = 0 + 1,333 + 124;
   Polymarket 519 = 0 + 459 + 60. Moves G2: the grading line reads right.

### Formulas

6. **The gap record caps at 100 a side** (owner item C; register 2026-12-25-audit22-gap-record-at-100;
   gap-math.ts walkPair `maxPairs`; bets.server.ts checkLive `record` and recordGaps; audit22/record-rows.ts
   crossLogRow and recordLadder).
   - Before: a cross pair was logged at its whole walk down both books, and a ladder at its whole size on offer
     (lockedAll), while the page showed at most 100 a side.
   - After: the record's walk is the same walk stopped at 100 pairs, the crossing stretch taken in part, with cash on
     that outlay for "beats cash". A ladder is logged by what at most 100 of its pairs lock in (the page's `locked`).
     The page's own walk is unchanged.
   - Tests: 260 pairs on offer log the walk over books cut to the first 100 (to 1e-9), with an outlay under 100. A walk
     of 100 or fewer is deep-equal to the uncapped one. A ladder of 250 logs `locked` on 100, one of 80 and one without
     a size log as before, and a check kept before audit21 or audit22 logs as it did.
   - Moves G4: the record and the page are one figure.
7. **Fields are logged at their sets** (owner item D; register 2026-12-25-audit22-gap-fields-at-sets;
   audit22/record-rows.ts fieldLogRow).
   - Before: a field was logged only when one set paid, at the one-set figure times its sets.
   - After: a field whose sets are known (two or more) is logged by fieldAtSets on its sets, at most 100, each leg one
     order. One set or no known size logs as before.
   - Tests: three Kalshi outcomes bid 35c each are eaten on one set (6c of fees against 5c), pay 0.2c a set on 50, and are
     now logged at 50 sets. Before, they were not logged. A field that paid on one set logs at least its old dollars on
     2, 7, 50 and 100 sets. 400 sets log at 100. One set, Polymarket and a field with nothing left log as before or not
     at all.
   - Moves G4.
8. **The gap check reads the record** (audit16/gap-recompute.server.ts readGapRecord, GAP_RECORD_SQL;
   `record` in `/api/collect?only=audit1&family=gap`).
   - Before: the gap check compared the stored list with SQL but never looked at what the record logged.
   - After: `record.kinds` gives, for the rows open at the last check, the count, dollars and largest outlay by kind,
     and `overCap`, the cross and ladder rows with an outlay of 100 dollars or more. That is the registered expected
     answer of item C: 0 after the deploy. Fields get no `overCap`, because a set can cost more than a dollar.
   - Test: a fake store gives the three kinds, with `overCap` null for fields, and the read sends selects only.
   - Moves G4.

### Edges and test records

9. **Both amendments came before the code**, each in its own commit with a test-ledger row "running" and its
   expected answer. The test-ledger, test-list and test-figures tests passed after each commit, 23 of 23 normally and
   with the clock-ahead import.
10. **audit20's and audit21's tests follow the record to its new form.** audit21's grep for the one-set field row now
    reads audit22/record-rows.ts, where the one-set branch is kept for one set and no known size. audit20's grep for the
    ladder row now reads `ladderLogRow(recordLadder(gap.live))`. Their figure tests are unchanged and pass.
11. **One no-real-fetch suite for the round** (scripts/audit22-suite.test.mjs runs src/lib/audit22/audit22.test.ts; the
    child env drops NODE_TEST_CONTEXT). It has 12 tests. None reads a live state or assumes another round's merge.

Each part has at least two upgrades:
- data: 1-3;
- grading: 4-5;
- formulas: 6-8;
- edges and test records: 9-11.

## Checks

- The related tests (scripts/related-tests.mjs: 521 files, the importers' tests and the always-run tests included),
  before the rebase: 3,842 passed normally and 3,844 with the clock-ahead import. The 2 normal failures were audit20's
  ladder grep, fixed in this round (upgrade 10) and passing after.
- After the rebase onto ce54a1eb: this round's tests, the test-ledger, test-list and test-figures tests, the lanes,
  pacer, gap-math, bets-guard and audit16 formula tests, main's changed tests and every scripts/*.test.mjs (199 files):
  1,028 passed, 0 failed, both normally and with the clock-ahead import.
- The narrow typecheck on the 15 changed TypeScript files: exit 0.
- The personal-information grep on the diff: 0 hits.

## Dry-run routes (for the integrator after the deploy; all read-only)

- `/api/health?detail=1` should print:
  - `bets.picture.requests.kalshi.hourByPath` with `/markets/*/orderbook` (share other) about equal to the books the
    hour's run notes read ("Kalshi books R of W", summed over the hour). Before this deploy it was 0 with 61 read.
  - `requests.kalshi.lastRefusalAt` no earlier than `venues.kalshi.refusedAt` after the next refusal (at 07:30Z on
    12-25 they read 05:08:24Z and 07:08:11Z: the newer refusal was lost from the counts).
  - `refusedByPath: []` while `refusedDay` is 0. After any refusal, one entry per refused shape, for example
    `{share: "lists", path: "/events?cursor&status", n: 1}`. A `/markets/*/orderbook` entry would mean the book walk was
    refused.
  - `dayByCaller` and `hourByCaller` with `weather board` on `/markets?event_ticker&status` (and `/markets?tickers` if
    the batched read runs), `props book` on `/events?series_ticker&status` and `/markets?event_ticker&status`, and
    `props gate` when it runs. Each caller count is at most its shape's count in `dayByPath`.
  - `day`, `dayByShare` and `dayPathed` built exactly as before. They may rise because fewer counts are lost.
- `/api/collect?only=audit1&family=gap` should print:
  - `check.mismatches: []`, `check.fields.mismatches: []`, `check.oneFigure.differ: 0`, as before;
  - `record.lastCheckAt`, the last gap check;
  - `record.kinds`, one entry per logged kind. Each cross and ladder entry should have `overCap: 0` from the first
    check after the deploy. A field entry has `overCap: null`.
- `/api/collect?only=lanes-check&windows=8&since=2026-12-24T10:02:46Z&takeovers=7` should print the
  refusal windows (02:00Z, 05:00Z and 07:00Z on 12-25) with `backOffWhy` "bets: an exchange refused a request" until they leave the window, and `reEnable.ok: true` once
  they do, with no new refusal. If weak8's lanes change has landed (a refusal clause read as the exchange's pause), they
  replay degraded instead. `jobs.sinceOn.undeclaredHosts` should add no new (warm feeds, clerk.house.gov)
  requests after the deploy.

## Owner questions

1. **Item E's condition did not hold, and it never held before the walk.** `refusedDay` was 3 at 07:00Z, against 11 to
   16 in every read on 12-24, before the walk. The three refusals since the deploy fell on the list
   read at the start of the 02:00Z, 05:00Z and 07:00Z bets runs, not in the walk. Should the condition read "while the walk adds
   no refusal of its own" (no `/markets/*/orderbook` in `refusedByPath`, upgrade 2), rather than "refusedDay is 0"? If a
   book is ever refused, the cheaper form audit21 described, which reads a pair's book only when its top quote moved,
   would need your yes. Nothing in the walk was changed.
2. The pacer paces one server process, and with lanes on, the grade, bets and feeds lanes can ask Kalshi from separate
   processes in the same minute. Should a cross-process count for Kalshi be read before more Kalshi reads are added?
   This would be a read-only measurement, with no change to any pace.

## Not verified

- Every figure after this deploy: `overCap: 0`, the hour's orderbook count matching the notes, `refusedByPath` and the
  caller counts. These need a deploy.
- What causes Kalshi's few refusals a day, before and after the walk. The three since the deploy (in the 02:00Z, 05:00Z
  and 07:00Z bets runs) all fell on the list read at the start of a :00 window. No record names the refused request before
  upgrade 2.
- That no other step's counts are still lost. Steps that read an exchange and do not end with saveRefusals keep the
  once-a-minute flush. The dry-run comparison of notes and hour counts covers the gap check only.
- How often a field eaten on one set will now be logged. `fields.eatenOnOne` was 0 of 33 at 07:00Z.
- Anything on a page. This round changes no page, and the site is never opened from this Mac.

## Skipped (low value)

- Tagging the Economy and Climate cards' reads: market.functions.ts is another builder's file this round. The
  remainder of the shape is theirs.
- A per-minute view of Kalshi requests across processes: it would need a new kv shape. See owner question 2.
- Re-reading the 2,600-a-day estimate of book reads: the notes give the true count, and the hour counts will after this
  deploy.

## Ranked next-round list by part

- Data:
  1. After the deploy, compare the hour's `/markets/*/orderbook` with the notes' "Kalshi books R of W". Find any other
     step whose counts are still lost.
  2. Read `refusedByPath` after the next Kalshi refusal and answer owner question 1.
- Grading:
  1. Read `dayByCaller` for a day: what share of `/markets?event_ticker&status` is the Weather board's, and whether
     audit20's saving holds.
  2. Tag the Economy and Climate cards' reads once market.functions.ts is free.
- Formulas:
  1. Read `record.kinds` after the deploy: `overCap` 0, and the field rows written under item D.
  2. The 2027-03-06 reading of the gap sightings record will mix spells logged under four rules (audit20, audit21,
     audit22 C and D). Register how it splits them before that date.
- Edges:
  1. The lanes check with the refusal windows aged out: `reEnable.ok` true.
  2. When the register passes about 700 entries, register the next whole-register count with its own cutoff (527
     now).

## Changelog lines

- data: The gap record now logs cross pairs, ladders and one-winner fields at no more than 100 contracts a side, the same size the gaps list shows, so the record and the page give one figure.
- model: A one-winner field is now logged when it pays as one order a leg of its sets, even if a single set would be eaten by Kalshi's fee round-up.
- fix: The health page's exchange request counts now include the requests made at the end of each step; the gap check's order book reads were being dropped from them.
- data: The health page now names the request shape behind each exchange refusal, and splits Kalshi's shared request shapes by the Weather board, the props book line and the props gate.
- data: The House roll-call votes host is now declared on the warm feeds step's lane.
