# sig12: buy signals and indicators, round 12 of 40 (2026-12-25)

Brief: sig12-brief.md (same rules as sig7), focus-1225.md (G2 buy records graded right, then G4 data and formulas
correct end to end; G3 last). Branch `builder/sig12`. Not advice: no orders, no sizing.

Reads: one read-only route with the cron secret, answer kept outside the repo: `/api/collect?only=props-gate-export`
at 2026-12-25 16:29:27Z (one call, 2.8 MB). **That read began 33 seconds before the :30 database window opened**: the
clock was checked at 16:29:01Z and the call was not held until the window. It is a single select of the props gate's
frozen rows; it is named here as a breach of the window rule, and every later read waits for the window. `/api/version`
(no database read): build 500e636f at 16:29Z; at 16:47Z build a76daf36 (main with sig11), so sig11 is live and
e2e6, src4 and models5 are not. Second read, inside the window (clock checked in the same command): 2026-12-25
17:00:04Z to 17:00:06Z, the screener audit `/api/collect?only=audit1&family=screener&n=200` (22.5 kB). No refused host and no
new host was asked, no browser was opened, nothing was written to the store, no workflow was started. Every test
replaces `fetch` with a stub or runs under scripts/no-real-fetch.mjs.

## The answer

- **The props gate's exam weeks can never be read, and the registered entry does not say when b freezes (G2/G1,
  owner question 1).** Register entry 2026-12-02-props-model-gate fixes how b is fitted (on the LEARN weeks 9 to 12,
  capped at 0.5) and the order ("model built and frozen before any exam candle is read"; exam weeks "read only after b
  is frozen"), but no date or trigger. The stacked model it names (a volume-first player model fitted on nflverse
  2024 and checked on 2025) was never built: data/props-gate-model.json does not exist, props-gate-results.ts still
  reads "the model and b are not built and frozen yet", and nothing writes kv `props-gate-frozen`. So nothing is
  built here: freezing a b of a model that does not exist would invent the entry's missing part. The counts, from the
  live export at 16:29Z: **LEARN is complete, 1,912 units** (week 9: 489, 10: 462, 11: 429, 12: 532; 58 games, 33.0
  units a game), 1,810 priced and 102 wide (wider than 0.10, kept, marked); outcomes 892 yes, 984 no, 36 "scalar";
  no T-6h quote after its game day; last frozen 2026-12-20. **Exam units: 0** (weeks 13 to 17 have been played
  since 2026-12-01 and none is read, by design). At LEARN's 33 units a game, weeks 13 to 18 (about 96 games) and
  the playoffs (13 games) hold about 3,600 units, against the entry's 2,850 needed and its VOID under 2,000; that is
  only reachable if each played week stays readable (src4's archive path, not deployed).
- **36 LEARN units settled "scalar" are kept but never scored (G2, finding).** 18 of them are priced, not wide units
  (crowd quote held, `hit` null); the scoring script (scripts/backtest-props-gate.mjs) scores only `yes` and `no`, so
  they count as "unsettled" (it does report the count). The freezer keeps only the result word, not Kalshi's settlement
  value, so whether these are the players who did not play (which the entry says are kept and scored as settled) cannot
  be told from the store. Not fixed: props-gate.server.ts is src4's file this round; see the next-round list.
- **Screen everything's five history fields can now be hand-checked live (G4, new read-only route).** sig11 could not
  check the 3-month change, this year's change, the distance below the 1-year high, RSI and the usual swing: no
  read-only route returned the stock's stored history. `?only=audit1&family=sig12&step=closes&s=A,B` (up to 5) now
  returns each stock's history as the tab reads it (the long store's closes and adj_factor when it reaches the newest
  scanned session, else the scan's split-adjusted closes), the scan's day moves, the confirmed spikes, the kept copy's
  row (kv `screen-all-history`, with its day and rule) and the five fields worked out by code that shares nothing
  with the tab's (src/lib/sig12/hand.ts: its own spike rule, its own Wilder RSI). On a migrated database, a stock on
  the long store with a 2-for-1 split and an unconfirmed 4x spike, and a scan-only stock with a recorded 3-for-1
  split: every field the tab keeps equals the hand figure (RSI within 1e-6 points, the rest within 1e-9); the spike is
  named and does not set the high. It also prints the swing worked out from the closes with spikes left out, beside
  the shown swing (the shown one averages the scan's stored day moves, which no spike rule touches): a description,
  so the two can be compared live before anyone proposes a change.
- **Blank-check BUYs can now be counted on the whole Screener, with the records that hold them (G4 and G2, new
  read-only route).** e2e6 found 6 of 20 sampled outside-record BUYs were blank-check listings near $10. Trust shares
  sit near the cash held in trust and creep up with its interest, so an uptrend rule reads a near-flat price as
  strength. `?only=audit1&family=sig12&step=spac` counts, on the newest session, the BUYs whose listed name marks a
  blank-check company and whose close is in the trust band ($9.50 to $12.50); splits them by record status (outside any
  record, recorded but not judged because thin, under a forward record); counts how many moved within 2% over 20
  sessions; counts flat trust-band BUYs the name rule misses; and names which of them the newest Best buys top and pool,
  Opportunities and wide forward records hold. The name rule was written on the listed directory (13,274 rows): it marks
  763 (254 shares, 244 units, 158 warrants, 107 rights), never a fund. Not read live: the route is not deployed.

- **sig11's dollar volume check, live: the $1M and $100k lines hold under either other reading on 199 of 200 rows
  (G4, brief item 2).** The 12-24 session's sample of 200 (80 from the $1B+ scan, 120 from every other listing):
  192 cells equal the dollar volume worked out again from the row's own stored pack, 0 differ, 7 blank by rule, 1
  unread (BETSF, a placeholder close of $0.0001 the site does not show), 0 read on Marketstack's figure. No row has a
  zero-volume print in its 20-session window, so leaving zeros out moves no row (`crossNoZeros` empty). The textbook
  median (the mean of the two middle values, not the upper one) puts one row, AKAN, on the other side of a line; the
  median gap between the two readings is 0 and the largest 21.7%. So sig11's owner question rests on 1 of 200 rows.
- **sig11's × usual words are deployed but not yet on the rows (G4, brief item 2).** At 17:00Z the 12-24 rows still
  carry the words of the build before the deploy: FMFG, KAIKY and TKPHF still say "the price did not move in the 20
  sessions before" (the second calculation reads × usual -1.17, -0.15 and 0.46). The build compares `why` with the
  stored row (screener-every.server.ts writeRows: `why` is in the compared tuple), so the next lap of
  `/api/jobs?screener=build` rewrites them; nothing to fix, to be read after that lap.

## 1. Inventory (rows changed or re-read this round)

| Figure or record | Where | Check this round | Change |
|---|---|---|---|
| 3-month change, this year's change, below the 1-year high, RSI, usual swing | Screen everything | rehearsed on a migrated database: 5 of 5 same | read-only route (live read after deploy) |
| BUY on blank-check listings near trust value | Screener, Opportunities, Best buys pool | corpus of 763 directory names | read-only count (live read after deploy) |
| Props gate LEARN units | props gate record | live export: 1,912 units, counts above | none (owner question) |
| Props gate exam units | props gate record | 0 read (b not frozen) | none (owner question) |
| Props gate "scalar" settlements | props gate record | 36, 18 priced | none (finding; src4's file) |
| Dollar volume and its $1M and $100k lines | Screener rows, every buy record's pool | live 200 rows: 192 same, 0 differ; textbook median moves 1 (AKAN), no zeros 0 | none |
| × usual blank's words | Screener rows | live: old words still stored at 17:00Z | none (next build lap) |

## 2. Break-it checks

| Check | Finding | Status |
|---|---|---|
| A one-session 4x spike inside the year | left out of the high, RSI and changes by both codes | tested |
| A confirmed spike | kept by the hand rule | tested |
| A split inside the year, long store (adj_factor) | figures on today's shares, equal | tested |
| A split inside the year, scan-only stock (recorded split) | equal | tested |
| A stock not scanned on the newest session | no kept row by design; the route says so, no "differs" | tested |
| A kept copy of an older session | the route says so and names no "differs" | coded |
| A shown figure 1e-6 off | named "differs" | tested |
| A fund named "SPAC ... ETF" | never counted | tested |
| A merged company keeping "Acquisition" in its name, far from $10 | not counted | tested |
| A flat near-$10 BUY without a blank-check name | counted apart (`flatUnnamedBuys`) | tested |
| Wilder RSI by hand against the site's indicators.ts | equal on 5 random walks; flat 50; all gains 100; 14 closes not read | tested |
| Props gate exam weeks | never read: nothing writes kv `props-gate-frozen`, no model exists | owner question |
| Props "scalar" settlements | not scored as yes or no | finding |
| Multiple testing | no tested part added | m unchanged; BH unchanged |

## 3. Upgrades, before and after

| # | Gap | What the owner can now trust | Before | After |
|---|---|---|---|---|
| 1 | G4 | Screen everything's RSI, usual swing, 1-year high distance, 3-month and this-year changes can be checked against the stored closes on any stock | sig11: "not hand-checked: no read-only route returns them" | `family=sig12&step=closes`: closes, kept row and hand figures in one call; 5 of 5 fields equal on a migrated database with a split and a spike |
| 2 | G4, G2 | How many Screener BUYs are blank-check trust shares, and whether any buy record or its random-10 pool holds them | a sample of 20 (e2e6: 6 blank-check) | `family=sig12&step=spac`: the whole newest session, by record status and record membership |
| 4 | G4 | The dollar volume behind every buy record's tradable pool is the stored pack's figure, and the median convention moves almost nothing | sig11: column added, not read live | 200 live rows: 0 differ; another median moves 1 row, leaving zeros out 0 |
| 3 | G2, G1 | Why the props gate's exam weeks are not being read, with the counts a decision needs | "nothing writes props-gate-frozen" (src4) | the entry has no freeze date and its model was never built; LEARN 1,912 units by week; exam 0; about 3,600 reachable against 2,850 needed |

Tests: src/lib/sig12/sig12.test.ts through scripts/sig12-suite.test.mjs, 7 tests. No test checks a fix (nothing shown
changes), so none was required to fail first on main; research/sig12/failing-first.log records that main has no
`family=sig12` and no src/lib/sig12/.

## 4. Registrations and scored results

- **Registered: nothing** (no sig12-a.mbox). Both routes describe; nothing a record reads changes. The blank-check
  fix below is proposed, not registered: the count it rests on is not read yet.
- No older entry was re-scored, no verdict or bar moved. BH: unchanged.

## 5. Dry-run routes (integrator, after deploy, inside the window, with the cron secret)

The wiring is one line in src/lib/audit1/audit1.server.ts, a file e2e6 changes this round, so it is a separate patch:
`patches/sig12-audit1.patch` (applies on main and on main plus e2e6's change; checked with `patch --dry-run` on both).
All read-only; nothing is written.

- `GET /api/collect?only=audit1&family=sig12&step=closes&s=AAPL,NVDA,CCL,BRK-B,XOM`: `newest` the newest scanned
  session; `keptCopy.current` true once Screen everything has been opened after the night's scan (else the note
  "the kept copy is of an older session"); for each stock `basis` "long store (close x adj_factor)", about 260 closes,
  `differs` [] and `checks` "same" for ret63, ytd, off52, rsi14 and swing. Expected written first: 0 of 25 differ;
  `spikesLeftOut` empty for these five; `swingFromCloses` within a few hundredths of a point of `swing` (it can differ
  where the scan stored no row for a session, so a stored day move spans two sessions). In the first January sessions
  `ytd` is the move since the 2026-12-31 close.
- `GET /api/collect?only=audit1&family=sig12&step=spac`: `day` the newest Screener session; expected written first:
  `blankNamed` about 250 (the directory's 254 shares, less those without a stored close), `trustBandBuys` between 30
  and 150, `byStatus.outside` the largest part (Marketstack-filled young listings), `flat20` most of `trustBandBuys`,
  `flatUnnamedBuys` a few (a blank-check company not named "Acquisition", e.g. "... Development Corp."),
  `inRecords["best-buys top"].members` empty, `inRecords["best-buys pool"]` and `opportunities` a few at most
  (only liquid, in-record ones), `inRecords["wide-forward"]` the `forward` and `described` ones of the session the
  record was last written for.
- Patch `?s=` limits: more than 5 symbols are cut to 5; `step` anything else answers `{ok:false,error:"step is one of closes, spac"}`.

## 6. Owner questions

1. **Props gate (register 2026-12-02-props-model-gate): the entry says b is fitted on weeks 9 to 12 and frozen before
   any exam week is read, but not when, and the model it stacks was never built.** LEARN: 1,912 units (489, 462, 429,
   532 by week; 1,810 priced). EXAM read so far: 0 of about 5 played weeks; about 3,600 units reachable by the Super
   Bowl against 2,850 needed (VOID under 2,000), if the played weeks stay readable through the archive (src4). Choose
   one: (a) a models round builds the registered model exactly as written (fitted on 2024, checked on 2025), fits and
   freezes b on weeks 9 to 12, and only then are weeks 13 on read, disclosing that the model was built after those
   games were played (their outcomes not read for it); or (b) the gate is closed as not run and the props pick stays
   the crowd's (its own kill rule's outcome) with no exam read. Nothing changes until you say so.
2. **Blank-check BUYs (after the count above is read):** if trust-band blank-check listings are a real share of the
   Screener's BUYs or of a buy record's pool, may a registered amendment, from the next written session (sessions
   already written unchanged), show them as "not read: trades near the cash held in trust" and leave them out of the
   Opportunities and Best buys pools? The expected answer and the corpus would be registered before the change.

## 7. Not verified

- Neither route was read live: the wiring is not on main and not deployed.
- The props "scalar" settlements: whether they are non-playing contracts (Kalshi's settlement value is not stored).
- The new × usual words on the rows: read before the first Screener build lap after sig11's deploy.
- Which line AKAN would cross under the textbook median ($1M or $100k): the audit names the symbol, not the line.
- Brief item 3 (the 12-28 records against sig11's expected answer; e2e6's write counts): the records do not exist
  until about 21:00Z 12-28, and e2e6 is not deployed.
- The read at 16:29:27Z began before the window (see the top).

## 8. For the integrator

- Not touched: any file sig11, models5-r3, e2e6, src4, src3, audit24 or models6 change (checked with
  `git diff --stat refs/remotes/origin/main...origin/builder/<name>` and their worktrees' `git status`), the price
  chart files, changelog.ts, jobs.ts, collect.ts, register.json, test-ledger.ts, package.json, migrations, workflows.
- New: src/lib/sig12/ (hand.ts, checks.server.ts, sig12.test.ts), scripts/sig12-suite.test.mjs, research/sig12/.
- Separate: patches/sig12-audit1.patch (the one-line dispatch and one comment line in audit1.server.ts).

## 9. Ranked next-round list

1. **The first Best buys grade** (12-31 13:03Z run): sig11's `firstRead`; with `step=spac`, whether the 12-22 pool
   (269) holds trust shares, which would lean its base rate and the random-10 placebo toward flat names.
2. **The two sig12 reads live** after the patch deploys: 25 hand figures on five stocks; the blank-check count, then a
   registered amendment (owner question 2) if it is a real share.
3. **sig11's × usual words** after the next Screener build lap (FMFG, KAIKY, TKPHF if sampled again); the dollar
   volume owner question now rests on 1 of 200 rows (AKAN), so it can wait for a second session's sample.
4. **The 12-28 records** against sig11's written expected answer; e2e6's write counts from 12-29.
5. **The props gate**: the owner's answer to question 1; the freezer keeping Kalshi's settlement value so "scalar"
   units can be scored as the entry says (props-gate.server.ts, once src4 has merged).
6. December month-end reads (01-01 00:00Z to 01-04 13:30Z): sig6-on-time and sig5-picks-readiness.

## Skipped as low value

- Building the props model or writing kv `props-gate-frozen`: the entry gives no freeze date and no model exists;
  either would invent what the registered entry left out.
- A registration for the blank-check fix now: the count it would rest on is not read yet.

## Checks

- Related tests (`node scripts/related-tests.mjs` after the rebase onto a76daf36: 215 files, 18 batches of 12 under
  scripts/no-real-fetch.mjs): every batch exits 0, 1,043 tests (a suite file counts once), 0 failing, normally and
  with scripts/clock-ahead.mjs.
- With patches/sig12-audit1.patch applied (then taken off again): audit1.test.ts, ratings2/3/4 tests,
  datacheck2/dividends.test.ts, e2e4.test.ts and sig12.test.ts, 42 tests, 0 failing, both ways.
- `node scripts/narrow-tsc.mjs`: exit 0 (3 changed TypeScript files).
- The personal-information grep on the diff and on the patch: 0 hits.

## Changelog lines

- data: A new check works out Screen everything's 3-month change, this year's change, distance below the 1-year high, RSI and usual swing a second time from a stock's stored closes, so any stock's figures can be compared with the prices they come from.
- data: The dollar volume behind every buy list's $1M a day line was worked out again from the stored prices on 200 rows of the 12-24 session, and every shown figure matched; a plain median would move one of the 200 across the line.
- data: A new check counts the blank-check companies the Screener reads as BUY while their shares trade near the cash held in trust, and says which buy records and comparison pools hold them.
