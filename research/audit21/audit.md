# audit21: data, formulas and edges (audit track round 10 of 30)

I read the site on 2026-12-24 at 19:30Z-19:32Z, inside the database window, through its read-only routes. The
deployed build was ff4d5773 (sig7-a changelog), so audit20 (merged 17:10Z) and its halts patch were live. Jobs-mode was
not touched, no pause or hold was lifted, no outside host was asked from this Mac, and every test ran with
scripts/no-real-fetch.mjs loaded.

Owner items (OWNER YES 2026-12-24), both built first:
1. The gap check walks Kalshi's order book for every listed pair with a live gap (upgrade 1). It goes through the
   pacer and its cool-off and is counted in dayByPath. Because this changes what the gap record logs, the register
   amendment 2026-12-24-audit21-gap-books-walked was committed first, in its own commit with a test-ledger row.
2. Ladders and fields are capped at 100 contracts a side, the same as the gaps list, so every row shows one figure
   (upgrade 5). A test checks that the list, the board, the ladder and the field agree on a grid of prices.

No model, pass bar, verdict or scored entry was changed. The one register entry that was scored for the first time is
the descriptive false-discovery count, registered by audit20 for exactly this run (upgrade 10).

What the owner can now trust:
- A cross pair's money below Kalshi's best price now shows and is logged for every listed pair, not only the top
  twelve.
- A ladder, a field and the board's sum check show one figure, the same 100-a-side figure as the gaps list.
- The edge page's false-discovery line is counted over today's register.
- A "would back off" now names the clause behind it.
- The grading line's parts add up.
- The next feed pause keeps what the host sent.
- A shape's cut in requests can be read within the hour.

Reads (kept in the builder's data folder, not committed): `/api/version`, `/api/health?detail=1`,
`/api/collect?only=audit1&family=gap`, `/api/collect?only=lanes-check&windows=12&since=2026-12-24T10:02:46Z&takeovers=7`
(19:30Z), and the dry `/api/collect?only=halts-clear` (19:32Z).

## Lanes readout (lanes on since 10:02:45Z; windows 13:30Z to 19:00Z)

- `reEnable.ok: true`: "no lane window would fail under today's rule; held by a standing refusal (degraded, not
  failed): analyst insider, cheap growth, growth any, options flow; no new lease takeover (7 on record)".
- `jobs.sinceOn`: 19 runs per lane, 0 killed, 0 with skips. One failed run, bets at 11:30Z (audit20's replay). `takeovers`
  is `{real: 0, stale: 2}`, and hostLocks takeovers are 7, the same as the baseline.
- Lane seconds over the last 12 windows:

  | Lane | Seconds | State |
  |---|---|---|
  | grade | 2.6-136.2 | ok in every window |
  | house | 3.9-39.6 | ok |
  | feeds | 24.7-47.7 | degraded: the EIA pause, "fsi up to date" |
  | stocks | 7.9-146.2 | degraded: the SEC pause, Marketstack's pace pauses |
  | bets | 68.1-136.7 | degraded: news.google.com's 429 pause (since 12-22), bet news cut short, Kalshi list partial |

- **The halts hold after the integrator's clear.** The dry halts-clear read shows the clear at 18:31:14Z, with
  `paused: null` and `mayClear: false`. The 18:30Z and 19:00Z stocks windows no longer carry "halts ... paused" or
  "listings ... paused", and lanes-check `holds["halts-state"]` is null. The cleared record shows the 06:07Z answer was
  a 503, which confirms audit20's reading that it was a 5xx web page (a transient, not a refusal).
- **Undeclared hosts after 13:30Z.** Every count is unchanged since the 13:33Z read except for one new host:
  www.alphavantage.co, reached once by catalysts (13 hosts, up from 12). It is Alpha Vantage's earnings calendar, read
  at most once every 20 hours, and it was not declared on the catalysts step. Upgrade 3 declares it.
- **Bets parts, the five notes kept from 17:10Z to 19:09Z.** The slowest part in each run, in seconds:

  | Run | Slowest part |
  |---|---|
  | 17:10Z | refresh 28.3 |
  | 17:39Z | refresh 27.5 |
  | 18:09Z | outside marks 30.7 |
  | 18:39Z | strategy 20.9 |
  | 19:09Z | refresh 20.0 |

  The gap check took exactly 7.0 s in all five. Every part slower than 3 s already has its own share: refresh 32 s,
  outside 45 s, bet media 15 s and strategy 25 s. No slow part runs without a share, so none needed one. The gap check
  needs its share raised for the book reads (upgrade 1).

## Upgrades by part

### Data

1. **The gap check reads Kalshi's book for every listed pair with a live gap** (owner item 1; register
   2026-12-24-audit21-gap-books-walked; src/lib/audit21/gap-books.ts, bets.server.ts checkLive and watchGaps,
   function-limits.ts).
   - Before:
     - checkLive read `/markets/<ticker>/orderbook?depth=25` for at most 12 pairs (DEPTH_READS).
     - At 19:30Z the stored list had 56 gapped pairs (check.gapped) and 60 listed. Every pair after the twelfth was
       walked on Kalshi's best price and the size standing at it.
     - Kalshi's dayByPath held `/markets/*/orderbook` 191.
   - After:
     - bookOrder takes every listed pair with a live gap, in the old order (top gap times size). readBooks asks for
       them one at a time through bets-guard getJson, so each request takes the pacer's turn and is counted as
       `@other /markets/*/orderbook`.
     - The reads stop at the first refusal (the host then cools off for every caller), at the first request the pacer
       holds back, or with 2 s of the check left.
     - `BetGaps.books` keeps `{wanted, read, stopped}`. The run note says "gaps: N open, Kalshi books R of W" and says
       why when the reads stopped short, in words that are neither a failure nor a pause.
     - The gap check's share goes from 30 s to 45 s. At the pacer's 2.5 a second, 60 books take 24 s, and the live
       check gets the share less 6 s. The exchanges' steps still fit the run: 32+12+45+100 s is under 270 s.
   - Cost: at most about 60 Kalshi requests per check. health shows `checksDay` 44, so at most about 2,640 a day, all
     through the pacer.
   - Tests (audit21 suite): the order (50 of 60 gapped pairs, the old twelve first). The three stops. An end to end run
     on a fake network: three books counted as `/markets/*/orderbook` in both dayByPath and hourByPath, then a 429 stops
     the reads, nothing more is sent, and the next ask is refused without a request. Greps on checkLive, the 60-pair
     list and the share. The note's words are not read as a fault.
2. **A manual pause keeps the answer that caused it** (src/lib/audit21/pause-sample.ts; news-pipeline.server.ts,
   bet-media/media.server.ts, supply-shock.server.ts).
   - Before: only the halts reader (audit20) stored a type and a sample. The news feeds (news-sources-refusals), the
     event cards' feeds (bet-news-refusals) and Google News for the supply-shock watch (supply-shock-refusals, the
     news.google.com 429 pause since 12-22) stored a status and a reason only.
   - After: each of these pauses also stores the answer's content type and its first 300 characters of readable text,
     with scripts, styles and tags removed. A sample that begins like an ISO time gets a "text: " prefix, because
     source-watch reads any such string as the pause's time.
   - Test: stripping, length, the time guard (pauseTimes is unchanged), and the three writers' lines.
   - The other manual pauses do not have the answer's body in hand where they write: the options readers, the weather
     forward readers and the Nasdaq refusals. They are left as they are.
3. **www.alphavantage.co is declared on the catalysts step** (jobs/lanes.ts STEP_PLAN.catalysts and SHARED_HOSTS).
   - Before: it was the 13th undeclared host since lanes-on, first seen in this round's read.
   - After: it is declared, and it is listed as shared by stocks (the owner) and bets (the question readers already
     list it).
   - Test: audit21 "www.alphavantage.co is declared".

### Bet grading

4. **The exchanges' request counts by shape over the last hour** (exchange-pacer.ts sumCounts `hourByPath`).
   - Before: only dayByPath existed. At 19:30Z, `/markets?event_ticker&status` read 731 and `/events?series_ticker&status`
     606, against 440 and 562 at 13:33Z. audit20's weather saving deployed around 17:10Z. A day's count still held
     about 22 hours from before the deploy, and several callers make these shapes: the Weather board, the Economy and
     Climate cards (market.functions.ts kalshiMarkets) and the props book line. So the day count could not show
     whether the cut had landed.
   - After: `hourByPath` gives the same shapes over the ten-minute buckets of the last hour, most first, at most 15.
     The next round can compare an hour after the deploy with an hour before it.
   - Test: buckets 20 minutes and 5 hours old give a day count of 14 and an hour count of 5.
   - Not verified: whether the weather paths fell. That needs hourByPath live. The day numbers rose, and I have no
     evidence that pins the rise on any one caller.
5. **The grading finding's parts add up to the waiting count** (bets-health.ts).
   - Before: at 19:30Z Kalshi's `waiting` was 1,313, with `waitingOnUs` 0 and `waitingOnExchange` 1,291. The finding
     said "No Kalshi bet waits on this site's grading; ... 1,291 closed bets wait on Kalshi". 22 bets were counted
     nowhere: they closed within the first-ask window (overdueSql: 2 + GRADE_ALERT_HOURS hours) and have not been asked
     yet. Polymarket had 2 such bets (724 = 0 + 722 + 2).
   - After: the finding adds "; 22 bets closed in the last 3 hours are not yet due to be asked".
   - Test: the 19:30Z figures give the exact sentence.
   - Orderbook batching, from the brief: no multi-market book form is in the repo. The only "orderbooks" text is a
     changelog line. So nothing was batched, and the book reads stay one request each, which is what the owner approved.

### Formulas

6. **Ladders and fields cap at 100 contracts a side: one figure everywhere** (owner item 2; bets-strategy.ts
   sideContracts and ladderFee's `contracts`; bets.server.ts ladderGaps, betGaps and checkFields; bets-board.ts
   sumCheck; bet-gaps.tsx; bet-board.tsx).
   - Before:
     - A ladder's and a field's after-fees cell was a one-contract order a side, while its "locks in" line used the
       whole size on offer. That made two figures on one row, and neither was the list's 100.
     - The board's Yes-sum check charged a one-contract fee on each outcome.
   - After:
     - The stored ladder and field figures are costed at 100 a side.
     - The live figures are costed at the size on offer, at most 100. sideContracts is literally pairContracts with no
       walk, so a cross pair, a ladder and a field use the same rule.
     - "Locks in" is on at most 100 pairs ("250 (100 lock in $X)").
     - The board's sum check is on 100 of each, and its text says so.
     - The one-contract figure (net1) appears only as the hover note, where it alone is eaten.
   - The gap record is unchanged. A ladder is still logged at the whole size on offer (`lockedAll`), and a field at its
     one-set figure times its sets. A check kept before this round logs exactly as it did. No register amendment is
     needed for this upgrade.
   - Tests:
     - On a grid of more than 100 prices and three rates: the ladder figure, ladderLocked/100, the list (crossAtSize),
       the board (crossGap), pairBest, the field (fieldAtSets) and the board sum all match the published fee on 100 a
       leg to 1e-9.
     - A ladder with 250 on offer that is eaten on one contract pays on 100, and its record row still logs all 250.
     - audit19's page greps were moved to the new wording. bets-board.test's sum figure goes from 95c to 93.85c, and
       the one-contract 95c is kept beside it.
7. **The gap check checks fields at 100 sets and counts those eaten on one set** (audit16/gap-recompute.ts and
   .server.ts).
   - Before: the field SQL twin and the page figure were one set. Upgrade 6 would have shown a mismatch on every field.
   - After: both are on 100 sets, and `fields.eatenOnOne` counts fields that pay on 100 sets but are eaten on one. This
     is the same evidence `sizes` gives for pairs.
   - Read check.oneFigure at 19:30Z: `{checked: 56, differ: 0}` with `mismatches: []`, as audit20 expected. `sizes`
     read listPays 10, boardPays 38, disagree 28 (of 139 pairs). These are 28 pairs that pay on 100 contracts and are
     eaten on one, the cases the one figure now shows.

### Edges and test records

8. **The register amendment came before the code** (research/register.json 2026-12-24-audit21-gap-books-walked;
   test-ledger row "running").
   - It gives the defect, the rule, the effective date and what is unchanged. Lookahead is none.
   - Expected answer, written first: no cross pair logs less at the same quotes, `/markets/*/orderbook` rises toward
     one read per gapped listed pair a check, and the extra reads cause no refusal.
   - The test-ledger, test-list and test-figures tests passed with it: 23 of 23.
9. **lanes-check names the clause behind each "would back off"** (jobs/lane-verdict.ts failedClause and backOffWhy;
   replayLaneRows and reEnableAnswer).
   - Before: "the back-off rule would still fire: bets 2026-12-24T11:30:00Z (bets)". audit20 needed the whole kept note
     to find the outside marks' clause behind it.
   - After: each such window carries `backOffWhy`, for example "bets: strategy failed: Upstream 500", "x: it threw
     (...)" or "a lease taken over: ...". The re-enable text quotes it.
   - Test: audit21 "each 'would back off' names the clause". A window that would not back off carries no
     `backOffWhy`, so stored and deep-equal readers stand.
10. **The register-wide false-discovery count, run and dated on the edge page** (register
    2026-12-24-audit20-register-wide-fdr; scripts/audit21-register-fdr.mjs; src/lib/audit21/register-fdr-results.ts;
    edge-summary.tsx; the ledger row).
    - Before: the entry was registered but not run, and the edge page's family line had only the 2026-12-14 count,
      over 322 entries.
    - The run imports m6's `compute()` and does not copy it, so the rule cannot drift. It covers the register up to
      the entry just before this one, cutoff 2026-12-24-audit20-gap-sightings-at-size (511 entries), with no network.
    - Result, against the expected answer written first:

      | Figure | Expected | Result |
      |---|---|---|
      | m | 600-700 | 653 (214 edge cells in 13 entries, plus 439 entries at p = 1) |
      | J | about 180 | 173 |
      | P | about 55 | 49 |
      | 0.05 x J | about 9 | 8.65 (binomial tail 0) |
      | BH survivors | 1, possibly 0 | 1: 2026-12-02-cheap-stock-jump arm B, the same cell as on 2026-12-14 |

      - Holm survivors: 1.
      - Words: 1 survives, 10 do not survive, 38 give no readable p.
      - No passed entry's word differs from the 2026-12-14 count (`wordChanged: []`).
    - After:
      - The edge page adds "Counted again on 2026-12-24 across the whole register up to <cutoff> (every idea tried, 653
        parts): 1 survives", with a link to the entry.
      - The ledger row is now a "descriptive record" that names its date and cutoff.
      - The 2026-12-14 count stays as written, and every pass keeps its own verdict and its 2026-12-14 word.
    - Test: the file's cutoff is the entry before it in the register, m = edgeCells + addedAtOne, m is inside the
      expected range, 0.05 x J holds, the date is present, and the page and ledger texts match. The test does not
      recompute, because later rounds may score entries before the cutoff.
11. **One no-real-fetch suite for the round** (scripts/audit21-suite.test.mjs runs src/lib/audit21/audit21.test.ts, and
    the child env drops NODE_TEST_CONTEXT). It has 13 tests. None reads a live state or assumes another round's merge.

Each part has at least two upgrades:
- data: 1-3;
- grading: 4-5;
- formulas: 6-7;
- edges and test records: 8-11.

## Dry-run routes (for the integrator after the deploy; all read-only)

- `/api/health?detail=1` should print:
  - in `bets.picture.notes[*].note`, "gaps: N open, Kalshi books R of W". R should equal W in most runs. If R is
    short, the note says why: "(the rest on the best price: after a refusal | no pacer turn | the check's time)".
  - the "gap check" part's seconds up to about 30 (it was 7.0) and never over 45;
  - Kalshi `requests.kalshi.hourByPath` filled in, with `@other /markets/*/orderbook` about 40-60 for each regular
    check in the hour;
  - `dayByPath` orderbook climbing from 191 toward about 2,000-2,600 over the next day;
  - `refusedHour` 0;
  - the kalshi-grading finding ending "...; N bets closed in the last 3 hours are not yet due to be asked." whenever
    waiting > onUs + onExchange;
  - `jobs.sinceOn.undeclaredHosts` with no www.alphavantage.co added after this deploy.
- `/api/collect?only=audit1&family=gap` should print:
  - `check.oneFigure.differ: 0`;
  - `check.mismatches: []`;
  - `check.fields.mismatches: []`. A "field" mismatch would mean the list's 100-set figure and its SQL twin parted;
  - `check.fields.eatenOnOne`, a count of 0 or more.
- `/api/collect?only=lanes-check&windows=8&since=2026-12-24T10:02:46Z&takeovers=7` should print `reEnable.ok: true`.
  If a window would back off, its check carries `backOffWhy`, and `reEnable.text` quotes it in brackets.
- The gaps list:
  - A ladder row's after-fees cell is the 100-a-side figure. "Pairs on offer" reads "250 (100 lock in $X)" when more
    than 100 are on offer.
  - A field's after-fees cell is on at most 100 sets.
  - The one-contract figure is a hover note only.
- The board: the sum check reads "... with the fees on 100 of each."
- The edge page's family line ends "Counted again on 2026-12-24 across the whole register up to
  2026-12-24-audit20-gap-sightings-at-size (every idea tried, 653 parts): 1 survives (the count)."
- The next manual pause on a news, event-card or Google News feed: its kv record carries `type` and `sample`.

## Owner questions

1. The book walk can raise Kalshi's day by about 2,600 requests, within the pacer's 2.5 a second. If the first day's
   `refusedDay` stays 0, keep it as is? A cheaper form would read a pair's book only when its top quote moved since the
   last check. That is not built, and it would need a yes.
2. The gap record logs a cross pair's whole walk and a ladder's whole size on offer, while the page now shows at most
   100 a side. Should the record cap at 100 too, so that record and page share one size? That would be a register
   amendment, and nothing was changed.
3. Fields are still logged by their one-set figure times their sets. That is the same understatement audit20 fixed for
   ladders: a field eaten on one set but paying at its sets is never logged. Amend the record so a field is logged at
   its sets as one order a leg?

## Not verified

- The book walk live: R of W, the extra seconds, and that there is no refusal. This needs a deploy and a day.
- Whether audit20's weather saving landed: the day counts rose, and hourByPath (upgrade 4) is needed to tell.
- That www.alphavantage.co stops showing as undeclared. Its read comes at most every 20 hours.
- How the gap record's cross rows change once every book is read. This needs a day of checks.
- The pause samples on a live pause. No new pause happened this round.
- The page wording in a browser. I checked it with greps and the narrow typecheck only, because the site is never
  opened from this Mac.

## Skipped (low value)

- A share for the slowest bets part: every part slower than 3 s already has one (see the readout).
- A ladder SQL twin in the gap check: rung parsing in SQL would duplicate rungOf. The grid test pins the ladder
  figure instead.
- Samples for the options, weather forward and Nasdaq refusal pauses: they are written where the body is not in hand.
  They are rare and would need reader changes.

## Ranked next-round list by part

- Data:
  1. Read the first day of the book walk: R of W, gap check seconds, Kalshi refusedDay, orderbook per hour.
  2. Declare or re-check any new undeclared host after this deploy.
  3. Carry pause samples into the options and weather forward readers if one of them pauses.
- Grading:
  1. hourByPath an hour before and an hour after a quiet period: does the weather board's `/markets?event_ticker&status`
     fall? If not, find which caller makes it (Weather, the Economy and Climate cards, the props book line).
  2. A caller tag on the pacer's shape counts, so a shared shape can be split by who asked.
- Formulas:
  1. Owner question 2 (record size) and question 3 (fields at their sets).
  2. Read `check.fields.eatenOnOne` and `sizes` after the deploy.
- Edges:
  1. Read a lanes-check with a backing-off window (if any) and confirm `backOffWhy` names the right clause.
  2. When the register grows past about 700 entries, register the next whole-register count, with its own cutoff.

## Changelog lines

- data: The gap check now reads Kalshi's whole order book for every listed pair with a gap, not only the top twelve, so money below the best price shows on every pair.
- model: Ladders, one-winner fields and the board's sum check now show one figure, costed as one order of up to 100 contracts a side like the gaps list.
- data: A feed pause now keeps the start of the answer that caused it, so the next pause can be judged from what the host sent.
- fix: The Kalshi and Polymarket grading line now counts the bets closed too recently to ask, so its parts add up to the waiting total.
- feature: The edge page names the whole-register false-discovery count made on 2026-12-24 over 653 tested parts, and its one survivor.
- fix: The lanes check now names the clause behind each window that would switch the lanes off.
- data: Alpha Vantage's earnings calendar is now declared on the catalysts step's lane.
- data: The health page counts each exchange request shape over the last hour as well as the day, so a cut shows within the hour.
