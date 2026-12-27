# algo2: the learning engine, round 2 of 175 (2026-12-27)

Focus: G2 (grading paths right) and G1 (beat the price), through Wave A's engine core and T1.1. Round shape (owner,
fixed): weakness scan first, upgrades only on the top-ranked weaknesses, re-ranked list handed on. Builds on algo1's
engine and its first stored night (2026-12-27, written 00:02Z): no restart. Not advice: no orders, no sizing. The
engine still only proposes; nothing here changes a shown chance.

Register: `2026-12-27-algo2-learning-rule-forward` (algo2-a, entered 00:27Z before the rule's code).

## What is new since algo1 (algo1 handed back 12-26 ~23:30Z)

| Item | New? | Evidence |
|---|---|---|
| The engine's own first night | yes: 2026-12-27, 42 tries, 14 proposals (1 clears the whole-register bar), 6 drift flags, track record empty | `mode=algo1-check` 00:06:18Z |
| The 12-27 00:08Z ledger write | yes: 311 Props, 42 Weather, 9 Climate rows | `mode=algo1-dry` 00:30:05Z, `bp4-check`, `bp5-check`, `models5-check` 00:30Z; export 01:00-01:02Z (101,339 rows) |
| wx-ens-v1's first rows | yes: 42 of 42 at the 12-27 00Z write (models8's write-time fix) | `bp5-check` 00:30:11Z |
| Climate's stated reason | yes: 9 of 9 Climate rows at 12-27 00Z carry `oursWhy` | `bp4-check` 00:30:08Z |
| New graded Props rows | **no**: Props scored 3,596 (unchanged since bp1), Weather 1,057, Climate 30 | dry 00:30Z |
| bp7 on main (sequential design) | yes (155e5dcc, 4683bb03), after this round's registration; not used by it | `git log` 00:53Z |
| Unchanged since algo1 (not re-run as an upgrade) | the gap table, calibration curves, candidate search (42 tries, same 14 worth a look, same 1 clearing): no new graded rows, so the same reading | dry 00:30Z = algo1's 22:30Z figures to the digit |

## What was read

| Read | When (UTC, clock checked before each) | Notes |
|---|---|---|
| `mode=algo1-check` | 00:06:18 | the stored night: switch on, 1 night, 42 tries |
| `mode=algo1-dry` | 00:06:43 and 00:30:05 | 200, 68-70 KB, 1.0 s |
| `backup=list` | 00:06:32 | the engine's tables are not backup tables, so the dry route is the readout |
| `mode=bp4-check`, `bp5-check`, `models5-check` | 00:30:08, :11, :14 | counts only |
| The whole `estimates` table, backup route, 21 pages | 01:00:02 to 01:02:27 (inside :00-:07) | 101,339 rows, kept in the round's scratchpad folder, outside the repo |

No outside host, no refused host, no browser, no Kalshi read from this machine, nothing written to the store, no
switch flipped, no workflow started. No forward challenger's value was compared with any outcome. algo1's 22:30Z export
was reused for the stuck-grade and rain traces (stored rows, no grades of challengers read).

## 1. The weakness scan (from the stored night, the 00:30Z dry scan and the 01:00Z export)

| Rank | Weakness | Evidence | G |
|---|---|---|---|
| 1 | **Grading stuck: 164 Props + 2 NFL rows** due 12-08 to 12-22, ungraded 4-18 days | every stuck Props row is a whole player's set on one game with **no** graded sibling (KXNFLRECYDS-26DEC06CARMIN-MINMPRICE4: 24 rows, 0 graded; CHI-MIA Swift 16+8; TB-BAL Bateman 16; BUF-NE Coleman 11+4 ...); the 2 NFL rows are KXNFLGAME-26DEC20BALPIT, the 12-20 tie models3 voided by rule. Kalshi settles cancelled contracts at a part value with the result word `scalar` (src5/sig12: the props gate's 36 such units); `kalshiVerdict` reads that as "pending" and `crowdSettlement` waited for the 120-day ceiling | G2 |
| 2 | **The engine reads before the day's write** | the first night was written at 00:02Z, before the 00:08Z ledger: its "last day" was 12-26, whose 10 Climate rows were all written at 00:08Z 12-26, 18 h before bp4's deploy (18:46Z) put `oursWhy` on them ("stated 0 of 10"). The 12-27 00Z rows carry it on 9 of 9. Run later in a day, the same code saw a partial last day (only the 00Z write) | G4 |
| 3 | **Silences flagged that are silences by rule** (they would teach the reader to skip flags) | inj-props-v1 (`oursInj`) 0 of 424 (12-26) and 0 of 311 (12-27) while its registered successor `oursInj2` spoke on 409 and 300 (models5: v1's league-wide week test drops every report from a week's first game to the next report; v1 should speak again from the next report, ~12-30); bp5's `oursNbm` 0 of 42, every row "off until the dry read and mode=bp5-nbm-on" | G4 |
| 4 | **rain-month v1 never spoke; v2 only at LAX** | `oursRain` null on all 35 Climate rain rows 12-24 to 12-27; `rainDaysLeft` is 10 on the LAX rows of 12-25, 12-26 **and** 12-27: the stored month-to-date climate report is stuck at **12-21**, so v1's "7 days or fewer left" never holds, and v2 counts the rest of the month from 12-22 while the grid starts at the write (12-22 to 12-26 are in neither part). KPVD: neither version on any row (no month figure or no normals). An input fault upstream of both versions | G4, G1 |
| 5 | **wx-ens-v1 at the 16Z write** | 00Z: 42 of 42 since 12-27 (fixed); 16Z: 0 of 42 on 12-25 and 12-26, every row "no nbm figure stored": it waits for the NBM figure (bp5's reader, switched off; bp6 is changing it) | G1 |
| 6 | **The registered learning rule does not exist** (T1.1) | the menu of passed challengers is empty until the first judge dates (01-12 to 03-15); nothing combines our forecasters forward | G1 |
| 7 | **Props role blindness** (unchanged since algo1) | price 0.12+ above ours: 443 rows, ours 0.2998 vs price 0.2346 (gap +0.0652, t 4.06), 94% of the Props loss | G1 |
| 8 | **Props over-spread / low yes** (unchanged) | 14 tries worth a look, all Props, one fault in 14 cuts; `shrink|Props|lead|72-120` clears BH 0.0018 on 6 held-out due days | G1 |
| 9 | **Weather centre** (unchanged) | lead 36-48 h +0.0224 (t 4.71); 12-16Z band +0.0230 (t 4.31); price above ours by 0.12+: 157 rows +0.0899 | G1 |
| 10 | **Proposals rest on 5-6 held-out Props days** (unchanged) | the skeptic (T1.6) is not built | G1 |

## Live readouts (00:06-01:02Z)

- Stored night 2026-12-27: switch on, 42 tries, 14 proposals (10 new, 4 covered by registered entries), 1 clears the
  whole-register bar, 6 flags, track record empty (no proposal has rows due after 12-27 yet).
- Dry 00:30Z (main's code, partial day): 10 weaknesses led by oursInj silent, oursNbm never spoke, oursRain never
  spoke, NFL 2 and Props 164 stuck; Climate writer now info ("the rows say why: rain: our chances are the registered
  rain-month challengers ..."); oursEns no longer flagged.
- bp5-check: Weather 12-27 00Z: 42 rows, wx-nws-v1 42, wx-ens-v1 42, nbm-centre-v1 0 ("off until the dry read and
  mode=bp5-nbm-on").
- bp4-check: Climate 12-27: 9 rows, why 9, v1 rain 0, v2 rain 4; settlement-day rows 126 on 12-26; btc15 Kalshi quote
  9 of 50 rows asked and quoted on 12-26 (1 "Upstream 429" on 12-27, the server's read, not this machine).
- models5-check: inj v1 / v2: 12-26 0 / 409 of 424; 12-27 0 / 300 of 311; differ 0. Late v2 rows 73 + 69, 0 graded.
- Stuck (01:00Z export): Props 164, NFL 2: unchanged since algo1.

## Milestone

**No registered challenger beats our current chance yet.** None has reached its judge date (earliest 2027-01-12), none
was read early, and the round's own entry is judged on 2027-02-20.

## Upgrades (each names its weakness; before / after on that cell)

### 1. Part-value settlements close as void (weakness 1; G2)

What the owner can now trust: a Props or game contract Kalshi cancels (a player who did not play, a tied game) leaves
the waiting list the next grading run instead of sitting ungraded for four months, and it is never counted as a hit or
a miss.

- `src/lib/bets-guard.ts` `crowdSettlement`: result word `scalar` -> settle as void, reason `exchange-part-value`
  (`partValue()`); the grader keeps Kalshi's own settlement figure (`settlement_value_dollars`, else
  `expiration_value`) in the row's outcome as `value`. yes / no / void / open / closed-not-settled unchanged (tested).
- Before: 166 crowd rows past due by over 72 h (`algo1-dry` 00:30Z; the 01:00Z export). After (expected on the first
  grading run after deploy; not verified): 0 left from these due days; `mode=algo2-check` `stuck.partValueVoids` 164 to
  166, `stuck.pastDue72h` empty for 12-08 to 12-22. If any stay, the market's result word is not `scalar` and the next
  round reads the grader's note.
- No score changes: these rows were never scored and void rows are not scored. Nothing re-scored.

### 2. The nightly trigger (brief item 1; weakness 2)

What the owner can now trust: the engine runs by itself each night, after the day's write and its first grades, and the
health page says if it stops.

- Collector step `"algo engine"` in the **house** lane (`src/lib/jobs/lanes.ts`, no host), called from the Watch job's
  existing house-lane call (collect.yml, :07 and :37): no new workflow file. `src/lib/algo2/nightly.server.ts`: nothing
  before 00:30Z UTC; while the switch is off "waits"; then once a UTC night the scan (`algo1Run`) and the learning
  rule's shadow update; every later ask that night answers from one read ("done today"). Idempotent per night (the
  night's rows are keyed by date; tested twice in one night).
- Health cadence: kv `feed:algo-engine` (`{at, every, night, note}`) after each night, judged by source-watch.ts
  `FEED_MAX_AGE_HOURS["feed:algo-engine"] = 36`.
- Before: algo1-run only by hand; the one night was written 00:02Z, before the 00:08Z write. After: first automatic night
  2026-12-28 at the first house-lane run from 00:30Z (00:37Z) once deployed; if migration 0356 has not run, the scan
  still runs and the note says "the rule waits for migration 0356".
- Hand route: `mode=algo2-nightly` (window-guarded; same guard).

### 3. A whole last day in the drift read (weakness 2; brief item 2)

- Brief item 2's answer: the Climate rows lacked `oursWhy` because they were written before bp4's deploy (10 of 10 at
  12-26 00:08Z; deploy 18:46Z); the engine reads the right field (`detail.oursWhy`): 9 of 9 rows at 12-27 00Z carry it
  and the 00:30Z dry scan shows Climate as info. Neither side was wrong; the engine's timing was (upgrade 2), and the
  drift read's window was a partial day whenever it ran after 00:00Z.
- `readDrift` now ends at the start of the UTC day (the newest day is a whole day); `mode=algo1-dry&partial=1` keeps the
  day so far for tracing. Tested failing first (a 12-27 00:08Z row is in the old read).
- Before (00:37Z, main's code, partial day): 12-27's 00Z write was "the last day", so keys written only at 16Z would
  read as gone. After: the 12-28 night reads 12-13 to 12-27 whole.

### 4. Silences explained by their successor or their own switch (weakness 3; brief item 4)

What the owner can now trust: a "challenger silent" flag means something is broken; a silence the register itself
explains is listed as info with the reason.

- `src/lib/algo2/silence.ts` (+ `SUCCESSORS`, `WHY_KEYS` in params.ts), used by scan.ts's drift watch for both
  silent kinds: info when the registered successor speaks on 80%+ of the silent rows (`oursInj -> oursInj2`, `oursRain
  -> oursRain2`), or the challenger's own reason on 80%+ of them says it is switched off (`off until`, `switched off`,
  `is off`); otherwise a flag that carries the commonest stated reason. The drift read now also selects the rows'
  `*Why` text (never a value, never a grade).
- Before / after on the 01:02Z export (partial day, same rows): severe flags **5 -> 3**; oursInj flag -> info ("its
  registered successor oursInj2 ... speaks on 306 of the 317"); oursNbm flag -> info ("off until the dry read and
  mode=bp5-nbm-on (42 of 42)"); oursRain stays a flag (successor on 13 of 35, LAX only) and now leads the list; the
  attention plan's second item moved from "oursInj" to "Climate oursRain".
- Trace of each silence (brief item 4): oursInj v1: by its frozen rule (no amendment; v2 is the registered fix);
  wx-ens-v1: 00Z fixed by models8 (42/42), 16Z waits for the NBM figure (bp5 switch, bp6 reader); rain-month v1: the
  stored month-to-date report is stuck at 12-21 (upgrade 6 shows the store; the fix belongs to the climate store's
  reader, not to a registered input, so no amendment).

### 5. T1.1: the registered learning rule, and its shadow (weakness 6; brief item 5)

What the owner can now trust: one fixed, registered rule now combines our own chance with simple price-free forecasters
every night and is stored beside our chance; it can only reach a page after its own forward test passes, and passed
challengers can join it without a new entry each time.

- Registered first (algo2-a, `2026-12-27-algo2-learning-rule-forward`); then coded: `src/lib/algo2/rule.ts` (pure),
  `rule.server.ts`, migration `0356_algo2_rule.sql` (`algo_rule_weights`, `algo_rule_blend`, revoke from public).
- Menu per group (Props, Weather): ours; the 28-day base rate; ours tempered (0.8 logit); sharpened (1.25 logit);
  recalibrated on the 28-day window. ETA 0.05, floor 0.02, start (0.6, 0.1, 0.1, 0.1, 0.1). Each graded row is used once;
  a row's blend comes from the newest update strictly before its write; rows from 2026-12-28 on.
- History replay (ideas only; the forward rows decide), on the 22:30Z export: Props +0.0003 a row over ours (t 0.85, 15
  due days), Weather +0.0003 (t 1.30, 27), both halves above 0; ETA 0.02 and 0.1 gave +0.0002 to +0.0004. As expected,
  a calibration menu cannot close a resolution gap: the rule's worth is the framework passed challengers join.
- Never shown; the check route counts rows and weights only and computes no score before 2027-02-20 (tested).

### 6. A check route for the round's traces (weaknesses 1, 4; G2, G4)

- `mode=algo2-check` (window-guarded, read only): the trigger (newest night, the health copy, the switch), the rule's
  newest weights and blend counts by day, crowd rows past due without a grade and the part-value voids, and the climate
  store behind the rain challengers (newest month-to-date day per station, the last list read, recent products parsed or
  not, and whether the store's refusal record names a host: names only). `mode=algo2-rule-dry`: tonight's update
  computed, not written.

### 7. The BH count follows the register (engine core)

- `REGISTER_COUNT_AT_BUILD` 575 -> 576 (`algo2Params.registerCount`, with this round's entry); a test keeps it at or
  under the register's size.

## Registrations

- algo2-a: `2026-12-27-algo2-learning-rule-forward` (forward, two primary cells). Expected answer, written first:
  **DID NOT PASS on both groups** (gain over ours under 0.001 a row), or TOO FEW TO TELL on Props under 5 due days;
  ours stays the largest weight (Weather 0.5+, Props 0.4+), temper or recal second on Props; against the price the blend
  trails by about as much as ours.
- Not registered: `shrink|Props|lead|72-120`. algo1's rule (three newly graded Props due days and still clearing on a
  held-out set after 2026-12-26) is not met: no Props row has been graded since bp1. Unchanged since algo1.
- No amendment: no registered input changed (the rain stall is upstream; oursInj's silence is its frozen rule).

## Checks (the routes; what each should print once deployed and migration 0356 has run)

- `mode=algo2-check` (window): `ok: true`; `trigger.switch` "on", `newestNight` "2026-12-27" until the step's first
  night, then "2026-12-28"; `trigger.heartbeat` null until then, then `{at ~00:37Z, night "2026-12-28"}`;
  `rule.latest` two rows (Props, Weather) after the first night, weights (0.6, 0.1, 0.1, 0.1, 0.1) on the first update;
  `rule.blends` empty until rows made after the first update (from 12-28 00:37Z), then about 400 Props and 42-84 Weather
  a day; `stuck.partValueVoids` 164-166 after the first grading run, `stuck.pastDue72h` without the 12-08 to 12-22 Props
  days; `rainStore.newestMonthToDate` KLAX day 2026-12-21 (the stall) unless the store caught up.
- `mode=algo2-rule-dry` (window): `dry: true, wrote: false`, per group `done` false before the night's run, `state` with
  `rowsUsed` 0 on the first update.
- `mode=algo2-nightly` (window): before 00:30Z "algo engine: nothing due until 00:30Z"; after the night's run
  "algo engine: done today (night <date>)".
- `mode=algo1-dry&partial=1`: the 00:30Z-style reading with today's rows; without it the drift ends at 00:00Z.
- The collector: the house lane's notes carry `algo engine ...`; the health page's step copies list `feed:algo-engine`
  (36 h).
- Tests: `src/lib/algo2/algo2.test.ts` (10 tests via `scripts/algo2-suite.test.mjs`), algo1's 13 still pass. Eleven
  break-it mutations each fail it (part-value grade removed; silence never explained; any stated reason explains; drift
  keeps today's partial day; runs before 00:30Z; ignores the switch; rows used twice; blend from an update at the
  write's own time; start weights changed; the update rewards loss; blends rewritten). Related batch (227 files): 2,048
  pass / 0 fail normal and 2,048 / 0 clock-ahead; algo1+algo2 also at 120.45, 120.9 and 121.7 days ahead; after the
  rebase onto bp7, algo1, algo2, bp7, lanes and bets-guard 71 / 0 both ways. narrow-tsc exit 0. The
  personal-information grep: 0 hits. Secret scan 0.

## Integrator steps after deploy

1. Run migration `0356_algo2_rule.sql` (additive: two tables).
2. Inside a window: `mode=algo2-check` (expect the trigger fields as above) and `mode=algo2-rule-dry`.
3. Nothing else: the house lane starts the nightly run at 00:37Z; the switch is already on.

## Owner questions

1. The climate-report store has not moved past 12-21 at LAX for three daily writes, so the first rain version cannot
   speak and the second counts 12-22 to 12-26 in neither part. Should the next data round (e2e/audit) trace the store's
   reader (the Weather Service climate list for LAX and PVD), or leave the rain records as they are? `mode=algo2-check`
   shows the store's state once deployed.
2. The 164 + 2 rows close as void with Kalshi's part value kept beside them (never a hit or miss), which answers algo1's
   question 2 by keeping them out of every score. Keep it that way? (No score changes either way.)

## Not verified

- Nothing of this round ran on the deployed server: the part-value closes, the nightly step, the rule's writes and the
  check route are verified on an in-memory Postgres only.
- That every stuck market's result word is `scalar`: inferred from the pattern (whole player sets, a tied game) and the
  props gate's stored `scalar` units; Kalshi was not asked from this machine.
- Why the climate store stalled at 12-21 (a refusal record, a parse failure or the list read): not read; the route
  prints it after deploy.
- wx-ens-v1 at 16Z after the NBM reader is switched on.
- The rule's expected answer rests on a history replay with no new graded Props rows since bp1.

## Deliberately skipped (low value this round)

- The skeptic (T1.6) and conformal intervals (T1.3): no new graded rows, so they would re-read the same 14 tries; next.
- A page for the engine or the rule: owner-facing display belongs to sig17's scorecard; the rule is never shown.
- Re-running the gap table, calibration and candidate search: unchanged since algo1 (same inputs).
- Using bp7's sequential design for the rule: it landed on main after the registration; a fixed horizon is simpler for
  a rule whose menu grows.

## Re-ranked top 10 for algo3 (Wave A order)

| Rank | Wave A step | Weakness | Evidence | algo3 action |
|---|---|---|---|---|
| 1 | core | the first automatic night and the rule's first update | due 12-28 00:37Z after deploy | read `algo2-check` and the 12-28 night; confirm one night, two weight rows, heartbeat |
| 2 | core (G2) | the 166 stuck rows | due 12-08 to 12-22 | confirm `partValueVoids` 164-166 and none left; read the grader note if any stay |
| 3 | core (G4) | rain store stalled at 12-21 (LAX), nothing at PVD | rainDaysLeft 10 on 12-25/26/27 | read `rainStore`; hand the cause to the data track; v1 should speak once the store moves |
| 4 | T1.1 | the rule's forward record | 0 blends yet | check blends per day, weights path; never score before 02-20 |
| 5 | T1.6 skeptic | 14 proposals on 5-6 held-out Props days | one clears at t 20.6 on 6 days | jackknife by due day, permutation p, overlap with registered entries; re-run the 14 |
| 6 | T1.6 / core | `shrink|Props|lead|72-120` | BH 0.0018 | register only after 3 new graded Props due days and the skeptic |
| 7 | T1.3 conformal | intervals are normal-theory on few days | Chicago 95% 0.006-0.063 | split-conformal by due date; the engine's own coverage |
| 8 | core (G1) | wx-ens-v1 at 16Z | 0 of 42 "no nbm figure stored" | read after bp6 and the bp5 switch; stays a flag until then |
| 9 | T2 compute job | heavy checks need minutes | permutations, jackknife | the workflow file and write-back route; owner enables |
| 10 | (G1 cells) | Props role blindness; Weather centre | +0.0652 on 443 rows; lead 36-48 +0.0224 | resolution families once the row's own inputs are read |

## Changelog lines

- fix: Props and game contracts that Kalshi cancels and settles at a part value (a player who did not play, a tied game) are now closed as void with Kalshi's own figure kept beside them, so 164 Props and 2 game rows stuck since 12-08 leave the waiting list and none can ever count as a hit or a miss.
- feature: The learning engine now runs by itself once a night after the day's write, and the health page shows when it last ran, so nobody has to start it by hand and a stopped engine is noticed within a day and a half.
- feature: The engine now tells a broken challenger from one that is quiet by its own registered rule or switched off on purpose, so its warnings only list things that need fixing (on 12-27: five warnings down to three, the real ones first).
- model: One registered learning rule now blends our own chance with simple forecasters that never read the price, updated every night and stored beside our chance; it is judged on 2027-02-20 and never shown before it passes, and challengers that pass their own tests can join it then.
