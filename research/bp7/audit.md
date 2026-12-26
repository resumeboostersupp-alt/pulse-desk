# bp7 audit: beat the price, round 7 of 40 (2026-12-26), focus G1

Notes: `research/bp7/sequential.md` (item 1: maths, rules, null simulation), `research/bp7/news-timing.md`
(item 2: the timing measurement and the 12-26 Brown/Perine case). Scripts: `scripts/bp7-sequential-sim.mjs`,
`research/bp7/news_timing.py`. Code: `src/lib/bp7/`. Tests: `src/lib/bp7/bp7.test.ts` (15, via
`scripts/bp7-suite.test.mjs`).

## What is new since bp6

- New owner decisions (12-26 evening): lever 1 (sequential designs for new entries, built here) and lever 3 (Props
  role-news timing, built here); the props gate's blinding of Props outcomes until it decides (after the Super Bowl)
  now limits lever 1 for Props (below).
- New data: the 12-26 22:30Z export (algo1's, 100,536 rows) holds the first Saturday slate with props-role-v1,
  props-book-v1/v2 and props-inj-late2 rows on the same games, and the CIN at IND game named in the brief (Chase
  Brown out, Samaje Perine's book). No new Props or Weather row was graded since bp6 (no verdict can move).
- New checks no earlier round ran: the scored Props row's distance from kickoff, the day-to-day follow of our chance
  after a price move, the paired sportsbook series' step moves, the report copy's age at each write, and the role
  version's reading of a Questionable starter.
- Unchanged since bp6 and not repeated: the scoreboard's Brier tables (no new graded Props row), the NBM reader
  (bp6's; off limits), the btc15 quote counts (bp6's item 2).

## Live readouts

Read 12-26 23:30:26-29Z inside the window (read-only routes, cron secret; `date -u` before each call):

| Route | Readout |
|---|---|
| bp-scoreboard | Props 3,596 first rows on 15 due days: ours 0.2173, price 0.2089, gap +0.0085 (t 2.58); Weather 1,057 on 27 days: 0.1223 vs 0.0992, gap +0.0232 (t 4.80); Climate 30: 0.1189 vs 0.0640. Waiting for a grade: Props 918, Weather 90, Economy 17. Unchanged since algo1's 22:30Z read (no new graded row). |
| bp2-check | props-role-v1 stamped and spoke on 32 Props rows on 12-26 (25 changed by 0.005+, share-out spoke on 2), ratio p10 0.855, p50 0.995, p90 1.197, look-ahead 0. |
| bp7-check | not deployed yet. |

## Milestone

**No registered challenger beats our current chance yet.** None has reached its judge date: the earliest Weather
challengers judge 2027-03-01 to 03-15, every Props challenger after the props gate decides (2027-02-16 on). This
round adds no registration. From now on a new entry may use the sequential design, so a real gain can be shown at an
interim checkpoint (Weather, Bitcoin 15-minute and Economy rows: yes; Props: not before the gate decides).

## Upgrades (each with before and after; gap moved)

1. **The register's sequential design (G1, lever 1).** Before: every entry is read once, on one date; a strong gain
   waits for it, and reading early with the usual t >= 2 bar would pass a true null 5.8% of the time at 4 looks
   (7.8% on the register's own clustered statistic). After: a new entry may carry a `sequential` field (checkpoints,
   planned rows, one-sided level, O'Brien-Fleming or Pocock spending), hashed at registration; the judge reads it only
   at its checkpoints and refuses an early or out-of-order look, a look after a pass, a changed design, or an existing
   entry. Simulated false-pass rate under the null: 0.0250 at 4 looks (OBF, normal statistic), 0.0246 to 0.0261 on the
   register's clustered statistic; at a true gain the verdict comes at 83% of the planned information on average with
   the same power as one fixed look (0.792 against 0.789). What the owner can now trust: a new test can be read early
   without making a lucky streak look like proof.
2. **Benjamini-Hochberg across the register takes sequential verdicts (G1).** Before: the whole-register correction
   knew only fixed entries' p (or p = 1). After: each final sequential verdict enters with its stagewise-ordering p
   (at most the level exactly when it passed), a running entry stays out like any unjudged entry, and with no
   sequential entry the generated results file is unchanged (tested). What the owner can now trust: an early pass
   still has to survive every other idea tried.
3. **Where Props actually loses: the scored row is three days out (G1, new reading).** Before: "Props loses on late
   news" (focus note). After: the first crowd row per contract (the row the scores use) is written a median 70.8 h
   before kickoff (10th percentile 26.6 h); 4 of 858 come after inactives. Day to day, the price moved 5c or more on
   263 of 6,045 consecutive daily pairs and our chance followed (2c the same way) on 1. What the owner can now trust:
   the Props gap is news our chance never reads, not news it reads late; work goes to reading it.
4. **Questionable starters are treated as playing (G1, new weakness).** Before: not measured. After, the 12-26 case:
   the stored report (read 19:25Z) had Chase Brown Questionable; Kalshi never listed a Brown contract; Perine's 50+ and
   60+ rushing were 0.44 and 0.49 against ours 0.162 and 0.144; props-role-v1 handed him no share (it counts Out and
   Doubtful only) and moved him down (recent below season share). Ranked first for the next round with a
   history-first plan (below).
5. **Every Props row says which news it predates (G1/G4, data).** Before: no row said whether its chance could know
   the newest official post. After: each Props crowd row stores newsAt, newsKind, oursNewsStale (ours after
   inactives), reportNewsStale (the report copy older than the newest injuries-file rewrite) and newsWhy. What the
   owner can now trust: a later read can split every Props cell by "made before the news" from the row itself.
6. **A write right after inactives and after each newer report copy (G1, lever 3).** Before: no stored row of ours
   existed between inactives and kickoff (props-inj-late2: 142 of 142 rows before inactives); the paired sportsbook
   series stops 2 h before kickoff. After: the crowd step keeps each Props row once 85 to 10 minutes before kickoff
   and once a UTC day after a newer report copy (store only, kind props-news, a record never graded), with ours, the
   injury and role versions and the price. What the owner can now trust: from the next slate, how far the price moves
   across inactives while ours stays put is read forward (`mode=bp7-check`, field across), instead of guessed.
7. **The Props page marks projections shown after inactives (G1 meaning).** Before: a projection shown 80 minutes
   before kickoff looked like any other. After: it carries "inactives not read" with the reason on hover. One short
   line, only on those rows. What the owner can now trust: a game-day projection that cannot know who sits is labelled.
8. **A read-only check for the round (G4).** `mode=bp7-check`: the news rows by slot and day, the price's and our
   chance's move across inactives, the Props rows' news flags by day; prices and our chances only, no settlement.

Deliberately skipped as low value: a faster re-read of the injuries file after its 07:00Z rewrite (the scored rows are
written at the first crowd run of a UTC day or a contract's first listing, so a fresher copy would change no scored
row; the stale flag now records the copy's age instead); a new inactives host (owner question, source rules).

## Registrations

None. No chance-changing version was built: the Questionable-aware role version needs its sit rate measured on stored
history first (next round), and an inactives version has no allowed source. Expected answers: not applicable.

## Check routes and switches (after deploy, inside a window)

- `/api/jobs?mode=bp7-check` (cron secret): before the next slate, `news` empty, `across` rows 0, `flags` shows the
  Props rows written since the deploy with `flagged` equal to `rows`, `oursStale` 0 except rows of contracts first
  listed within 90 minutes of kickoff, `reportStale` counting rows written after 07:00Z with a copy read before it.
  After the 12-27 1 pm ET games (kickoff 18:00Z): `news` gains `inactives` rows written 16:35-17:50Z (one per open
  Props contract of those games) and `report|2026-12-27` rows from the first crowd run after the morning re-read;
  `across.meanAbsOursMove` 0 (ours reads no news), `across.meanAbsPriceMove` the first forward figure.
- No switch: the writes are store only and need none.

## Owner questions

1. Props entries cannot be read before the props gate decides (after the Super Bowl), so a sequential Props entry's
   first checkpoint is 2027-02-17 at the earliest. Allow interim sequential checkpoints on Props cells that use no exam
   unit (for example only the rows written after inactives), or keep every Props read after the gate? (Default: keep.)
2. An inactives source: the league's own game-day inactives list is the only official one; reading it would be a new
   host under the source rules (docs, terms, robots once, pacer, dry route). Look into it? (No action taken.)

## What is not verified

- Nothing of this round has run on the deployed server: no props-news row exists yet; the first are due on the 12-27
  slate if the patch is deployed before about 16:30Z.
- The news-timing figures are from one export (12-26 22:30Z), offline; the Saturday slate is the only one with all
  the challengers stamped.
- The inactives time is the NFL rule (90 minutes before kickoff), not a stored post time; the injuries file's 07:00Z
  rewrite is the release asset time nflverse-injury notes give, not re-checked this round.
- The Props page line was checked by test and type check only, not seen in a browser (the Props tab reads Kalshi from
  the server, refused from this machine).

## Re-ranked weaknesses (G1 first)

1. **Questionable starters read as playing** (new, rank 1): the 12-26 Perine rows lose 0.28 to 0.35 of chance to the
   price; every version of ours gives a Questionable teammate's share to no one.
2. **Our chance reads no news at all** (re-ranked from "late news"): 1 of 263 daily price moves followed.
3. **Props role blindness** (algo1 rank 1, unchanged): rows with the price 0.12+ above ours lose 28.9 of the group's
   30.6 Brier; props-role-v1 is the registered try (judged after the gate).
4. **No inactives source** (new): nothing of ours can know game-day outs; flagged now, not fixed.
5. **Props proof blinded until after the Super Bowl** (new constraint): lever 1 cannot speed Props this season.
6. Weather centre miss (1.72 F against the price's 1.28 F): nbm-centre-v1 waits for bp6's reader and the switch.
7. Registered challengers that cannot be judged because they do not write (algo1 rank 3).
8. Props grading stuck on 164 rows (algo1 rank 4).
9. Props over-spread (calibration; registered recalibrations).
10. Props written 48-120 h before the close (algo1 rank 8): now explained by the scored row's timing (item 3).

## Ranked next round

1. **The Questionable sit rate, history first** (G1): from the stored season record and nflverse's weekly injuries
   (both on allowed hosts, already read), the share of Questionable (and Doubtful) players with no line that week, by
   position and practice status, on held-out weeks; if it is stable on both halves, register props-role-q-v1 (role v1
   handing a Questionable teammate's share times that rate) with its expected answer first, sequential design with the
   first checkpoint after the props gate decides.
2. **First forward reading across inactives** (G1): `mode=bp7-check` after the 12-27 and 12-28 slates: rows written,
   the price's mean move across inactives against ours (0).
3. **A first sequential registration where proof can come early** (G1): a Weather or Bitcoin 15-minute challenger
   that a models or algo round proposes, with checkpoints from January.
4. **Owner answers 1 and 2** (Props interim checkpoints; an inactives source).
5. Milestone line again (no judge date before 2027-02-16).

## Changelog lines

- feature: New tests can now be registered with checkpoints fixed in advance and a spending rule (O'Brien-Fleming type), so a real gain can be shown at an early checkpoint while the chance of a false pass stays at 2.5%; a look before its date or a changed design is refused, and early passes still go through the whole-register correction.
- data: Every Props row now records which official news it was made before (game-day inactives, the daily injury-file update), and the Props rows are also kept once right after inactives and after each newer injury report, so how far the price moves across the news can be measured.
- feature: Props projections shown after the game's inactives are posted now say "inactives not read", because the projection cannot know who sits.
