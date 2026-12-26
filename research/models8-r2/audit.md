# models8 (round of 2026-12-26): the props gate's exam reader and the Weather challengers' write time

Prediction models round 8 of 40 (focus 2026-12-25: G1 beat the price, G2 records graded right). This folder is
`models8-r2` because `research/models8/` already holds an earlier round of the same name (2026-12-23). Not advice; no
orders, no sizing.

What was read: this repo; the kv `props-gate-frozen` row's fields as the integrator's write printed them; nflverse's
`injuries_2026` file (github.com release, one request, 2026-12-26 07:37:16Z, 200, after the freeze at 07:31:08.511Z);
three read-only routes in the 08:00Z window (`mode=models5-check` 08:00:15Z, `mode=models6-check` 08:00:21Z,
`mode=src4-check&dry=1` 08:00:22Z) and the gate's export (`/api/collect?only=props-gate-export`, 08:03:31Z, LEARN units
only: no exam unit existed yet). No Kalshi read, no browser, no refused host, no new host, nothing written to the store,
no workflow started.

## The answer

- **The props gate's exam weeks can now be scored the registered way, and nothing is scored early (G1, G2).** Register
  2026-12-26-models8-props-gate-exam-reader (07:37Z, its own commit, before any exam input was read) fixes the choices
  the 12-25 amendment left in one sentence each. The new reader (`src/lib/props-exam/exam.ts`) builds every exam unit's
  stacked chance from the frozen b (0.06768) and the frozen model (gate-v1, params hash 4e25164a...), the 200
  placebo (2) chances from a same-position teammate's inputs with a fixed seed, and the placebo (3) chance from inputs
  one week older. Its real chance is the freeze's own (a test checks it equals models7's `priceUnit` unit by unit).
  `mode=models8-exam-check` prints counts and one hash only: no Brier, no yes or no count, no verdict. The gate is still
  decided only after the Super Bowl.
- **The exam weeks' injury report was read only after the freeze.** nflverse's file, read 6 minutes after the freeze,
  gives weeks 13 to 15: 25, 26 and 27 team-weeks with 74, 61 and 68 players listed Out or Doubtful (committed
  append-only in `src/lib/props-exam/injuries-exam-2026.ts`). Week 16 is in the file but still being played, so its
  units wait ("injury report not read") until a later read adds it. The same copy's weeks 9 to 12 match models7's frozen
  LEARN lists except for two name spellings of two defensive players the model never reads (checked, not written).
- **The two price-free Weather challengers were silent on every 12-26 row; now they are not (G1).** At the 12-26 00Z
  ledger, wx-nws-v1 spoke on 0 of 42 Weather rows and wx-ens-v1 on 0 of 42. The reason stored on the rows is "board
  read after the write" (60 rows since 12-25 for each). The write time was stamped before a fresh read of the Weather
  board, so every challenger saw its own board as read after the write. The board's forward voices were all there:
  models6-check shows the shifted NBM and HRRR stored for 12-26 at all 7 stations. Register
  2026-12-26-models8-weather-challengers-write-time (08:02Z, before the fix) makes the write stamp its time after the
  board read. No formula, cell, pass rule or date changes. The 12-26 rows stay silent (they cannot be rewritten). The
  first ledger after the deploy should carry both challengers.
- **The freezer reads the exam weeks in time, at its current pace (G2, brief item 2).** LEARN took 6,881 candle reads
  for 1,912 units (3.6 a unit) over 19 days (12-02 to 12-20, 53 to 123 units a day): one turn every 6 hours with 100
  candles is about 110 units a day. Weeks 13 to 16 (about 1,900 units) take about 17 days, so they finish about 01-12 to
  01-14. Kalshi's archive cutoff was 2026-11-11 on 12-25 (src3), about 44 days behind, so week 13 is archived about 01-16
  to 01-20. The freezer works one stat at a time (rushing, then receiving yards, then receptions) and starts each turn
  again with rushing. So week 13's receptions events come last, about 01-12 to 01-16, close to the cutoff. Any event
  archived by then is read through src4's archive path (switch on since 12-25 19:31Z; at most 6 archived events a run),
  so no unit is lost, only slowed. Exam weeks 13 to 18 plus the playoffs come to about 3,300 units. At about 110 a day,
  52 days of capacity remain before the decision date, so the freezer should reach the 2,850-unit line before the Super
  Bowl. At 08:00Z no exam unit was frozen yet (src4-check: 174 events done, all LEARN; 1,912 learn units). The first
  exam turn is due within 6 hours of the freeze.

## 1. Live readouts (08:00Z window)

| Read | Figure | Expected (models5 / models6) | Status |
|---|---|---|---|
| models5-check, Props rows 12-26 (00Z ledger) | 369 rows, oursInj2 on 354 (96%), oursInj 0, v2Only 354, differ 0 | v2 near rows, v1 near 0, differ 0 | HIT. "Agrees where both speak" cannot be read yet: no row carries both (12-25: v1 422, v2 27, none on the same row) |
| models5-check, late rows | props-inj-late2, slot 12-25 (Christmas games): 73 rows, 20 changed, 0 graded; props-inj-late absent | late2 from the first game day after deploy; v1 absent by its rule | HIT (written a day before the 12-27 board the brief named) |
| models5-check, Props season copy 12-26 | 369 rows, all from the database, week 16, max age 13.8 h | fromDatabase = rows, maxAgeH under about 20 | HIT |
| models5-check, recalibration rows since 12-24 06Z | rec 402, recyds 423, rush 206, graded 0 | growing, graded after game days | as expected |
| models5-check, Weather 12-26 | 42 rows: nws 0, ens 0, obs 36, trail 42 | ens about 40 a day with oursEns on the about-00Z rows | MISS: both silent, "board read after the write" (fixed here, item 2) |
| models5-check, Weather silent reasons | ens: board read after the write 60, no nbm figure stored 24; nws: board read after the write 60 | Boston and Miami reasons for nws | the Boston/Miami reason is hidden behind the timing fault on every row |
| models6-check, forward log 12-26 | crowd 7, nws 7, nbm 7, hrrr 7, shifted 14 | shifted at all 7 stations from 12-25 17Z | HIT |
| src4-check | events done 174 (0 with zero players), units learn 1,912, exam 0, archive switch on, b frozen 0.06768 | exam 0 until the first turn after the freeze | as expected |
| gate export 08:03Z | 1,912 LEARN units, 6,881 candle reads (3.6 a unit), 0 event-candle rungs | | pace basis for item 2 |

Not reachable this round: the 12-27 board's `props-inj-late2` rows after about 16:10Z (the round ends before then).

## 2. What was built

### 2a. The exam reader (register 2026-12-26-models8-props-gate-exam-reader)

- `src/lib/props-exam/exam.ts` (pure). For each exam unit (phase exam or extension) it sets a state. "Left out" covers
  wide quote, no quote, part value and unsettled; each is counted and never scored, as the 12-25 amendment says.
  "Waiting" means the week's injury report is not read yet. "Built" means the three chances below exist.
  - stacked = `stacked(crowd, gate-v1, b)`. The player is identified from games before the week, and the inputs come
    from games before the week. The game term comes from the site's own row written before T-6h, and the share-out
    applies only to Sunday games. A unit the model cannot price keeps the crowd.
  - shuffled: the pool is the other players of the position whose latest team is the unit's team and who had a carry
    or a target in its last two games, priced by gate-v1 at this stat. Each run draws one of them uniformly, with
    mulberry32 seeded from sha256(subject|run). The draw uses the partner's inputs at this unit's rung, game term and
    crowd. An empty pool means no shuffled chances, and the unit is left out of placebo (2) only.
  - lagged: games before week - 1, the week - 1 injury list (week 12 from models7's lists) and the team's previous
    game row if it was written before this unit's T-6h. The crowd is used where the lagged model cannot price.
  - `chancesHash` covers every unit's state and chances, never an outcome. `readyToDecide` is false while any unit
    waits. `forDecision` hands decideGate's shape to the later decision step.
- `src/lib/props-exam/check.server.ts` with `GET /api/jobs?mode=models8-exam-check` (database window only, store only).
- `scripts/props-exam-injuries.mjs` writes the exam weeks' lists, append-only. It refuses a copy read before the
  freeze and reports a changed copy of a kept week without writing it.

### 2b. The Weather challengers' write time (register 2026-12-26-models8-weather-challengers-write-time)

`src/lib/ledger.server.ts` collectCrowd now reads the Weather board once, before `writeAt` is stamped. The loop is
unchanged and every challenger still checks its inputs against the same `writeAt`. weak4's wx-obs-v1 and both Props
injury versions use the same stamp, which now falls a few seconds later (disclosed in the entry).

## 3. Break-it checks

| Check | Finding | Status |
|---|---|---|
| Lag reads the unit's own week | the placebo (3) test fails | tested (break-it run) |
| The pool includes the player himself | the placebo (2) test fails | tested |
| One seed for every run | the placebo (2) test fails | tested |
| A week with no report is priced anyway | the states test and the route test fail | tested |
| The hash rounds chances to 0.1 | the hash test fails (a millionth of a chance with no partner moves it) | tested; the first version of the test missed it, fixed |
| Rewriting week 13 and later box scores | none of the three chances moves | tested |
| A yes turned no | the hash does not move | tested |
| The route's answer joins a chance to an outcome | no Brier, log loss, "yes" or "no" anywhere in it | tested |
| The route writes | no insert, update, delete or truncate among its queries | tested |
| Another model's params hash in the frozen row | refused | tested |
| The write-time fix reverted (main's ledger.server.ts) | the source-order test fails | tested (failing first) |

## 4. Upgrades, before and after

| # | Gap | Kind | What the owner can now trust | Before | After |
|---|---|---|---|---|---|
| 1 | G1, G2 | model | The props test's exam weeks get the frozen model's chance and both placebo chances, built the registered way, and nothing is scored before the Super Bowl | `backtest-props-gate.mjs` passes null for all three chances, so the gate could never be judged | every exam unit's stacked, 200 shuffled and lagged chances; a read-only check with counts and a repeatable hash |
| 2 | G1 | fix | The two price-free Weather challengers keep a forward record on every ledger, not only when the board happens to be cached | 12-26: wx-nws-v1 0 of 42 rows, wx-ens-v1 0 of 42 ("board read after the write") | the stamp follows the board read; expected at least 80% of the about-00Z rows from the first ledger after the deploy |
| 3 | G2, G4 | data | The exam weeks' injury lists cannot change after they are first read | no exam-week list | weeks 13 to 15 read after the freeze, kept append-only; LEARN lists re-checked (2 spellings, no content change) |

Tests (scripts/no-real-fetch.mjs loaded, under nice; every batch normally and clock-ahead, 0 failures):
props-exam.test.ts 11 tests (13 with the two suite runners and the write-time test). Related batches by
`node scripts/related-tests.mjs --why`: register and ledger tests 144; models3 to 7, the gate, route policy, jobs
health, runs 90; jobs.ts importers 184; ledger.server.ts importers 135 and 103. `node scripts/narrow-tsc.mjs`: exit 0
(7 files). The personal-information grep: 0 hits.

## 5. Check routes (integrator, after the deploy, inside a window, with the cron secret)

1. `GET /api/jobs?mode=models8-exam-check` (read only). It should print `ok: true`, `frozen` {b 0.06767989503959435,
   n 1792, hash b7a466ed...}, `gate` "running: decided only after the Super Bowl (2027-02-16T10:00:00.000Z) ...",
   `injuryReport.examWeeksRead` [13, 14, 15], and `units` (0 until the freezer's first exam turn, then about 100 more a
   day). It also prints `byWeek` and `byStat`. `built`, `priced` and `offByReason` should show 85% to 95% of built units
   priced. `gameTerm.on` should be under 5%, and `placeboShuffle.withPartners` 75% to 90% of priced units, with
   rushing QBs most often without a partner. `placeboLag.units` should equal `built`. Under `bySource`, `live` covers
   every unit until about mid-January. Under `events`, done, empty and archive are counted by week. `freezer.lastTurn`
   is within 6 h. `freezer.readsPerUnitByPhase` should show learn at about 3.6, and `freezer.notes` should read
   "props-gate N units frozen, M candles read". `hash` is 64 hex. Read it twice in one window: the hash must repeat
   unless a turn added units. `everyUnitsWeekRead` turns false when week 16 units appear and true again after the week 16
   read (next round).
2. `GET /api/jobs?mode=models5-check` after the 12-27 00Z ledger: `weather.byDay` 2026-12-27 `nws` and `ens` at least
   80% of `rows`, and `weather.silent` without new "board read after the write" (the old rows keep theirs).

## 6. Owner questions

None new (0). Pace, archive timing and both fixes need no decision.

## 7. Not verified

- The reader has not run on the deployed server, and no exam unit existed at 08:00Z. Its counts, coverage and hash
  are expected, not seen.
- The Weather fix's effect is expected from the code path. It will be seen on the first ledger after the deploy.
- The 12-27 `props-inj-late2` rows (after about 16:10Z) were not reachable this round.
- The pace projection rests on LEARN's 3.6 reads a unit, about 110 units a day and src3's 12-25 cutoff reading
  (2026-11-11). The freezer's notes on the reader show the real exam pace.
- Week 16's injury report is in nflverse's file but was not kept (the week is still being played). Weeks 17 and 18 and
  the playoffs need later reads, after each week's last game.

## 8. Skipped as low value

- Changing the freezer's stat-by-stat order to oldest-week-first: the archive path already keeps late events readable,
  so the order changes only speed, and it would touch the gate's collector.
- A page line for the exam reader: the gate's page already says "running", and a count adds words without a decision.

## 9. Next round, ranked

1. (G2) After the deploy, read `models8-exam-check` twice in one window (the hash must repeat), then daily. After week
   16's last game (12-29), run `node scripts/props-exam-injuries.mjs --csv <fresh copy> --read-at <ISO> --weeks 16` and
   commit. Do the same for weeks 17 and 18 and the playoffs.
2. (G1) The 12-27 00Z ledger: both Weather challengers speak (this round's expected answer), then wx-nws-v1's real
   Boston and Miami reasons. After about 16:10Z on 12-27, the `props-inj-late2` rows.
3. (G2) Around 01-10, compare the reader's events and bySource with the archive cutoff, and catch week 13's
   receptions before or through the archive.
4. (G2) The decision step for after the Super Bowl: a write-once route that runs decideGate on `forDecision`, guarded
   by `readyToDecide`, and keeps the verdict in one kv row.

## Changelog lines

- model: The props test that asks whether our volume and injury model beats Kalshi's price now builds, for every week it has not seen, the frozen model's chance and both placebo checks the registered way, and a read-only check counts them without scoring anything before the Super Bowl.
- fix: The two price-free Weather forecasts being tested against the price (the Weather Service-centred one and the three-voice average) no longer go silent when the daily write reads the forecast board fresh, so their records fill on every ledger.
- data: The injury lists for the props test's exam weeks were read only after its model was frozen and are kept append-only, so what the model saw for weeks 13 to 15 can never change later.
