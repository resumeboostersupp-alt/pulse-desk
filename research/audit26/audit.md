# audit26: data, formulas and grading (audit track round 15 of 40)

Focus (briefs/focus-1225.md): G2 (buy records graded right) and G4 (every shown figure traced and tested). UI/UX is
ranked last; this round changes no page layout.

I read the site on 2026-12-26 at 06:30Z and 07:00Z inside the database windows (`date -u` before each call),
through its read-only routes with the cron secret. The build was 571978a6 (models6) at 06:30Z and 7c54487d (audit25 in)
at 07:01Z. No pause or hold was lifted, no outside host was asked from this Mac, and every test ran with
scripts/no-real-fetch.mjs loaded. One entry was registered before its code (audit26-a); nothing was scored.

What the owner can now trust:
- The three squeeze forward records (and the session-counted record beside them) stop losing about half their Under $10
  rows. In the 12 stored v1 records of 12-09 to 12-24, 1,051 of 2,122 rows (49.5%) were left out as "chart not for this
  session", because the Under $10 chart was read every 20 hours at any hour and the record was written about two hours
  after the close; and on 12-24, 17 of the 39 Under $10 rows that were scored carry an intraday price, not the close
  (-1.9% to +2.3%). From the deploy, each chart is read once per session after it settles, never with an unfinished
  bar, and a session's records wait for those reads (6 hours after the close at most). Registered first.
- Explosive H2 and H5 never score a stale session: they look up the session's own bar by date, and a missing bar leaves
  the row out of both tallies (a read-only count of how many is ready for after the deploy).
- Four deploy-check tests that failed for reasons other than their rules now hold on a loaded or sleeping machine:
  the grading-share test runs on a virtual clock, the Senate eFD and insider-cluster tests no longer read their
  readers' 45 s and 30 s budgets on a wall clock that runs on while the Mac sleeps, and the central-bank test proves
  "did not wait" with a shut gate instead of a 1 s bound. Each still fails when its rule is broken.
- After 76 grading runs (a full day less 9 hours), the audit23 cross-check is still clean: Kalshi 5,451 of 5,451 agree,
  Polymarket 1,466 of 1,466 paid exactly, 916 results asked again a day later all the same, 35,494 BUY verdicts and 14
  Best bets rows grade the same. The first Polymarket grading reply that carries a resolution status (1 of 1,466)
  agrees with what was stored.

## Live readouts

| Item | Read | What it says |
|---|---|---|
| Build | 06:30:09Z `/api/version` 571978a6; 07:01:03Z 7c54487d | audit25 deployed between the two reads. |
| 1. squeeze-v1 records (`/api/collect?show=squeeze-watch-day&limit=20`) | 06:30:09Z: 14 records 12-04 to 12-24. 12-09..12-24 (12 sessions): **scored 1,071, "chart not for this session" 1,051 (49.5%)**, 46 to 159 a session (12-24: 71 scored, 159 left out, 69%). Made at 23:02-23:03Z on ordinary days (12-23's at 00:39Z on 12-24, 12-24's at 20:39Z after the half day) | Every "chart not for this session" row is an Under $10 row (a board row's day is the board's day by construction). Half the candidates never enter the record. |
| 1. squeeze-sessions-day (`show=squeeze-sessions-day`) | 06:30:10Z: one record, 12-24, written 12-25 13:38Z: **313 rows** (171 Under $10, 142 board) against v1's **71** | e2e4's record was built from the view rebuilt the next day, not from v1's stored stocks (its registered rule: "exactly the stocks squeeze-v1 scored"). The same 71 rows score the same in both (71 of 71), so the 242 extra rows are the rows v1 left out, with charts read later. |
| 1. 12-24's Under $10 prices (`only=audit1&family=symbols`, 2 calls, 39 stocks) | 06:30:59Z-06:31:01Z: of v1's 39 Under $10 rows scored on 12-24, **22 carry the session's listing close (universe_names, price_day 12-24) and 17 do not** (-1.88% to +2.33%: AMPX, APPS, AVTX, CTMX, ECC, EXK, HELP, HLLY, HSLV, JMIA, KYTX, NLST, QBTS, QTRX, RLMD, SHMD, SKYD) | The digest's newest bar was 12-24's bar read while that half day was still trading. The record's grader measures outcomes from its own Yahoo read of the close, so the labels are right; the parts and the stored price are from mid-session. |
| 1. `only=audit24&step=bars` | 06:30:10Z: breakout 206 lists, 6,180 sessions, missing 0, **newestBehind 0**; volumes 207 / 10,301 / 0 / **0** | On a non-session day after a full day of reads every chart reaches 12-24: the 10 behind lists of 12-25 20:00Z were reads made before 12-24's bar existed, and the 20-hour re-read fixed them. The residue is timing, not a parser drop. |
| 3. `only=audit23&step=settle` | 07:00:13Z: **runs 76** since 12-25 16:03:18Z (last 06:33:24Z); Kalshi settled 5,451, value agree 5,451, status agree 5,451; Polymarket settled 1,466, exact agree 1,466, **status agree 1, status no field 1,465**; recheck Kalshi 385 same, Polymarket 531 same, flipped 0; verdicts 35,494 same, differ 0; best 14 of 14 same; storedVoids Polymarket exchange-void 94 | 0 disagreements, 0 flips. The first Polymarket reply with a resolution status agrees. The full day is due after 16:03Z (not read this round). |
| 3. `dayByCaller` (Kalshi), `/api/health?detail=1` | 07:00:13Z (20 h 20 min after audit22's deploy): props book `/markets?event_ticker&status` 410, `/events?series_ticker&status` 120, `/markets?tickers` 17; Weather board `/markets?tickers` 69, `/markets?event_ticker&status` 66, `/events?series_ticker&status` 51; props gate `/events?series_ticker&cursor` 15, `/events?series_ticker&status` 9; day 7,445 (dayPathed 7,445) | The Weather board asks the per-event shape 66 times against 69 batched reads: its batched read carries about half its event reads. The full day after 10:40Z was not read this round. |
| 4. refusals | 07:00:13Z: Kalshi refusedDay 4, last 00:08:23.785Z; refusedByPath `/markets?event_ticker&status` 2, `/events?series_ticker&status` 1; **refusedByCaller []**; Polymarket 0 | Every refusal of the day came before audit25's deploy (06:25Z), so none carries a caller: item 4 waits for the next refusal. |

## Upgrades

### Grading and data (G2, G4)

1. **The squeeze records take each Under $10 row from a chart read after its session settled, and wait for those
   reads** (register 2026-12-26-audit26-squeeze-under10-chart-for-session, audit26-a, entered before the code;
   cheap-breakout.ts, cheap-context.ts, cheap-context.server.ts, squeeze.server.ts, audit26/chart-due.ts).
   - Before: the context step read a stock's Yahoo daily chart again 20 hours after its last read, at any hour, and kept
     the newest bar even while that session was trading. The records of D are written once, about two hours after D's
     close. A chart last read before D's open was a session behind, so its row was left out; one read during D was
     scored on D's unfinished bar. 1,051 of 2,122 candidate rows left out over 12 sessions; 17 of 39 Under $10 rows
     on 12-24 priced off an intraday bar.
   - After: (1) the breakout digest ends at the last session settled when the chart was read; (2) a chart is read when
     it has none, or when its last read came before the newest session settled (once per session, after the close, in
     place of every 20 hours: still 24 a run, same host and pauses, fewer reads on days with no session); (3) the step
     reports how many tracked charts are still due (kv cheap-context `chartsFor`), and the records of D are written
     when that reaches 0 for D or 6 hours after D's close, whichever comes first; each record stores `under10Due`.
     (4) e2e4's session-counted record is written only in the run that wrote v1's record, so it holds exactly v1's
     stocks, as registered.
   - Unchanged: every score, frozen model, part, threshold, label, horizon, cost and judging rule; the board rows; the
     short-interest rule; the record window.
   - Tests (src/lib/audit26/audit26.test.ts via scripts/audit26-suite.test.mjs, 6): an intraday read ends at the
     session before; the step reads 24 then 6 during the session, all 30 again after the settle, none the next
     morning or during the next session; the records wait at 5 due and are written at 0 or at the 6-hour mark with
     `under10Due`; the session-counted record is not rebuilt beside a v1 record it did not come with. On main 4 of 6
     fail (the helper's own test needs the new module); with the 20-hour rule put back the step test fails, and with
     the wait forced open the record test fails (research/audit26/failing-first.log).
   - Expected answer (registered): "chart not for this session" under 15% of each record's rows over the first 5
     sessions; at least 95% of Under $10 scored rows at D's stored close within 0.1%; records written between D's
     close + 1 h and + 6 h 10 min.
   - Value: about twice as many Under $10 rows enter the three squeeze records each session, each from the session's
     finished bar, so the records reach their decision counts sooner and every scored part is the close's.
2. **Explosive H2 and H5 traced** (no code): stockSession looks up the session's own bar by date (bars.days.indexOf(day)),
   so a stale bar is never scored for another session; a session with no daily bar leaves the row's move, gap and
   cost empty and both tallies skip it (tallies(): `r.ex != null`, `r.gap != null`). How many rows that is per stored
   day is the new read-only `step=records` (`explosiveForward[].noDailyBar`), for after the deploy.
3. **The read-only sizing route** `/api/collect?only=audit26&step=records` (audit26/records.server.ts, database window
   only, selects only): per squeeze-v1 record its rows left out a session behind, `under10Due`, its scored prices
   against the session's stored close; `chartsFor`; per Explosive forward day the rows with no daily bar.

### Test gate (G2: the deploy check that guards the grading code)

4. **"a short grading share asks both exchanges in turn" on a virtual clock** (src/lib/bets.test.ts, test only). Each
   fake request takes 1,500 ms of a clock that nothing else moves, so the 4,600 ms share holds exactly two requests on
   any machine; the assertion is unchanged. Under a clock that moves 300 ms a call (a loaded machine), main's test
   fails ("Polymarket is asked even when Kalshi alone could fill the share") and the new one passes; with the batches
   put back to Kalshi first, both fail.
5. **The eFD and insider-cluster tests do not hold a wall-clock budget** (src/lib/senate-trades.server.test.ts,
   src/lib/sig1/sig1.test.ts, test only). runSenateJob (45 s) and runInsiderGrade (30 s) read their budgets on
   Date.now(), which keeps running while the Mac sleeps; the 12-26 preship runs took 1,578 s and 3,681 s across a
   sleep. The tests do not test the budget, so they now pass a 7-day one. Under a clock that moves 60 s a call, main's
   tests fail (2 eFD, 1 insider cluster) and the new ones pass; each still fails with its rule broken (the 14-day
   relisting, the once-only re-decision).

6. **tabs7 "a slow central-bank read does not hold the table" proves it with a shut gate** (src/lib/tabs7.test.ts, test
   only). The rates read stays shut until the first answer is back; a 10 s safety opens it only if the table waited, so
   an answer with the gate still shut is one that did not wait. Before, the same claim was a wall-clock bound (under
   1 s) that a loaded machine broke. With a 1.5 s stall between two reads of the wall clock main's test fails and the
   new one passes; with the table made to wait for the rates (waitMs 20,000) the new test fails.

## Checks

- Related tests (scripts/related-tests.mjs: 471 files with the importers' tests and the always-run tests), 40 batches
  of 12 under nice, before the rebase: normally 3,253 passed, 0 failed; clock-ahead (scripts/clock-ahead.mjs) 3,253 passed, 0 failed.
- After the rebase onto main (68f873fa, models7-a): 32 files (this round's suites and tests, tabs7 and its importers' set, audit23, audit24, audit25, e2e4, sig1, sig3, sig4, ownerdec1 and models7 suites, fetch-guard, migration, ledger, test-list, test-figures and route-policy tests): 242 passed, 0 failed, both normally and clock-ahead. CI on the pre-squash branch (builder/audit26 at f6108227): all jobs green.
- The narrow typecheck on the 15 changed TypeScript files (after the rebase): exit 0.
- The personal-information grep on the diff: 0 hits. No secret, key or local path in the diff.
- No migration, dependency, workflow, schedule, package.json edit, changelog.ts edit or other builder's file.
  bets.server.ts (e2e8's) was edited only for the uncommitted control run and restored.

## Dry-run routes (for the integrator after the deploy; all read-only, database window only)

- `/api/collect?only=audit26&step=records` should print `ok: true`; `chartsFor` `{session, due, tracked, at}` with
  `due` falling to 0 within about 4-5 hours of each close (null until the context step has run once on this build);
  `squeezeV1[]` newest first, records written before the deploy with `under10Due: null` and `leftOutShare` 0.26-0.69
  (12-24: 159 of 230 = 0.6913), the first session after the deploy with `under10Due` 0 (or a count if the 6-hour mark
  came first) and `leftOutShare` under 0.15; `priced.differ` near 0 on new records (12-24 printed its 17 when its
  stocks have a stored close for that day); `explosiveForward[]` with `noDailyBar` per stored day.
- The collector's run note for the squeeze step after a close should read `records for <D> wait: N Under $10 charts
  still to read after the close` on the runs before the charts are read, then `record for <D> written (...)`.
- `/api/collect?only=audit23&step=settle` (live): `tally.runs` rising from 76; disagreements and flips absent.

## Owner questions

1. (audit23 Q2, counts after 76 runs) Should a Polymarket result wait for "resolved"? **1 of 1,466** grading replies
   carried a resolution status and it agreed; **0 of 1,466** paid inexactly; **0 of 531** changed a day later.
   Waiting would still hold almost every Polymarket grade. I suggest no change. Not changed.
2. (new) The squeeze records of a session now wait up to 6 hours after the close for the Under $10 chart reads
   (registered as a procedural amendment). The alternative that keeps the write two hours after the close would read
   more charts a run (more Yahoo requests), which this round did not do. **1,051** rows of **2,122** were left out over
   12 sessions under the old timing. Proceeding as registered unless the owner prefers the earlier write.

## Not verified

- Every live effect of upgrade 1 needs a deploy and a session close: `chartsFor`, the wait, `under10Due`, the left-out
  share and the prices. The time the context step takes to read every chart after a close (about 206 charts at 24 a
  run) is estimated from the run cadence, not measured.
- How many H2/H5 rows had no daily bar (route ready, not deployed).
- Which caller a Kalshi refusal hits (`refusedByCaller`): no refusal since audit25's deploy.
- That the eFD and insider-cluster preship failures were the budget: inferred from the durations, the code and the
  sleepy-clock reproduction; the failing runs' output was not kept.
- Older squeeze records stay as written (the 1,051 left-out rows and 12-24's 17 intraday prices are not rewritten).

## Skipped (low value)

- Re-reading charts faster after the close (more per run): would raise the request rate; the wait does the same job.
- Cutting the unfinished bar from the context's other chart digest (volumes, dollar volume): it feeds page context and
  other records' context, not the squeeze parts; once-per-session reads after the close leave it finished anyway.
- ux1 "replay in well under a second": a speed claim whose bound is the point.

## Ranked next-round list

1. Grading (G2): after the first close on this build, `step=records` against the registered expected answer
   (`leftOutShare` under 0.15, `priced.differ` near 0, `under10Due`), and the write time; then the first 5 sessions'
   reading for the amendment.
2. Grading (G2): `step=settle` after a full day (from 16:03Z 12-26), then the Best buys first grade (12-31 13:03Z).
3. Data (G4): `refusedByCaller` after the next Kalshi refusal; if the Weather board's per-event reads (66 a day) are
   refused, size how many its batched read could carry.
4. Data (G4): `explosiveForward[].noDailyBar` per stored day; if H2/H5 lose rows to a late daily bar, the same
   settle-first rule for its window (registered first).
5. Test gate: preship.sh's known list can drop "short grading share" and "slow central-bank read does not hold" once
   this lands (integrator's call); ux1's replay bound stays.

## Changelog lines

- data: About half the Under $10 stocks were left out of the short-squeeze records each session because their chart was read a session early; each chart is now read once per session after the close, never mid-session, and the records wait for those reads.
- fix: The squeeze records no longer score an Under $10 stock on a price from the middle of the session (17 of 39 such rows on 12-24).
- fix: Four deploy-check tests no longer fail on a busy or sleeping machine: the grading-share test runs on its own clock, the Senate and insider-cluster tests no longer time themselves on the wall clock, and the currency-rates test proves the table did not wait without a stopwatch.
