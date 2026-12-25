# sig10: buy signals and indicators, round 10 of 40 (2026-12-25)

Brief: sig10-brief.md (same rules as sig7), focus-1225.md (G2 buy records graded right first, then G1 and G4; G3 last).
Branch `builder/sig10`. Not advice: no orders, no sizing.

Reads: through read-only routes with the cron secret, answers kept outside the repo, inside the database window and
checked against `date -u` first: 2026-12-25 10:31:01Z (`/api/version` b95451bd at 10:25Z, then `mode=sig6-on-time`,
`sig5-picks-readiness`, `sig4-best-first-grade`, `models3-check`). No refused host and no new host was asked, no browser
was opened, nothing was written to the store, no workflow was started. Every test replaces `fetch` with a stub or runs
under scripts/no-real-fetch.mjs. The hand calculations used the cached Yahoo daily charts already on this machine.

## The answer

- **Month-end readiness, per record (G2).** Read at 10:31Z with the code on main (b95451bd, deployed):

| Record | Next event | Ready? | Evidence |
|---|---|---|---|
| Best buys (5 sessions) | 12-22's grade on the 12-31 13:03Z run (horizon 12-30) | yes, nothing blocks | `sig4-best-first-grade`: 3 sessions (12-22 pool 269, 12-23 pool 59, 12-24 pool 334), SPY stored through 12-24, card 0/0/0; `models3-check` gives the same grade sessions (12-30, 12-31, 2027-01-04) |
| Opportunities (20 sessions) | 12-21's grade 2027-01-21 | yes | `models3-check` opportunities20: 12-21 to 12-24, grade sessions 01-21 to 01-26 |
| Model portfolio, December row | written 01-01 00:00Z to 01-04 13:30Z | **yes, rehearsed** | `sig6-on-time` monthEnd: asOf 2026-11, no refusal, refusalCoversWindowOpen false; plays ranked daily at about 22:09Z (12-24), so the re-rank waits until 2 h after that (`playsIdle`), about 00:10Z to 00:40Z on 01-01. New PGlite rehearsal: the step at 01-01 00:08Z writes 2026-12 on time (before the 01-04 13:30Z cut-off), a second run does nothing, a feed answer without December is skipped and retried 6 h later inside the window |
| Model portfolio, November (late) | scored once the December step stores November's month | **yes, rehearsed** | the same test: `gradeModelPortfolio` scores 2026-11 once (from 2026-11 to 2026-12, 1 month), the page shows it as December's return "(written late, not counted)", tally 0 counted and 1 pending (December) |
| Picks month-end lists | written 01-01 00:00Z to 01-04 13:30Z | yes | `sig5-picks-readiness`: lastAct 2026-11, nextMonth 2026-12, window 85.5 h, firstLiveDue true, no refusal, no stage; the collector note every half hour "history already holds 2026-11; the first live month-end is 2026-12"; picks.server.test.ts already rehearses 2026-12 at 01-01 03:00Z |
| Undervalued (63 sessions) | December list 2027-03-23 | yes (no cut-off by design) | sig9 |

  **No gate found that would refuse.** Before this round the model portfolio's month-end step and its grader had no
  test at all (no file named stepModelPortfolio or gradeModelPortfolio); both now run end to end on a migrated database.
- **The stock page's indicators equal a hand calculation, but the Key figures read the running session as a close
  (G4, fixed).** On 109 cached Yahoo daily charts (Dow stocks, world indexes, cross-asset funds; 109 of 109), RSI
  (Wilder 14), the MACD side (12, 26, 9), the 50- and 200-day averages, the distances from the 20-, 50- and 200-day
  averages and the 14-day ATR all match a longhand textbook calculation (largest difference 1.1e-16, rounding). The
  inputs were not right: the Key figures block passed the chart's bars as they came, and a stock's chart carries the
  running session as its newest bar. Its part-day high and low entered the 14-day ATR as a whole day's range. An hour
  into a session whose range so far is a tenth of a usual day's, the "Typical daily swing" tile read **6.4% low on
  all 109 charts** (before). After, the tile is the hand calculation on finished sessions (difference 0). The averages
  and the year's closes are of closes only; the distances are still from the live price.
- **Swing round 2's missed sessions (12-16, 12-17, 12-23): the cause is now named in the note (cause not proven).**
  `models3-check` shows all three ended "0 of 60 read stocks qualify", so no record row was written (a record needs a
  qualifying stock). Reproduced: when the 60 charts end one session before the session being ranked, every read stock
  fails "$20M a day" (its 20-session dollar volume needs the session's own volume) and the note is word for word the
  live one. The note now says why each read stock did not qualify and how many charts had no bar for the session.
  The fix itself (re-read a chart that does not reach the session, before the give-up time) is more requests, so it
  is an owner question, not done.
- **The options explorer's put/call by open interest now reads Nasdaq's "--" as none open, as the card does
  (display, patch).** On the saved SOFI chain 5 of 18 expiries were blanked as "not enough open-interest data" (72%,
  75%, 37%, 74% and 79.6% carry a figure). They now show a ratio (0.38, 0.37, 0.73, 0.49, 0.43), and the explorer's
  totals equal the card's. options-explorer.ts is sig9's file, so this is
  the separate patch sig10-explorer-oi.patch (applies on builder/sig9).
- **12-24's Opportunities count (461 against 465)**: not read. e2e4's `opps-count` step is not deployed (deployed
  b95451bd = main; e2e4 is not merged). Read it after e2e4 deploys, before the 12-26 session's rows are written.

## 1. Inventory (rows changed or re-read this round)

| Figure shown | What changed | Display vs hand calculation now |
|---|---|---|
| Key figures: Typical daily swing (ATR) | finished sessions only | **fixed**: was 6.4% low an hour into a session |
| Key figures: against the 20-, 50-, 200-day average | the running bar is no longer one of the closes averaged | matches; distance from the live price as before |
| Key figures: 52-week high and low (closes) | the running bar is no longer a close; a live price above or below still sets it, as before | matches |
| Signal card RSI, MACD, 50/200-day | none | matches (stored closes, finished) |
| Swing round 2 note | names why read stocks did not qualify | diagnostic only; record unchanged |
| Options explorer put/call OI | "--" as none open (patch) | equals the card's totals |
| Model portfolio month-end | none (test only) | rehearsed |

## 2. Break-it checks

| Check | Finding | Status |
|---|---|---|
| Running bar as a close (Key figures) | part-day range in the 14-day ATR; running price in the averages | **fixed** |
| No live print yet, running bar dropped | distances would have been from the day before's close | measured from the running bar's own price |
| After the close (21:30Z) | the session is finished and kept | tested |
| Currency pairs | no session to finish: every bar kept, as before | tested |
| Model portfolio step at 01-01 00:08Z | writes 2026-12, on time, once | tested |
| Feed without December at the flip | skipped, retried after 6 h, written at 06:38Z | tested |
| November's late row | graded once, shown not counted | tested |
| Zero qualifying stocks (swing2) | no row, and before no reason | reason named |
| Multiple testing | no tested part added | m unchanged; BH unchanged |

## 3. Upgrades, before and after

"Before" is research/sig10/failing-first.log: src/lib/sig10/sig10.test.ts run on main b95451bd, 2 of 5 fail (the two
fixes). The other three pass on main and pin what is right: the hand calculation and the two month-end rehearsals.
"After" is 5 of 5 through scripts/sig10-suite.test.mjs, normally and 120 days ahead.

| # | Gap | What the owner can now trust | Before | After |
|---|---|---|---|---|
| 1 | G2 | The December month-end of the model portfolio runs on time and scores November once, shown not counted | no test of the step or the grader | PGlite rehearsal: row 2026-12 at 01-01 00:08Z, on time; November graded 1 then 0; page: 1 scored, not counted, 0 counted, 1 pending |
| 2 | G2 | A feed answer missing December at the flip does not lose the month | untested | skipped, "retries later" at 03:08Z, written at 06:38Z, one row |
| 3 | G2 | Every month-end record's status read on one date, against the code | sig9's plan | the readiness table above, read 10:31Z |
| 4 | G4 | The stock page's RSI, MACD, averages and ATR are the textbook figures | sig8 pinned the conventions, not the inputs | 109 of 109 cached charts equal a longhand calculation; one test pins it |
| 5 | G4 | The Typical daily swing tile is a whole-day figure during the session | 6.4% low an hour in (109 of 109 charts) | equal to the hand calculation on finished sessions |
| 6 | G4 | A missed Swing round 2 session says why | "0 of 60 read stocks qualify" | "...; not qualifying: 60 under $20M a day; 60 charts without a bar for <day>" |
| 7 | G4 | The explorer's put/call by open interest agrees with the card (patch) | 5 of 18 SOFI expiries blanked | all 18 shown; totals equal the card's |

## 4. Registrations and scored results

- **Registered: nothing** (no sig10-a.mbox). The ATR tile and the averages are descriptions ("none of these is a
  tested signal"); the swing2 change adds words to a note and writes the same rows; the explorer is display only.
- No older entry was re-scored, no verdict or bar moved. BH: unchanged.

## 5. Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

All read-only; nothing is written. No new route this round.
- `GET /api/jobs?mode=sig6-on-time` on 12-31 and 01-01 after 00:40Z: `monthEnd.modelPortfolio.asOf` "2026-11" before
  the flip; after the first re-rank `plays.asOf` "2026-12", then `modelPortfolio.asOf` "2026-12" with `row` set and its
  made_at before 2027-01-04T13:30Z; `late` stays 4.
- `GET /api/jobs?mode=sig5-picks-readiness` on 01-01: `stage` moves from null to "monthly" with requests to go, then
  "daily", then "done"; `refusals` empty.
- `GET /api/jobs?mode=sig4-best-first-grade` after the 12-31 13:03Z screener-grade run: the 12-22 row `graded` set and
  `card.sessions["5"]` 1 (sig9's `paths.bestBuys` "already graded" once sig9 deploys).
- `GET /api/jobs?mode=models3-check` after the next swing candidates run: `misses.swing2Missing[].lastNote.note` for any
  new missed session should now hold "not qualifying: ..." and, if the hypothesis holds, "charts without a bar for".
- After e2e4 deploys, before 12-26's screener rows: `/api/collect?only=audit1&family=e2e4&step=opps-count&day=2026-12-24`
  (e2e4's check) to close 461 against 465.

## 6. Owner questions

1. Swing round 2: if the next missed session's note says "charts without a bar for <day>", may the step put such a
   chart back for one later read before its give-up time (13:00Z the next session)? That is up to 60 more Yahoo chart
   reads on a missed night, inside the existing 120-a-run cap, and changes no rule.

## 7. Not verified

- Nothing was deployed; the tile and the explorer's ratio were not seen rendered (no browser from this Mac).
- The swing2 cause is a reproduction, not a live read: the live notes did not carry the reasons until this change.
- The hand calculation ran on cached Yahoo charts (raw split-adjusted closes), not on the live store's closes; the
  Signal card reads the store's finished closes, which the same functions handle.
- The Opportunities 461 against 465 gap (e2e4 not deployed).
- The explorer patch was checked on builder/sig9 (narrow-tsc exit 0, mathfix-a and sig9 tests pass, both fail before).

## 8. For the integrator

- Not touched: files models3, models4, audit22, audit23, sig9, src2 and e2e4 change (checked against their branches and
  worktrees before each commit), the price chart files, changelog.ts, jobs.ts, collect.ts, register.json,
  test-ledger.ts, package.json, migrations, workflows.
- desk.tsx: one line (the Key figures call) and its import.
- New suite: scripts/sig10-suite.test.mjs (no package.json change).
- Apply sig10-b; apply the separate patch sig10-explorer-oi.patch after sig9-b (it changes
  options-explorer.ts and options-explorer.tsx, sig9's, plus mathfix-a.test.ts and sig9.test.ts).

## 9. Ranked next-round list

1. **The first Best buys grade** (12-31 13:03Z run): `sig4-best-first-grade` and the card's 5-session row.
2. **December month-end live** (01-01 00:00Z to 01-04 13:30Z): `sig6-on-time` and `sig5-picks-readiness` on 01-01 after
   00:40Z and on 01-04 before 13:30Z; then November's scored month on the portfolio page.
3. **Opportunities 461 against 465** with e2e4's `opps-count`, once deployed.
4. **Swing round 2's next missed session**: read the new note; if it names charts without the session, the owner
   question above.
5. Hand calculations for the Screener's columns and Swing round 2's ATR on the live store's closes (one read-only route
   that returns a stock's stored closes and the figures shown would let a test compare them live).
6. The SEC list's age reaches 30 days on 2027-01-04 (sig8 item 6).

## Skipped as low value

- Re-reading the charts that end before the session (more requests without a proven cause; owner question).
- A month-end dry route for the model portfolio: `sig6-on-time` already prints its state, and the step itself is now
  rehearsed in a test.
- Naming the Typical daily swing's close-to-close fallback (bars without highs and lows) on the tile: only stocks read
  from Marketstack alone, and the hover already says ATR.

## Checks

- Related tests (`node scripts/related-tests.mjs` after the rebase onto 1750e139, 357 files, 30 batches of 12 under
  scripts/no-real-fetch.mjs): every batch exits 0, 2,426 tests passing, normally and with scripts/clock-ahead.mjs.
  (A first clock-ahead run failed this round's own month-end test: the row's made_at is the database clock, which the
  runner moves 120 days on; the test now sets it to the injected moment. Fixed before the push.)
- `node scripts/narrow-tsc.mjs`: exit 0 (4 changed TypeScript files). The explorer patch: exit 0 on builder/sig9.
- Failing first: research/sig10/failing-first.log (2 of 5 fail on main's code).
- The personal-information grep on the diff: 0 hits.

## Changelog lines

- fix: The Typical daily swing on a stock's page is now worked out from finished sessions only. During a session it used to count the part-day range so far as a whole day, which read about 6% low an hour after the open.
- fix: The distances from the 20-, 50- and 200-day averages and the 52-week high and low on a stock's page now average closes only, not the running session's price. The distance is still measured from the live price.
- data: A Swing round 2 night with no qualifying stock now says why each read stock did not qualify, and how many price charts had no bar for that session, so a missed night's cause can be found.
- fix: The options explorer's put/call by open interest now counts a contract Nasdaq shows as "--" as none open, as the options card does, so expiries where a fifth or more of the contracts show "--" get a ratio instead of "not enough open-interest data", and the explorer's totals match the card's.
