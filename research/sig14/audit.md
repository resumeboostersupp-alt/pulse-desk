# sig14: buy signals, round 14 of 40 (2026-12-26; focus G2 then G4)

Base refs/remotes/origin/main 68f873fa (live build 68f873fa at 08:00:00Z). sig13, e2e8 and audit26 were merging, not
deployed. Every live read below was made with the cron secret, inside the 08:00-08:09Z window (each started after a
`date -u` inside it), read-only routes only.

## Live readouts (2026-12-26, 08:00:00Z to 08:02:18Z)

| Read | Result |
|---|---|
| `/api/version` | build 68f873fa (models7-a changelog): sig13, audit26, e2e8 not deployed |
| `show=squeeze-sessions-day&limit=10` | ONE stored record: slot 2026-12-24, made 2026-12-25 13:38:44Z, quoted 313, 313 rows (171 Under $10, 142 board); counts carry no rvol2 / missing55 key |
| `show=squeeze-watch-day&limit=3` | 12-24 made 12-24 20:39:10Z, 71 scored, 159 "chart not for this session"; 12-23 made 12-24 00:39Z, 111 scored; 12-22 made 12-22 23:03Z, 135 scored |
| the two 12-24 records joined (by hand, scratch) | all 71 of v1's stocks are in the 313; v1 score equal on 71 of 71; 242 extra (132 Under $10, 110 board); 0 of v1's stocks missing. Every one of the 142 board rows has both session parts null (board built before e2e4's deploy); 0 of the 171 Under $10 rows null; ABOVE20_S and UP5_S agree with the position count on all 171 Under $10 rows (39 of 39 among v1's stocks); no watch call changes |
| `show=screener4-best-day&limit=5` | three records, none graded: 12-22 (top 10, pool 269), 12-23 (top 10, pool 59), 12-24 (top 10, pool 334; the first carrying oneClass, valueAsOf, laggardAsOf) |
| `only=e2e3&step=best-grade&day=` 12-22 / 12-23 / 12-24 | horizons 12-30 / 12-31 / 2027-01-04; each "horizon close not stored" (SPY stored through 12-24); every top name's close on its day stored and equal to the recorded close (10 of 10 each); no split names; every top name tier b |
| `only=audit1&family=sig12&step=spac&keep=400` | session 12-24: 18,026 rows, 1,331 BUYs, 594 blank-check names, 22 trust-band BUYs; Best buys 12-24 top and pool hold none; Opportunities and wide 12-24 hold AIIA and TVA |
| records' in-band names (by hand from the stored closes) | 12-22 pool 15 names in $9.50-$12.50, 12-23 top 1 (EVC 10.10) and pool 9, 12-24 pool 14; the only ticker among them that reads as a blank check is NTWO (pool of 12-22 at 11.05 and 12-23 at 11.08); its stored listing name is not served by any deployed read-only route (family=symbols and family=screener carry no name), so this is not verified until the new dry-route field runs |

## Item 1: squeeze-sessions-day 12-24 holds 313 rows against v1's 71

Cause (code read, main 68f873fa, squeeze.server.ts collectSqueezeWatch): v1's record of 12-24 was written at 20:39Z on
12-24, before e2e4's code was deployed. The first run after that deploy (12-25 13:38Z, still inside 12-24's write window,
which shuts at the next session) found v1's row already stored (`on conflict do nothing`, no row returned) but called
writeSessionsDay anyway, with `day` rebuilt from that run's own view, in which 242 more charts had been read for 12-24.
The same path would open again on main whenever writeSessionsDay throws in v1's run (the error is caught and a later run
writes the record from its own view).

Is audit26 enough? Yes for every record written after it deploys: it calls writeSessionsDay only when v1's insert
returned a row, so the session record is built from the same `day` object v1 stored, and a failed write is never retried
from a later view (the day then has no session record, which is honest). audit26's own test ("the session-counted record
is written only in the run that wrote squeeze-v1's record") covers the deploy-boundary case. It does nothing for the
stored 12-24 row, and stored rows are never rewritten.

Sizing: 1 stored day affected (2026-12-24, 242 of 313 rows not v1's). No grade reads the record; its registered read
(after 20 written sessions or on 2027-02-15) would. So the read's input is amended first:
**2026-12-26-sig14-sessions-read-v1-stocks** (sig14-a, own commit with its ledger row): (a) each record is read only on
the stocks v1 stored for its slot, no v1 record means no read; (b) the 12-24 record's board rows are not read (all 142
carry no session part because the board predates the code: left in, they would read as 100% "not read by session" and
cross the 2% line on a deploy, not on missing sessions); (c) rows without e2e6's fields are not read for RVOL2_S.
Built: src/lib/sig14/sessions-read.ts (pure) and `step=sessions-read` (e2e4/checks.server.ts, selects only).

## Item 2: sig13's trust-band check and e2e6's write-counts on the first row under the rule

sig13 deployed by 08:30:08Z (`/api/version` c70b02fd). No record row has been written under the rule yet (the next
session is 12-28; its records are written 12-28 evening to 12-29 early), so the comparison with the registered expected
answer is split: the parts that read the newest session now, and the parts that need the first row under the rule.

Read at 08:30:17Z, `?only=audit1&family=sig12&step=trust-band` (session 12-24): 259 rows marked (22 BUY, 103 not a BUY,
134 no reading); would leave out Opportunities 3 (AIIA, TVA, VLOS), Best buys ranked 22, Best buys pool 0, wide forward
12; every record's newest row (12-24) `writtenUnderRule: false`, holding Opportunities [AIIA, TVA], Best buys none, wide
9. `step=write-counts&day=2026-12-24` (e2e6, now): Opportunities 633 read = 0 + 82 outside + 3 trust band + 10 one class
+ 538 kept; Best buys 633 = 0 + 61 (kept as tier c) + 22 trust band + 12 one class + 599 ranked (335 pool, 264 not
tradable): both add up with trustBand counted. Stored 12-24 rows: written before e2e6, no counts kept.

Against the expected answer: (1) 10 to 40 trust-band BUYs on the newest session: 22, as expected. (3) the counts add up
with trustBand counted: yes on the dry "now" counts; the stored-row check waits for 12-28. (4) unnamed flat near-$10
BUYs 3 to 20 and none left out: 10, none left out, as expected. (2) per-record counts on the first 5 written sessions:
waits for 12-28 to 01-02; the dry "now" figures sit inside its ranges (Opportunities 3 in 1 to 6, Best buys 22 in 10 to
40, pool loses 0, wide 12 in 1 to 30).

Finding for a later corpus round (no change here: corpus-first, never a patch from spellings): 6 of the 10 unnamed flat
BUYs carry names typical of blank-check companies that the name rule does not mark (SilverBox Corp V, Bain Capital GSS
Investment Corp., Cantor Equity Partners IV, Social Commerce Partners Corporation, BTC Development Corp., Gores Holdings
X). sig13's entry already says such a company "named otherwise is kept"; judging a wider rule needs a corpus of at least
300 labelled listings first.

## Item 3: the first Best buys grade (12-31 13:03Z) dry-run on 12-22..12-24

All three are "horizon close not stored" today, as expected (horizons 12-30, 12-31, 2027-01-04). 12-22 is the one the
12-31 13:03Z run should grade (its 12-30 close is stored by the nightly scan before then), 12-23 the 2027-01-01 run (or
the first after its 12-31 close), 12-24 after 2027-01-04's close. Their tops are whole (10 closes each, equal to the
recorded closes), so the 95% wait will not hold them.

Trust-band names: none in any top 10. In the placebo pools, the one candidate is NTWO (12-22 and 12-23), by ticker only;
the deployed routes cannot show its stored name. These records are written before sig13's rule, so they are graded as
written, with any such name in the pool. The dry route now prints it: `trustBand: {top, pool, inBandNotNamed, noName,
line}` read from the stored listing names and the record's own closes (src/lib/sig14/trust-held.ts; absent for a record
carrying detail.trustBand, i.e. written under the rule).

## Upgrades (each with before/after; gap moved)

1. G2/G4: the squeeze session record's read now has a registered input that holds only squeeze-v1's stocks. Before: the
   only stored record would be read with 313 rows, 242 of them stocks v1 never scored, and 142 board rows that would
   count as "not read by session" and trip the 2% line. After (test, the 12-24 shape): kept = v1's stocks, the 12-24
   board rows left out by name, shares recomputed from kept rows. Expected live: 12-24 read 39 rows of 313.
2. G4: `step=sessions-read` sizes every stored session record against v1 of its slot (rows stored, kept, left out by
   list, v1 stocks missing, board rows without parts, e2e6 fields). Before: no route compared the two records; main's
   step=squeeze-sessions rebuilds from the current view. After: failing-first on main ("step must be one of ..."), pass.
3. G2: the Best buys dry grade names the trust-band listings a record written before the rule holds. Before: no read said
   whether 12-22..12-24 carry blank-check names near trust into the first grade. After: `trustBand.line` e.g. "Written
   before the trust-band rule: top 0, pool 1 (NTWO); graded as written" (failing-first on main, pass).
4. G4 (finding, no code): audit26's write gate is sufficient for future records and also closes the caught-error
   retry path on main; stated with its test.

Deliberately skipped as low value: rewriting or annotating the stored 12-24 row (forbidden, and the read rule covers it);
a page line for the session record (it decides nothing and is not shown); a second Opportunities trust-band dry read
(Opportunities is graded at 20 sessions, not in this week's first grade).

## Tests and checks

- src/lib/sig14/sig14.test.ts (5 tests) through scripts/sig14-suite.test.mjs (child env drops NODE_TEST_CONTEXT).
  Failing first on main's server files: research/sig14/failing-first.log (the 2 route tests fail, 3 pure ones pass).
- Related tests: see the report (417 files, batches of 12 under nice, normal and clock-ahead).
- narrow-tsc and the personal-information grep: see the report.

## Not verified

- NTWO's stored listing name (and so whether the rule marks it) until the dry route's new field runs on the deployed build.
- The step=sessions-read live answer (needs this patch deployed).
- sig13's trust-band and e2e6's write-counts on the first stored row under the rule (none written yet; 12-28 is the first session).

## Next round (ranked)

1. After 12-28 is written: item 2's remaining parts (2) and (3) on the stored rows, with step=trust-band&day=2026-12-28 and step=write-counts&day=2026-12-28.
   Then a corpus (at least 300 listings near $10, labelled from their filings' own words) for blank-check companies the name rule misses.
2. 12-31 after 13:03Z: the first Best buys grade (12-22) against the dry read: n, mean, SPY, placebo, unlabelled; the
   trustBand field's pool names.
3. After this patch deploys: `step=sessions-read` (expected: 12-24 39 read of 313; later records 0 left out).
4. 2027-01-04: the Picks month-end and the 12-24 Best buys grade.

## Changelog lines

- data: The squeeze session record's later read now counts only the stocks the squeeze watch itself scored that day, so the 24 December record's 242 extra rows cannot sway it.
- data: The Best buys dry grade check now names any blank-check listing near its trust cash that a record written before the new rule still holds, so the first grade can be read knowing what it includes.
