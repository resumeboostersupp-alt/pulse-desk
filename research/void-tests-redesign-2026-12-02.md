# Redesign of the two void foreign-index tests (2026-12-02)

No real result was read: every figure comes from placebo or simulated data.

```
SOUND
Both entries are sound once the fixes below are folded in. Without those fixes, neither gate was independent. No real result was read: every number below comes from simulated outcomes or simulated swings, using the real calendar, held months and labels.

SWING-WITHIN-V2: sound with fixes, and conservative in H1.
- The method was chosen using the P2 shift set and P3 seed 7301. The redesign then registered those same checks as the gates. The seed and algorithm are fixed, so the gates would only have reproduced numbers already known.
- P2 under the new rule is close to automatic. It ranks a shifted t against the other shifted t values, so it can fail only through edge effects. It stays as a code check, not a size check.
- Fix: the deciding size gates are now P3a (same model, seed 7501, never run) and P3b (a different, slower-memory model: fractional noise with d = 0.35, seed 7502).
- My runs on other fresh seeds:
  - AR-mix null, seed 7411, 200 runs: H1 0.5% up / 2.0% down, H2 2.5% / 3.0%. The registered SE gave 8.5% / 9.0% in H1.
  - Fractional d = 0.35 null, seed 7412: H1 1.0% / 1.5%, H2 3.0% / 4.5%.
  - Whole period, unseen arm, seed 7413, 150 runs: 0.7% / 2.7%.
  - So the method holds outside the model it was tuned on.
- Power was not widened until nothing can pass, but H1 pays for being conservative. At a 1.22x gap my fresh seed found H1 clear up in 52% of runs (the design said 63%) and H2 in 94%. At 1.5x, H1 is about 98%. The fixed-block alternative has more H1 power (80%), but it broke its size under the slower-memory null (5.5% false up in H1), so keeping it as report-only is right.
- No year cut-off or block length decides the result. The 24-month exclusion and the t >= 2 bar are inherited, and the rule can only be stricter than the registered one.

FLIP-RECAL-V2: sound with fixes. One weakness is now stated in the entry.
- Calendar: yes, it is known in advance. The day-of-week rate uses only the index's own valid session dates in the 364 days before the month. It never touches an outcome, so choosing it on the real calendar cannot tune the result.
- Dropping chances under 0.005 does not hide over-statement. That set carries about 15 stated flips per half. In my runs with the true swing at 0.85 and 0.90 of the stated swing, R and the z tests matched whether the low-chance sessions were included or not: |z| >= 2.2 in 77% / 80% of runs at 0.85 either way, and R 0.844 against 0.841.
- Tuning:
  - The 2.2 limit was picked after seed 5201 put |z_L| >= 2.0 at 8.0%. It was set on simulated data only, but it does loosen the real test. In my seeds the z SD is 1.04-1.10, so 2.2 is defensible, provided the gate uses a fresh seed.
  - The 'k_use = 1 if |k* - 1| < 0.03' rule was written after k* = 0.99 was known on seen data. Fix: k = 1 is fixed outright. k* stays as a reported value and a code-drift check (VOID if it moves more than 0.01 from 0.99). The 'beats k = 1' condition is dropped.
  - Seeds 5201-5205 (design) and 6611-6615 (this review) are spent, so the gate uses seed 6601.
- My fresh-seed check of the chosen design (seed 6611, 200 replicates; seed 6612, 100):
  - Mean R 1.003 / 1.005 and 0.995 / 1.005.
  - |z| >= 2.2 in 4.5% / 2.5% and 3.0% / 5.0%.
  - |z_L| >= 2.2 in 2.5% / 3.5% and 2.0% / 5.0%.
  - Tail check failures 0%, tail rate 0.057%.
  - Joint pass for a calibrated formula 91%.
  - The VOID rule reproduced on the same data: mean R 0.90 / 0.93.
- Weakness: if the formula over-states by about 10% (true swing 0.90 of stated, R about 0.89), it still gets a full PASS in 34% of runs. At about 15% over-statement (R about 0.84) that falls to 5%. With fat tails (t with 4 degrees of freedom): R about 0.965, PASS 82%, and tail flips about twice the stated count but still about 0.1%.

FAULTS
SWING: the gates were not independent. The redesign chose the method with the P2 shift set and P3 seed 7301, then registered the same P2 and seed 7301 as the gates. The seed and algorithm are fixed, so the gate outcome was known in advance. Fixed: P3a now uses fresh seed 7501, and a new out-of-family P3b (fractional noise d = 0.35, seed 7502) is a gate. P2 is relabelled as a code check.
SWING: P2 under the studentized shift rule is close to automatic. It ranks a shifted t among the other shifted t values, so it can fail only through edge effects. It cannot certify the rule's size. Only the synthetic nulls can.
SWING: the power was overstated by seed noise. At a 1.22x gap the design said H1 63%; fresh seed 7411 gave H1 52% and H2 94%. Full PASS at 1.22x is about 0.45-0.55, not 0.55. The prior was cut from 0.5 to 0.45.
SWING: H1 is conservative (false clear-up about 0.5-1% against 2.5% intended), so H1 power is lower than the fixed-block method's (80% at 0.20). That is acceptable, because the fixed-block t broke its size under the slower-memory null (5.5% false up in H1). It stays report-only.
FLIP: the gate seed 5201 was used in design, including at the 2.0 limit, which is what led to 2.2. Seeds 5201-5205 and 6611-6615 are spent. Fixed: the gate seed is 6601 and the robustness seeds are 6602-6603.
FLIP: the limit was raised from 2.0 to 2.2 after seeing simulated results near the 8% gate. That used simulated data only, so it cannot have tuned on real outcomes, but it loosens the real test. It is kept, because the z SD is 1.04-1.10 over 7 seeds. Results at 2.0 must also be reported, along with the fact that a 10% over-statement passes about a third of the time.
FLIP: the k_use dead zone (|k* - 1| < 0.03) was written after k* = 0.99 was known on seen data, and k* depends on the clip chosen (0.96 at 0.003). Fixed: k = 1 is fixed outright. k* is reported only, with a code-drift VOID if it is more than 0.01 from 0.99. The 'beats k = 1' condition is dropped. The hint-4 line now uses F, which equals F1.
FLIP: dropping chances under 0.005 does NOT hide over-statement. In my over-statement simulations, R and z on C and on all sessions moved together. R on C plus U is now also reported.
FLIP: the weak spot is power against small over-statement. With true swing 0.90 of stated (R about 0.89), a full PASS still happens 34% of the time. The entry now says a PASS rules out about 15% over-statement, not 10%.
FLIP: the calendar is truly known in advance. The day-of-week rate uses only the series' own past session dates and break months, never an outcome. No fault.

BUILD PLAN
0. Register both corrected entries in research/register.json with real ids and dates, committed by whoever is allowed to commit. Nothing runs before that. Keep the old VOID results files unchanged.

1. New library scripts/xasset-hints-v2-lib.mjs, importing xasset-hints-lib.mjs unchanged. It adds:
   - sessionsLeftDow: the 364-day day-of-week rate, the 182-day minimum and the weekday fallback, with no fixed-date-holiday branch.
   - rotateLabels and shiftReference: offsets 24..M-24 only, Q at floor(0.975(n-1)) and ceil(0.025(n-1)).
   - longMemoryNull(kind, seed): kind 'ar3' uses the grid fit and 400-month burn-in; kind 'fd' uses a d = 0.35 moving average with 900 weights, rescaled to unit variance.
   - imBlocks, reported only.
   - Unit checks:
     - The weekday fallback matches the hand counts.
     - The day-of-week rule equals the weekday count on a synthetic Mon-Fri calendar.
     - The oracle-left simulation gives mean R 1.00 +/- 0.01.
     - shiftReference never includes offsets 0-23 or M-23..M-1.

2. scripts/backtest-swing-within-v2.mjs, built from backtest-swing-within.mjs:
   - Run P1 unchanged (seed 5101).
   - Run P2 as a code check.
   - Run P3a (ar3, seed 7501) and P3b (fd 0.35, seed 7502), 400 runs each, over H1, H2 and the whole-period unseen arm.
   - Report the design seed 7301 alongside.
   - Print SE, Q_lo and Q_hi before any Dbar. On VOID, compute no gap.
   - Write src/lib/swing-within-v2-results.ts.
   - Runtime: about 1 minute for P2, about 10 minutes for P3a plus P3b.

3. scripts/backtest-flip-recal-v2.mjs, built from backtest-flip-recal.mjs:
   - Stage 1 uses sessionsLeftDow and a 0.001 clip, records k* at 4 clips, and checks drift (VOID if |k* - 0.99| > 0.01). The forecast uses k = 1 and T is clipped at 0.001.
   - Stage 2 uses unclipped F, the C/U split, the 2.2 limit, log loss clipped at 0.001, and the (f) tail check. It also reports results at 2.0, R on C plus U, and F at k*.
   - Placebo: 400 replicates on seed 6601, with sessions selected by the simulated price, plus the mean-R and (f) gates. Robustness runs: seed 6602 at common-shock share 0.8, seed 6603 with t4 shocks, the weekday count, and the 1% floor.
   - On VOID, read no check close.
   - Write src/lib/flip-recal-v2-results.ts, with the stage-1 record and its sha256.

4. Reviewer pass before any real number is printed:
   - Re-run only the gate sections. Compare P2 with the design values within 2 points. Compare P3a, P3b and the flip placebo with the expected ranges in the entries; they are fresh seeds, so allow seed noise of about 2-3 points.
   - Grep both scripts to confirm the check close and the real gap are not read before the gate verdict.
   - Confirm stage 1 is frozen before any foreign file loads.
   - Confirm seeds 7301 and 5201-5205 are not the deciding seeds.

5. Run swing-v2, then flip-v2, one at a time. Site wiring happens only after a PASS, as a separate step, with the changelog after deploy.

My throwaway checks are in /private/tmp/claude-501/-Users-campbellaabbott-Documents-GitHub-resume-signal-pro-New-Folder-With-Items/6f30db3c-00d4-41c6-8fd4-b280238275aa/scratchpad/redesign/: sk-flip.mjs, sk-swing.mjs and their sk-*.txt outputs. The entries are in sk-entries.json in the same folder.

NOTES
No real result was read or computed. Every check used simulated outcomes or simulated swings, on the real calendar, held months, L and labels. Only `realAbove`, the real price at a session compared with L, was loaded, and it is not used in the sim-selected set.

No existing file was edited. No git, npm test, servers or network.

Review scripts and outputs are in /private/tmp/claude-501/-Users-campbellaabbott-Documents-GitHub-resume-signal-pro-New-Folder-With-Items/6f30db3c-00d4-41c6-8fd4-b280238275aa/scratchpad/redesign/:
- sk-flip.mjs: from flip-placebo3. Adds a true-swing scale TS, t shocks TDF, a tau-0 variant, the 1%-floor VOID variant and the (g) tail.
- sk-swing.mjs: from swing-eval. Adds a SEED env and a fractional-memory null FD.
- Outputs: sk-flip-cal-6611.txt, sk-flip-scen.txt, sk-swing-fresh.txt, sk-swing-fd35.txt, sk-swing-whole.txt.
- Entries: sk-entries.json (pretty) and sk-entries.min.json.

Bug note: in the first sk-flip run, the unseen-arm R mixed three variants (mean 0.974). That was my bug and was fixed for the later runs. The design's 0.998 for the unseen arm stands.

Seeds now spent and not usable as gates: 5201-5205, 6611-6615, 7301 and 7411-7413. The corrected entries gate on 7501, 7502 and 6601.

The entry ids keep the "2026-12-xx-" prefix; replace "xx" with the real registration date.

PLACEBO EVIDENCE
All figures below come from placebo and simulated data only. The throwaway scripts are in /private/tmp/claude-501/-Users-campbellaabbott-Documents-GitHub-resume-signal-pro-New-Folder-With-Items/6f30db3c-00d4-41c6-8fd4-b280238275aa/scratchpad/redesign/ (swing-p2.mjs, swing-eval.mjs, swing-synth.mjs, flip-placebo*.mjs, left-rules.mjs, flip-left.mjs, flip-stage1.mjs).

SWING-WITHIN, chosen method: a studentized circular-shift test. A half is 'clear up' only if t >= 2 (registered SE) AND t is at least the 97.5th percentile of the same t over all label shifts s = 24..M-24.
- P2 on the real label structure (real swings, labels shifted; each shift s0 judged against shifts at least 24 months away from s0 and from 0):
  - H1: up 4.6%, down 4.1% (registered: 7.0% and 12.9%)
  - H2: 4.3% and 4.3% (registered: 7.4% and 4.9%)
  - Whole period: 2.1% and 3.2% (registered: 2.1% and 10.7%)
  - Whole period, strictly unseen arm: 1.6% and 3.5% (registered: 1.6% and 9.7%)
  - All are under the 8% limit, in both directions.
- P3 synthetic long-memory null (real labels; fake swings from a 3-part AR(1) mix fitted to the swing autocorrelation: phi 0.31, 0.92, 0.99; weights 0.361, 0.495, 0.084; white 0.060; cross-market share 0.56; seed 7301):

  | Sample | Runs | Chosen method (up / down) | Registered SE (up / down) |
  |---|---|---|---|
  | H1 | 400 | 0.8% / 1.3% | 7.5% / 6.5% |
  | H2 | 400 | 3.8% / 4.3% | 3.8% / 4.5% |
  | Whole | 200 | 0.0% / 1.0% | not run |
  | Whole unseen | 200 | 0.5% / 1.5% | not run |

- Other candidates, for comparison (up / down):
  - Shift-SD as the SE: P2 H1 4.1% / 0.7%, synthetic H1 0% / 0.5%. Too conservative.
  - Plain rank p-value: P2 H1 3.8% / 2.4%, synthetic H2 5.5% / 4.3%.
  - Labels shifted within each index's own date range: synthetic H1 15.8% / 13.6%. This breaks cross-market co-movement, so it was rejected.
  - Fixed blocks (Ibragimov-Mueller, 8 blocks in H1, 6 in H2): P2 H1 1.4% / 1.2%, H2 1.9% / 6.2%; synthetic H1 2.5% / 4.0%. Honest, but it replaces Dbar with an average of block gaps, so it is reported only.
- P1 (memoryless tilt) passed already (|mean|/SD 0.047 and 0.110) and is unchanged.

FLIP-RECAL, chosen design: sessions left counted from each index's own day-of-week session rates over the 364 days before the month; no floor on the stated chance; calibration scored only on sessions stated at 0.005 or more; |z| and |zL| limit 2.2; placebo scores only sessions where the simulated price is above L. The placebo uses the real calendar, real held months, L, start level and s60, with simulated outcomes. Results with the common-shock share 0.5:

  | Seed, runs | Half | Mean R | |z| >= 2.2 | |zL| >= 2.2 | R interval outside 0.67-1.5 |
  |---|---|---|---|---|---|
  | 5203, 400 | H1 | 1.007 (SD 0.090) | 5.3% | 3.8% | 2.0% |
  | 5203, 400 | H2 | 1.005 (SD 0.077) | 2.5% | 2.5% | 0.3% |
  | 5205, 200 | H1 | 0.993 | 5.0% | 4.5% | 1.5% |
  | 5205, 200 | H2 | 1.000 | 2.0% | 2.0% | 0.0% |
  | 5201, 200 | H1 | 1.004 | 6.5% at 2.0 | 7.0% at 2.0 | not recorded |
  | 5201, 200 | H2 | 1.006 | 7.5% at 2.0 | 8.0% at 2.0 | not recorded |

- Correlated-shock robustness, common share 0.8 (seed 5204): mean R 1.006 and 0.999; |z| >= 2.2 in 1.5% and 4.5%; |zL| >= 2.2 in 1.5% and 3.5%; interval outside in 6.0% and 8.5%. All within the gate.
- Compared with the registered rule on the same data (W, 1% floor): mean R 0.934 and 0.958, |z| >= 2 in 70.5% and 49.0%. This reproduces the VOID.
- Effect of each change:
  - Floor removed but weekdays still counted: mean R 0.983 and 0.982, with mean z -0.4. Weekdays stay biased.
  - Day-of-week rule plus the extra fixed-date-holiday rule: R 1.011 and 1.009, slightly over. Not chosen.
  - Exactly known sessions left (oracle): R 1.001 and 1.004. This confirms the simulation machinery is exact.
- Joint pass rate for a perfectly calibrated formula (seed 5205): (a) both halves at 2.2: 92.0% (86.5% at 2.0); (b) 100%; (f) unseen arm 100% (mean R 0.998, SE 0.061).
- Tail below 0.005: stated 14 flips against about 14-17 observed per half, in about 32,000 / 27,600 sessions. The observed rate is about 0.05%, so it is never near the 1% bar.
```
