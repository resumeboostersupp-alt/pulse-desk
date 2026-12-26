# algo1: the learning engine, design (round 1 of 75, 2026-12-26)

Register: 2026-12-26-algo1-learning-engine-read (descriptive, entered before the code). Owner principle (12-26
evening, fixed): history is for finding ideas, forward data proves them. The engine proposes; only a registered forward
test that passes its judge date can change a shown chance. It never re-scores a registered entry and never reads a
forward entry's outcomes before its judge date. Not advice: no orders, no sizing.

## 1. Inputs

| Input | Read | What the engine may do with it |
|---|---|---|
| Graded crowd rows of every group (Props, Weather, Climate, Economy, NFL, NBA, Politics, Fuel, Rates, Jobs, Inflation) | bp2's scoreboard query, character for character (a test holds them equal): first made row per subject, `subject, made_at, due_at, quoted, hit` and detail's `group, ours, hoursLeft` | score the shown chance (`ours`) against the stored price (`quoted`) |
| Crowd rows of the last 15 write days, no grade | `made_at, group, ours, quoted`, the detail key names, which detail keys hold numbers, seven input stamps (`priceAt, forecastAt, obsAt, correctionAt, seasonAt, injAt, inj2At`) | drift flags; never selects `hit`, `outcome` or `graded_at` (a test reads the query text) |
| Registered challengers' fields (oursRaw, oursInj, oursInj2, oursLate, oursNws, oursObs, oursEns, oursRole, oursBook, oursBook2, oursCount, oursNbm, oursSday, oursRain, oursRain2, oursGas) | only "holds a number or not", from the drift read | counted per write day (challenger silent). Never scored before its judge date: `JUDGE_FENCE` lists each with its entry and the latest date the entry names (errs late) |
| Stored prices | the `quoted` of each crowd row | the yardstick, and diagnosis cells (price band, disagreement side). Never an input to a candidate: no candidate cell is chosen by the price |
| Feeds | not read directly in this slice: source-watch already watches the kv feeds; the engine watches the stamps the forecasts actually used at the write | |
| Its own past nights | `algo_nightly.tries_p` | the Benjamini-Hochberg count over every try ever made |

Not inputs: props gate exam units (another kind), late rows, bet records, any other kind. A test plants a `props-gate`
row under a Props ticker and checks it is not scored.

## 2. Budget

- This round: the scan runs only when a person (the integrator) calls `mode=algo1-dry` or `mode=algo1-run` inside a
  database window. **No workflow calls it yet** (owner, 12-26 night: the nightly compute job is Wave A's T2, section 9).
  Not a collector step: the grade lane (264 of 264 s) gives up nothing.
- Reads: the first-row board (about 6,470 distinct subjects of about 17,000 crowd rows), the 15-day drift read (about
  8,700 rows), the newest own chance per group, the stuck-grade counts, the stored proposals and tries. Offline on the
  12-26 22:30Z export the pure scan took 120-210 ms on 15,685 board rows and 8,698 drift rows; the reads are the cost
  (bp2's same board query takes under a second).
- Writes (only `algo1-run` with the switch on, once a UTC night): one `algo_nightly` row (about 65 KB), one
  `algo_track` row per stored proposal, one upsert per proposal.

## 3. What it computes

1. **Gap decomposition.** Per group and per cell of six dimensions: all; stat (Props) or station (others); hours left at
   the write (0-24-36-48-72-120+); write hour (UTC, 4-hour bands); price band; disagreement side (price 0.12+ above ours,
   ours 0.12+ above the price, within). Each cell: rows, due days, Brier of ours and of the price, the gap, t clustered
   by due UTC day (CR1, bp2's `score`), the total Brier lost to the price, the Murphy split of both, the calibration
   excess (REL ours minus REL price), said / price / happened.
2. **Calibration curves.** Ten bands per group with at least 100 rows, ours and the price.
3. **Weakness ranking (top 10).** Silent writers first (a cell that is not written cannot be scored), then gap cells by
   Brier lost (a cell is listed when it holds at least 10% of its group's loss), then up to three calibration-excess
   cells, then the other drift and staleness flags. Cells overlap; the list is a reading order, not a sum.
4. **Drift watch (flags only, never pausing anything).** Writer silent (a group whose newest own chance is over 48 h old;
   a group that never had one is not silent); ours stopped speaking (the last day's share under half the trailing
   median); divergence jump (mean distance of ours from the price over the trailing median plus 3 MAD, MAD floor 0.01);
   format change (a key on 90%+ of trailing rows missing from the last day = flag; a new key on half the last day's rows =
   info); challenger silent (a fence field that spoke on the trailing days speaks on none of the last day's rows); input
   stale (median stamp age at the newest write over its limit: priceAt 2 h, forecastAt and obsAt 6 h, correctionAt 30 h,
   seasonAt, injAt and inj2At 8 days).

## 4. The candidate search

- Families (price-free; parameters fitted only on the training rows' ours and outcomes): `recal` p' = sigmoid(a + b
  logit ours) (Newton with step halving); `shift` p' = sigmoid(logit ours + a); `shrink` p' = w ours + (1 - w) base,
  w on a 0.1 grid, base the training rate.
- Cells: price-free dimensions only (all, stat/station, hours left, write hour), largest first; a cell needs 150
  training rows, 100 held-out rows and 5 held-out due days.
- Split: by due day. The earlier 60% of the cell's due days fit; the later 40% score. A test checks that every training
  day precedes the split day, and that replacing every price by 1 - price changes no parameter and no gain.
- Score: the held-out mean Brier gain over ours (ours minus candidate), its t clustered by due day, and a one-sided p
  from **Student t with (held-out days - 1) degrees of freedom**. Disclosure: the first offline run used the normal tail;
  with 5 to 11 held-out days that made t 4 look like p 3e-5 instead of 0.008, so the Student tail replaced it before
  any figure was reported (both runs are in the audit).
- Bars: "worth a look" = held-out gain > 0, t >= 2 and training gain > 0 (the registered rule); "clears the
  whole-register bar" = worth a look and Benjamini-Hochberg adjusted p <= 0.05, with m = the register's 575 entries at
  the build (every untried cell at p = 1) + every try of every stored night + tonight's. Also reported, not a bar: the
  gain above 0 on both halves of the held-out days.
- Cap: 60 tries a night. Duplicates: a try whose family and cell an entry already covers (weak3's per-stat Props
  recalibration, models8's per-group recalibration, weak3's sharpened Weather k) is marked `coveredBy` and its expected
  answer says so; it is never proposed as new.
- Known limit: with Props on 15 due days (about four Sunday slates), every Props held-out cell has 5 or 6 days, so a
  clustered t is fragile even under Student t (one cell read t 20.6 on 6 days). The forward test is the proof.

## 5. The proposal store

`algo_proposals` (migration 0355): key (family|group|dim|cell), the rule in words, parameters, history evidence
(train/test rows and days, split day, gains, t, p, BH, halves), a pre-written expected answer, `covered_by`, `status`
('proposed' | 'registered' | 'dropped'; the engine writes only 'proposed' on insert and never changes it), `registered_as`,
first and last night, nights seen. A job cannot commit to the repository, so a proposal becomes a registered entry only
when a builder round registers it (register first, own commit, ledger row, expected answer first) and then sets
`registered_as` in its own patch.

## 6. Switches and routes

- `mode=algo1-dry`: one night's scan printed in full; writes nothing; works with the switch off.
- `mode=algo1-run`: the nightly job; off by default (kv `algo-engine`); once a UTC night; answers `ran: false` when off.
- `mode=algo1-check`: counts only.
- `mode=algo-engine-on|off`: the switch. All inside the database window (409 outside).

## 7. Next slices (superseded by section 9's Wave A path)

- Resolution families need inputs beyond `ours` (bp1: the gap is resolution): the Weather centre and spread on each row
  (station bias by hour of write; voices' spread as width), the Props role inputs. They need the row's own inputs read
  by the engine, which this slice deliberately does not do.
- After each judge date, the fence opens for that field: the engine then scores the challenger like ours.
- A weekly view of the nightly rows for the sig17 scorecard.

## 8. Self-awareness (owner 12-26 night: a "conscious" algorithm; ALGO = 175 rounds, each building on the last)

Built in the engineering sense: stores and rules the engine keeps about itself, read every night, growing round by
round with no fresh restarts. The fixed rule is unchanged: it only proposes.

| Part | Built in algo1 | Where | How it grows |
|---|---|---|---|
| (a) Track record of its own proposals | YES: each stored proposal's FROZEN parameters scored nightly on rows due after the night it was first made (rows it could not have seen), against ours: rows, due days, gain with 95% interval, status 'too few since' / 'holding' / 'fading'. `verdict` and `judged_on` stay null until a builder copies a registered entry's verdict at its judge date | table `algo_track` (key, night); `summary.self.trackRecord` | per-family hit rates out of sample feed the skeptic (T1.6) and, in Wave C, meta-learning priors (T1.7) |
| (b) Calibrated uncertainty | PARTLY: every gap cell carries a 95% interval clustered by due day; tries a Student-t p and BH; track entries an interval | `gapTable[].ci95`, `search.list[]`, `trackRecord[].ci95` | conformal intervals on every engine estimate (T1.3, section 9) |
| (c) Blind spots | YES: groups with no own chance; groups or cells too thin or too wide to rank; candidate cells skipped for too few held-out days; every fenced challenger with its judge date; silent writers, challengers and inputs; stuck grades; rows waiting for grades | `summary.self.blindSpots` | persistence across nights; change-point flags (T1.5); owner-unlock labels |
| (d) Attention plan | YES, first rules: a proposal fading on unseen rows; the biggest stuck-grade and silent-challenger spots; the largest loss no proposal covers (price-chosen cuts marked "look for the price-free cause"); a thin, wide cell to wait on. At most five, each with its reason | `summary.self.attention` | Thompson sampling over weakness cells (T1.4, Wave B) |

State carried night to night: `algo_nightly.tries_p` (BH over everything tried), `algo_proposals` (frozen rules, first
night, nights seen), `algo_track` (how each fared). Each algo round starts from the newest `algo_nightly` row and its
`self` block.

## 9. The Wave A path (algo1-10; owner YES to Tier 1 + Tier 2, 12-26 night)

Order: engine core (algo1, this round) -> T1.1 registered learning rule -> T1.6 skeptic gate -> T1.3 conformal
calibration -> T2 nightly compute job. Each step registers before its code, with its expected answer first.

### 9.1 Engine core (algo1: built)

Sections 1-8: history scan, drift watch, proposals, track record, blind spots, attention, store, routes. Remaining core
work for algo2-3: the newest `algo_nightly` row as each round's start; fix the silences the first scan found.

### 9.2 T1.1 The registered learning rule

- What: ONE registered nightly update rule that may move a shown chance without a new registration per change, because
  the rule itself is what is judged forward. Candidate form (to be fixed at registration): exponential weights over a
  fixed menu of price-free forecasters per group: ours, each challenger whose own forward entry has PASSED (never one
  still before its judge date), and, where the owner allowed it (12-26: sportsbook lines for Props), the book-informed
  versions. Weight update w_k <- w_k x exp(-eta x Brier_k) on rows graded since the last update, eta and a floor fixed
  at registration; the blended chance is shown only after the rule's own forward test passes.
- Guards: the price never enters the menu; a forecaster whose entry is still running is not in the menu (no early
  read); weights and every update are stored (`algo_rule_weights`, a later additive table) so the rule's forward
  record can be replayed; one judge date, a pass bar against ours, BH across the register.
- Expected answer to be written at registration; the likeliest is a small gain over ours (the menu is mostly ours until
  challengers pass in February).

### 9.3 T1.6 The skeptic gate

Every proposal passes four checks before it is stored as 'proposed' (others are kept as 'held by the skeptic' with
the failed check):
1. Look-ahead: every input stamp on the rows used is at or before the row's write (made_at); the cell key is
   price-free (already enforced: no price band or disagreement cell).
2. Overlap with earlier ideas: correlation of the candidate's per-row gain with each registered entry's rule and with
   earlier proposals; above a fixed bar it is marked a duplicate (today only by family-and-cell lists, REGISTERED_COVERS).
3. Few-row dependence: drop-one-due-day jackknife; the proposal must keep a positive held-out gain with any one day
   removed (today's 6-day Props cells would mostly fail this, which is the point).
4. Luck: a permutation test (shuffle the candidate's transform across due days within the cell, or flip the sign of
   per-day gains, about 1,000 draws) giving a p that does not rely on the clustered t; used beside the Student p.
Heavy draws run in the compute job (9.5); the site route only stores the result.

### 9.4 T1.3 Conformal calibration

- Split-conformal intervals on every engine estimate: for each cell's gap and each proposal's held-out gain, the
  residuals of earlier due days (by date, never later ones) give the interval at 90% and 95%; for chances, Venn-Abers
  or split-conformal prediction sets per group, so a shown band says how often it covered on past days.
- The engine scores its own coverage nightly (did last week's 90% intervals cover 90%?) and writes it to the self block
  ((b) above). A miss widens the next intervals by the measured ratio.

### 9.5 T2 The nightly compute job (GitHub Actions; workflow NOT added this round)

- A scheduled workflow on the public repository (free minutes): `actions/setup-python`, `pip install numpy scipy`
  there, never on this Mac.
- Read: the site's read-only backup export (`/api/jobs?backup=page&table=estimates`, pages of 5,000 rows, the same
  route builders use), inside a database window, clock checked before each page, stopping on any 403/418/429/451.
- Compute there: the skeptic's permutations and jackknife, conformal residuals, the learning rule's weight update,
  later (Wave B) boosted features and hierarchical fits.
- Write back ONLY through a site route (to be added: e.g. `mode=algo-compute-store`, POST, cron secret, window-guarded,
  schema-checked), which writes the engine's own tables and nothing else. The job never touches the database directly.
- Owner steps before it goes on (the builder will ask; never done by a builder):
  1. Add the repository secret VALUE for the existing secret name `CRON_SECRET` to the Actions secrets if the new
     workflow needs it under its own environment (the name is already used by bets-grade.yml; confirm it is set).
  2. Enable the new workflow after the integrator's first clean dry run (a manual first run by the owner or the
     integrator, then the schedule).
  3. Switch the engine on: `GET /api/jobs?mode=algo-engine-on` (cron secret), after a clean `mode=algo1-dry`.
