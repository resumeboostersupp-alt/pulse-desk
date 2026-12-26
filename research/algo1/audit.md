# algo1: the learning engine, round 1 of 75 (2026-12-26)

Focus: G1 (beat the price) and G4 (data and formulas correct end to end). Round shape (owner, fixed): weakness scan
first, upgrades only on the top-ranked weaknesses, re-ranked list handed on. Design: research/algo1/design.md.
Register: 2026-12-26-algo1-learning-engine-read (descriptive, entered 22:11Z before the engine's code, algo1-a).
Not advice: no orders, no sizing. The engine proposes only; nothing here changes a shown chance.

## What is new since the last related round (bp5, 12-26 ~19:05Z; bp1's full export 12-26 14:00Z)

| Item | New? | Evidence |
|---|---|---|
| Graded rows | Weather +6 (1,051 to 1,057); Props +0 (3,596; 911 first rows waiting, due 12-27 on); Climate +0 | bp-scoreboard 22:30:20Z |
| Challenger rows written since bp2-bp5 deployed | first rows: props-role-v1 25, props-book-v1/v2 21, props-count-v1 7, wx-sday-v1 114 (12-26, 13-16 local), btc15 Kalshi quote on 7 of 47 rows | bp2/bp3/bp4-check 22:32Z (counts only) |
| A check no earlier round ran | the gap decomposed by WRITE HOUR (UTC) next to hours left; a price-free candidate search held out BY DUE DAY with BH over the whole register; a drift watch between rounds (silent writers, silent challengers, divergence, format, stale stamps, grading stuck) | this round |
| Unchanged since bp1 (not re-run as an upgrade) | the encompassing regression, the Murphy split by group, the price-band table, the disagreement table (the engine reproduces them; no new graded Props rows means no new reading) | |

## What was read

| Read | When (UTC) | Notes |
|---|---|---|
| `GET /api/jobs?mode=bp-scoreboard` | 22:30:20 (clock checked before the call) | 200, 7 KB |
| The whole `estimates` table, backup route, 21 pages | 22:31:18 to 22:32:30 (clock checked before every page, inside :30-:38) | 100,536 rows, kept in the round's scratchpad folder, outside the repo |
| `mode=bp4-check`, `bp5-check`, `bp3-check`, `bp2-check` | 22:32:39, :41, :43, :45 | counts only |

Not done: no outside host, no refused host, no browser, nothing written to the store, no workflow started, no switch
flipped. No forward challenger's value was compared with any outcome (the engine's code cannot: section "Checks").

## 1. The weakness scan (by hand from the 22:30Z export, through the engine's own pure scan)

The engine's scan on the export (`nightSummary`, 122 ms) gives the scoreboard's figures to the digit: Props 3,596
rows, 0.2173 vs 0.2089, gap +0.0085, t 2.58; Weather 1,057, 0.1223 vs 0.0992, +0.0232, t 4.80; Climate 30,
0.1189 vs 0.0640 (bp-scoreboard 22:30:20Z prints the same). Ranked (G = the focus gap each moves):

| Rank | Weakness | Evidence | G |
|---|---|---|---|
| 1 | **Props role blindness**: rows where the price is 0.12+ above ours | 443 rows, ours 0.2998 vs price 0.2346, gap +0.0652 (t 4.06), Brier lost 28.9 of the group's 30.6; said 0.31, price 0.51, happened 0.53 | G1 |
| 2 | **Weather centre** (every write, every station) | lead 36-48 h: 1,015 rows, +0.0224 (t 4.71), lost 22.8; the 16Z write band (12-16): 802 rows, +0.0230 (t 4.31), lost 18.4; RES 0.0170 vs 0.0383 | G1 |
| 3 | **Registered challengers that cannot be judged because they do not write** | wx-ens-v1 (oursEns) on 0 of 1,257 Weather rows in 15 days (reasons: "board read after the write" at 00Z, "no nbm figure stored" at 16Z; models8's write-time fix is due on the 12-27 00:08Z ledger); weak4 injury v1 (oursInj) on 581 rows 12-19 to 12-25, on 0 of 416 on 12-26 (the key is absent; models5 predicted v1 goes quiet); weak4 rain-month v1 (oursRain) on 0 of 26 Climate rows since 12-25 (the key is there, null) | G1 |
| 4 | **Grading stuck** (new) | 164 Props crowd rows due 12-08 to 12-22 and 2 NFL rows due 12-22 have no grade 4 to 18 days later (Props median grade lag 11.1 h, 90th percentile 51 h). By game: TB-BAL 26, CHI-MIA 24, ATL-CLE 16, NO-CAR 8, HOU-WAS 12, LAC-LV 5, JAC-HOU 8 among the 12-15/12-22 dues | G2, G4 |
| 5 | **Props over-spread and under-saying yes** (calibration, every price-free cut) | ten-band curve: said 0.07 happened 0.13, said 0.35 happened 0.42, said 0.74 happened 0.65; held-out recal on the last 6 due days: Props all a +0.105, b 0.93, gain +0.0027 (t 3.94); 72-120 h a +0.163, b 0.79, +0.0088 (t 6.22); write hour 16-20 +0.0085 (t 7.6) | G1 |
| 6 | **Props receptions** shape | 734 rows, +0.0176 (t 2.39), calibration excess REL +0.0141 over the price; held-out recal b 0.57, gain +0.0174 (t 3.54): already registered (weak3, judged 02-15) | G1 |
| 7 | **Climate has no own chance since 11-29** | 651 h; 42 rows in 15 days without one. bp4 found this is by design (dcb22ae9, 11-30: crowd-only Climate cards) and added a stated reason (oursWhy) that is not on any stored row yet | G4 |
| 8 | **Props written 48-120 h before the close** | 48-72 h: 358 rows, +0.0265 (t 3.85); 72-120 h: 940 rows, +0.0136 (t 1.72); 120 h+: 2,298 rows, +0.0036 (t 0.91) | G1 |
| 9 | **Props rushing yards** | 1,003 rows, +0.0124 (t 1.80), lost 12.4; RES 0.0333 vs 0.0428; calibration fine (excess 0.0009) | G1 |
| 10 | **Weather Chicago and Miami** | Chicago 152 rows +0.0343 (t 2.35), Miami 158 +0.0294 (t 2.02) | G1 |

Inputs are fresh at the newest writes (median age at the write): Weather forecastAt 0.5 h, obsAt 0.5 h, correctionAt
2.6 h, priceAt 0; Props seasonAt 6.8 h, inj2At 5 h, priceAt 0. No divergence jump and no lost key on 12-26.

## Live readouts (22:30-22:33Z)

- Scoreboard: as section 1. Waiting for a grade: Props 911, Weather 90, Economy 17.
- bp2-check: props-role-v1 stamped and spoke on 25 rows on 12-26 (18 changed by 0.005+), 0 look-ahead.
- bp3-check: props-book-v1 and v2 on 21 of 21 rows (4 from the book, 17 from the game line); props-count-v1 on 7 of 7.
- bp4-check: wx-sday-v1 114 rows on 12-26 at 13-16 local (3 to 6 stations an hour; 3 silent "a low station");
  btc15 Kalshi quote on 7 of 47 rows on 12-26 (0 before: the step went live today).
- bp5-check: Weather writes 12-25 to 12-26: wx-nws-v1 spoke on 28/40, 0/18, 24/24, 0/42, 42/42 rows by write;
  wx-ens-v1 on 0 of every write; nbm-centre-v1 on 0 (off until the integrator's dry read and switch).

## Milestone

**No registered challenger beats our current chance yet.** None has reached its judge date (the earliest Props and
Weather reads are 2027-01-12 and 2027-01-20; the main ones 2027-02-15 to 03-15) and none was read early. This round
registers no challenger.

## Upgrades (each names its weakness; before / after on that cell)

### 1. The learning engine: a nightly scan instead of an 80 MB export (weaknesses 1-10: no reading between rounds)

What the owner can now trust: every night (once switched on) the site itself scores our own chance against the price
in every cell, lists the ten weakest, and says which writers, challengers and grades have gone quiet, without anyone
exporting the table.

- `src/lib/algo1/scan.ts` (pure), `engine.server.ts` (reads, the two writes), `params.ts`; migration
  `0355_algo1_engine.sql` (`algo_nightly`, `algo_proposals`, `algo_track`, all three in the data-status registry's ops tables); routes
  `mode=algo1-dry|algo1-run|algo1-check|algo-engine-on|algo-engine-off` (window-guarded, 409 outside). No workflow
  calls it this round (owner, 12-26 night: the nightly compute job is Wave A's T2; design.md section 9.5).
- Before: each round exported the table (bp1: 98,187 rows, 86 MB; this round 100,536 rows in 72 s inside a window) and
  ran its own script. After: one call; the pure scan takes 122 ms on 15,685 crowd rows; the reads are the
  scoreboard's query plus a 15-day drift read and two small counts.
- Same figures: the engine's group cells equal bp-scoreboard's live answer to the printed digit (section 1).
- Off by default (kv `algo-engine`); `algo1-run` answers `ran: false` and writes nothing while off; once a UTC night.

### 2. Drift watch: silent registered challengers (weakness 3)

- Before: wx-ens-v1's silence was found by models8 reading models5-check by hand; nothing would have said that weak4's
  injury v1 stopped writing on 12-26 or that rain-month v1 has written null since 12-25.
- After: the nightly row flags each by name, register entry and row count ("challenger silent": spoke before, none
  on the last day; or never spoke on 20+ rows since the day after its registration). On the 22:30Z export: oursEns 0
  of 84 rows since 12-26, oursInj 0 of 416 on 12-26 (581 the 7 days before), oursRain 0 of 26 since 12-25. Flags
  only: nothing is paused, no entry is touched.

### 3. Grading stuck (weakness 4, new)

- Before: no check counted crowd rows that never got a grade (bp1's "886 ungraded" were all still before their close).
- After: a counts-only read (no hit, no outcome) flags rows past due by over 72 h with no grade: 164 Props rows (due
  12-08 to 12-22) and 2 NFL rows (12-22). These rows can never enter any Props score until graded. Cause not
  checked this round (handed to algo2 / the audit track: the markets may be unsettled on Kalshi or out of the grader's
  reach).

### 4. A candidate search that cannot read the price and corrects for everything it tries (weaknesses 5, 6, 8)

- Families recal / shift / shrink, fitted on the earlier 60% of a cell's due days and scored on the later 40%, cells
  chosen only by price-free keys (stat or station, hours left, write hour), at most 60 tries a night, BH over every try
  ever made plus the whole register (m = 617 on the first night: 42 tries plus 575 entries, the register after audit28 landed).
- On the 22:30Z export: 42 tries, 26 cells skipped (too few held-out days), 14 worth a look, all Props; 4 of them are
  already registered (models8's per-group recalibration covers Props all; weak3's per-stat recalibration covers
  receptions) and are marked so. **One** clears the whole-register bar: `shrink|Props|lead|72-120` (p' = 0.8 ours +
  0.2 x 0.4843; held-out gain +0.0084 a row on 333 rows, t 20.6 on 6 due days, BH 0.0018, both held-out halves
  positive).
- Disclosure (before / after on the engine's own bar): the first run used the normal tail for p; with 5 to 11 held-out
  days that made 9 of 42 tries "clear" on bp1's 14:00Z export. A clustered t on G days has about G - 1 degrees of
  freedom, so the Student tail replaced it (t 4 on 5 days: normal 3e-5, Student 0.008): 1 of 42 clears on both exports.
  Both runs are kept in the round's scratchpad; the registered rule did not name the tail and was not changed.

### 5. Silent writers that are silent by design read as info, not as a fault (weakness 7)

- Before (first offline run): eight groups (NFL, NBA, Politics, Fuel, Rates, Inflation, Jobs, Climate) flagged as
  silent writers, seven of which never had an own chance.
- After: a group that never had an own chance is not flagged; a group whose newest rows state why on 90%+ of them
  (bp4/bp5's `oursWhy`) is "info" with the reason. On 22:30Z only Climate is flagged (no stated reason is on a stored
  row yet; after the next ledger, bp4's reason should turn it into info).

### 6. Self-awareness, first slice (owner 12-26 night; every weakness: the engine's view of itself)

What the owner can now trust: the engine says how its own past ideas did on rows they never saw, where it cannot see
well, and what it will look at next and why. In the engineering sense only; it still only proposes.

- (a) `algo_track`: each stored proposal's frozen rule scored nightly on rows due after it was first made; status too
  few since / holding / fading; verdict columns left for builder rounds (the engine never writes them; a test checks).
  Before: no record of the engine's ideas. After: one row per proposal per night (all 14 start 'too few since').
- (b) Every gap cell carries its 95% interval; tries Student-t p and BH; track entries an interval.
- (c) Blind spots on the 22:30Z export: 16 fenced challenger fields (each with its judge date), 7 groups with no own
  chance, Climate thin (30 rows), Chicago and Miami too wide to rank (intervals 0.006-0.063, 0.001-0.058), 27
  candidate cells skipped for too few held-out days (Climate 12, Weather 12, Props 2), 4 silent inputs, 2 stuck-grade
  groups, 1,018 first rows waiting for grades.
- (d) Attention plan on the same export: 1. grading stuck, Props 164 rows; 2. the silent challenger oursInj; 3. the
  Props "price above ours by 0.12+" cell, marked price-chosen (look for the price-free cause: role news); 4. wait on
  Chicago (too wide).
- The whole Wave A path (learning rule, skeptic, conformal, compute job) is designed in design.md section 9.

## Registrations

- algo1-a: 2026-12-26-algo1-learning-engine-read (descriptive, no pass or fail). Its expected answer, written first,
  against what the first scan found:
  - top cells: Props price 0.12+ above ours (yes, rank 1 of the gap cells), receptions (yes), Props 48-120 h (yes),
    Weather Chicago / NYC low / Miami (yes: the three worst stations by Brier lost, 5.2, 4.6 and 3.6, though 17th, 19th and 22nd among all cells);
  - Climate flagged silent: yes;
  - "NO try clears the whole-register bar": **wrong**, one does (`shrink|Props|lead|72-120`, BH 0.0018);
  - "at most three worth a look": **wrong**, fourteen are, all Props, all the same over-spread fault in different cuts;
  - the receptions and Props-all tries marked duplicates: yes.
- Not registered: `shrink|Props|lead|72-120`. Reasons: its held-out set is 6 due days (about two Sunday slates), where
  a t of 20 says more about 6 clusters than about the rule; the same over-spread and low-yes fault is already under
  two registered forward tests (weak3's per-stat recalibration, judged 02-15; models8's pooled forward, 02-15); and no
  Props row has been graded since bp1, so nothing new could confirm it. Rule handed to algo2: register it (own commit,
  expected answer first) only if, after at least three newly graded Props due days, it still clears the whole-register
  bar with both held-out halves positive on a held-out set that starts after 2026-12-26.

## Built beyond the registered description (disclosed; the entry is descriptive and was not amended)

- The drift read also selects `detail.oursWhy` (the site's own stated reason for a row with no own chance; not a
  challenger field and not an outcome), so a silent writer that says why reads as info.
- A fourth read counts crowd rows past due by over 72 h with `graded_at is null`, by group and due day (counts only;
  no hit, outcome or score is selected). The registered text said the drift read never selects graded_at: that still
  holds; this is a separate counting read.
- "Challenger silent" also covers a field that never spoke on 20+ rows since the day after its registration.
- The p of a try uses the Student tail with held-out days minus one degrees of freedom (the entry said "one-sided p
  from its held-out day-clustered t" without naming the tail).

## Checks (the routes; what each should print once deployed)

- `mode=algo1-dry` (any time in a window, switch on or off): `ok: true, dry: true, wrote: false`, `firstRows` about
  6,470, `driftRows` about 8,700, `priorTries` 0, `scored` {Props 3,596+, Weather 1,057+, Climate 30}, ten
  `weaknesses` led by Climate writer silent, the three silent challengers (oursEns may clear after the 12-27 00:08Z
  ledger) and Props grading stuck (164), then Props "price above ours by 0.12+"; `search` {tries 42, worthALook 14,
  clearsRegisterBar 1} until new Props grades arrive.
- `mode=algo1-check`: `switch: "off"`, `nights: {n: 0, newest: null, tries: 0}`, `lastNight: null`, `proposals: []`.
- `mode=algo1-run` while off: `ok: true, ran: false, note: "the engine is off (kv algo-engine) ..."`. After
  `mode=algo-engine-on` (`{ok: true, on: true, key: "algo-engine"}`): a call inside a window prints `ran: true, night:
  <date>, tries 42, proposals 14` and the attention plan; a second call that night `ran: false, note: "already ran for
  <date>"`. `algo1-check` then shows `trackRecord` counts by status (all 'too few since' on the first nights).
- `mode=algo-engine-off`: `{ok: true, on: false, key: "algo-engine"}`.
- Tests: src/lib/algo1/algo1.test.ts (13 tests via scripts/algo1-suite.test.mjs). Eleven break-it mutations each fail it
  (the drift read selecting hit; the shrink base reading the price; training days leaking into the held-out days; the track record scoring rows a proposal had seen; fenced challengers dropped from the blind spots; a non-object detail breaking the drift read; the
  run ignoring the switch; a silent writer never flagged; the normal tail instead of Student t; the engine resetting a
  proposal's status; a price-chosen cell becoming a candidate cell).
- The fence (tested): the scoring read is bp2's query text exactly; the drift read never names hit, outcome or
  graded_at; no registered challenger field is named in the engine or the scan; every fence entry and covering entry
  is a real register id; a props-gate row under a Props ticker is never scored.

## Deliberately skipped (low value this round)

- A page or tab for the engine: owner-facing display belongs to sig17's scorecard; the routes carry the decisions.
- Resolution families (Weather centre shift by station and write hour, Props role inputs): they need each row's own
  inputs, which this slice does not read; they are algo2's first item.
- Re-running bp1's encompassing and Murphy tables: inputs unchanged (no new Props grades), "unchanged since bp1".

## Not verified

- Nothing ran on the deployed server: the engine's figures are from its pure scan on the 22:30Z export; the live reads'
  run time inside the route is not measured (bp2's same board query takes under a second).
- The grading-stuck cause (164 Props rows) was not checked.
- Whether wx-ens-v1 speaks after models8's fix (the 12-27 00:08Z ledger) is not yet known.
- The BH count uses the register's 575 entries at the build; entries added later raise m only when a round updates it.
- Props held-out cells have 5-6 due days: every Props held-out t is fragile even under Student t.

## Owner questions

1. Switch the engine on (`mode=algo-engine-on`) after the integrator's first clean `mode=algo1-dry` on the deployed
   site? It writes two tables of its own once a night and nothing else.
2. The 164 Props rows that never got a grade (due 12-08 to 12-22): should a round look up whether Kalshi settled them
   (one read per market through the existing grader), or leave them out of every score as now?

3. Later owner steps for Wave A's compute job (not now; the builder will ask first): confirm the repository secret
   `CRON_SECRET` holds its value for the new workflow, and enable that workflow after the integrator's first clean
   dry run. Nothing is enabled or entered by a builder.

## Re-ranked top-10 weakness list for algo2 (ordered by the Wave A path)

| Rank | Wave A step | Weakness | Evidence (22:30Z) | algo2 action |
|---|---|---|---|---|
| 1 | core | Grading stuck | 164 Props + 2 NFL crowd rows 4-18 days past due, ungraded | find the cause; a grading fix with a failing test (G2) |
| 2 | core | Silent registered challengers | wx-ens-v1 0 of 1,257 Weather rows; weak4 injury v1 0 since 12-26; rain-month v1 null since 12-25 | read the first night (or algo1-dry) after the 12-27 00:08Z ledger; trace each to a fix or a stated by-design reason |
| 3 | core | The engine's own start state | no `algo_nightly` row yet (switch off) | integrator dry run, switch on; algo2 starts from that row's self block |
| 4 | T1.1 learning rule | Ours is static and the menu of passed challengers is empty | 98% of repeat Props rows identical (bp1); no challenger judged before 01-12 | register the learning rule (menu, eta, floor, judge date) before any code; expected answer first |
| 5 | T1.6 skeptic | Proposals rest on 5-6 held-out Props days | one try clears at t 20.6 on 6 days; 14 worth a look are one fault in 14 cuts | build look-ahead, overlap, drop-one-day and permutation checks; re-run the 14 through it |
| 6 | T1.6 / core | Props over-spread and low-yes calibration | held-out recal b 0.79-0.93, a +0.10-0.16 | the algo1 rule: register `shrink|Props|lead|72-120` only if it survives 3+ new Props due days and the skeptic |
| 7 | T1.3 conformal | Intervals are normal-theory on few days | Chicago 95% 0.006-0.063, Miami 0.001-0.058 | split-conformal intervals by due date; the engine's own coverage check |
| 8 | T2 compute job | Heavy checks cannot run inside a site call | permutations and jackknife need seconds to minutes | add the workflow file and the write-back route; owner enables |
| 9 | (G1 cells feeding all steps) | Props role blindness | 443 rows, +0.0652, 94% of the Props loss | read role/book/count speaking rates nightly; role inputs as the first resolution family |
| 10 | (G1 cells feeding all steps) | Weather centre at every write | lead 36-48 +0.0224 (t 4.71); 16Z band +0.0230 (t 4.31); Chicago, Miami | station bias by write hour once the centre is on the row |

## Changelog lines

- feature: The site now has a learning engine that, once switched on, scores our own chance against the market price in every cell each night, lists the ten weakest places, and flags writers, registered challengers and grades that have gone quiet, so each improvement round starts from where we actually lose instead of a hand-made export.
- data: The engine's first scan found three registered challengers that are not writing (the three-voice Weather ensemble, the first Props injury version and the first monthly rain version) and 164 Props rows that never got a grade, so those can be fixed before their tests are due.
- feature: The engine keeps a record of how each of its own past ideas does on later rows it never saw, a list of where it cannot see well (thin data, silent inputs, stuck grades, tests it may not read before their dates), and a short plan of what it will look at next and why.
- model: The engine's search for price-free corrections tests each idea on later days than it learned from and counts every try against the whole test register; its first run found one Props correction worth registering later and registered none, because the held-out days are still too few.
