# sig6: buy signals and indicators audit, round 6 of 20 (2026-12-24)

Owner, 2026-12-23: "Can we audit our buy signals and indicators 20 times as well". This is round 6 of the signals
track. Brief: sig6-brief.md, from sig5's ranked list. Branch `builder/sig6`. Not advice: no orders, no sizing.

Reads: through read-only routes with the cron secret, answers kept outside the repo, each inside the database window
and checked against `date -u` first: 2026-12-24 11:34:18Z to 11:38:23Z (`/api/version`, `/api/jobs?mode=sig4-value-lists`,
`sig4-si-change`, `sig4-best-first-grade`, `scorecard=1`, `/api/collect?show=screener4-best-day|screener3-opps-day|model-portfolio|factor`),
12:00:12Z to 12:00:37Z (`mode=sig2-dv-coverage`, `show=` for 20 buy-side kinds, one `/api/health?detail=1`) and
12:30:35Z (`/api/version` a452bff2, `mode=sig5-picks-readiness`, `mode=sig5-si-change-grade&dry=1`, `mode=sig4-value-lists`). No refused host was asked, no browser was opened, nothing was written to the store, and no workflow was
started. Every test replaces `fetch` with one that throws and ran under scripts/no-real-fetch.mjs.

## The answer

- **Two month-end records were written after the month they are graded on had started, and the page said they never
  are** (brief item 5). The model portfolio's only forward row (November 2026) was written on 2 December at 19:33 UTC,
  the day the portfolio was built, after December's first two sessions had traded. The Plays page's top-tenth list for
  October 2026 was written on 30 November at 15:09 UTC, during November's last session, and is graded on November's
  move: it would have been the record's first graded month ("beat the average stock in 1 of 1 months"). The Portfolio
  page says each month's holdings, and each fake-money balance, are fixed before the next month's prices exist. An
  amendment registered first (sig6-a, before either row is graded) makes the registered rule checkable: a month counts
  only when the database's write time is before 13:30 UTC on the next month's first NYSE session. Both late rows are
  still graded and shown, marked, and left out of the tallies; the page now says so.
- **No New Year's squeeze for the model portfolio**: unlike the Picks step before sig5, it has no latest time at all (the
  fault was the opposite: nothing stopped a late row). The Plays re-rank is retried every 2 hours from 00:00 UTC on 1
  January and the model portfolio step every 6 hours, so December's rows should be written on New Year's Day, well
  before the cut-off (4 January 13:30 UTC, 85.5 hours). A Yahoo refusal on 31 December after 00:00 UTC would still
  pause both into the window; the new check shows that before the window opens.
- **54 buying windows predate their record.** The buying-windows record is registered "sessions from 2026-12-07", but
  54 windows with opening session 2026-12-04 were written on 12-07 at 17:29 UTC, during that session. The tier lines
  already keep them apart; each signal's own line on its card did not, and they would be its first graded windows (END
  2027-01-05). Amendment registered first; they leave the per-signal lines.
- **Every other buy-side session record was written on time.** 20 session records read (Best buys, Opportunities, cheap-b and buying-window
  included), every slot from 2026-12-02 to 2026-12-23: none other first written after 13:30 UTC on the next session, and
  none dated on a day with no session.
- **The 12-23 Best buys pool (59, against 269 the session before) is not a one-off to wait out.** The Opportunities
  record for 12-23 holds 441 BUYs: 58 liquid, 244 of unknown liquidity (none on 12-22). sig2's five-volume rule
  (`liquidityFor`: "liquid" only on a median of 5 or more stored volumes) was expected to cost about 65 names outside the
  $1B+ scan; it cost about 210. The cause is not established this round (the 12-23 record was written before sig3's
  basis columns); a new read-only count (`mode=sig6-liquidity`) gives the newest session's BUYs by basis, in and out of
  the scan. sig5's "pool back near 270" for 12-24 is not expected unless the packs' volumes have filled.
- **Halts and listings** (Nasdaq Trader, self-paused 06:07:48Z 12-24, not lifted; the scorecard lists the pause as
  "Trading halts reader and the daily symbol files (Nasdaq Trader)"): the Halts page shows its paused banner ("Reading is
  paused. On <time> the feed <why>, so this site stopped asking. Nothing new will arrive until the owner clears the
  pause.") above the halts already stored (1,498, the newest written 03:07Z). The listings step answers "listings: ...
  paused since 2026-12-24T06:07 ...; not asked", so the listing master stays at its 12-23 read (13,275 US listings, read
  2026-12-24 00:39Z; 4,178 stocks with a 12-23 close). A stock's halt note beside a pick ("No restart time had been
  posted when this site last read the feed") did not say reading had stopped; it now gives the time and says a later
  restart is not known here.
- Brief item 4 (sig4's first-grade check, newest 10): **skipped, audit19 has it** (its worktree changes
  best-first-grade.server.ts to `order by slot desc limit 10`).

## 1. Inventory (sig1's table as updated by sig2 to sig5; rows changed this round)

| Signal shown | What changed this round | Live record (reads above) | Display vs verdict now |
|---|---|---|---|
| Model portfolio (Portfolio page) | late-row rule (amendment 1); page text | 1 row (2026-11, written 12-02 19:33Z, late), 0 graded | **said every month-end was fixed before the next month's prices** (fixed): the late month is named, marked, not counted |
| Plays top-tenth list record (Plays page) | late-row rule (amendment 1) | factor: 2 rows, 2026-10 (written 11-30 15:09Z, late), 2026-11 (12-01 00:07Z, on time), 0 graded | **would have shown "1 of 1 months" from a list written after November traded** (fixed: 1 waiting; the late list named, desk.tsx patch) |
| Buying windows, a signal's own line (card) | from the record's start only (amendment 2) | buying-window 214 rows over 14 sessions, 0 graded; 54 opened 12-04 (written 12-07 17:29Z) | **counted windows from before the record began** (fixed) |
| Best buys and Opportunities | none (owner pending: one share class) | best-day 12-22 pool 269, 12-23 pool 59; opps 12-23 441 rows, 58 liquid, 244 unknown | gated as before; the pool collapse is a data question (section 2) |
| Halt notes beside picks (stock facts) | the pause is said | halts paused since 06:07:48Z; 1,498 halt rows, last 03:07Z | **"no restart posted" read as current** (fixed) |
| Short-interest change record | none | `sig4-si-change` 11:38Z and `sig5-si-change-grade&dry=1` 12:30Z: 0 records, 0 would be written, 0 waiting (FINRA's 12-15 settlement not yet first seen) | not shown |
| Undervalued list in force | none | `sig4-value-lists` at 11:34Z and 12:30Z: 0 kept; the current list (day 12-23, 436 BUYs) was built 08:38:06Z, before sig4 reached the site; the next build is due about 14:38Z (6-hour rebuild) | not verified this round (no kept list yet) |
| Rule sweep and Picks lists | none (sig5's routes mounted at a452bff2) | `sig5-picks-readiness` at 12:30Z (live on a452bff2): next month 2026-12, window 2027-01-01T00:00Z to 2027-01-04T13:30Z (85.5 h), no stage, no refusal, the collector's last 16 Picks notes all "history already holds 2026-11; the first live month-end is 2026-12"; rule-flag 0, picks-list 0 | matches |
| Every other row | unchanged since sig5 | | as sig5 left them |

## 2. Break-it checks

| Check | Finding | Status |
|---|---|---|
| Look-ahead: month-end rows written late | model portfolio 2026-11 (12-02 19:33Z), Plays 2026-10 (11-30 15:09Z); both launch-day rows | **fixed** (amendment 1, upgrades 1 to 4) |
| Look-ahead: session rows written late | 20 session records read at 11:38Z and 12:00Z: 0 late besides buying-window 12-04 (54 windows) written during the 12-07 session | **fixed** for the per-signal line (amendment 2); tier lines already apart |
| Calendar: session rows on a non-session day | 0 slots (Thanksgiving and weekends passed clean); Christmas 12-25 is next | the check now runs on every read (upgrade 6) |
| Data health: Best buys pool | 12-22 269, 12-23 59; Opps 12-23 244 of 441 unknown liquidity | **reported**; read-only count added (upgrade 9); cause next round |
| Staleness: Nasdaq Trader pause (06:07Z) | Halts and listings say they are paused; halt notes beside picks did not | **fixed** (upgrade 8) |
| Staleness: Nasdaq (api.nasdaq.com) | 10 records held since 12-08 (the owner's 12-24 choice); analyst-insider refusal re-stamped 12-23 19:53Z | unchanged |
| Month-end squeeze, model portfolio | no deadline, retried every 6 h; Plays every 2 h from 00:00Z 1 January | fine; watched by upgrade 7 |
| The first Best buys grade | `sig4-best-first-grade`: 12-22 horizon5 2026-12-30 (12-24 half day and 12-25 holiday counted right), 12-23 horizon5 12-31; SPY stored through 12-23 | fine; read after the 12-30 close |
| Costs, sub-$10 | 12-23 top 10: NXDR $2.65, MXCT $1.46 | sig4's own-cost line from 10 graded sessions |
| Share classes | 12-23 pool BH-A (top 10) and BH | owner pending; not built |
| Multiple testing | no part scored; the two amendments add no tested part | m unchanged |

## 3. Upgrades (10), before and after

"Before" is research/sig6/failing-first.log: this round's 14 tests run against main a452bff2's code with only the sig6
files copied in (4 fail: the board, the route, the halt note and the windows line; the pure on-time functions are new
and pass). "After" is the same 14 passing (src/lib/sig6/sig6.test.ts through scripts/sig6-suite.test.mjs), normally and
120 days ahead.

| # | What the owner can now trust | Before (evidence) | After (evidence) |
|---|---|---|---|
| 1 | The model portfolio's forward record counts only months fixed before the month it is scored on | November 2026 (written 2 December 19:33Z) pending in the tally; PGlite fixture: 2 scored, tally 2 | November shown, marked "written late, not counted"; fixture: tally 1 scored, 1 pending, `late` names 2026-11 |
| 2 | The Portfolio page no longer says every month-end was fixed before the next month's prices | "Holdings are written down at each month-end before the next month's prices exist" with no exception; the fake-money note the same | adds "November 2026's were written on 2 December 2026, later than the cut-off before December's first session (1 December 2026), so that month is shown but not counted in the forward record."; the fake-money note says the first was set late |
| 3 | The Plays list's record cannot open with a month written after it traded | one SQL count over every row: the 2026-10 list (written 11-30) would read "beat the average stock in 1 of 1 months" | `factorTally`: 0 months, 1 waiting, 1 late (live rows); fixture with the list on time: 1 of 1 |
| 4 | The Plays page says a list was left out and why | nothing | patch for desk.tsx (tabs41's file): "1 earlier list was written later than the cut-off before the next month's first session, so it is not counted." |
| 5 | A buying-window signal's own line counts only windows from the record's registered start | 3 rows (2 opened 12-04): line counts 3 | line counts 1; "Opened under the first version" keeps 2 |
| 6 | One read shows, for 25 buy-side records, any slot written after the prices it is graded on, and any session slot on a non-session day | none (sig1 to sig5 checked as-of by reading code) | `mode=sig6-on-time` over 25 records: per kind slots, late slots, unread times, non-session slots; the live equivalent read at 12:00Z: 2 late month-end rows, 2 late session slots (buying-window 12-04, two signals), 0 non-session |
| 7 | The model portfolio's and the Plays list's December month-end can be watched in the same read | sig5's check covers the Picks step only | `monthEnd` in the same route: month 2026-12, window 2027-01-01T00:00Z to 2027-01-04T13:30Z (85.5 h), each row and whether on time, the last try, the refusal pause and whether it covers the window's opening, the two steps' own notes |
| 8 | A halt note beside a pick says when halts stopped being read | "No restart time had been posted when this site last read the feed." (no time) | "... Reading has been paused since 24 December at 1:07 a.m. New York time (the feed refused this site), so a later restart is not known here." |
| 9 | The cause of the Best buys pool collapse can be read in one call | the 12-23 record has no basis column; no count by basis | `mode=sig6-liquidity`: the newest session's stock BUYs by liquidity and basis, in and out of the scan |
| 10 | The model portfolio's server code can be tested at all | a parameter property: node's type stripping refused the file (`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`) | a plain field; the board's PGlite test runs |

## 4. Registrations and scored results

Registered first, in commit "sig6 registration" (research/register.json and test-ledger rows; patch sig6-a.mbox),
before any affected row was graded and before the code that uses them:
- **2026-12-24-sig6-monthly-on-time.** Amendment to 2026-12-02-model-stock-portfolio's forward record (and the Plays
  list's record, no entry of its own): a month counts only when written before 13:30 UTC on the next month's first NYSE
  session. Expected, written first: the model portfolio loses 1 month (2026-11, not graded), the Plays record counts 1
  of its 2 months; no graded row changes.
- **2026-12-24-sig6-windows-from-registration.** Amendment to 2026-12-07-buying-windows-forward: a signal's own line
  counts windows opened from 2026-12-07 only. Expected: the 54 windows of 2026-12-04 leave those lines before any is
  graded; no tier line, verdict or graded row changes.

**Scored: nothing.** No entry of this round has an outcome; no older entry was re-scored, no verdict or bar moved. BH:
unchanged (no tested part added). New signal ideas: none (none that stored data answers without a new fetch).

## 5. Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

All read-only; nothing is written.
- `GET /api/jobs?mode=sig6-on-time`. Expected now: `late` 4 (model-portfolio 2026-11, factor 2026-10, and buying-window's
  two 2026-12-04 slots, cheap-arm-b and options-calls-top-fifth), `notSession` 0, `monthEnd.month` 2026-12 with window
  2027-01-01T00:00Z to 2027-01-04T13:30Z (85.5 h), both month-end rows null.
  Read on 12-28 (after Christmas: `notSession` must stay 0), 12-31 (refusalCoversWindowOpen false), 01-01 after 00:30Z
  and 01-04 before 13:30Z (`monthEnd.modelPortfolio.row` and `plays.row` with `onTime: true`).
- `GET /api/jobs?mode=sig6-liquidity`. Expected after the 12-24 build: `byBasis` mostly `usual` if the packs' volumes
  are back (pool near 270); mostly `marketstack` or `session` if not (pool near 60).
- From sig5, now mounted: `mode=sig5-picks-readiness` on 12-31, 01-01, 01-04; `mode=sig5-si-change-grade&dry=1`.
- From sig4: `show=screener4-best-day&limit=1` after about 12-25 05:00Z; `mode=sig4-best-first-grade` after the 12-30
  close; `mode=sig4-value-lists` after the next Undervalued build.

## 6. Owner questions

1. Still open (do not build): one share class per company in Best buys; sig-12's BH entry.
2. **The 12-23 liquidity collapse.** If the 12-24 read shows the packs' volumes did not fill, should the five-volume
   rule fall back to the Marketstack dollar volume (stored daily) for names in the $1B+ scan? That changes which names
   a recorded session holds, so it is an amendment before the first grade (12-30). Recommend: decide after the
   `sig6-liquidity` read.

## 7. Not verified

- Nothing was deployed; every "after" is from tests on in-memory Postgres or pure code. No page was seen rendered.
- The two new routes have not run on live data; the 12:00Z reads were through `show=` (500 rows a kind, enough for
  every slot of the 20 kinds read, not for every row of the two largest).
- The 12-24 Best buys record (pool, basis columns) is written after this round.
- The cause of the 12-23 liquidity collapse.
- Whether any session record writes a Christmas Day slot (12-25 has not happened).

## 8. For the integrator

- Not touched: files audit19 and tabs41 change (checked against their worktrees before each commit), the price chart
  files, changelog.ts. desk.tsx (tabs41's) goes as ~/.config/pulse-desk/patches/sig6-desk.patch.
- research/register.json and src/lib/test-ledger.ts take appends only. No results file, no package.json change
  (scripts/sig6-suite.test.mjs), no migration, no workflow change.

## 9. Ranked next-round list

1. **Read the 12-24 Best buys record and `sig6-liquidity`** (after 12-25 05:00Z): pool size and basis; owner question 2.
2. **The first Best buys grade** (`sig4-best-first-grade` after the 12-30 close, 12-22's row).
3. **December's month-end**: `sig5-picks-readiness` and `sig6-on-time` on 12-31, 01-01 and 01-04; both month-end
   rows on time.
4. **Christmas**: `sig6-on-time` on 12-28: no session record dated 12-25.
5. **The kept Undervalued lists** after the next build.
6. **The first short-interest change record** (FINRA's 12-15 settlement).
7. **The closed-window list on the Buying windows tab** still shows the 12-04 windows without saying they predate the
   record (display only; low).

## Skipped as low value

- A new signal idea: none that stored data can answer without a new fetch.
- A cut-off inside the model portfolio's step (refusing to write late): the record rule already leaves a late month
  out, and a written late row keeps the board and the fake-money account consistent.

## Checks

- `node scripts/related-tests.mjs` (weak6's list, on main 79d2dee3 + sig6): 425 files (the related tests, their
  importers' tests, test-list, test-figures, the test-ledger tests and every scripts/*.test.mjs), 36 batches of 12 under
  scripts/no-real-fetch.mjs: 3,141 tests, 0 failed, every batch exit 0; the same 36 batches with scripts/clock-ahead.mjs
  as well: 3,141, 0 failed.
- After the rebase onto bbb320db (audit19 merged): sig6, test-ledger, test-list, test-figures, audit19 and every
  scripts/*.test.mjs (173 files, 15 batches): 921 tests, 0 failed, both ways.
- `node scripts/narrow-tsc.mjs`: exit 0 (12 changed TypeScript files), and exit 0 with sig6-desk.patch applied (13).
- Failing first: research/sig6/failing-first.log (4 of 14 fail on main's code).

## Changelog lines

- fix: The Portfolio page's forward record now counts a month only when its holdings were fixed before the next month's first trading session; November 2026's, fixed on 2 December, is shown and marked but not counted, and the page no longer says every month was fixed in time.
- fix: The Plays list's live record now leaves out the October 2026 list, which was written on 30 November after most of the month it is graded on had traded, so its first graded month cannot be one decided in hindsight.
- fix: Each buying-window signal's own record line now counts only windows opened from the record's start on 7 December; 54 windows from 4 December, written during the 7 December session, stay in the first-version line.
- fix: A trading-halt note beside a stock now says when the site stopped reading halts (paused since 24 December) instead of reading as if the feed were current.
- data: Two read-only checks for the operator: which buy records were written after the prices they are graded on (with the model portfolio's and the Plays list's coming month-end), and the newest session's buy readings by how their liquidity was measured.
