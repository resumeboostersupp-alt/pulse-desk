# models7 audit: a second, independent check of the buy signals after models6 (2026-12-14)

Owner, verbatim: "continue auditing our buying signals and buying indicators for the best indicators" and "Focus on
auditing for weaknesses and then upgrading them". Brief: `~/.config/pulse-desk/briefs/models7-brief.md` (break-it
checklist, findings-table rule). Branch `models7` from `builder/integrator` aba33360. Written by a builder that wrote
none of models6.

## Where this started

models6 handed over: the register-wide false-discovery count (2026-12-14-m6-register-wide-fdr: 500 tested parts, 44 of
138 judged tests passed at least in part, 1 survives Benjamini-Hochberg: 2026-12-02-cheap-stock-jump arm B), the Best
plays panel (`src/lib/best-plays.ts`: nothing has earned a place), the purged walk-forward helper
(`src/lib/purged-folds.ts`), the roll-clean commodity record, and plan section 7 (rows b/c with revisit dates).
dataaudit5 added two "For models" notes: squeeze tallies use the UTC date as today; futures 20-day volatility includes
today's unfinished bar.

## The answer in six lines

1. **The one signal that survives the whole-register correction is a bigger-swings signal, not a buy signal.**
   Against cheap stocks of the same recent volatility on the same day (registered before the run, Actions run
   49243252144), the momentum list's extra 30% rises shrink from about 7.3 points to 2.2 (still passes, z 4.65 and
   2.95), its extra 30% falls stay (+1.9 points, +2.8 in the later half), and its return after costs beats its peers
   in the earlier half only (+1.4 points per 20 sessions, z 4.3; later half +0.6, z 0.97): **no rise signal**.
2. **The breakout list's extra rises are mostly its volatility**: +1.9 points matched, z 0.58 in the earlier half
   (fails), and it falls 30% more often by 3.1 points (z 4.35). Return: +0.2 points, no edge.
3. **Best plays could never have admitted the only correction survivor**: it required the same register id to pass a
   survivor-free test, and no survivor-free test covered the Under $10 arms. Fixed with a registered route
   (2026-12-14-m7-cheap-arms-survivor-free) and a direction leg (return against matched volatility), unit-tested.
4. **The matched B jump p (0.0016 later half) would not itself survive the whole-register correction** if counted as a
   new cell (with the arm-B survivor at rank 1, the rank-2 BH threshold at m = 501 is 0.05 x 2 / 501, about 0.0002): the size result is real against its own bar but is one
   of many ideas tried.
5. **models6's other deliverables hold**: the purged-fold helper is correct (brute-force test, and re-checked here), but
   no scorer uses it yet; the FDR count's arithmetic is right, and its "p = 1 for every idea without a readable p" rule
   is conservative as designed; the roll-clean record's event line does not read the futures 20-day volatility that
   includes an unfinished bar.
6. **Live records since models6 shipped cannot be read from here** (behind the cron secret; models6 shipped today; the
   roll-clean record's first session is 2026-12-15). Owed by the integrator after deploy.

## Break-it results on the survivor (2026-12-14-m7-cheap-arms-vol-matched)

Same cache, parser, group, arms, first-flag rule and next-open outcome as 2026-12-14-m6-next-open-rescore (imported,
never copied); harness check passed (unmatched jump rates equal models6's to the digit: A 18.36%, B 19.28%). Today's
listings only. Volatility = sd of the 20 daily log returns ending at the flag day; tenths within the day's group;
leave-one-out matched excess; month-block bootstrap SEs (1,000 draws); placebo 200 vol-matched random lists.

| Check | Arm A (breakout, 2,685 flags) | Arm B (momentum, 7,763 flags) |
|---|---|---|
| Unmatched jump excess (models6) | +6.4 points | +7.3 points |
| Matched jump excess, earlier / later half (z) | +0.8 (0.58) / +2.5 (2.41) | +2.2 (4.65) / +2.2 (2.95) |
| Matched drop excess, whole (z) | +3.1 (4.35) | +1.9 (4.17) |
| Matched return after cost, earlier / later half (z) | −0.7 (−0.87) / +0.7 (0.71) | +1.4 (4.26) / +0.6 (0.97) |
| Matched return, whole, at 1x / 2x cost | +0.2 / +0.3 | +0.9 / +1.0 |
| Without the best month (return) | 2025-04 out: −0.1 | 2025-06 out: +0.8 (16% of the sum) |
| Placebo: jump beaten / return beaten | 100% / 70.5% | 100% / 98% |
| Placebo draws clearing the jump bar | 0% (not broken) | 0% (not broken) |
| Flags in the two most volatile tenths | 43% | 42% |
| JUMP verdict | NO EDGE | PASS ON HISTORY |
| RETURN verdict | NO EDGE | NO EDGE |
| Later-half BH (q 0.10, 4 cells) | jump 0.016, return 0.24 | jump 0.006, return 0.22 |

Notes: (1) the matched return at 2x cost is slightly HIGHER than at 1x because the matched peers pay their own price-band
cost too and the flagged stocks open at higher prices than their peers on average; the registered definition, stated.
(2) The registerHash in the results file is of the entry as committed at 14183f20; its registeredAt was then corrected
from a mistyped 15:30Z to 08:18Z (3e887f46; nothing else changed), so a re-hash of today's entry differs.

## Findings table (a = implemented and verified, b = re-tested by a new registered entry with its outcome, c = blocked with reason and revisit date)

| # | Model / page | Weakness | Severity | Evidence | Fix | Status |
|---|---|---|---|---|---|---|
| G1 | Under $10 arms A/B; Best plays candidates; the FDR survivor | The surviving pass is a jump rate against ANY cheap stock; a volatility-only baseline was a report line, never a bar (models6 F10's rule not applied to the survivor) | high | drop rate 10.5% vs 5.9%; 42-43% of flags in the two most volatile tenths | New entry 2026-12-14-m7-cheap-arms-vol-matched, run once | **b**: A jump NO EDGE, A return NO EDGE, B jump PASS (2.2 points, from 7.3), B return NO EDGE (later half +0.6, z 0.97). Kept in `src/lib/m7-vol-matched-results.ts`; shown on Under $10, Best plays and the ledger (**a** for the display, unit-tested; live check owed) |
| G2 | Best plays (`best-plays.ts`) | `earned` needed the SAME id to survive the correction and pass a survivor-free test; no survivor-free test covers the arms, so the only survivor could never earn a place; the unit test passed only with a fake (the survivor's own id read as a survivor-free test) | high | `survives.filter((id) => freePassed.includes(id))`; SURVIVOR_FREE_TESTS = rule sweep and explosive4 only | Registered route 2026-12-14-m7-cheap-arms-survivor-free (Tiingo store, data condition written in); CHEAP_ROUTE in best-plays.ts; the generic rule only counts real survivor-free ids | Code **a** (4 unit tests incl. the old fake now earning nothing). The test itself **c**: Tiingo store 396 of 2,400 names, 400 a month, no purchase (owner 12-14); revisit 2027-01-08, ETA about 2027-05 |
| G3 | Best plays reason line and candidate pills | "1 survives the correction" read as a buy-side pass; a pass on jump rate is a bigger-swings claim; no direction leg was required to earn a place | medium | arm B falls 30% more often, matched too | Reason line names it ("more big moves both ways, not a sign the price goes up"); a place now also needs a return pass against matched volatility; candidates whose return failed carry "no rise edge" instead of "not tested yet"; heading "Closest candidates (not best plays)" | **a** (unit-tested; live check owed) |
| G4 | Edge ledger "deflated Sharpe" for the rule-sweep passes | Deflated by the 34 rules of its own sweep, not by every idea the register tried (about 500); the deflated figures (B12 0.96, B14 0.90, B17 0.91, B20 0.58) overstate | low | `deflatedSharpe(re.series, r.rules.length)` in scripts/edge-ledger.mjs | A re-run with trials = the register-wide m, as a new descriptive entry, in Actions (needs the monthly series from the export) | **c**: the rules are already "not yet testable" (survivors) so no shown verdict moves; revisit 2026-12-21 with the edge-ledger recompute |
| G5 | `purged-folds.ts` | Correct, but used by no scorer: the item reads "done" while no test has been purged yet | low | `grep purgedFolds` finds only its own file and test | Any new fitted entry names it (rule kept). The vol-matched test fits nothing (no training window), so it needs none | **a** (re-checked: training rows end at s − h − embargo − 1; test rows need j + h ≤ n − 1; expanding window needs no post-test embargo) |
| G6 | Combined passed-signals model (picks-models, What to buy card) | models6 F10 left open: a bare "passed" on a Brier gain of 0.3% (t 2.21 against 2) | medium | picks-models-results.ts vsV2 Brier 0.026506 vs 0.026594 | `combinedMargin()` adds the margin wherever its verdict shows | **a** (unit test reads the stored run; live check owed) |
| G7 | Squeeze watch, v2, v3 forward tallies; roll-clean tally (dataaudit5 note) | `today` was the UTC date: on the end day a verdict could be read from 19:00/20:00 New York before that session's grades | low | squeeze.server.ts refresh*Tally; readRollCleanTally | Procedural entry 2026-12-14-m7-forward-judge-day-ny. While models7 ran, dataaudit6 G3 moved the squeeze tallies to the New York day (`squeeze-day.ts` nyTallyDay), so models7's first fix (a stored nyAsOf and a "provisional" label) was dropped in the rebase as redundant; the roll-clean tally now takes the same New York day (nothing judged yet: first session 2026-12-15) | **a** (squeeze by dataaudit6, roll-clean here; ledger line says so; the roll-clean read has no unit test of its default, which is a one-line call of the tested squeeze-day helper) |
| G8 | Explosive direction forward recorder (original) and roll-clean record (dataaudit5 E5b) | Futures 20-day volatility includes the unfinished bar (snapshots at 13:55Z, mid-session, and 23:40Z, after the 18:00 New York restart) | low | explosive-snapshot.yml crons; tab-extras.server.ts vol20 vs closedVol20 | Original left as registered. The roll-clean record (2026-12-14-m6-commodity-direction-roll-clean-forward, already a new entry) sets its event line from its own stored session rows, not vol20, and a partial next-date bar disagrees with the board's change and is marked a roll day (never an event); its model input sd250 has one partial bar in 250 | **b** (covered by the roll-clean entry; verified in code). A count of how many of the original record's events had a partial bar needs the stored rows: **c**, integrator DB read, revisit 2026-12-21 |
| G9 | Every forward record since models6 shipped | Not readable from this machine (cron secret; site lock) | medium | `/api/jobs?scorecard=1` is cron-secret only | Integrator reads it after deploy | **c**: models6 merged today; roll-clean first session 2026-12-15; revisit 2026-12-21 |
| G10 | Marketstack 15-year re-tests (brief's break-it item) | Not landed; and not survivor-free (models6 F2) | n/a | ETA 2027-01-02 | Re-run the vol-matched entry's design on it as a NEW entry (regimes 2015-16, 2018, 2020, 2022) | **c**: revisit 2027-01-05 |
| G11 | models6 plan rows still c (F6 earnings ablation, F7 readable p for 33 passes, F12 decay bars, 9 model cards, 13 paper record, 4 spreads, 6 bets calibration, 11 triple barrier, 12 regime layer, 7/8/10) | Carried, not re-opened here | n/a | models6-plan.md section 7 | Unchanged dates | **c** as dated there (2026-12-21 to 2027-01-08) |

## Page wording checked against the corrected evidence

- Under $10: each list now carries its volatility-matched line beside the next-open line; the "bigger swings, no clear
  direction" tier on What to buy stays right (both arms fall 30% more often even matched).
- Best plays: reason and pills as G3.
- What to buy combined model: G6.
- Squeeze and roll-clean tallies: New York day (G7).
- Not changed: the edge ledger texts (generated; G4 is c).

## Checks (real exit codes)

- `node --experimental-strip-types --test` on best-plays, m6-register-fdr, m7-vol-matched, picks-models (and, before the
  rebase dropped it, judge-day): all pass (exit 0).
- test-ledger, evidence, buying-windows, edge-ledger, jobs/lanes: 67 pass, 2 fail locally, both
  `ERR_MODULE_NOT_FOUND @electric-sql/pglite` (the worktree has no pglite; CI installs it).
- No new collector step and no lane seconds (the judge-day field rides the existing tally steps).
- CI on builder/models7 after the last rebase onto builder/integrator 15f11840 (head 6e2b2d9c): run 49252504299 passed (typecheck, full npm test, build). Earlier: run 49248656774 on b70721cc passed Before the rebase: run 49245005366 (head de02ebae): typecheck, full npm test and build passed. An earlier run (49244170600) failed typecheck on combinedMargin's argument type; fixed in de02ebae.

## What the integrator must run after deploy

1. Under $10 page: each list shows "Against stocks of the same recent volatility on the same day: ...".
2. Buying windows, Best plays: heading "Closest candidates (not best plays)", pills "no rise edge", reason line
   "bigger-swings result".
3. Model tab, test ledger: 2026-12-14-m7-cheap-arms-vol-matched reads "passed in part" (B's jump only) with the
   whole-register word; the two other m7 entries read "not yet run" and "descriptive record".
4. `/api/jobs?scorecard=1`: the forward records since models6 (G9), and after 2026-12-15 the roll-clean record's rows.
5. The roll-clean tally's asOf is the New York date after 20:00 New York time.
