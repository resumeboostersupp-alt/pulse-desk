# sig4: buy signals and indicators audit, round 4 of 20 (2026-12-24)

Owner, 2026-12-23: "Can we audit our buy signals and indicators 20 times as well". This is round 4 of the signals
track. Brief: sig4-brief.md, from sig3's ranked list. Branch `builder/sig4-r2`, on refs/remotes/origin/main 1a02e573
(weak4 merged; `builder/sig4` holds the same work on 1b51fad3). Not advice: no orders, no sizing.

Reads: the integrator's sig3-asof-check output (2026-12-24T07:01:07Z, kept outside the repo), and one window of mine,
2026-12-24 07:30:23Z to 07:30:32Z, five read-only `/api/collect?show=<kind>&limit=2..3` calls with the cron secret
(rule-flag, picks-list, screener4-best-day, screener4-best-5, screener3-opps-day). The answers are kept outside the
repo. No refused host was asked, no browser was opened, nothing was written to the store, and no workflow was started.
Every test here replaces `fetch` with one that throws, and ran under scripts/no-real-fetch.mjs.

## The answer

- **No squeeze record read a FINRA report the market did not have** (brief item 1): sig3-asof-check, 07:01Z, 0 of 35
  stored v1/v2/v3 records (12-04 to 12-23); afterCloseDays is empty. Nothing to amend. The newest report is still the
  2026-11-30 settlement, first seen 12-09 23:03Z; the 12-23 records (written 00:39Z on 12-24) still name no report, so
  sig3's code was not live when they were written.
- **The first Best buys grade has not landed** (brief item 2): screener4-best-5 holds 0 rows. The read is prepared
  (`mode=sig4-best-first-grade`, section 5). Two sessions are written. **The 12-23 session's tradable pool fell to 59 BUYs
  from 269 on 12-22**: 244 of its 441 BUYs, AMZN, META, PLTR and ISRG among them, read unknown liquidity, because the
  packs held 4 stored volumes and sig2's five-volume rule (2026-12-23-sig2-liquid-five-volumes) counts a figure from
  fewer than 5 as one session. That is the rule sig2 registered and expected ("fewer names count as tradable until packs
  hold 5 volumes"). The packs reach 5 volumes with the 12-24 session, so the next record should show the pool back.
  The 12-23 top 10 (MLAB, PUBM, PAYS, OSPN, EVC, NXDR, MTW, PDEX, MXCT, BH-A; 2 under $10) stays as written. Neither
  session's rows carry sig3's basis columns yet (both were written before that deploy).
- **The Undervalued list in force** (brief item 3, amendment registered first): a session's record read value_rows, the
  newest build. Main's own code, probed against the registration commit: **the record of 2026-12-22 read the list built
  on 2026-12-23's closes.** Now each session's BUY names are kept, a record reads the newest list for one of the 5
  sessions before it that was built by its close, and each record names the list sessions it read.
- **Month-end sweep flags in tier A** (brief item 4, amendment registered first): **a month-dated list ("2026-11") counted
  for 2026-10-30**, the session before the month began. Now it counts for the month's last session, the close the rule
  sweep's history test entered at. Latent: the rule sweep row is "not yet testable", and **no month of rule flags has
  ever been stored** (rule-flag: 0 rows; picks-list: 0 rows, because the Picks month-end never finished), so the board's
  list is empty.
- **Own costs on the Best buys card** (brief item 5): kept on the card per horizon at each grading, shown only where the
  registered figure is shown (10 graded sessions).
- **The family BH file** (brief item 6): none of the 16 amended entries has been scored, so there is nothing to
  regenerate. One owner question (section 6): sig-12, scored by sig2, still enters the family file as unscored.
- **Short-interest change** (brief item 7): a new forward record, registered first with the expected answer "no edge",
  written once per new FINRA report first seen after 07:17Z today (the 12-15 settlement is the first likely one).

## 1. Inventory (sig1's table, as updated by sig2 and sig3; rows changed this round)

| Signal shown | What changed this round | Live record (07:30Z) | Display vs verdict now |
|---|---|---|---|
| Opportunities, Best buys: the Undervalued part | the list in force (amendment 1); each record names valueAsOf and laggardAsOf | opps: 2 written (375 and 441 BUYs), 0 graded; best: 2 written (pools 269 and 59), 0 graded | the Opportunities line names the list's session as "the newest built before this session's close" |
| Best buys tier A: board lists dated by month | month's last session (amendment 2) | tier A empty; rule-sweep list empty (no flags ever stored) | matches |
| Best buys report card | own-cost figures kept per horizon; shown from 10 graded sessions | 0 graded | gated, as the registered figures |
| Squeeze watch, v2, v3 | as-of check read: 0 of 35 after the close | 13, 11 and 11 written, 0 graded | rows right (sig1) |
| Short-interest change (new, record only) | registered and its writer added to the squeeze step | 0 written (no report first seen since the entry) | not shown on any page |
| Rule sweep (Buying windows, board) | found: its forward record has never stored a month | rule-flag 0 rows | "No month of rule flags is stored yet." on the board: matches |
| Every other row | unchanged since sig3 | | as sig3 left them |

## 2. Break-it checks

| Check | Finding | Status |
|---|---|---|
| Look-ahead: Undervalued list | a record written after the next session's closes read the list built on them; even the same-day list was built after the close from filings read up to the build | **fixed** (amendment 1, upgrades 1-4) |
| Look-ahead: month-dated board lists | "YYYY-MM" read as midnight UTC on the 1st, so the flags counted for the session before the month | **fixed** (amendment 2, upgrade 5). Latent |
| Look-ahead: squeeze records | 0 of 35 read a report first seen after the close | fine; nothing to amend |
| Staleness: Undervalued list | a list whose closes stopped moving would have counted indefinitely | **fixed**: not in force past 5 sessions (in amendment 1) |
| Liquidity and capacity | 12-23: 58 of 441 BUYs liquid (12-22: 268 of 375); $1B+ names unknown under sig2's five-volume rule while packs held 4 volumes | **reported**: sig2's registered, expected transition; packs reach 5 with 12-24. Check the 12-24 record (section 5) |
| Data health: rule sweep forward record | 0 rule-flag rows since its 12-02 registration: flags are written only when the Picks month-end finishes, and no picks list was ever written | **reported**, next round's first item |
| Tests that could not see their subject | screener3.test.ts inserted a value_rows row without its NOT NULL `row` column and a `.catch` hid the failure, so the Opportunities test never read the value part | **fixed** (upgrade 11) |
| Splits in the new record | FINRA's split flag makes two reports' short counts incomparable | rows flagged S are left out (in the entry) |
| Survivorship in the new record | a name with no close 20 sessions on is unlabelled, counted and shown; a report needs 90% of its risers labelled | in the entry |
| Overlapping windows | the new record's reports are about 10 sessions apart with 20-session windows | Newey-West lag 1 (in the entry) |
| Multiple testing | one new tested part (the short-interest change primary); enters the whole-register BH when judged | m rises by 1 at judgement; no part is scored this round |
| Costs | the new record's pass needs the risers' trailing to beat the site's own cost line (2% under $5) | in the entry |
| Analyst forecasts in the value score | the stale Nasdaq forecast (refused since 12-08) is display only (forward P/E); not in the score | fine |
| Tier A sessions live | options list of 12-23 counts for 12-24, earnings list of 12-23 for 12-23 (sig3's rules, live) | fine |

## 3. Upgrades (12), before and after

"Before" evidence is research/sig4/failing-first.log: this round's tests run against the registration commit cc62b70d
(main plus the entries, without this round's code), and a probe of main's readOppInputs. "After" is the same tests
passing (src/lib/sig4/sig4.test.ts, 8 tests; src/lib/screener3.test.ts, 14), normally and 120 days ahead.

| # | What the owner can now trust | Before (evidence) | After (evidence) |
|---|---|---|---|
| 1 | An Opportunities or Best buys record never uses an Undervalued list built on later closes | probe: session 2026-12-22 read valueAsOf 2026-12-23 (a list built after 12-23's close) | the newest kept list for an earlier session built by the session's close: P's list for D; D's own build only from D+1 |
| 2 | A list whose closes stopped moving stops counting | any stored list counted, whatever its age | not in force past 5 sessions (a 6-session-old list: none) |
| 3 | Each record says which Undervalued and likely-laggard lists it read | the records stored no list date | `valueAsOf` and `laggardAsOf` in every new Opportunities and Best buys record |
| 4 | Each session's Undervalued BUY names are kept, so a later history test has them | value_rows kept the newest build only (older builds deleted) | estimates `sig4-value-buys`, one closed row per session, rewritable only before the next close |
| 5 | A month's rule-sweep flags can only count at that month's end | `firingSession("2026-11")` = 2026-10-30 | 2026-11-30 (2026-12 gives 2026-12-31) |
| 6 | The Best buys card will show what the record earns at the site's own costs | no own-cost figure on the card | `ownCost` per horizon on the card (a $3 name's +5% reads +4.5% at the site's line); the line shows only from 10 graded sessions |
| 7 | Short-interest change gets a forward record, judged once, expected "no edge" | no record (6 settlement dates kept, no history) | registered first; written once per new report; graded against same-volatility stocks after the site's costs |
| 8 | The short-interest record's grade can be read before any job writes it | none | `mode=sig4-si-change`: records, dry-run grades, primary (read-only) |
| 9 | The first Best buys grade can be checked in one read | no single read of tiers, basis, pool size, unlabelled names and own costs | `mode=sig4-best-first-grade` (read-only) |
| 10 | The kept Undervalued lists and the list each record read can be checked live | none | `mode=sig4-value-lists` (read-only) |
| 11 | The Opportunities test exercises the value part | the value_rows insert failed (NOT NULL `row`) inside `.catch`; the part was never read | the fixture is valid and dated under the amendment; the test asserts `valueAsOf` and AGR's value part |
| 12 | The Opportunities line names the list honestly | "Undervalued list of 2026-12-23" (the newest, whatever the session); "keeps only its newest copy" | "of <day>, the newest built before this session's close"; "kept only its newest copy until 2026-12-24" |

Also (not counted): the integrator's as-of read acted on (0 of 35, nothing to amend); the 12-23 liquidity collapse
measured and explained; the rule sweep's empty forward record found.

## 4. Registrations and scored results

Registered first, in commit "sig4 registration" (research/register.json and their test-ledger rows; patch
sig4-a.mbox), 2026-12-24T07:17Z, before any code that uses them and before any outcome was read:
- **2026-12-24-sig4-value-list-in-force.** Amendment to Opportunities and Best buys: the Undervalued list in force (an
  earlier session's, built by the close, at most 5 sessions old); the records name the list sessions. No session graded.
- **2026-12-24-sig4-month-flags-session.** Amendment to tier A's session rule: a month-dated list counts for its
  month's last session. Tier A empty; rule sweep not testable.
- **2026-12-24-sig4-si-change-forward.** New question, expected answer written first: no edge. Do the site's stocks
  whose FINRA short interest rose most (top fifth) trail stocks that swing as much (volatility tenths, controls the
  middle three fifths) over 20 sessions, after the site's own costs? Primary: the risers' mean matched excess, t (NW lag
  1) at or below -2 and below minus their mean cost; placebo 200 paths; judged once from 2027-12-31 with 20 or more
  graded reports. Writer in the squeeze step (one kv read when nothing is new); grading job comes before the first due
  report (about 20 sessions after the first entry), since the grade lane is full.

**Scored: nothing.** No entry of this round has an outcome; no older entry was re-scored. BH: unchanged (m stays 501
until the short-interest record is judged).

## 5. Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

All three are mounted in src/routes/api/jobs.ts in this branch (no other builder changes it this round), behind
tickWindowOpen, read-only.

- `GET /api/jobs?mode=sig4-best-first-grade`: per recorded session, its 5-session day, the tradable pool's size, the
  top's tiers, liquidity basis counts and the names not `usual`, the list sessions it read, and once graded: n,
  unlabelled, split-left names, last-close reads and the own-cost re-read. **Run it on 12-31 (the 12-22 session's grade
  is due after the 12-30 close)** and report: tiers (all b expected), basis (`usual` for every top name of the 12-24
  record on), pool size of 12-24 (expected back near 270), the own-cost mean beside the recorded one.
- `GET /api/jobs?mode=sig4-value-lists`: the kept lists (day, built time, count) and each newest record's
  valueAsOf/laggardAsOf. After the first build past the deploy: one kept list per session; each new record's valueAsOf
  should be the session before its own.
- `GET /api/jobs?mode=sig4-si-change`: the short-interest records (date, entry session, names, arm sizes) and, once a
  record's 20th session is stored, its dry-run grade. After FINRA's 12-15 settlement is fully read: one record, entry
  the first session closing after its write.
- `GET /api/collect?show=screener4-best-day&limit=1` after the 12-24 record (about 12-25 05:00Z): the pool's size, and
  whether the top's rows carry 6 columns.

## 6. Owner questions

1. **sig-12 in the family BH file.** sig2 scored 2026-12-08-sig-12-finra-short-volume (VOID; two-sided p 0 on a
   wrong-signed net spread) in its own results file, but src/lib/models4-signals-results.ts familyBh still enters it as
   unscored (p = 1). The 12-24 amendment made the other 16 one-sided and left sig-12 as scored. Entering its two-sided
   p 0 would mark it "survives" while it failed its own bar; entering it one-sided (about 1) changes nothing. Recommend:
   leave it at p = 1 and say so in the file's note (a note change only), or enter it one-sided. No change made.
2. **The 12-23 Best buys and Opportunities sessions** were recorded while every $1B+ stock read unknown liquidity (pool
   59). They are valid under the registered rules and stay. Recommend: no action; the 20-session judgement needs 40
   sessions, and one thin session cannot move it much.

## 7. Not verified

- Nothing was deployed; every "after" comes from tests on in-memory Postgres or pure code. No page was seen rendered.
- That packs reach 5 volumes with the 12-24 session and the pool recovers is expected, not read (the 12-24 record is
  written about 12-25 05:00Z).
- The short-interest writer has never run on live data; FINRA's 12-15 settlement timing is not measured here.
- The rule sweep's missing flags: the cause (the Picks month-end never finished) is read from the code and two empty
  kinds, not from the Picks stage's own state.
- The own-cost card line has no live figure yet (0 graded sessions).

## 8. For the integrator

- Files tabs38 and weak4 change were not edited (checked against their branches and worktrees before each commit). The
  price chart files were not touched.
- research/register.json and src/lib/test-ledger.ts take appends only. No results file, no package.json change (the new
  suite is scripts/sig4-suite.test.mjs). No migration, no schedule change.
- src/lib/changelog.ts: the lines are below.

## 9. Ranked next-round list

1. **The rule sweep's forward record has stored nothing**: find why the Picks month-end never finished (kv picks-stage),
   so December's flags are stored at the 12-31 close; else the Buying windows' rule-sweep claim never gets a live test.
2. **The first Best buys grade** (12-22 session, due after the 12-30 close): run `sig4-best-first-grade`; check the
   12-24 pool recovered and its top rows read `usual`.
3. **The short-interest change grade job** as its own /api/jobs mode with a workflow inside the window, before the first
   report is due (about 20 sessions after the first record).
4. **Own costs beside the Opportunities and every-listing record lines** once they reach 10 graded sessions (January).
5. **sig-12 in the family BH file** (owner question 1).
6. **The kept Undervalued lists** make a value-part history possible from 2026-12-24 on; register its test once 60
   sessions are kept.

## Skipped as low value

- An amendment to sig2's five-volume rule for $1B+ names: the packs reach 5 volumes with the 12-24 session, so it would
  change at most one recorded session; the record of 12-23 stays as written.
- A second new idea: none that stored data can answer.

## Checks

See the hand-back for exit codes.

## Changelog lines

- fix: Opportunities and Best buys now use the Undervalued list that was out before each day's close, never one built on later prices or filings, and each day's record names the list it used.
- fix: A monthly rule-sweep list can now only count for Best buys on the last trading day of its month, the close its history test used; before, it was dated to the day before the month began.
- data: Each day's Undervalued buys are now kept, so the list a past day used can be checked later.
- model: A new forward record tracks whether stocks with the biggest rise in short interest trail stocks that swing as much over the next 20 trading days. It is expected to show no edge and is judged once at the end of 2027.
- feature: The Best buys report card will show its results at the site's own trading costs (2% a round trip under $5, 1% from $5 to $10) beside the registered figures, once 10 days are graded.
