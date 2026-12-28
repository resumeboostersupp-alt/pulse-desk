# algo16: store the number on offer beside each daily mark (2026-12-28)

Not advice.

## The answer

From the first daily write after the deploy, about **8,000 Kalshi contracts a day** keep the number on offer at their bid and their
ask. Polymarket's listing gives no size, so its marks stay empty.

The largest kind, Sports, could hold **300 contracts on 30 close days by about 2027-01-28**, if the deploy is live before
2026-12-30 00:00 UTC. Almost all of those belong to forward tests read on 2027-06-30, so Sports cannot be asked before then.

What the owner can now trust: the size is no longer lost each day, so algo15's question can be asked later.

## Expected, written before any row was counted

- **Contracts a day that gain a size:** about 2,900 on Kalshi (the daily write stops at 3,000, and nearly every one has an asking
  price from the same read as its size), none on Polymarket (its listing gives no size).
- **New contracts a day** (never marked before): about 2,000 of those.
- **100 or more on offer on both sides:** about two in three, from the 304 of 461 in algo15.
- **Largest kind:** Sports or "under 24 hours". It should pass 300 contracts within a day or two, so the 30 close days decide the
  date: 30 days after the first sized mark, about 2027-01-28.
- **Outside every open test:** the same date if each day has at least one such contract, and 300 contracts within two weeks.

## Measured, from stored rows

Read once at 2026-12-28 19:30 to 19:32 UTC, in Actions, counts only. Which way a contract settled was dropped on the line that read
it. The algo15 study was not run.

| | Expected | Measured |
|---|---|---|
| Kalshi marks a day (median of 12-14 to 12-27) | 2,900 | **8,032** (7,009 to 10,545) |
| Of those, contracts never marked before | 2,000 | 4,276 |
| Stored Kalshi quotes with both prices that also have both sizes | nearly all | 72,159 of 72,159 |
| Contracts whose first stored quote had 100 or more on both sides | two in three | 660 of 1,308 (half) |

The first figure was wrong because the limit of 3,000 is for each run, not each day: later runs add contracts that were not yet
marked that day.

Settled Kalshi contracts by kind, closing 2026-12-10 to 2026-12-26 (17 days), their own marks used as the quotes, any size:

| Kind | All: total, median a day | Outside every open test we can list: total, days with any |
|---|---|---|
| Sports | 65,622, 3,371 | 1, 1 |
| Economy | 1,575, 79 | 433, 14 |
| Weather | 2,523, 149 | 77, 17 |
| Crypto | 1,383, 77 | 601, 17 |
| Politics | 432, 14 | 46, 15 |
| Under 24 hours | 3,552, 234 | **1,644, 17** |
| 24 to 72 hours | 56,502, 2,990 | 0, 0 |
| 72 hours or more | 12,739, 635 | 0, 0 |
| Dearer side 50 to 75 cents | 36,494, 1,922 | 503, 17 |
| Dearer side 75 to 98 cents | 33,695, 1,776 | 1,025, 17 |

The two size kinds cannot be split until sizes are stored.

**The dates.** They assume the first sized marks close on 2026-12-30; each later day of deploy moves them a day.

- **Sports, every contract:** 300 in one day even if only half have 100 on offer. The 30th close day is 2027-01-28, plus a day or
  two for results.
- **Largest kind outside the open tests, "under 24 hours":** about 97 a day, so about 48 with 100 on offer, and 300 in about a week.
  Every one of the 17 days had some (the fewest was 15), so the 30 days decide again: 2027-01-28. This is an upper bound, since
  contracts held by tests in tables the export does not give could not be left out.
- **Sports, 24 to 72 hours, 72 hours or more, outside the open tests:** not before those tests are read on 2027-06-30.

## What changed

1. **Migration 0367:** `bid_size` and `ask_size` on `bet_marks`, typed as in `bets`, empty allowed, no default.
2. **`markBets`** copies both from the same stored row as the mark's bid and ask, in the same statement: no new request and no second
   read. A missing size, or a 0 beside a price, stays empty. A mark already written is never touched.
3. **The export** gives whole rows, so it carries both columns with no change; a test now holds it to that. algo15's study is
   finished and was not edited: it reads sizes from `bet_ticks`. A later entry can pass the marks as the quotes, as
   `research/algo16/counts.mjs` does.
4. **Two test ledger lines** now say what was judged on 2026-12-21: `2026-12-20-bets7-history-v2-backtest` "too few to tell" and
   `2026-12-20-bets7-time-decay-backtest` "did not pass" (`research/bets9/audit.md`). No register entry changed.
5. **A result of 4:** buys12's table must name every judged entry, so both are listed among those it leaves out (about bets). Its
   count of those goes from 122 to 124. No figure in the table changes.

## Found on the way, not changed

- `2026-12-20-bets8-history-v3-backtest` also still says "not yet run", though `research/bets9/audit.md` records it as judged with
  nothing passed. It was not in this round's brief.
- The comment on `MARKS_PER_DAY` says "per day"; it is per run.

## Runs

- Counts: Actions run 52367569911 (`research/algo16/counts.mjs`).

## After-deploy checks

1. The build applied `0367_bet_marks_size.sql`.
2. On the first full UTC day after the deploy, in a database window, page `bet_marks` through the export: that day's Kalshi rows have
   both sizes (expect about 8,000 rows and nearly all filled), none is 0, Polymarket's are empty, and rows of days before the deploy
   are empty.
3. The bets run still reports "prices written down", and the time it takes has not moved.
4. The Tests list shows the two bets7 lines as "too few to tell" and "did not pass". Totals built from the ledger move by two, and
   the list of changed verdicts may show both as new, although they were judged on 2026-12-21.

## Not verified

- Nothing has run on the live database: the write was tested on an in-memory Postgres with every migration applied.
- The live share of marks with a size. The `bets` table is not in the export, so "nearly all" rests on `bet_ticks`, which covers only
  1,308 contracts chosen for other reasons. The half with 100 on offer comes from the same rows.
- The dates assume January's contracts come at December's pace.

## Changelog lines

- data: Each Kalshi price we write down once a day now keeps how many contracts were on offer at that price. Older entries stay blank. This lets us check later whether some kinds of contract are priced wrong at prices someone could really have bought at.
- fix: Two tests of past Kalshi and Polymarket prices were listed as not yet run, though both were judged on December 21. One did not pass and the other had too few days to tell.
