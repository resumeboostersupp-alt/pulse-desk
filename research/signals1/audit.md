# signals1 audit: the scanner's Best buys ratings, every buy signal and indicator, and the buy-ratings audit (owner 2026-12-21)

- **Builder and branch:** builder signals1, branch builder/signals1.
- **Base:** started from refs/remotes/origin/main 3f7b18d7 and was rebased onto 83550ba9 (tabs23 and bets10 merged).
- **Worktree:** the old builder/signals1 worktree held an earlier round's branch, already on main, so it was reset to main.
- **Data reads:** only through curl with the cron secret, inside the DB window (05:36Z, 06:01Z), and only to store-read
  routes: `/api/collect?only=audit1&family=symbols`, `/api/collect?show=<kind>`, `/api/jobs?screener=status` and
  `screener=census`.
- **Not done:** no browser, no refused host, no collector run.
- **Other builders' files:** none of audit1's or fresh1's files was edited, except research/register.json and
  src/lib/test-ledger.ts. Both are append-only and every registration needs them; the entries are added at the end, so
  a rebase keeps both sides.

## Value ranking (done in this order)

1. **The ratings audit's finding F2.** The Signal card BUY's forward record had recorded nothing. Its four sessions were
   empty, and it could never re-record them. Without the fix the rating has no live record at all. Highest value.
2. **F1, day moves across a missing session.** A wrong day move, × usual and 5/20-session move on the Screener's rows,
   the figures the scanner sorts and screens by.
3. **The scanner's rating UX:**
   - rating band and record filters;
   - three presets built from the ratings;
   - top three reasons and the record status on every row (Every stock and Best buys);
   - the base rate beside each hit rate;
   - a copy-link button.
4. **The registered challenger** for Best buys, and the indicators' forward record (cheap: read later from stored rows,
   no new writer).
5. **Wording** that said more than the record (learn5's formula line, the BUY preset).

## What changed

| Item | Files | Test |
|---|---|---|
| F1: moves counted in NYSE sessions (sessionMoves); no day move or × usual across a missing session, with a reason; scan rows take their moves from their own pack | screener-every.ts, screener-every.server.ts | signals1.test.ts F1 (real AADX and AHCO rows), failing first |
| F2: a forward record's session is written only when the rule read half its stocks; the done-check needs the record row; Best buys writes nothing with no tradable BUY | signals/today.server.ts, screener-best.server.ts | F2 (real empty rows and against the store), failing first |
| F3: the base rate beside the hit rate on the rule lines | screener-best.ts, screener-best.server.ts | F3 (PGlite) |
| Scanner: rating band filter (strong, weak, Watch, NOT A BUY, Sell); record filter (under a forward test, outside any record); presets "LEANS UP, under a forward test, $1M+ a day", "Cheap for its year and improving (described only)", "Near its 52-week high on heavy volume (described only)"; the BUY preset uses the rating word; top three reasons and record status per row; "Copy a link to this screen" (the ?ef= address already held the screen) | screener-every.ts, screener-every.tsx, screener-best.tsx | S1, S2 |
| Wording: the learn5 formula line says it passed at 20 sessions only, on today's listings | learn/learn5-words.ts | W1 |

## Register (append-only; nothing scored was touched)

- **2026-12-21-signals1-best-buys-formula-challenger** (05:51Z, before any data read): learn5's formula top 10 against
  the Best buys top 10, over 20 sessions on shared sessions.
  - Judged at 40 shared sessions or on 2027-09-30. Promotion only on a pass.
  - Status: not yet run.
- **2026-12-21-signals1-indicator-forward** (05:51Z): the four screens, the 52-week-high chip and the 3-month-strength
  chip against the scan's base rate over 5 sessions after costs.
  - Read later from screen_days and closes_daily, from 2026-12-22, and judged 2027-06-30.
  - Status: running.
- **2026-12-21-signals1-empty-session-not-recorded** (06:02Z): an amendment, entered before the F2 code, to when a
  session's row is written in the indicator rule's and Best buys' records.
  - Rows already written stay as written. No outcome of either existed.

## Scanner item 5

**Columns: each one's empty share and its cause.** Of 25,998 rows, 2026-12-18:
- Sector: 3,938 carry it (85% empty). It comes only from the $1B+ and $100M+ lists and the SEC SIC code. The page's fold
  says so.
- 52-week range: 21,571 (17% empty). It needs 52 weeks of stored closes.
- Short interest: 16,686 (36% empty). FINRA lists only reported names.
- Next earnings: 1,706. The calendar lists about 3 months ahead.
- Insider buying: 54 listings with a purchase in 90 days. 0 is shown when the list was read and holds none.
- Reading words: 12,245.
- Volume × usual: empty for most of the 20,903 listings outside the scan, which hold under 16 sessions of volume (one is
  added a session).

Every one of these causes is already in the page's fold, on the "Columns and how many rows carry them" line. The day
move now says why when a session is missing (F1). Nothing was left without a reason, so no column was added.

**Coverage, per rating:**

| Rating | Reaches | Why the rest are missing |
|---|---|---|
| BUY / NOT A BUY | 14,640 of 25,998 listings (8,942 stocks and ADRs) | The causes are listed in ratings-audit.md section 2 |
| Best buys | 661 BUYs, 347 of them under $1M a day (listed after the others) | Only BUYs are ranked |
| Undervalued | 2,347 | Companies with SEC figures and 3 of 5 yields |
| Model rating | 2,391 scan stocks | |
| Likely laggard | none yet | First list 2027-01-04 |

**Speed (Every stock under 3 s):** not measured. A page load is not allowed from this Mac, and the server function's
address is a build hash, so it cannot be timed with curl. Nothing in this round adds a query: the new filters are
where-clauses on screener_rows, and position() on reason runs only when the record filter is set. The integrator's live
check is the place to time it.

## Checks

- **Touched tests, normally and under scripts/clock-ahead.mjs** (each exit 0, 0 failed):
  - signals1 (9), screener-every (25), screener3 (14), screener-best (3), signals/today.server (5), learn/learn5 (9),
    test-ledger (8), test-list (2), rating-words (28);
  - tabs20, tabs21, tabs22, tabs23;
  - explosive-today.server, learn5-formula.server, signals/coins.server, one-reading, world-indexes.server,
    under10-today.server, tabs16, tabs10, screener-plain, screens, symbol-master, asset-signal, plain-guard,
    display-text;
  - scripts/signals1-suite.test.mjs, suite-runners.
  - This list covers every test that greps the changed files.
- **CI on builder/signals1:** see the hand-back for the run id.
- **Diff grep** for names, local paths and mail: clean.

## Not done, and why

- **Screen_days' writer** (metricsAt across a missing session, audit1's 115 rows). 18 registered tests read
  screen_days, so it waits for pipeline7 with an amendment. The page no longer shows those moves.
- **The Signal card's index-counted windows** (SMA, RSI, MACD) and the graders' survivorship (a delisted name is left
  unlabelled). Both are the registered rule and scorer of running entries.
- **wl-1's 50% "held up" check** and the missing sell-side base rates. Those are scored entries; named for the next
  learn round.
- **Signal card's "Buy signal" reading badge.** It sits beside "LEANS UP" and the line says "Not tested yet"; tabs21's
  tests pin it.
- **Running the challenger.** No graded sessions exist in either record.

## Skipped as low value

- **A calibrated probability for the rating.** learn5's recalibration did not pass (slopes near 0).
- **A new column for "why × usual is empty".** The fold already says it, and it fills by a session a day.
- **Forward records for the context chips and the Under $10 gates.** Rewording them as described only (as they already
  read) says the same truth with no new test.

## After deploy (integrator)

- **Signals today.** After the next close, its collector note should read "forward record written (N stocks)" with
  N near 2,460. If SPY is missing, it reads "forward record waits", and that is retried, not written empty. Check
  with `/api/collect?show=signals1-day&limit=2`: the newest row's quoted should be about 2,460.
- **Every stock.** AHCO-like rows (a session missing before the newest close) show no day move, and their note names the
  missing session.

## Changelog lines (for the integrator; 9 locales per the changelog rule)

- **fix:** The Signal card's BUY record had kept nothing. Its first four sessions (Dec 15-18) were written empty because
  SPY's prices were missing. Now a session the rule could not read is tried again instead of being written empty. You
  can trust that the BUY rating's live record starts filling from the next close.
- **fix:** Screener: a stock missing a session in its stored prices no longer shows a two-session move as its day move
  (AHCO read −3.0% on Dec 8 for a −0.8% day). The 5- and 20-session moves count real trading sessions. You can trust
  the day move, × usual and the screens built on them.
- **feature:** Screener: filter by rating band (strong, weak, Watch, NOT A BUY, Sell) and by record (under a forward
  test or outside any record). There are three ready screens built from the ratings, every row shows its top three
  reasons and where its rating is recorded, and a button copies a link to the screen. You can find the BUYs a live test
  is recording, and see why each is rated, in one tap.
- **model:** Best buys: each record line now gives the base rate beside the hit rate. Registered: a challenger that
  orders Best buys by the one formula that passed a held-out test, judged on the same sessions; and a forward record
  for the screens and the 52-week and 3-month chips. You can tell whether a rating beats simply picking any stock, and
  Best buys changes its order only if the challenger wins.
