# sig17: signals, round 17 of 50 (2026-12-27; focus G1, G2)

Base refs/remotes/origin/main de2006ce (bp6-b changelog). Live build at the first read: 5e9fb4bf. Every live read was made
inside a database window (minutes :00-:08 or :30-:38), each after a `date -u`, through read-only routes only. No host
other than the site was asked; nothing was written.

Register: `2026-12-27-sig17-weekly-scorecard-read` (sig17-a, descriptive, alone in its commit with its test-ledger row,
entered 01:25Z before the scorecard's code and before any weekly figure was computed).

## What is new since sig16 (the "something new" rule)

- New on main: algo1's engine (scores ours against the price nightly), bp7's sequential design, bp6's NBM reader fix,
  weak9's flaky-test fixes, sig16's SIC backfill (deployed in 5e9fb4bf).
- Merging now (algo2): Kalshi part-value ("scalar") settlements close crowd rows as void, with the figure kept; 164 Props and
  2 game rows due 12-08 to 12-22 were stuck ungraded. And the learning rule's blends (algo_rule_blend), never scored
  before 2027-02-20.
- The owner's item 7 asks for a check no round has run: the gap to the price split by ISO week and by group, next to
  the register's judged entries by the week they landed. Before this round the figure existed only as all-weeks totals
  (bp2's route), or as each test's own line on the Tests tab.
- Unchanged since sig16, so not repeated: the corpus SIC read (it needs the band covered; see the readouts) and the
  12-28 records (12-28's session is not written yet).

## Live readouts (2026-12-27)

| Read (UTC) | Result |
|---|---|
| 01:29:27 `/api/version` | build 5e9fb4bf (weak9-b changelog) |
| 01:29:27 `mode=bp-scoreboard` | refused, "outside the database window" (the clock read 01:29; no database read was made) |
| 01:30:21 `mode=bp-scoreboard` (bp2's registered descriptive read) | 6,481 first crowd rows, 533 ms. Props 3,596 graded over 15 due days, ours 0.2173 vs the price 0.2089, gap +0.0085, t 2.58 (no Props row graded since 12-26 14:00Z). Weather 1,057 graded over 27 days, 0.1223 vs 0.0992, gap +0.0232, t 4.80. Climate 30 graded over 2 days, 0.1189 vs 0.0640, gap +0.0548, t 3.82. Economy 0 graded. bp2 calls these "waiting": Props 926, Weather 90, Economy 17. That count includes rows closed with no yes or no |
| 02:00:22 `mode=bp4-check` (counts only) | btc15 windows with Kalshi's quote stored: 9 of 50 on 12-26 (the writer went live part way through the day), 3 of 3 so far on 12-27, all "up" questions, all within 120 s; one kxWhy "request failed: Upstream 429". So 12 of the 500 pairs bp4's read needs; at about 45 a day, about 01-07 at the earliest |
| 02:00:33 `/api/collect?only=db-audit` (collector runs) | 01:39Z sec filings step: "30 SIC codes kept ... (0 of 551 $9.50-$12.50 companies without a kept SIC code left)". sig16's band is covered, about 12 h after its deploy. That is new data, so the corpus is read below |
| 02:01:28 `?only=audit1&family=sig12&step=corpus&keep=2000` (sig15's registered corpus read, sig16 item 3) | session 2026-12-24; 822 rows; SIC from the backfill 527, from Form 4 16, disagreements 0; labelled 543 (all by SIC): 268 blank (SIC 6770), 275 operating; learn 263, held 280. **Verdict as registered: "not cleared: no candidate reaches 0.95 precision on the learn half"** (chosen none). Learn precision: name 0.888, unit 0.905, unit-flat 0.908, widen-unit 0.901, widen-unit-flat 0.900, flat 0.782, widen-flat 0.783. Held: name 0.907 (recall 0.858), widen-unit 0.911 (recall 0.966). The whole answer is kept outside the repo |

**A newly found weakness in the corpus label (not a re-score):** the name rule's 25 false positives, 12 in learn and
13 held, are 25 rows labelled "operating". Every one of them is named "... Acquisition Corp", has a SIC code other than
6770, and has no revenue kept. Examples: ACP Holdings Acquisition Corp. 7373; Crown Reserve Acquisition Corp. I 5500;
FACT II Acquisition Corp. 3728; SPACSphere Acquisition Corp. 7372; Newbury Street II Acquisition Corp 3620. These are
blank checks that file under their target industry's code, so label (1), "any other SIC code = not one", marks them
operating. The registered verdict stands ("not cleared"); nothing is re-scored or relabelled. Against sig16's expected
answer: SIC 6770 on 230-330 rows was met (268), but "widen-unit or widen-unit-flat chosen and clearing" was not. sig15's
expected parts (2) and (3) were missed: 543 labelled, nearly all by SIC, not by revenue; name precision 0.888, under
0.95. A fix needs a NEW registered entry with a label that does not use the name, for example the filing list's own form
history (S-1 or 424B4 with no 10-K revenue). It is ranked for sig18; owner question 1.

## Item 1: the weekly progress scorecard

Built (src/lib/sig17/):
- `scorecard.ts` (pure). `weeklyGroups` covers Props, Weather, Climate and Economy in that order, then any other crowd
  group. For each ISO week (Monday start) of the due UTC day: graded rows, due days, our Brier and the price's, and the
  gap (ours minus the price; above 0 means the price was closer). The t and 95% interval are clustered by due day (CR1,
  the same sum as bp2's `clustered()`). Each week gets a reading: "the price closer" (t >= 2), "ours closer" (t <= -2),
  "no clear difference", or "too few to read" (under 30 rows or under two due days).
  - Rows closed with no yes or no are counted and never scored. These are exchange void, part-value "scalar" and the
    120-day ceiling.
  - Waiting rows are counted.
  - Empty weeks between a group's first due day and this week are listed, never dropped.
  - A named group with no row says "no graded row yet".
- `weeklyBtc`: btc15 per week, counts only: graded windows, windows with the exchange's quote stored, windows with no
  outcome, waiting. Both of its registered comparisons say "counts only before the read" (m5-btc15-forward at 1,000
  rows; bp4's exchange quote at 500 pairs, or too few to tell on 2027-06-30). So no Brier is computed for btc15, and the
  card says why.
- `registerView`: every entry whose test-ledger verdict is judged, grouped by the ISO week of its date. Judged verdicts
  are passed, passed in part, did not pass, too few to tell, void and withdrawn. The date is taken from the first
  source that has one:
  1. the collector's verdict-change record (kv verdict-flips), when it saw the change into the verdict held now;
  2. else the date its results file states (generated map `judged-dates.ts`, from `scripts/sig17-judged-dates.mjs`);
  3. else its registered date, marked as such.

  Descriptive records are counted apart. Every other entry is listed only as "waiting until <date>", using the judge date
  that its ledger line, pass rule or entry states ("judged once on", "judged on or after", "read on or after",
  judgeOn). A date must be after its registration. With no date it reads "waiting until its registered read (no fixed
  date)". A judge date that has passed with no verdict yet reads "waiting until D (that date has passed; the read is
  due)", never a result.
- `pageSlice`: the newest 8 weeks per group, the newest 2 judged weeks in full, older judged weeks as counts by verdict,
  and the next 10 dated waits.
- `scorecard.server.ts`: crowd first rows summed per group and due day in the database. Only subject, made_at, due_at,
  quoted, hit, whether graded_at is set, and detail's group and ours are read. btc15 counts only: whether hit is null is
  read, never its value. Also the register, the ledger verdicts and kv verdict-flips. The page copy is cached for one
  hour.
- Route `GET /api/jobs?mode=sig17-scorecard` (cron secret, database window only, writes nothing).
- Page: a "Weekly progress: our chance against the price" section, first on the Track record tab's calls view
  (src/components/weekly-scorecard.tsx). It has one plain line per group and folds by week per group. Further folds hold
  btc15's counts and the register (judged by week, and "Next to be judged (not a result yet)"). Every figure goes
  through `fmtScore`/`fmtT`, so a missing figure prints a dash.

## The scorecard's first page figures

Group lines (from the 01:30Z store, totals; the weekly split prints once deployed):
- Props: all weeks 3,596 graded, ours 0.217 against the price's 0.209 (gap +0.008, t 2.6); 926 first rows not yet
  scored (graded with no outcome and waiting together, per bp2).
- Weather: all weeks 1,057 graded, 0.122 against 0.099 (gap +0.023, t 4.8).
- Climate: 30 graded over 2 days, 0.119 against 0.064 (gap +0.055, t 3.8); both of its weeks are under 30 rows, so
  they read "too few to read".
- Economy: no graded row yet (17 waiting).
- Bitcoin 15 minutes: counts only; 12 windows with the exchange's quote stored (bp4-check).
- So on every group with graded rows, the price has been closer. Nothing so far is a gain.

Register (computed on this branch's register and ledger, 576 entries; dates from the results files and the register,
since kv verdict-flips is read only on the server):
- 188 judged: 113 did not pass, 31 passed in part, 18 passed, 14 void, 11 too few to tell, 1 withdrawn. Dates: 141 from
  the results file, 47 from the registered date.
- By week: 2026-W52 16 (13 did not pass, 1 passed in part, 1 too few, 1 void); 2026-W51 26 (19 did not pass, 4 passed
  in part, 3 passed); 2026-W50 77; 2026-W49 69.
- 71 descriptive records (this round's entry among them).
- 317 waiting, 79 of them with a stated date. By month: 2026-12 1, 2027-02 13, 2027-03 7, 2027-04 1, 2027-06 48, later
  10. 238 wait for a registered count with no fixed date.
- Next five: `2026-12-12-bet-outside-view-history` waiting until 2026-12-31. Then eight Props/Weather challengers waiting
  until 2027-02-15 (models8 challengers, models1 NWS blend, weak3 per-stat recal and sharpened Weather, weak4 injury
  news and observed today, models3 late injury, models5 team-week injury). Then bp2 role and bp3 book (two versions),
  waiting until 2027-02-16.
- None of them is a gain. No registered forward test of the buy record has been judged yet: G2's first grade is after
  the 12-30 close.

## Item 2: the 12-28 records (carry-over from sig16)

Not reachable: it is 12-27 01:xxZ, and 12-28's session is written 12-28 evening to 12-29 early. The routes are below for
the next sig round (or the integrator) on 12-29.

## Upgrades (each with before/after; gap moved)

1. G2: the gap to the price per group per week. Before: only all-weeks totals (bp2's route) or a test's own line, so
   "is it getting better week by week" had no answer anywhere. After: `mode=sig17-scorecard` and the Track record
   section give rows, both Briers, the gap, t and a reading per ISO week per group, from graded rows only. Test: per-day
   sums give bp2's `score()` exactly (Brier, gap, t, interval) on 4 seeded sets. The store read's all-weeks totals equal
   bp-scoreboard's on the same rows.
2. G2/G4: rows closed with no yes or no are counted apart from waiting rows and never scored. Before: bp2's route counts
   them as "waiting" (Props 926 at 01:30Z includes the 164 rows algo2 closes as part-value void). After: the scorecard
   splits bp2's waiting count into closed-with-no-outcome and waiting; a test proves they add back up.
3. G2: btc15's progress to its registered read is visible per week, with no outcome read. Before: counts only through
   bp4-check (14 days, by write day). After: windows graded and windows with the exchange's quote stored per ISO week,
   sealed with its read rule. A test checks that the card holds no Brier and that the read never selects hit's value.
4. G4: every judged register entry with a verdict and a date, and every unjudged one only as waiting. Before: the Tests
   tab lists verdicts with no date and no grouping by week, and nowhere lists judge dates. After: 188 judged by the week
   they landed (141 file-dated), and 317 waiting (79 with a stated date). A judge date that passes reads "the read is
   due", never a result. The judged-only rule is tested on the whole committed register: every judged item holds a
   judged verdict, and every waiting item an open one.

5. G4 (sig16 item 3, newly readable): sig15's blank-check corpus read as registered, once its SIC band was covered.
   Before: not judged (153 labelled at 12-26, under the 300 bar). After: judged on 543 labelled, "not cleared". The
   25 name-rule failures were traced to label (1), blank checks filed under another SIC code (see the readouts). The
   Tests tab still shows the entry as its ledger line says. Recording the read as a results file is left to the
   integrator: no verdict was written in this round.

Fewer than ten: the round's new inputs are the owner's scorecard and the covered SIC band; there was no other new data for this track.

Break-its (each makes the suite fail; the code is restored after): (M1) gap sign flipped, 7 fail. (M2) void read as
waiting, 3 fail. (M3) open entries counted as judged, 5 fail. (M4) NaN printed, 3 fail. (M5) a challenger field
(oursRaw) scored as ours, 5 fail. (M6) the newest row per subject instead of the first, 3 fail. (M7) btc's read uses
hit's value, 3 fail. (M8) empty weeks dropped, 5 fail.

Deliberately skipped as low value: a weekly chart (the table carries the decision); changing bp2's "waiting" label
(a registered descriptive read; upgrade 2 reports the split beside it); per-stat or per-station weeks (algo1's nightly
scan holds the cells); log loss per week (Brier is the registered score).

## Checks (real exit codes)

- src/lib/sig17/sig17.test.ts: 11 of 11, exit 0, normally and with the clock 120 days ahead; scripts/sig17-suite.test.mjs:
  exit 0. The child env drops NODE_TEST_CONTEXT; it runs from the 'scripts/**/*.test.mjs' glob, and package.json is
  not edited.
- Related set: 180 files (every test reading desk.tsx, jobs.ts, the register or the test ledger, plus bp2), in 15
  batches of 12 under nice. Normal: 1,703 passed, 1 failed. The failure was test-figures.test.ts: this round's register
  entry printed the words it promises never to print. The entry's wording was fixed in sig17-a before delivery, and
  test-figures plus test-ledger then passed 21 of 21. Clock-ahead (run after the fix): 1,704 passed, 0 failed.
- narrow-tsc: exit 0 (9 files), re-run on the final tree (see the report).
- The personal-information grep: 0 hits. Secret-shape scan of the diff: 0.

## Check routes (integrator, after deploy; inside a window)

- `GET /api/jobs?mode=sig17-scorecard`: ok true, registerId 2026-12-27-sig17-weekly-scorecard-read. It should show:
  - `groups` in the order Props, Weather, Climate, Economy, then others.
  - Props `total` equal to bp-scoreboard's Props `all` (n 3,596, brierOurs 0.2173, brierPrice 0.2089, gap 0.0085,
    t 2.58, until new Props grades arrive), with total.voided + total.waiting = bp-scoreboard's waiting.Props.
  - Weather `total` equal to its `all` (n 1,057 at 01:30Z, gap 0.0232, t 4.8).
  - `btc15.sealed` true, with counts only.
  - `register.judged` 188 plus whatever lands, `register.waiting` 317 or fewer, and `notes` [].
  - No NaN, Infinity or undefined anywhere.
- `GET /api/jobs?mode=bp-scoreboard`: the same read for the comparison (part (a) of the expected answer).
- 12-29, for item 2: `?only=audit1&family=sig13&step=trust-band&day=2026-12-28` and
  `?only=audit1&family=e2e6&step=write-counts&day=2026-12-28`, against sig13's expected parts (2) and (3).
- Page: Track record tab, calls view. "Weekly progress: our chance against the price" sits above "How our calls are
  doing", with one line per group, the folds by week, Bitcoin "Counts only: ...", and "Next to be judged (not a result
  yet)".

## Owner questions

1. sig15's blank-check corpus was judged "not cleared". Its 25 failures look like a labelling fault: blank checks
   filed under another industry's SIC code. May sig18 register a new corpus test with a label from the SEC filing
   list's form history (no name), read once? The old verdict stays as it is either way.
2. None for the scorecard: it is a read with no switch.

## Not verified

- The weekly split on live rows: the route is not deployed, so no weekly figure has been read. Expected answer parts
  (b) to (e) wait for the integrator's read.
- Expected answer part (f) is already known from the register, not the store. 188 judged meets "at least 150", but 79
  waiting entries with a stated date misses "at least 100". It is reported here as missed; the parser was not widened to
  meet it.
- The page section was not rendered in a browser. The tests check its source wiring and every formatter; the build is
  CI's.
- kv verdict-flips dates: tested on PGlite only; live flips are read on the server.

## Changelog lines

- feature: The Track record tab opens with a weekly progress scorecard: for Props, Weather, Climate and Economy, our miss
  score against the price's for each week, the gap and whether that week reads as the price closer, ours closer or no
  clear difference, from graded rows only; Bitcoin 15 minutes shows counts until its exchange test is read; registered
  tests are listed by the week they were judged, and every other test only as "waiting until" its date.
- data: Contracts that closed with no yes or no (cancelled, part-value or past the long ceiling) are counted apart from
  those still waiting and are never scored in the weekly scorecard.

## Ranked next round (sig18)

1. Read `mode=sig17-scorecard` after deploy and report expected-answer parts (a) to (e) as registered (G2).
2. The 12-28 trust-band and write-counts reads on 12-29 (carry-over, G2).
3. The corpus label: register a NEW entry (expected answer first) whose blank-check label does not use the name or the
   SIC alone (the filing list's form history), and read it once on the same session. sig15's verdict stays as read.
4. After the 12-30 close: the first Best buys grade shown in the scorecard's register list the week it lands (G2).
5. A per-week reading of the registered challengers only at their judge dates (2027-02-15 on), never before.
