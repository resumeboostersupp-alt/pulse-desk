# sig11: buy signals and indicators, round 11 of 40 (2026-12-25)

Brief: sig11-brief.md (same rules as sig7), focus-1225.md (G2 buy records graded right first, then G1 and G4; G3 last).
Branch `builder/sig11`. Not advice: no orders, no sizing.

Reads: read-only routes with the cron secret, answers kept outside the repo, inside the database window and checked
against `date -u` first: 2026-12-25 13:00:15Z to 13:00:16Z, three pages of the nightly scan's store (`/api/jobs?backup=page&table=screen_days&limit=5000`,
from the start, after "M" and after "T"); 13:02:30Z to 13:02:32Z, the screener audit
(`/api/collect?only=audit1&family=screener&n=200`, ratings2's route). Deployed build d6546e31 = main (`/api/version`,
12:48Z). No refused host and no new host was asked, no browser was opened, nothing was written to the store, no
workflow was started. Every test replaces `fetch` with a stub or runs under scripts/no-real-fetch.mjs.

## The answer

- **The Screener's stored figures equal a hand calculation on the stored closes (G4, live).** 200 rows of the 12-24
  session (80 from the $1B+ scan, 120 from every other listing), each worked out a second time from its own stored
  closes by code that shares nothing with the site's figure code: **0 cells differ** in close, day move, 5- and
  20-session moves, × usual move, 52-week range and high, 3-month high and low, the BUY reading and × usual volume
  (a cell is blank where the site shows nothing by its own stated rule: under a cent, placeholders, too few closes).
  The presets agree too: of up to 12 members sampled from each of seven one-tap screens, every member meets the
  screen's rule (BUY, recorded, cheap and improving, near the high on volume, under $10, 52-week highs, unusual volume).
  The 12-24 Best buys top 10 are all BUYs on the Screener; the Opportunities record's 461 rows are all on it.
- **The nightly scan's own moves equal its stored closes (G4, live).** 15,000 rows of screen_days (655 stocks,
  2026-11-19 to 12-24, 25 sessions): the day move on 14,344 rows, the 5-session move on 11,730, the 20-session move on
  1,960 and the × usual move on 1,310 (all 21 closes stored) recomputed from the stored closes, counted in NYSE
  sessions. All equal (to 1e-9) except 13 figures of three stocks (AES, AIIR, MGRT), each one beside a day whose stored
  scan close and the long store's close differ; the screener audit's union check names AIIR and MGRT ("2 of 23 shared
  days differ; the long store's close was used"), so the figure follows the long store, as designed.
- **A blank × usual said "the price did not move" when the reason was too few stored sessions (G4, fixed, words
  only).** × usual is not read when fewer than 15 of the 20 sessions before hold a stored move (a close on the session
  and on the one before), as well as when the price was flat; the row said "the price did not move in the 20 sessions
  before" in both cases. In the live sample 13 of 200 rows said so, and for 3 of them (FMFG, KAIKY, TKPHF) the stored
  closes in their last 21 bars moved (the second calculation reads × usual -1.17, -0.15 and 0.46). Now a row with
  too few stored moves says "only N of the 20 sessions before have a stored move (... 15 needed), so the usual move is
  not measured"; a flat price keeps its words. No figure, rule or record changes.
- **Dollar volume is now hand-checked too (G4, audit).** The screener audit worked out every column but the dollar
  volume, which decides the $1M line every buy record's tradable pool rests on. It now recomputes it from each row's
  stored pack and reports, beside the cell, two other readings: the textbook median (the stored figure takes the
  upper of the two middle values of 20, the 11th smallest) and the figure with zero-volume prints left out (× usual
  reads a zero as a missing print; the dollar volume counts it as a session nobody traded). It names each row that
  either reading would put across the $1M or $100k line. Not read live yet (the code is not deployed); see "Dry-run
  routes" and the owner question.
- **The first Best buys grade read is ready (G2).** `sig4-best-first-grade` now prints `firstRead`: for each recorded
  session whose 5-session close is stored, the grade (as written, or as the grader would write it), the registered
  random-10 comparison, and the share of every tradable BUY of that session that beat SPY after the same costs (the
  base rate a "6 of 10 beat SPY" is to be read against), with the words the report card will show. Rehearsed end to
  end on a migrated database: the read before the grade equals the grade the grader then writes. With one session
  graded the card reads, row by row, "5 sessions: 1 graded, too few graded yet (figures from 10 graded sessions)",
  and 0 at 20 and 60; the Best buys line "0 graded at 20 sessions, too few graded yet."; the judged cell "not judged
  yet ... under 40 graded sessions it reads 'too few to tell'". No verdict is written before 2027-06-30 or 60 graded
  20-session sessions (tested: kv screener4-best-card verdict null).

## 1. Inventory (rows changed or re-read this round)

| Figure shown | Where | Live hand check (12-24 session) | Change |
|---|---|---|---|
| Close, day move, 5- and 20-session moves | Screener rows | 200 rows: 0 differ | none |
| × usual move (z) | Screener rows | 154 same, 0 differ; 30 blank by rule | the blank's words (too few stored moves vs flat) |
| 52-week range and high | Screener rows | 190 same, 0 differ | none |
| 3-month high and low | Screener rows | 167 same, 0 differ | none |
| BUY reading | Screener rows | 161 same, 0 differ | none |
| × usual volume | Screener rows | 32 same, 0 differ | none |
| Dollar volume and its $1M line | Screener rows, every buy record's tradable pool | not checked before | audit column added (read after deploy) |
| Day, 5-, 20-session move, × usual move | the nightly scan's store | 14,344 / 11,730 / 1,960 / 1,310: all equal but 13 figures of 3 stocks, each explained | none |
| Swing round 2 ATR and averages | swing2 rows | not checkable from the store (no highs or lows stored); the shared indicators.ts ATR and averages equal a longhand calculation on 109 charts (sig10) | none |
| RSI, usual swing, below 1-year high | Screen everything | not re-read live this round (needs the long store's closes; no read-only route returns them) | none |
| Best buys first grade | sig4-best-first-grade | rehearsed | `firstRead` added |

## 2. Break-it checks

| Check | Finding | Status |
|---|---|---|
| Blank × usual on a listing that trades on few sessions | said "did not move" | **fixed** (words) |
| Blank × usual on a flat price, 20 complete sessions | "did not move" | kept, tested |
| × usual read | no count, no words | tested |
| Dollar volume of an even count | upper of the two middle values, not the mean | named by the audit; owner question |
| Zero-volume prints in the dollar volume window | counted as $0 sessions (× usual drops them) | named by the audit; owner question |
| Dollar volume from Marketstack's figure | not the pack's | left unchecked by the audit |
| First grade read before the 5-session close | empty | tested |
| First grade read before and after the grade | equal | tested |
| Card with one graded session | "too few graded yet", no verdict | tested |
| Judge date and 60 sessions | "too few to tell" under 40 | tested (pure) |
| Multiple testing | no tested part added | m unchanged; BH unchanged |

## 3. Upgrades, before and after

"Before" is research/sig11/failing-first.log: src/lib/sig11/sig11.test.ts on main d6546e31, 3 of 6 fail (the two
words tests and the first-grade read). The two dollar volume tests pass on main: they pin that the stored figure is
the convention the audit names. "After" is 6 of 6 through scripts/sig11-suite.test.mjs, normally and 120 days ahead.

| # | Gap | What the owner can now trust | Before | After |
|---|---|---|---|---|
| 1 | G4 | Every Screener column (but dollar volume) is the textbook figure of the stored closes on the live session | ratings2's audit, last read by an earlier round | 200 live rows, 0 cells differ; presets all right |
| 2 | G4 | The nightly scan's stored moves are its stored closes' moves | not checked on the store | 29,344 figures, all equal but 13, each explained by a re-read close |
| 3 | G4 | A blank × usual says why it is blank | "the price did not move" on rows whose closes moved (3 of 200 live) | "only N of the 20 sessions before have a stored move ... (15 needed)"; flat stays flat |
| 4 | G4 | The dollar volume behind every tradable pool is checked, and the rows a different median or zero rule would move are named | no check | audit column: cells plus crossTextbook and crossNoZeros lists |
| 5 | G2 | The first Best buys grade (12-31 13:03Z) can be read in one call, with the base rate it should be read against | the grade alone (e2e3) | `firstRead`: grade, placebo, pool base rate, the card's words |

## 4. Registrations and scored results

- **Registered: nothing** (no sig11-a.mbox). The × usual words, the audit column and the first-grade read are
  descriptions; nothing a record reads changes.
- No older entry was re-scored, no verdict or bar moved. BH: unchanged.

## 5. Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

All read-only; nothing is written. No new route.
- `GET /api/collect?only=audit1&family=screener&n=200`: `sample.dollarVol` with `of` 200; `cells.same` most rows,
  `cells.differs` 0 (a row built before its pack's newest merge could differ by one session; name it if so);
  `unchecked` the rows read on Marketstack's figure; `withZeroVolume` a count; `crossTextbook` and `crossNoZeros`
  the symbols another reading would move across the $1M or $100k line (expected: a few of 200, mostly near $1M).
  `sample.off`: the rows "the price did not move" while their closes moved should now say "only N of the 20 sessions
  before have a stored move" (FMFG, KAIKY, TKPHF on the 12-24 sample, if sampled again) after the next Screener build.
- `GET /api/jobs?mode=sig4-best-first-grade` before 12-31 13:03Z: `firstRead.sessions` empty while SPY is stored
  through 12-29 or earlier; after the 12-30 close is stored (the nightly build, about 21:30Z 12-30): one entry, day
  2026-12-22, state "would grade", `top.n` up to 10, `baseRate.pool` 269. After the 12-31 13:03Z grading run: state
  "graded" with the same `top` and `placebo`, `card.sessions["5"]` 1, `firstRead.card.rows[0]` "5 sessions: 1 graded,
  too few graded yet (figures from 10 graded sessions)". The 12-23 session (pool 59) follows on 01-04's run.
- The 12-28 Best buys and Opportunities records (written about 21:00Z 12-28 or the next build): read
  `/api/collect?show=screener4-best-day&limit=1`, `show=screener3-opps-day&limit=1` and `/api/jobs?mode=sig7-check`.
  Expected, written before they exist: the oneClass key holds the same kind of pairs as 12-24 (FOX/FOXA, LILA/LILAK,
  BRK-A/BRK-B, BH/BH-A, HTHIF/HTHIY, whichever read BUY), no two classes of one company in the pool, a Best buys pool
  of about 300 to 340, no row on the "marketstack-scan" basis (the scan packs hold 5 volumes since 12-24), valueAsOf
  the Undervalued list's day at the write (2026-12-24 if the list is rebuilt before the 12-28 close).
- After e2e4 deploys: `/api/collect?only=audit1&family=e2e4&step=opps-count&day=2026-12-24` before the 12-28
  session's rows (Mon 12-28 about 21:00Z) to close 461 against 465 (not done: e2e4 is not deployed).

## 6. Owner questions

1. Dollar volume (the $1M line behind every buy record's tradable pool): the stored figure is the upper of the two
   middle values of 20 sessions, and counts a zero-volume print as a session nobody traded. After the deploy the
   audit names the rows either choice moves across the line. If any do, may a new registered version (from the next
   written session, sessions already written unchanged) use the textbook median and leave zero prints out, as
   × usual volume does? Nothing changes until you say so.

## 7. Not verified

- The audit's dollar volume column and the new × usual words were not read live (not deployed).
- The Screen everything tab's RSI, usual swing and distance below the 1-year high were not hand-checked live this
  round: they read the long store's closes, and no read-only route returns them.
- Swing round 2's ATR and averages: the store holds no highs or lows, so they cannot be hand-checked from it; the
  shared indicator code was checked on cached charts by sig10.
- The Opportunities count (461 against 465): e2e4's check is not deployed.
- The 12-28 records do not exist yet; the expected answer above is written first.

## 8. For the integrator

- Not touched: files sig10, e2e4, e2e5, models4(-r3), src3 and audit23 change (checked against their branches; the
  models5 worktree holds an earlier round's branch and no audit24 worktree exists), the price chart files,
  changelog.ts, jobs.ts, collect.ts, register.json, test-ledger.ts, package.json, migrations, workflows.
- Changed: screener-every.ts (the words and the count), screener-every.server.ts (one line and its import),
  ratings2/screener-audit.server.ts (the dollar volume part), sig4/best-first-grade.server.ts (`firstRead`, an
  optional `now`). New: src/lib/sig11/ (dollar-check.ts, first-read.ts, sig11.test.ts), scripts/sig11-suite.test.mjs.

## 9. Ranked next-round list

1. **The first Best buys grade** (12-31 13:03Z run): `sig4-best-first-grade` `firstRead` and the card's 5-session row.
2. **December month-end live** (01-01 00:00Z to 01-04 13:30Z): `sig6-on-time` and `sig5-picks-readiness`.
3. **The screener audit after the deploy**: the dollar volume crossings (owner question 1) and the × usual words.
4. **Opportunities 461 against 465** with e2e4's `opps-count`, once deployed (before 12-28's rows).
5. **The 12-28 records** against the expected answer in section 5.
6. A read-only route that returns a stock's long-store closes and the Screen everything row, so RSI, usual swing and
   the 1-year high distance can be hand-checked live as the Screener's columns now are.

## Skipped as low value

- The scan store's 13 figures beside re-read closes: the figure follows the long store, by design (pipeline7).
- The Explosive board's 20-bar figures (ret20 and adv20 in bars, not sessions): Yahoo's daily charts hold every
  session, so bars are sessions there; the board's file is e2e4's.
- A registration for the 12-28 read: a description with no pass or fail; sig8's read of the first one-class records
  already holds the expected shape.

## Checks

- Related tests (`node scripts/related-tests.mjs` after the rebase onto ec907881, 336 files, 28 batches of 12 under
  scripts/no-real-fetch.mjs): every batch exits 0, 2,096 tests passing, normally and with scripts/clock-ahead.mjs.
  Before the rebase one clock-ahead batch failed on ux1.test.ts's timing test (4,023 ms against its 3,000 ms bar at a
  load average near 49); it passed alone (2,159 ms) and in the run after the rebase, and touches no file of this round.
- `node scripts/narrow-tsc.mjs`: exit 0 (7 changed TypeScript files).
- Failing first: research/sig11/failing-first.log (3 of 6 fail on main's code).
- The personal-information grep on the diff: 0 hits.

## Changelog lines

- fix: A Screener row with no "× usual" figure because too few of the 20 sessions before it have a stored close now says so, instead of saying the price did not move; a price that really did not move keeps those words.
- data: The Screener's columns were worked out a second time from the stored closes on 200 rows of the 12-24 session, and every shown figure matched; the nightly scan's 29,000 stored moves matched their closes too.
- data: The screener check now also works out each row's dollar volume from its stored prices, and names any row that a plain median, or leaving out sessions with no volume printed, would put on the other side of the $1M a day line.
- data: The Best buys first-grade check now shows, for each session whose 5-session close is stored, the grade, the random-10 comparison, the share of all that session's tradable buys that beat SPY after costs, and the words the report card will show.
