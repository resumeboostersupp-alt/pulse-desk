# models7: the props gate's model and its one-time freeze (prediction models round 7 of 40, 2026-12-25)

Owner decision 2026-12-25 20:47Z ("Yes on everything"): build the props gate's model as registered (sig12's owner
question 1, option a). Gaps moved: G1 (a registered model that adds volume, game total and injury news the price may
lack, judged on weeks nobody has read) and G2 (the gate's exam weeks can now be read and graded at all).

What was read: this repo; sig12's, src4's and src5's reports and audits (counts only); the nflverse 2024 and 2025
player-week and injury files and the schedules file (github.com, one reader, four files, 2026-12-25 20:54Z, 200 each);
for the LEARN injury lists, the nflverse injuries_2026 file already cached on this machine on 2026-12-05 (weeks 9 to 12
kept, every other row dropped by the script before anything is kept; not printed). No database read, no Kalshi read,
no browser, no refused host, no new host, nothing written to the store, no workflow started.

## The answer

- **The gate now has a model and a way to freeze it (G1, G2).** Register 2026-12-25-models7-props-gate-freeze-trigger
  (21:00Z, its own commit, before the model's code) names the trigger the entry left out: the first deploy of this
  build, one write that fits b on the LEARN units (2026 weeks 9 to 12) only. It discloses that the model was built on
  12-25/26 after weeks 13 to 16 were played and that no exam unit was read, keeps every bar, and leaves part-value
  ("scalar") units out of both sides (the entry is silent on them; the integrator's 21:01Z read found all 36 are
  Cancelled markets settled at a part value, which agrees). Until the write runs, nothing changes: the freezer's exam
  weeks stay closed and the gate reads "running".
- **The model (gate-v1, src/lib/models7/props-model.ts) is the entry's "volume-first player model with the implied team
  total and the injury/teammate-out share-out".** Fitted on nflverse 2024 only (scripts/props-gate-fit.mjs, frozen in
  data/props-gate-model.json and src/lib/models7/params.ts, params hash 4e25164a…21bf): share decay 0.75 a game;
  efficiency prior weights 40 to 160 volume units; volume elasticity to implied points 0.134 for carries and 0.022 for
  targets; share-out rho 0.40 (370 cases); gamma shapes 2.7 to 3.2 for yards, negative binomial sizes 4.7 (RB), 13.5
  (WR) and 10.3 (TE) for receptions. Positions priced: rushing QB and RB; receiving RB, WR and TE.
- **The entry's 2025 check, report only (no rule):** at the player's prior-games median rung, the model's Brier is
  0.2296 rushing (n 1,278), 0.2348 receiving yards (2,897) and 0.2153 receptions (2,983), against 0.25 for the 0.5
  yardstick; log loss 0.649, 0.662 and 0.620 against 0.693. The median rung is reached more than half the time (55%,
  52%, 63%: a tie counts as reaching it), so part of the edge over 0.5 is the base rate. This says the model is a model;
  it says nothing about beating the price, which only the exam weeks decide.
- **No exam unit can be read before the write (the proof the amendment asks for).** (1) The gate's freezer
  (src/lib/props-gate.server.ts, `frozenAt`) opens exam weeks only when kv `props-gate-frozen` holds a string frozenAt
  and a number b; nothing wrote that row before this build and sig12's live export found 0 exam units. (2) The fit
  route's only unit query is `kind = 'props-gate' and detail->>'phase' = 'learn' and detail->>'season' = '2026' and
  detail->>'week' in ('9', '10', '11', '12')`, and every row is checked again with phaseOf (models7.test.ts plants exam
  rows and shows they never enter; the test also records every query). (3) The model reads only games of weeks before
  each unit's week (changing that week's and later box scores changes no chance: tested). (4) The player is identified
  from earlier games only, never from his own week's box score.

## 1. Data inventory

| Data | Where | Read | Window |
|---|---|---|---|
| nflverse stats_player_week 2024, 2025 | github.com release files | once, by hand, kept outside the repo | none (no database) |
| nflverse injuries 2024, 2025 | same | once | none |
| nflverse schedules (closing lines, weekday) | cached 2026-12-05 | fit only | none |
| nflverse injuries 2026, weeks 9-12 | cached 2026-12-05 | weeks 9-12 kept in src/lib/models7/injuries-learn-2026.ts (104 team-weeks, 310 players) | none |
| Gate LEARN units, season box scores, game rows | the site's store | only by the deployed route, run by the integrator | :00-:09 / :30-:39 |

## 2. The routes (integrator, after the first deploy of models7-b, inside a window, with the cron secret)

Wiring: one block in src/routes/api/jobs.ts, which models6-r2 changes this round, so it is a separate patch
(`patches/models7-jobs.patch`). Both routes answer 409 outside the database window.

- DRY: `GET /api/jobs?mode=models7-gate-freeze&dry=1` (stores nothing). Prints `ok: true, mode: "dry", wrote: false`,
  `b` (0 to 0.5), `n` (expected about 1,792), `priced`, `offByReason`, `gameTerm {on, off}`, `shareOutUnits`,
  `ownOut`, `leftOut {wide, noQuote, partValue, unsettled, notLearn}` (expected wide 102, partValue 36 of which 18 are
  priced, notLearn 0), `byWeek`, `byStat`, `learnInSample` (in-sample Brier of crowd and stack on the fitted units: a
  description, not the gate's test), `paramsHash` 4e25164a8ebe849ff5d0b7c0f7c0316c6126765d33bdbeb7df8f13e1574d21bf,
  `hash` (64 hex), `storedBefore: null`. Run it twice: `b` and `hash` must repeat.
- WRITE: `GET /api/jobs?mode=models7-gate-freeze&write=1`. Prints the same fields with `wrote: true` and `frozenAt`;
  `hash` equals the dry run's if the store did not change between them. It writes kv `props-gate-frozen`
  `{ frozenAt, b, version: "gate-v1", registerId, amendment, paramsHash, hash, n, priced }` once. Called again it
  answers 409 `ok: false, refused: "already frozen: kv props-gate-frozen exists and is never rewritten"` with the
  stored row, after one kv read and no unit read.
- AFTER the write: save the answer to a file and run `node scripts/props-gate-fit.mjs --record <file>`; it refuses on a
  params-hash mismatch and writes b, frozenAt, n and the hash into data/props-gate-model.json (commit that file). The
  next collector run's props-gate step then reads exam weeks (note "props-gate N units frozen" without "(exam weeks
  closed ...)").
- Expected answers, written before any route ran: n about 1,792; priced 70% to 90%; game term on under 30%; b in
  [0, 0.2], about 4 in 10 exactly 0; the gate expected not to pass.

## 3. Break-it checks

| Check | Finding | Status |
|---|---|---|
| An exam row in the store before the freeze | never selected, never counted | tested |
| A part-value unit | left out, counted as partValue | tested |
| A wide quote | left out, counted | tested |
| A second write | refused after one kv read; row unchanged | tested |
| Two writes racing | insert on conflict do nothing; the loser answers refused | coded |
| Week-of and later box scores changed | no chance moves | tested |
| A Thursday game with a teammate listed out | share-out off | tested |
| A game row rewritten after T-6h | game term off | tested |
| A player listed out himself | 0.02, fixed | tested |
| Fewer than 3 games for his team | off, stacked = crowd | tested |
| A name not matched | off, counted | tested |
| A dispersion on the search's edge | none (all within 2.7 to 13.5) | tested |
| nflverse team codes LA, WAS | mapped to LAR, WSH | tested |
| Multiple testing | procedural amendment, no tested part added | m unchanged; BH unchanged |

## 4. Upgrades, before and after

| # | Gap | What the owner can now trust | Before | After |
|---|---|---|---|---|
| 1 | G1, G2 | The props gate can be judged at all: its model exists, is frozen once on practice weeks, and opens the exam weeks | entry with no freeze trigger, no model, 0 exam units readable | registered trigger, gate-v1 fitted on 2024, dry and write routes |
| 2 | G1 | The model is a working player model before it meets the price | none | 2025 check: Brier 0.230 / 0.235 / 0.215 against 0.25 (report only) |
| 3 | G2 | Part-value units are never scored as a miss or a hit | counted as unsettled, undecided | left out of both sides by a registered rule |

Tests (scripts/no-real-fetch.mjs loaded, under nice): src/lib/models7/models7.test.ts, 11 tests, run through
scripts/models7-suite.test.mjs: 11/0 normal and 1/0 for the suite in both modes. Related batches: test-ledger, test-figures,
test-list, m6-register-fdr, exam-ledger, verdict-words, models-regression, related-tests-lib 82/0; audit21/23/24,
lists1, evidence, model-upgrade 70/0; props-gate, src4 and src5 suites, props-tests-scripts, nfl-model,
nfl-season.server 28/0; the 15 other files the related-tests script names for the new files 152/0; each batch both
normally and clock-ahead. narrow-tsc exit 0 (2026-12-26, at a machine load of about 90 to 140). The jobs wiring is a patch and
is not in that typecheck. Personal-information grep: 0 hits. Nothing shown changes, so no test had to fail first.

## 5. Not verified

- The routes have not run on the deployed server: n, priced, the game-term share, b and the hash are expected, not seen.
- Name matching between Kalshi's player names and the season file's is tested on fixtures only; `offByReason` on the
  dry run is the check.
- Exam scoring is not wired: scripts/backtest-props-gate.mjs still passes no stacked, shuffled or lagged chance to
  decideGate, so the gate stays "running" (correctly) until a round wires the frozen model to the exam units (it needs
  the exam weeks' injury report, read after the freeze).
- The 2026 injury lists come from a 2026-12-05 copy of nflverse's file; nflverse does not change past weeks' final
  reports as a rule, but that was not re-checked.

## 6. Skipped as low value

- Snaps as an input: the entry allows them, the stats carry the volume; adding a term would be a choice made late.
- models5-check and wx-ens-v1's first rows (brief item 4): their rows are written from 12-26 00Z, outside this round.

## 7. Next round, ranked

1. Wire exam scoring (G1/G2): scripts/backtest-props-gate.mjs computes each exam unit's stacked chance with the frozen
   params and b, placebo (2) and (3) inputs as the amendment defines them, from the exam weeks' injury report read
   after the freeze; decided only at the Super Bowl.
2. After the write: check the freezer reads exam weeks within its 100-candle cap and the archive path (src4) for weeks
   13 and 14, before Kalshi archives them.
3. models5-check (oursInj2 rows from 12-26 00Z) and wx-ens-v1's first rows (models6's item 2).

## Changelog lines

- model: The props test that asks whether a volume, game-total and injury model beats Kalshi's price now has its model, fitted on 2024 and frozen once on the practice weeks, so the weeks no one has read can finally be graded.
- data: Props units that Kalshi cancelled and settled at a part value are left out of both the fit and the test, so they can never count as a hit or a miss.
