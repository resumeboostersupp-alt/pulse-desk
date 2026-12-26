# bp3: beat the price, round 3 of 30 (2026-12-26)

Owner decisions 2026-12-26 ("Yes to everything", bp1's questions): sportsbook lines MAY feed our own Props chance as new
registered versions; game-line implied team points are allowed; each round reports the milestone "a registered
challenger beats our current chance". This round turns the first two into registered Props challengers, written beside
ours at the daily crowd write from inputs the site already stores. No new host, no new request, no migration, no
schedule, no price read into any chance. Not advice: no orders, no sizing.

## Live readout (read-only routes, cron secret, inside the :30-:39 window, 2026-12-26 15:30:35-15:30:48Z)

`/api/jobs?mode=bp-scoreboard` (bp2's route, deployed): first crowd row per contract, graded, 0 < price < 1, t by due day.

| Group | Rows | Due days | Ours | Price | Gap (95% CI) | t | REL ours / price | RES ours / price |
|---|---|---|---|---|---|---|---|---|
| Props | 3,596 | 15 | 0.2173 | 0.2089 | +0.0085 [+0.0020, +0.0150] | 2.58 | 0.0028 / 0.0030 | 0.0299 / 0.0383 |
| Weather | 1,057 | 27 | 0.1223 | 0.0992 | +0.0232 [+0.0137, +0.0326] | 4.80 | 0.0020 / 0.0006 | 0.0170 / 0.0383 |
| Climate | 30 | 2 | 0.1189 | 0.0640 | +0.0548 | 3.82 | | |

Waiting for a grade: Props 889, Weather 48, Economy 17. Props receptions 734 rows: +0.0176 (t 2.39), REL 0.0163 against the
price's 0.0022 (the shape fault props-count-v1 goes after). Props rows where ours is 0.12 or more below the price: 443,
94.5% of the gap (said 0.307, price 0.511, happened 0.533). `mode=bp2-check`: props-role-v1 has stamped 0 rows so far
(deployed after today's 00:08Z write; first rows at the 12-27 00:08Z write).

## Milestone

**No registered challenger beats our current chance yet.** None has reached its judge date (the earliest Props and
Weather challenger reads are 2027-01-12 and 2027-01-20; the main ones 2027-02-15 to 02-28) and none was read early.
This round adds three more, judged on or after 2027-02-16.

## Upgrades

### 1. props-book-v1 and props-book-v2: our Props chance informed by the stored sportsbook line (registered, written forward)

What the owner can now trust: from the next daily write, every Props row carries, beside our own chance, the chance
our model gives once it is re-centred on the sportsbook's line for that player, so in February we can say from a
registered forward record whether the sportsbook line makes our Props chance better.

- Inputs, all stored: the props-book collector's pairs (`estimates` kind `props-book`, register
  2026-12-02-props-sportsbook-line: Bovada's two-way price at exactly the player's near-even Kalshi rung minus a half,
  power-method margin removed, 2 to 36 h before kickoff) and the ledger's game line rows (`kind game`, `slot line`,
  homeImplied / awayImplied). The reader (src/lib/bp3/inputs.server.ts) selects only the pair's book fields (ticker,
  threshold, book, bookAt); the pair's Kalshi bid, ask and mid are never selected (a test reads the query text).
- Rule (frozen in src/lib/bp3/params.ts): the player's own past games are scaled by s, and ours is moved on the log-odds
  scale by what that does to propChance with the stored calibration (the weak4 / props-role-v1 mechanism; s = 1 gives
  ours exactly). Book source: s solves recal(propChance(h x s, Tn)) = the sportsbook chance by bisection on [0.4, 2.5].
  Game source (no pair): s = (implied team points / 22.17) ^ gamma with gate-v1's frozen elasticities (0.134 carries,
  0.022 targets; the copies are tested equal to data/props-gate-model.json's).
- **v2 (registered second, before any code of it):** while writing v1's tests I found v1's anchor is not exact:
  propChance's counted term jumps when scaled games cross the rung, and the bisection lands on the jump. On synthetic
  anchors from the committed season record (research/bp3/anchor-check.mts: 446 histories, no price, no outcome) v1 misses
  the sportsbook's chance on the pair's own rung by a median 0.006, 90th percentile 0.066, at most 0.239 (receptions:
  integer games cross together). v2 adds one log-odds correction, delta = logit(pb) - logit(f(s, Tn)), so the anchor is
  exact. v1 is not withdrawn: both are written and both are judged as registered (two cells in the whole-register BH).
- Before / after, on bp1's 12-26 14:00Z export replayed through the new code (research/bp3/replay.mts; counts and moves
  only, no outcome, the committed season record, so a replay and not what each write saw):

| | Before | After (replay of 4,629 last Props rows) |
|---|---|---|
| Rows with a sportsbook-informed chance | 0 | 605 book source (13%), 1,247 game source; 2,617 silent for want of either (see not verified: the replay undercounts game lines) |
| How far the book moves ours (book source) | | median 0.059, 90th percentile 0.221; 67% move 0.02 or more |
| How far the game line moves ours | | median 0.0005, 90th percentile 0.032 |
| v2 minus v1 on book rows | | median 0.017, 90th percentile 0.101; within 0.01 on 46% |

  The book moves ours a lot (bp1: the price is far from ours on 29% of rows), the game line hardly at all.
- Coverage before the registration (counts only, research/bp3/coverage.py on the same export): of 4,629 Props tickers'
  last rows, 619 had a stored pair for the same player, stat and game read before the write, 666 more only after, 3,344
  never; the newest pair was a median 1.0 h old at the write.
- Cost: 600 board rows in 0.16 s for both versions after one season index per write (1.2 s before that change).

### 2. props-count-v1: a count model for receptions (registered, written forward)

What the owner can now trust: receptions, where our chance is worst calibrated (said 0.13, happened 0.34; said 0.66,
happened 0.48), now carry a price-free count chance beside ours, so the February read says whether the shape was the
fault.

- gate-v1's frozen player model (src/lib/models7/props-model.ts and params.ts, imported read-only; its kv, b and exam
  untouched): recency-weighted share of team targets x team targets a game x the game term x catches a target shrunk to
  the position's mean, through a negative binomial tail with the position's dispersion. Receptions rows only; RB, WR,
  TE; silent when the player himself is listed Out or Doubtful or on reserve, under 3 games for the team, or if the gate's
  figure hash ever differs from the registered one.
- Before / after (same replay, no injury report): 926 of 943 receptions last rows speak; |oursCount - ours| median
  0.076, 90th percentile 0.206; 84% move 0.02 or more.

### 3. The counts route `mode=bp3-check`

Read only, inside the window: rows by write day, by source (book / game), v1 and v2 spoke, ratio held, silent reasons,
the ratio's spread; receptions rows for props-count-v1. Counts only: it selects no hit, outcome or grade (tested).

## Registrations (bp3-a, two commits, each alone with its test-ledger rows, before the code)

1. **2026-12-26-bp3-props-book-forward** (15:07Z). props-book-v1 vs ours; primary cell the book-source units. PASSES with
   >= 400 units on >= 8 due days, mean d > 0 at t >= 2, both halves > 0, whole-register BH adjusted p <= 0.05.
   EXPECTED: mean d +0.004 to +0.015, t 1.5 to 3.5, 300 to 700 units; **DID NOT PASS at the BH bar or TOO FEW TO TELL**;
   game cell |d| < 0.001; against the price a tie within 0.003 (reported on the book cell only after
   2026-12-02-props-sportsbook-line is decided, since its units overlap).
2. **2026-12-26-bp3-props-count-forward** (15:07Z). props-count-v1 vs ours on receptions. PASSES with >= 600 units on
   >= 8 due days, same bar. EXPECTED: mean d -0.004 to +0.012 (centre +0.004), t under 2; **DID NOT PASS or TOO FEW TO
   TELL**; its REL below ours'.
3. **2026-12-26-bp3-props-book-v2-forward** (15:14Z). props-book-v2 vs ours, same cell and bar as v1. EXPECTED: mean d
   +0.005 to +0.016, t 1.5 to 3.5; **DID NOT PASS or TOO FEW TO TELL**; v2 within 0.01 of v1 on about 85% of units
   (the replay since says 46%: the expected figure was written before the replay and stands as written).

All three: judged once on or after 2027-02-16 and only after the props gate decides. **Gate interplay written into the
entries:** the gate's kill clause says that if it fails no other model of player history, volume or injuries is judged
on its exam weeks (2026 week 13 to the Super Bowl); if it applies, these entries are judged instead on units due
2027-09-01 to the end of 2027 week 8, everything frozen. (bp2's props-role-v1 has the same exposure and no such clause:
owner question 1.)

## Check routes (after deploy, inside a window)

- `/api/jobs?mode=bp3-check` after the 12-27 00:08Z write: `book[0]` for day 2026-12-27 with rows about 300 to 600,
  `book` (book source) about 5% to 20% of rows on a game day (pairs exist only 2 to 36 h before kickoff), `game` most of
  the rest, `spoke2` = the book count plus the game count, `held` under 5% of book rows; `count[0].spoke` most of the
  receptions rows; silent reasons led by "no sportsbook line or game line stored" on days with no game line yet.
- `/api/jobs?mode=bp-scoreboard&group=Props`: unchanged by this round (Props n >= 3,596, gap about +0.008).
- `/api/jobs?mode=bp2-check`: props-role-v1 stamped = rows from 12-27 (unchanged by this round).

## Tests and checks

- src/lib/bp3/bp3.test.ts (in scripts/bp3-suite.test.mjs): 13 tests: v1 brackets the sportsbook chance (within the
  counted term's step), v2 is exact (also when the ratio is held, also on integer catches), other rungs move in order,
  no pair stamped after the write or older than 48 h, the newest pair wins, the game source (league points give ours
  exactly; a later row unused; the side found by team), silences, the reader selects book fields only and the counts
  route no outcome, the game-term copies equal gate-v1's, props-count equals gate-v1's modelChance directly, its
  silences and share-out, the store reader on an in-memory Postgres, the ledger wiring (both spreads, both caught).
- Related tests: see the hand-back report (run in small batches under nice, normally and clock-ahead).
- narrow-tsc: exit 0. The personal-information grep: 0 hits.
- Break-it checks: see the hand-back report.

## Owner questions

1. **The props gate's kill clause.** If the gate fails (its own expected answer), it bars judging "any other model of
   player history, volume or injuries" on 2026 week 13 to the Super Bowl. bp3's entries move to 2027 weeks 1-8 in that
   case; bp2's props-role-v1 and the earlier injury versions (weak4, models3, models5) say nothing. Is the clause meant
   that widely (then those entries wait until autumn 2027), or only for models built like the gate?
2. **More sportsbook lines at no extra request.** The props-book collector already receives every Bovada player line in
   the same response but stores only the ones that exactly match a near-even Kalshi rung (28% of Props tickers ever,
   13% before the write). Storing the rest (same request, a new estimates kind, no new host) would let a later version
   cover most rows. Yes or no?
3. If a book-informed version passes, should it replace the shown Props chance (labelled "informed by a sportsbook
   line") or sit beside it?

## Not verified

- Nothing ran on the deployed server: the first oursBook / oursBook2 / oursCount rows come at the 12-27 00:08Z write.
- Game-line coverage live: the game ledger rows are rewritten until an hour before kickoff, so the export holds only
  each row's last version, often stamped after the crowd row; the replay therefore counts few game-source rows. At the
  live write the row then stored is used.
- props-count-v1 in the replay had no injury report (kv) and used the season record as it stands now.
- v1's anchor error is measured on synthetic anchors, not on the stored pairs' real rungs.
- No outcome of any row was read for this round's figures; the coverage and replay scripts select no hit, outcome or grade.

## Deliberately skipped (low value this round)

- Widening the props-book collector to store unpaired lines: a collector change and an owner question (2) first.
- A late (pre-kickoff) book-informed row: the registered unit is the last daily crowd row; a later row would need its
  own unit and entry.

## Ranked next round (bp4)

1. Read `mode=bp3-check` on the 12-27 and 12-28 writes: both book versions and the count model speak where expected;
   fix any silence (plumbing only, no outcome).
2. If owner question 2 is yes: store the unpaired sportsbook lines (no new request) and register props-book-v3 on them;
   expected to lift the book cell from about 13% to most rows, the only way the book cell reaches a BH-surviving size
   this season.
3. Weather settlement-day write (owner YES 12-26 item 3) to run the registered sig-13 / s4 tests.
4. Store Kalshi's 15-minute Bitcoin quote on each btc15 row (owner YES item 4) so the 12-13 comparison can pair.
5. NOAA NBM station text (owner YES item 5, new host: docs, terms and robots once, the pacer, a dry route first).
6. Climate's own chance, silent since 11-29: find the writer's fault (failing test first).
7. The 01-12 current-record Props read and the 01-20 obs-trail read as registered.

## Changelog lines

- model: Props lines now carry, beside our own chance, a version re-centred on the sportsbook line the site already stores (or, without one, on the game line's implied team points), written forward and judged against our own chance after the Super Bowl, so we will know whether sportsbook lines make our Props chance better.
- model: Props receptions now carry a count-shaped chance from the props model's frozen figures beside our own, written forward and judged after the Super Bowl, to test whether the shape of our receptions chance is why it trails the price.
