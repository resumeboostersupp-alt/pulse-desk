# sig5: buy signals and indicators audit, round 5 of 20 (2026-12-24)

Owner, 2026-12-23: "Can we audit our buy signals and indicators 20 times as well". This is round 5 of the signals
track. Brief: sig5-brief.md, from sig4's ranked list. Branch `builder/sig5`, on refs/remotes/origin/main db41c4c0
(audit18 merged). Not advice: no orders, no sizing.

Reads: two windows of mine, through read-only routes with the cron secret, answers kept outside the repo:
2026-12-24 09:30:03Z to 09:30:39Z (`/api/collect?show=screener4-best-day|rule-flag|picks-list&limit=1`, one
`/api/health?detail=1`) and 10:00:00Z to 10:00:39Z (`/api/jobs?mode=sig4-value-lists|sig4-best-first-grade|sig4-si-change`,
`/api/collect?show=screener2-wide-day|screener3-opps-day&limit=1`). No refused host was asked, no browser was opened,
nothing was written to the store, and no workflow was started. Every test replaces `fetch` with one that throws and ran
under scripts/no-real-fetch.mjs.

## The answer

- **The Picks month-end has never failed: it has never been due** (brief item 1). sig4 read the empty rule-flag and
  picks-list kinds as "the Picks month-end never finished". The code says otherwise: the engine's history
  (picks-engine-results.ts) holds 2026-11 (`statsUsedAt`), so stepPicks steps no month until lastFullMonth turns to
  2026-12, at 2027-01-01 00:00Z. Until then every run returns "picks: history already holds 2026-11; the first live
  month-end is 2026-12" (now a test). The rule sweep's flags are stored inside that step, so **no rule flag can exist
  before 2027-01-01**, and the board's "No month of rule flags is stored yet." is right.
- **But December's month-end had 13.5 hours.** The deadline was 13:30Z on the next month's first *weekday*, and
  2027-01-01 is a Friday holiday: reads could run only from 00:00Z to 13:30Z on New Year's Day, and one refusal from
  the price host pauses its reads for 24 hours, so a single refusal would have lost December's lists and the rule
  sweep's first forward month. Amendment registered first (sig5-a): the deadline is 13:30Z on the next month's first
  NYSE *session*, 2027-01-04 for December (85.5 hours). No price of January exists before that session opens.
- **The Picks step ignored the run's deadline.** The collector called `stepPicks(sql)` with no budget, so the step read
  for 20 s whatever was left of the run (a step may start with 6 s left), and a run cut off saves none of its reads.
  It now keeps to the run's deadline (at most 20 s, 3 s kept for the stage write).
- **The first Best buys grade** (brief item 2): not due yet. The 10:00Z read of `sig4-best-first-grade`: 2 sessions
  (12-22 pool 269, 12-23 pool 59), 0 graded, SPY stored through 12-23, both rows' basis "not kept (written before
  sig3)". **The 12-24 record is not written yet** (it is written about 12-25 05:00Z), so the pool's recovery to about
  270 and the top rows' basis columns are **not verified this round**; the read is in section 5.
- **The short-interest change record now has its grading job** (brief item 3): its own /api/jobs mode and its own
  workflow (si-change-grade.yml, 13:13 UTC, inside the window, warns and never fails). Each record is graded once at
  its 20th session; the cost bracket uses the entry close as traded (amendment registered first: the split-basis close
  let a later split move a $3 stock from 2% to 0.5%); each record keeps its 200 placebo means; the judgement is written
  once from 2027-12-31. The live check reads 0 records (no FINRA report first seen since sig4's entry).
- **Own costs beside the Opportunities and every-listing record lines** (brief item 4): kept with each grade, shown only
  from 10 graded sessions. Found on the way: **the every-listing BUY record line showed its figures (mean, t) from the
  first graded session**, while the Opportunities and Best buys lines wait for 10. It now waits for 10 too.
- **sig-12 in the family BH file** (brief item 5): the note now says why sig-12 counts as p = 1; no p changed.
- **The kept Undervalued lists** (brief item 6): `sig4-value-lists` at 10:00Z reads 0 kept lists, and the 5 newest
  records name no list. Not a fault: the only build since the deploy window was at 08:38:06Z, and sig4's code reached
  main at 08:51Z, so that build ran the old code. The next build is the first that keeps a list. Not verified yet.

## 1. Inventory (sig1's table as updated by sig2 to sig4; rows changed this round)

| Signal shown | What changed this round | Live record (10:00Z) | Display vs verdict now |
|---|---|---|---|
| Rule sweep (Buying windows, board) and the Picks lists | the write deadline (amendment 1); the step keeps to the run's deadline; the read-only month-end check | rule-flag 0 rows, picks-list 0 rows: correct, the first live month-end is 2026-12 (reads from 2027-01-01 00:00Z to 2027-01-04 13:30Z) | "No month of rule flags is stored yet.": matches |
| Short-interest change (record only) | grading job (mode + workflow); cost at the entry close as traded (amendment 2) | 0 records | not shown on any page |
| Opportunities record line | own-cost line from 10 graded sessions | 3 written (12-21 to 12-23), 0 graded | gated, as the registered figures |
| Every-listing BUY record line (Screener, every listing) | figures from 10 graded sessions (before: from 1); own-cost line from 10 | screener2-wide-day newest 12-23 (3,896 rows), 0 graded | gated |
| Best buys report card | unchanged (sig4's own-cost line) | 2 written (pools 269 and 59), 0 graded | gated |
| Undervalued list in force (Opportunities, Best buys) | unchanged; live read: no list kept yet (the 08:38Z build preceded the deploy) | records 12-21 to 12-23 name no list (written before sig4) | matches |
| Every other row | unchanged since sig4 | | as sig4 left them |

## 2. Break-it checks

| Check | Finding | Status |
|---|---|---|
| Data health: rule sweep's empty record | not a failure: no live month-end is due before 2027-01-01 (history holds 2026-11) | **corrected** (sig4's reading); test pins the note |
| Staleness and refusals: Picks month-end window | 13.5 h on New Year's Day against a 24 h refusal pause | **fixed** (amendment 1, upgrade 2) |
| Capacity: Picks step inside the collector | 124 spark requests (2,478 symbols, 20 a request) plus one daily read per BUY holding; the step ran 20 s regardless of the run's time left | **fixed** (upgrade 3); runs needed not measured live |
| Look-ahead: Picks deadline moved later | no NYSE session between the old and new deadline, so no later price exists | fine (in the entry) |
| Costs: short-interest record | the cost bracket read the split-basis close, which a later split rewrites | **fixed** (amendment 2, upgrade 6) |
| Display overstating a thin record | the every-listing line showed a mean and t from one graded session | **fixed** (upgrade 10) |
| Duplicate companies in Best buys | the 12-23 pool holds Biglari Holdings twice (BH-A at $2,227 in the top 10, BH at $427 eleventh); two share classes of one company could take two of ten places and count as two names | **reported**: owner question 2 (changing the record's top is an amendment) |
| Costs and spreads, sub-$10 names | 12-23 top 10 has 2 under $10 (NXDR $2.65, MXCT $1.46): the record charges 1% under $5, the site's line 2% | shown by sig4's own-cost line once graded |
| Survivorship | short-interest names with no close at E+20 are unlabelled and counted (outcome riseUnlabelled); a record under 90% labelled waits 3 sessions, then is written as not graded | in the job |
| Overlapping windows | short-interest reports about 10 sessions apart, 20-session windows: NW lag 1 as registered | unchanged |
| Multiple testing | no part scored; the two amendments add no tested part | m unchanged |
| Analyst data (Nasdaq refused since 12-08) | display only (forward P/E), never in a score | unchanged |
| sig4's first-grade check | reads the 10 OLDEST sessions (`order by slot limit 10`): from the 11th session on, new rows are hidden | **reported**, next round (sig4's file, low risk) |

## 3. Upgrades (11), before and after

"Before" is research/sig5/failing-first.log: this round's tests run against main db41c4c0's code with the tests
copied in (6 of 7 fail; the notes parser passes, it is new). "After" is the same tests passing
(src/lib/sig5/sig5.test.ts, 7 tests) and the touched older tests, normally and 120 days ahead.

| # | What the owner can now trust | Before (evidence) | After (evidence) |
|---|---|---|---|
| 1 | The rule sweep's empty record is read correctly: not a failed step, not due yet | sig4: "the Picks month-end never finished" | stepPicks at 2026-12-24: "history already holds 2026-11; the first live month-end is 2026-12"; nothing written |
| 2 | December's Picks lists and rule flags cannot be lost to one refusal on a holiday | writeDeadline("2026-12") = 2027-01-01T13:30Z; window 13.5 h | 2027-01-04T13:30Z; window 85.5 h; months starting on a session unchanged (2027-02-01) |
| 3 | The Picks reads cannot overrun the collector run and lose their work | 20 s budget whatever was left (7 s left: ran 13 s past) | budget = min(20 s, time left less 3 s): 4 s with 7 s left |
| 4 | The month-end can be checked in one read before and during 1 to 4 January | none | `sig5-picks-readiness`: window, stage, refusal pauses, requests, rule flags and lists stored, the collector's own Picks notes (read-only) |
| 5 | The short-interest change record will be graded at all | no writing grader (dry run only) | `sig5-si-change-grade` + si-change-grade.yml: graded once, a repeat writes nothing, dry=1 writes nothing |
| 6 | A later split cannot make a cheap stock's cost look cheaper in that record | fixture's four risers: mean cost 0.005 (the $3 riser read as $30) | 0.00875 (2% on the $3 riser), in the job and in sig4's dry run |
| 7 | The record's judgement reads only stored outcomes | the placebo was recomputed from closes at judging | each outcome keeps its 200 placebo means; judged once (kv sig5-si-change-verdict); "too few reports" with 1 |
| 8 | The Opportunities line will show its result at the site's own costs | no own-cost figure | each grade keeps the re-read; the line shows from 10 graded sessions (9: none) |
| 9 | The every-listing line will show the same | no own-cost figure | the same, liquid BUYs; from 10 graded sessions |
| 10 | The every-listing BUY record no longer shows figures from one graded session | 1 graded session: "+0.40% ... (t ...)" | "1 of 5 sessions graded, too few to show figures yet (from 10 sessions ...)"; figures from 10 |
| 11 | The family BH file says why sig-12 is p = 1 | note named only sig-02 and sig-15 | note names sig-12 and the owner decision; no p changed (generator and file) |

Also (not counted): sig4's live routes read once (value lists: 0 kept, explained by the build's time; first grade: 2
sessions, 0 graded; short interest: 0 records).

## 4. Registrations and scored results

Registered first, in commit "sig5 registration" (research/register.json and test-ledger rows; patch sig5-a.mbox),
2026-12-24T10:01Z, before any code that uses them and before any affected row existed:
- **2026-12-24-sig5-picks-first-session-deadline.** Amendment to 2026-12-02-picks-engine (and the rule sweep's forward
  record, stored by the same step): lists and flags may be written until 13:30 UTC on the next month's first NYSE
  session. Expected: no stored row changes; December gets 3.5 days instead of 13.5 hours.
- **2026-12-24-sig5-si-change-cost-close.** Clarifying amendment to 2026-12-24-sig4-si-change-forward: the cost bracket
  uses the entry close as stored that day. Expected: no stored row changes (no record exists).

**Scored: nothing.** No entry of this round has an outcome; no older entry was re-scored, no verdict or bar moved. BH:
unchanged (no tested part added). New signal ideas: none (none that stored data can answer without a new fetch).

## 5. Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

jobs.ts is weak5's file this round, so the two sig5 modes are in a separate patch,
~/.config/pulse-desk/patches/sig5-jobs-routes.patch (applies to main db41c4c0 and to weak5's working copy). Until it is
applied, si-change-grade.yml warns (HTTP 400 or ok:false) and stays green.

- `GET /api/jobs?mode=sig5-picks-readiness` (read-only). Run on 12-31, then on 01-01 after 00:30Z and on 01-04 before
  13:30Z. Expected 12-31: nextMonth 2026-12, window 2027-01-01T00:00Z to 2027-01-04T13:30Z, no stage,
  refusalCoversWindowOpen false, collector notes "history already holds 2026-11". On 01-01 to 01-04: the stage moving
  (monthly, then daily, then done); after it: ruleFlags one slot 2026-12 with 34 rows, picksLists one slot.
- `GET /api/jobs?mode=sig5-si-change-grade&dry=1` (writes nothing): the records, which would be graded now, the
  primary. The workflow calls it without dry=1 at 13:13 UTC.
- Still to read from sig4: `GET /api/collect?show=screener4-best-day&limit=1` after about 12-25 05:00Z (the 12-24 pool,
  expected about 270, and 6 columns on each top row); `mode=sig4-best-first-grade` on 12-31 (the 12-22 session's grade
  after the 12-30 close); `mode=sig4-value-lists` after the next Undervalued build (one kept list, and each new
  record's valueAsOf the session before its own).

## 6. Owner questions

1. **sig-12 in the family BH file** (still open from sig4): leave it at p = 1 (the note now says why), or enter it
   one-sided (about 1, which changes nothing). Recommend: leave it.
2. **One company, two share classes in Best buys.** The 12-23 pool held Biglari Holdings twice (BH-A in the top 10,
   BH eleventh). Should the Best buys and Opportunities records count a company once (its most liquid class)? That
   changes which names a recorded session holds, so it would be an amendment registered before the first grade
   (12-30). Recommend: yes, from the next written session, sessions already written left as they are.

## 7. Not verified

- Nothing was deployed; every "after" is from tests on in-memory Postgres or pure code. No page was seen rendered.
- The 12-24 Best buys record (pool recovery, basis columns) is written after this round; not read.
- No Undervalued list has been kept live yet (the first build after the deploy has not run).
- How many collector runs December's month-end needs, and whether the step is reached with time in each run: the
  collector's Picks notes were not readable without the new route.
- The short-interest grade job has never run on live data (no record exists).
- The own-cost lines have no live figure (0 graded sessions in both records).
- The model portfolio has its own month-end; whether New Year's Day squeezes it too was not checked.

## 8. For the integrator

- Files tabs39 and weak5 change were not edited (checked against their branches and worktrees before each commit);
  jobs.ts goes as sig5-jobs-routes.patch. The price chart files were not touched.
- The workflow change is its own commit ("sig5 workflow": si-change-grade.yml, workflow-schedules.ts regenerated, the
  two workflow guard tests' lists).
- research/register.json and src/lib/test-ledger.ts take appends only. No results file added (models4-signals-results.ts
  changed its note only), no package.json change (scripts/sig5-suite.test.mjs), no migration.
- src/lib/changelog.ts: the lines are below.

## 9. Ranked next-round list

1. **Read the 12-24 Best buys record and the first 5-session grade** (after 12-25 05:00Z and after the 12-30 close):
   pool back near 270, top rows `usual`, own-cost mean beside the recorded one.
2. **Watch December's Picks month-end** with `sig5-picks-readiness` (12-31, 01-01, 01-04): 34 rule-flag rows in slot
   2026-12 and the lists; the rule flags' first grade is at January's month-end.
3. **Share classes in Best buys and Opportunities** (owner question 2): register before 12-30 if yes.
4. **The kept Undervalued lists**: one per session after the next build; each record's valueAsOf the session before.
5. **sig4's first-grade check reads the oldest 10 sessions**: make it the newest before the 11th session (about 01-07).
6. **The model portfolio's month-end on New Year's Day**: the same holiday squeeze may apply.
7. **The first short-interest record** (FINRA's 12-15 settlement): check it is written and its entry session.

## Skipped as low value

- A new signal idea: none that stored data can answer without a new fetch.
- A second Picks change (for example a shorter refusal pause): the 24-hour pause is the site-wide rule for that host,
  and the wider window already covers a pause that starts on 1 January.

## Checks

See the hand-back for exit codes.

## Changelog lines

- fix: December's Picks lists and the first month of the buy and sell rules' live record can now be written until the first trading session of January (4 January), not only until mid-morning on the New Year's Day holiday, so one refused price read can no longer lose the month.
- fix: The Picks month-end reads now keep to the collector run's own time limit, so a late start can no longer be cut off and lose its reads.
- model: The short-interest change record now has its own daily grading job: each report is graded once, 20 trading days on, charging each stock's trading cost at the price it traded at that day.
- feature: The Opportunities and every-listing BUY record lines will show their results at the site's own trading costs beside the registered figures, once 10 days are graded.
- fix: The every-listing BUY record line now shows its figures only from 10 graded days, as the Opportunities and Best buys lines do, instead of from the first graded day.
