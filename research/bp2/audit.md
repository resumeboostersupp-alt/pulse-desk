# bp2: beat the price, round 2 of 30 (2026-12-26)

Focus gap: G1 (our own chances against the exchange price). Plan: research/bp1/audit.md section 7, ranks 1 and 2.
Not advice: no orders, no sizing. Our chance never reads the price, sportsbook lines or game-line points.

## What was read

| Read | When (UTC) | Notes |
|---|---|---|
| `GET /api/jobs?mode=models5-check` (cron secret, read only) | 2026-12-26 14:30:26 (window :30-:39; clock checked right before) | counts only: Props rows by write day, season copy, injury versions |
| bp1's 12-26 14:00Z export of the estimates table (kept outside the repo by bp1) | offline | only to prove the new scoreboard gives bp1's figures; ours and the price only |
| The committed season file (src/lib/nfl-season.ts), **weeks 12 and earlier only**, and the committed LEARN injury lists (weeks 9-12) | offline | the disclosure check below; every week-13+ game is dropped before anything is read (exam weeks) |

Not done: no outside host, no refused host, no browser, nothing written to the store, no workflow started. No forward
challenger's outcome was read; no props gate exam unit, exam injury list or week-13+ box score was read. No oursRole
row exists yet; no role figure has been computed on any graded row.

## Live readout (14:30:26Z)

Props crowd rows by write day: 12-24 537 (season copy week 15, from the database), 12-25 497 (week 16), 12-26 388
(week 16, at most 17.8 h old). The stored injury report reaches the writer: inj-props-v2 speaks on 373 of 388 rows
written 12-26 (v1 on 0, as models5 predicted). props-role-v1 reads the same report and season copy, so its
share-out term will have a report on the next ledger. Late rows: props-inj-late2 slot 12-25, 73 rows, 20 changed,
0 graded.

## Upgrades

### 1. A read-only scoreboard: ours against the price in one call (bp1 rank 2; G1, G4)

What the owner can now do: see where our own chance stands against the price, per product, stat, station, hours
left and disagreement, from one read-only call each round, with the same figures the audits print.

- `GET /api/jobs?mode=bp-scoreboard[&group=Props]` (src/lib/bp2/scoreboard.ts, scoreboard.server.ts; register
  2026-12-26-bp2-scoreboard-read). Reads the crowd rows only, and only subject, made_at, due_at, quoted, hit and
  detail's group, ours and hoursLeft: never a forward challenger's field and never another kind (a test checks the
  query text and that a props-gate row under a Props ticker is not counted).
- Before: each round exported the whole table (bp1: 20 pages, 98,187 rows, about 86 MB, 85 s inside a window) and ran
  a Python script. After: one query of the first crowd row per contract (6,399 rows on the 12-26 export) and the
  scoring in about 75 ms.
- Evidence (same rows, bp1's 12-26 export): every headline cell equals inventory.py's to the printed digit.

| | rows | ours | price | gap [95%] | t | REL ours / price | RES ours / price | encompassing bO (SE) |
|---|---|---|---|---|---|---|---|---|
| Props | 3,596 | 0.2173 | 0.2089 | +0.0085 | 2.58 | 0.0028 / 0.0030 | 0.0299 / 0.0383 | 0.161 (0.169) |
| Weather | 1,051 | 0.1229 | 0.0997 | +0.0232 | 4.78 | 0.0025 / 0.0006 | 0.0168 / 0.0378 | 0.018 (0.086) |

  Halves, stat and station cuts, hours-left and price bands and the disagreement sizes match too; bp1's 2b shares
  come out the same (Props: price 0.12+ above ours 443 rows, 94.5% of the gap; ours 0.12+ above 590, 3.4%; within
  2,563, 2.1%. Weather 57.8% / 35.5% / 6.7%). First rows waiting for a grade: Props 886, Weather 54, Economy 17.
- Tests: a fixture of 505 rows whose figures were frozen from inventory.py (headline, encompassing, halves, cuts,
  disagreement), on the pure function and through an in-memory Postgres.

### 2. props-role-v1: the Props chance gets the player's role, price-free (bp1 rank 1; G1)

What the owner can now trust: from the next ledger on, every Props row stores, beside our own chance, a version that
knows when a player's recent share of his team's carries or targets has grown or a same-position teammate is out,
so the registered test can say on 2027-02-16 whether role news closes part of the gap.

- src/lib/bp2/props-role.ts (frozen figures in src/lib/bp2/params.ts), written by the daily crowd write
  (ledger.server.ts collectCrowd) as detail.oursRole, roleV, roleWhy, roleRatio, roleSeason, roleRecent, roleOut and
  roleAt. Computed before the two injury versions in the same block, so a failure of either never silences it.
- Rule (as registered): S = season share of the team's carries (rushing) or targets (receiving yards, receptions);
  R = the same over his last 3 games for the team; share-out = 0.40 x the recent share of same-position teammates of
  the team's last 2 games listed Out or Doubtful (report narrowed per team, inj-props-v2's rule) or on reserve, split
  by recent share; E = 0.5 R + 0.5 S + share-out; r = E / S held to [0.6, 1.6]; our chance moved on the log-odds
  scale by what scaling his past games by r does to propChance (weak4's mechanism). r = 1 gives exactly ours.
  Silent with a reason: no own chance, under 3 games for the team, no volume, player not matched, or the player
  himself listed out (left to the injury versions).
- Before: no Props row carries a role signal (bp1: 98% of repeat rows identical; the loss sits where the price sees a
  bigger role). After: every Props crowd row carries oursRole or the reason it is silent.
- Snap share is NOT in it: the stored season record has no snap counts (owner question 1).

Disclosure check on the gate's LEARN weeks (research/bp2/learn-check.mjs, output research/bp2/learn-check.json;
weeks 5-12 predicted from earlier weeks only; players who played that week; mean absolute error; descriptive, no
price, run AFTER the registration and changing no figure):

| stat | rows | share MAE season / role | stat MAE season mean / role | share-out rows: share MAE season / role | r >= 1.1: actual / mean | r <= 0.9: actual / mean |
|---|---|---|---|---|---|---|
| rushing yards | 455 | 0.1181 / **0.1119** | 22.91 / **22.59** | 17: 0.2075 / **0.1735** | 1.25 (103) | 1.22 (45) |
| receiving yards | 1,586 | **0.0518** / 0.0528 | **19.59** / 19.82 | 99: **0.0542** / 0.0570 | 1.45 (311) | 1.11 (199) |
| receptions | 1,586 | **0.0518** / 0.0528 | **1.43** / 1.45 | 99: **0.0542** / 0.0570 | 1.28 (312) | 1.05 (199) |

Reading: for backs the role ratio predicts the next game's carries and yards better than the season share; for
receivers it ranks the direction right (players it moves up beat their mean by 45%, those it moves down by 11%) but
its size is too large by absolute error. This agrees with the registered expected answer (no pass on all rows; any
gain small). r moved by 2% or more on 77% of rows (2,786 of 3,627), was held at the clamp on 0.7% (26), and the
share-out spoke on 11% of weeks 9-12 rows (215 of 1,914): inside the registered expectations (55-85%, under 5%,
10-30%). The "played that week" filter flatters every actual-over-mean figure (players who sat are absent).

## Registrations (bp2-a, entered before the code)

1. **2026-12-26-bp2-props-role-forward** (forward; judged once on or after 2027-02-16). Unit: the last Props crowd
   row per ticker with ours and oursRole, made before its due time, graded, due before 2027-02-16. d = (ours - y)^2 -
   (oursRole - y)^2; t clustered by due UTC day. PASSES with >= 2,000 units on >= 10 due days, mean d > 0, t >= 2.0,
   both halves > 0 and whole-register BH adjusted p <= 0.05. Secondary cell (no verdict): units where the price is
   0.12+ above ours (the price selects the cell only).
   EXPECTED ANSWER: DID NOT PASS, or TOO FEW TO TELL under 2,000 units (about 1,500-2,800 units on 10-18 due days);
   mean d -0.001 to +0.003 (t under 2); secondary cell gain 0.003-0.010 (t under 2); oursRole differs from ours by
   0.005+ on 55-85% of units; ratio held on under 5%; share-out on 10-30%.
2. **2026-12-26-bp2-scoreboard-read** (descriptive). EXPECTED ANSWER: on bp1's rows it gives bp1's figures to the
   fourth decimal (it did: upgrade 1); later reads differ only by rows graded since.

## Check routes (after deploy, inside a window, cron secret)

- `mode=bp-scoreboard`: ok true, registerId 2026-12-26-bp2-scoreboard-read, firstRows about 6,500 to 7,500, ms under
  3,000; groups.Props.all.n at least 3,596 with brierOurs about 0.217 and brierPrice about 0.209 (gap +0.006 to
  +0.011), groups.Weather.all.n at least 1,051 (gap +0.02 to +0.03); waiting.Props falls as the 12-25 to 12-29 games
  grade. `&group=Weather` prints only Weather.
- `mode=bp2-check` after the next 00:08Z ledger: byDay's newest day with stamped = rows (every Props row has roleV),
  spoke 70-95% of rows, changed 55-85% of rows, shareOut 5-30%, held under 5%, noReport 0; silent led by "fewer than
  3 games for the team" and "own listing: left to the injury versions"; ratio p10 about 0.85, p50 about 1.0, p90
  about 1.2; lookAhead 0. A day with stamped 0 after the deploy means the writer failed (the injury versions'
  counts in models5-check tell a kv or season failure from a role failure).
- Outside a window both answer 409 "outside the database window".

## Break-it checks (each made a test fail, then reverted)

w set to 1 (2 fail); roleFields dropped from the ledger row (1 fail); the scoreboard keeping the last row instead of
the first (1 fail); the CR1 factor removed (2 fail); a reserve-list teammate ignored by the share-out (1 fail).

## Owner questions

1. **Snap counts for props-role-v2.** The season job (nfl-season.yml on a GitHub runner) reads nflverse's release
   files; nflverse also publishes weekly snap counts on the same host. Adding that file to the season job would let
   a registered v2 use snap share (the best early sign of a promotion). Yes or no? (No change to this Mac; one more
   file per daily job run.)
2. bp1's questions 1 (sportsbook lines as an input to our Props chance) and 2 (game-line implied team points in a
   price-free "ours") are still open; props-role-v1 uses neither.
3. bp1's question 6 (the track's milestone): is "a registered challenger beats our current chance" the milestone to
   report each round, given that a register-surviving "beats the price" is out of reach this season?

## Not verified

- Nothing here ran on the deployed server: the routes and the writer have not run live; the first oursRole rows
  come from the first 00:08Z ledger after the deploy.
- The LEARN-week check measures volume and yards, not Brier against a rung; it says nothing about the price.
- Players listed out by name spellings that differ between the report and the season record are missed by the
  share-out (the same matching as the injury versions).
- A teammate RETURNING from injury is not handled (his share is not taken back from the player who filled in).
- The scoreboard's cost on the live table was not timed (the 12-26 export suggests about 6,400 first rows).

## Deliberately skipped (low value this round)

- A leave-one-day-out blend in the scoreboard: it reads the price into a chance and bp1 showed it gains nothing.
- A late (pre-kickoff) props-role write: the daily write's last row before kickoff is already the unit; a second
  writer would duplicate models3/models5's late paths without a registered need.

## Ranked next round (bp3)

1. **Receptions shape** (bp1 rank 3): plan the refit read on current-record rows (on or after 01-12) and register
   props-count-v1 (negative binomial on targets x catch rate) as a forward challenger vs ours; expected answer first.
2. Read bp2-check on the first two ledgers after the deploy (plumbing: stamped = rows, spoke 70-95%).
3. If owner question 1 is yes: snap counts in the season job, then props-role-v2 registered with snap share.
4. bp1 rank 4-5 checks (props-inj-late2 on game days; Weather challengers at 80%+ of rows) through the scoreboard and
   models5-check.
5. bp1 rank 9: the Climate chance silent since 11-29 (failing test first).

## Changelog lines

- feature: A read-only scoreboard now shows in one call where our own chance stands against the exchange price for every product, with the same figures as the full audits (by stat, station, hours before the close and how far we disagree), so each round reads it instead of exporting the whole table.
- model: Every Props row now also stores a version of our chance that knows the player's recent share of his team's carries or targets and the share of a teammate listed out, without reading any price, so a registered test on 2027-02-16 can say whether role news closes part of the gap to the price.
