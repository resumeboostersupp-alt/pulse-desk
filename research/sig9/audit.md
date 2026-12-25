# sig9: buy signals and indicators, round 9 of 40 (2026-12-25)

Brief: sig9-brief.md (same rules as sig7), focus-1225.md (G2 buy records graded right first, then G1/G4; G3 last).
Branch `builder/sig9`. Not advice: no orders, no sizing.

Reads: through read-only routes with the cron secret, answers kept outside the repo, each inside the database window and
checked against `date -u` first: 2026-12-25 08:00:28Z to 08:00:29Z (`/api/version` ce54a1eb, `show=screener4-best-day&limit=2`,
`show=screener3-opps-day&limit=2`, `mode=sig7-check`) and 08:30:19Z to 08:30:20Z (`mode=sig4-best-first-grade`,
`sig6-on-time`, `sig5-picks-readiness`, `sig4-value-lists`). One `gh run view` of the 12-24 19:26Z screener grading run.
No refused host and no new host was asked, no browser was opened, nothing was written to the store, no workflow was
started. Every test replaces `fetch` with one that throws and ran under scripts/no-real-fetch.mjs.

## The answer

- **Every buy record's grade path, per record (G2).** Status and first grade date, from the code and the live reads:

| Record | Grader and when | First grade | Status now | Dry read |
|---|---|---|---|---|
| Best buys (screener4-best-day) | screener-grade.yml 13:03Z daily, 5/20/60 sessions | 12-22 at 5 sessions: horizon 2026-12-30, graded on the **12-31 13:03Z** run | 3 sessions written (12-22, 12-23, 12-24); SPY stored through 12-24; card 0/0/0 | `sig4-best-first-grade` (now with `paths`), e2e3's `only=e2e3&step=best-grade` |
| Opportunities (screener3-opps-day) | the same job, **20 sessions only** | 12-21 at 20 sessions: **2027-01-21** (12-24's: 01-26) | 4 sessions written (12-21 to 12-24); nothing graded | new: `paths.opportunities` prints the grade it would write once the gates open |
| Undervalued (value1-month) | value1-grade.yml 23:03Z, 63 sessions | December list (formed 12-18): **2027-03-23** | 1 record; judged 2028-06-30 or 18 lists; the page shows "Not tested yet" until judged | new: `paths.undervalued` |
| Model portfolio (model-portfolio) | collector step "grade model portfolio", 1 month | November's row (written late 12-02, shown not counted) from about **2027-01-01**; first counted (December) **2027-02-01** | December row due 01-01 00:00Z to 01-04 13:30Z (`sig6-on-time`: not written yet, no refusal) | new: `paths.portfolio` |
| Picks month-end (picks-list) | collector step "grade picks", 1 month | December lists (written 01-01 to 01-04 13:30Z) graded once January's month-end stores their returns: **2027-02-01** (that window is 00:00Z to 13:30Z) | `sig5-picks-readiness`: next month 2026-12, window 85.5 h, no refusal, no lists yet | new: `paths.picks` |

  12-31 itself writes nothing monthly: the month flips at 00:00Z on 01-01; 01-01 is a holiday, so the December window
  runs to the 01-04 open.
- **The 12-24 records match sig8's registration on Best buys; Opportunities is 4 below its expected count.**
  (2026-12-24-sig8-first-one-class-records-read, descriptive, read once.) Best buys 12-24 (written 02:02Z 12-25):
  `oneClass` holds all 5 pairs (FOX, LILA, BRK-A, BH, HTHIF left out; BRK-B, FOXA, LILAK, BH-A, HTHIY kept), pool 334
  (expected 325 to 338) with no two classes of one company, the top 10 holds no left-out class and all 10 read on the
  "usual" basis, valueAsOf 2026-12-23. Expected answer met. Opportunities 12-24: 461 rows, the same 5 pairs, valueAsOf
  2026-12-23, no duplicate class (12-23's record held both classes of 4 companies). The expected count was 470 to 477
  less the 5 left out (465 to 472). 461 is outside it. Likely cause: the record also leaves out BUYs read outside the
  registered data (screener4's OUTSIDE_RECORD_NOTE filter in writeOpps), which sig7-check's count of 477 (481 at 08:00Z)
  includes and the expected answer did not take off. Not verified: no route counts that filter's names for the session.
  No figure, rule or verdict changes; reported as read.
- **Three page lines would have misread the first graded months, and two of them are fixed.** gapStats (the judged
  scorer, unchanged) gives a standard error of 0 and t = 0 at one month. So the model portfolio would print "a margin of
  error of 0.00%; the gap is 0.0 times that margin", and Picks "0.0 times its margin of error over 1 months". Both now
  say "no margin of error until a second month is scored". The model portfolio's head read "none has been scored yet"
  beside a table holding November (scored, written late, not counted). It now names that month. The model portfolio's
  file is tabs44's this round, so its two lines are a patch.
- **The options explorer now marks unusual strikes by the card's own rule.** Before, the explorer used "at least 500
  and 3x max(OI, 1)" while the card counted "more than 500 and more than 3x OI", so a strike at exactly 500 or exactly
  3x was highlighted on the explorer but never counted in the card's record. The card's rule (a registered input) is
  unchanged. The explorer now calls the same function, so no registration was needed.
- **The card's put/call by open interest is kept as it is (checked, no change).** e2e3 listed it ("missing OI counted
  as 0, while the chain and explorer blank below 80%"). On the saved real Nasdaq SOFI chain, 193 of 945 contracts print
  "--" for open interest: 171 of them have a quote and 13 traded that day (new strikes hold no open interest at the
  prior close). So "--" reads as none open, and counting it as 0 is right for this source. The 80% rule would blank the
  card on SOFI, where 79.6% of contracts carry a figure. A comment and a test pin this; nothing was registered.
- **swing2-top20-day and explosive-spark-day misses**: models3 (running) owns that check this round (`mode=models3-check`
  `misses`; models3 audit W8, W9). explosive-spark-day missed by its own rule, since the board held 49, 82, 52 and 47 names
  (it needs 91 or more). swing2's cause is unproven; its five-family list was itself written after midnight UTC on all 3
  days. Not re-done here (no overlap).

## 1. Inventory (rows changed or re-read this round)

| Signal shown | What changed | Live record | Display vs verdict now |
|---|---|---|---|
| Best buys report card | none | 3 sessions, 0 graded; first 5-session grade 12-31 13:03Z | ready: 1 graded session shows "too few graded yet" in every cell; Random 10 column is the base |
| Opportunities record | none | 4 sessions, first grade 2027-01-21 | the page's firstGradeDay comes from the grader's kv (sessionAfter(first, 20)), so it already reads 01-21 |
| Model portfolio forward record | words (patch) | Nov row late, Dec due 01-01 to 01-04 | **fixed**: one month no longer prints a 0.00% margin; the head names the late month |
| Picks live record | words | no live list yet | **fixed**: one month says no margin yet |
| Undervalued test line | none | 1 list | fixed text until judged; nothing misleading can show early |
| Options explorer highlight | rule follows the card | display | **fixed** (the same function as the card) |
| Options card P/C OI | none (comment and test) | | kept: "--" is none open on Nasdaq |

## 2. Break-it checks

| Check | Finding | Status |
|---|---|---|
| Grade lane budget on the first Best buys grade | the screener grading job shares one 40 s budget across wide, Opportunities and Best buys; the 12-24 19:26Z run took about 2.5 s ("best buys: 0 graded, 6 waiting") | fine now; watch on 12-31 |
| Page at 1 graded session (Best buys) | every cell under RECORD_SHOW_MIN reads "too few graded yet", hit rate and placebo "–" | fine |
| Page at 1 graded month (model portfolio, Picks) | se 0, t 0 shown as measured | **fixed** |
| Same rule, two places (unusual strikes) | boundary at 500 and at 3x differed | **fixed** (explorer follows the card) |
| Missing open interest as 0 (card) | Nasdaq "--" = none open on 171 of 193 | kept, pinned |
| Undervalued in the on-time check | value1-month is in neither sig6 list; its record is formed after the formation session's close by design (no cut-off) | not a fault; noted |
| Multiple testing | no tested part added | m unchanged; BH unchanged |

## 3. Upgrades, before and after

"Before" is research/sig9/failing-first.log (src/lib/sig9/sig9.test.ts run on main f3209561, with this round's new
modules copied in): 3 of 7 fail. "After" is 7 of 7 passing through scripts/sig9-suite.test.mjs, normally and 120 days
ahead.

| # | Gap | What the owner can now trust | Before | After |
|---|---|---|---|---|
| 1 | G2 | One read shows every buy record's next grade, its date and what blocks it | Best buys only (sig4, e2e3); nothing for Opportunities, Undervalued, the model portfolio or Picks | `sig4-best-first-grade` adds `paths`: five records with their gates, in the graders' own order; Opportunities prints the grade it would write; written nowhere (PGlite test: estimates count unchanged) |
| 2 | G2 | The first graded month of the model portfolio and Picks is not shown as a measured zero margin | "margin of error of 0.00%; the gap is 0.0 times that margin" / "1 months, 0.0 times its margin of error" | "over 1 month; no margin of error until a second month is scored"; from 2 months the old words, unchanged |
| 3 | G2 | The model portfolio's head agrees with its own table once November is scored late | "none has been scored yet" beside a scored (not counted) month | "1 month scored but written down late (after the next month's first session), so not counted; no counted month has been scored yet." (patch) |
| 4 | G4 | A strike highlighted as unusual on the explorer is one the card's record counts | `>= 500`, `>= 3x max(OI, 1)` | the card's `isUnusualStrike` (> 500, > 3x OI) |
| 5 | G4 | The card's put/call by open interest was checked against its source, not changed on a guess | e2e3: "counts missing OI as 0" listed as a fault | Nasdaq "--" is none open (171 of 193 quoted, 13 traded); pinned by a test on the saved SOFI chain |
| 6 | G2 | The first one-class records were read against an answer written first | not read | Best buys met it; Opportunities 461 against 465 to 472 (cause named, not verified) |
| 7 | G2 | Each record's first grade date is written down in one place | scattered ("after 12-30" for all) | table above: Best buys 12-31, Opportunities 01-21, Undervalued 03-23, model portfolio 01-01 (late month) and 02-01, Picks 02-01 |

## 4. Registrations and scored results

- **Registered: nothing.** The two e2e3 leftovers did not need one: the unusual-strike change is display only (the
  card's registered rule is unchanged), and P/C OI is kept.
- **Read (descriptive, first and only read):** 2026-12-24-sig8-first-one-class-records-read, figures above. No verdict.
  No older entry was re-scored, no verdict or bar moved. BH: unchanged.

## 5. Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

All read-only; nothing is written.
- `GET /api/jobs?mode=sig4-best-first-grade`: as before, plus `paths`. Expected on 12-26 to 12-30:
  `paths.spyStored` the newest session; `paths.bestBuys` 12-22 `horizonDay 2026-12-30 state "horizon close not stored"`
  (from 12-31 about 05:00Z: `"would grade"` or `"waits for 95% of the names"`; after the 12-31 13:03Z run `"already graded"`);
  `paths.opportunities` 12-21 `horizonDay 2027-01-21`, `wouldGrade null`; `paths.undervalued` `[{ month "2026-12",
  formedOn "2026-12-18", horizonDay "2027-03-23", state "horizon session not reached" }]`; `paths.portfolio` the
  2026-11 row `counted false`; `paths.picks` empty until the December lists are written (01-01 to 01-04), then
  `2026-12 "waits for the next month-end", stepFrom 2027-02-01T00:00:00.000Z, stepBy 2027-02-01T13:30:00.000Z`. `paths.note` says
  all five in one line.
- Unchanged: e2e3's `only=e2e3&step=best-grade&day=2026-12-22` (once e2e3 merges); `sig6-on-time` on 12-28, 12-31,
  01-01 after 00:30Z and 01-04 before 13:30Z; `sig5-picks-readiness` on 12-31, 01-01 and 01-04.

## 6. Owner questions

None.

## 7. Not verified

- Nothing was deployed; the new words were not seen rendered (no browser from this Mac).
- The model portfolio patch (sig9-model-portfolio-words.patch) applies to main's and tabs44-r2's file; narrow-tsc ran
  with it applied on main.
- `paths` on the live store (PGlite only); the Opportunities count gap's cause (above).
- Whether the explorer's "not enough open-interest data" below 80% should also read Nasdaq's "--" as none open
  (display; next round).

## 8. For the integrator

- Not touched: files models3, audit22, e2e3, weak8, weak8-r2 and tabs44-r2 change (checked against their branches and
  worktrees before each commit), the price chart files, changelog.ts, src/routes/api/jobs.ts and collect.ts (the dry read
  rides on sig4's existing mode).
- No register or test-ledger change, no migration, no workflow or schedule change, no new request. New suite:
  scripts/sig9-suite.test.mjs (no package.json change).
- Apply sig9-b, then (after tabs44-r2, or before it: it applies to both) sig9-model-portfolio-words.patch.

## 9. Ranked next-round list

1. **The first Best buys grade** (12-31 13:03Z): read `paths.bestBuys` and `sig4-best-first-grade` after the run; check
   the card's 5-session row and the page's "too few graded yet".
2. **December month-end** (01-01 00:00Z to 01-04 13:30Z): the model portfolio row and the Picks lists on time
   (`sig6-on-time`, `sig5-picks-readiness`, `paths.picks`), then November's late month graded on the portfolio page.
3. **The Opportunities count**: count the 12-24 BUYs the outside-record filter left out (a read of screener_rows'
   reasons), to close the 461 against 465 gap.
4. **The explorer's open-interest ratio on Nasdaq chains**: "--" read as none open, as the card does (display).
5. **swing2-top20-day's cause** from models3's check route once it is deployed.
6. The SEC list's age reaches 30 days on 2027-01-04 (sig8 item 6).

## Skipped as low value

- A separate Opportunities dry route in jobs.ts: the same read rides on sig4's mode without touching another builder's
  file.
- The 80% open-interest rule on the card: the evidence says it would blank liquid names.
- An on-time row for value1-month: it has no cut-off by design (formed after its session's close).

## Checks

- Related tests (`node scripts/related-tests.mjs` after the rebase onto f4c6b5ea, 299 files, 25 batches of 12 under
  scripts/no-real-fetch.mjs): every batch exits 0, 1,900 tests passing, normally and with scripts/clock-ahead.mjs.
- `node scripts/narrow-tsc.mjs`: exit 0 (8 changed files; 9 with the patch applied).
- Failing first: research/sig9/failing-first.log (3 of 7 fail on main's code).
- The personal-information grep on the diff: 0 hits.

## Changelog lines

- fix: The model portfolio and Picks records no longer show a margin of error of 0.00% after their first scored month; with one month they say no margin can be worked out until a second month is scored.
- fix: The model portfolio's forward record no longer says none has been scored once a month written late is scored; it names that month as scored but not counted.
- fix: The options explorer now highlights an unusual strike by the same rule the options card records (more than 500 contracts and more than 3 times the open interest), so a highlighted strike is one the card's test counts.
- data: A read-only check now shows, for Best buys, Opportunities, Undervalued, the model portfolio and Picks, when each first grade is due and what it is waiting for; the first Best buys grade is due on 31 December and the first Opportunities grade on 21 January.
