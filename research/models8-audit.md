# models8 audit: a third, independent check of the buy signals after models6 and models7 (2026-12-14)

Owner, verbatim: "continue auditing our buying signals and buying indicators for the best indicators", "Focus on
auditing for weaknesses and then upgrading them", "Make it four for each". Brief: `~/.config/pulse-desk/briefs/models7-brief.md`
(models8 section, findings-table rule). Branch `models8` from `builder/integrator` 0a9031da, with models7-a.patch
applied first by `git am -3` (it was NOT on builder/integrator; 11 commits applied cleanly). Written by a builder that
wrote none of models6 or models7.

## Plan (written first)

models6 covered survivorship, regimes, same-bar entry, costs by band, the register-wide correction, live access;
models7 applied a volatility-matched bar to the one correction survivor (Under $10 arm B). Not yet covered: the same
volatility question for every OTHER shown size/jump claim (squeeze, Explosive board, What to buy movers), the bets
value cards' many-cells reading, and a live read of the forward records. Order: (1) find each shown signal's
comparison group; (2) register a volatility-matched re-test for the one shown "passed" jump claim that never had one
(squeeze rebuilt) and companion bars for the running forward jump claims, before any outcome; (3) run the history
re-test once in Actions; (4) fix page wording; (5) read `/api/jobs?scorecard=1`; (6) findings table.

## What each shown signal is tested against (the survey)

| Page / signal | Registered test | Compared with | Volatility-matched? | Return leg? |
|---|---|---|---|---|
| Short squeeze watch, rebuilt score "likely" (shown as passed) | 2026-12-07-squeeze-rebuilt-history + placebo-v2 | all stocks on the same dates; random same-size groups | **no** (until H1) | no |
| Squeeze watch forward | 2026-12-07-squeeze-watch-forward | other stocks scored that session | **no** (H2 companion registered) | no |
| Explosive board forward v2 | 2026-12-08-explosive-board-forward-v2 | fixed sample of the same price band | **no** (H2 companion registered) | no |
| What to buy, big movers (top 10 explosive4) | 2026-12-08-picks-movers-forward | rest of the scored list | no; but 2026-12-12-explosive-top10-forward is the volatility-only bar for the same list | n/a (size) |
| Explosive4 (stocks) | 2026-12-08-explosive4-stocks-history | base rate; volatility-only AUC was a report line (models6 F10) | via explosive-top10-forward (running) | n/a |
| Under $10 arms A/B | 2026-12-02-cheap-stock-jump | any cheap stock | yes (models7 G1) | yes (no edge) |
| Swing setups, swing2 families, horizons | 2026-12-08-swing-setups-history, sw2-* | SPY + random stocks same dates; base rate | no | all did not pass |
| Swing combined list forward v2 | 2026-12-12-sw2-ensemble-forward-v2 | SPY and the other stocks clearing the ATR floor | no (H5) | yes |
| Catalysts explode-next | 2026-12-13-catalysts4-explode-next-forward | other four fifths AND top fifth by the stock's own past moves | partly (own past moves) | n/a |
| Catalysts5 calendar figure | 2026-12-14-catalysts5-* | controls by session, price band, tercile | partly | not run yet |
| Options lean | 2026-12-05-options-lean-history | same-day optionable average | n/a (return) | fails after 0.5% (models6 F17) |
| Kalshi/Polymarket value cards | 2026-12-08-favourite-longshot-bands-forward (judged 2027-06-30) | price after fees, BH over cells | n/a | the descriptive per-card record: H4 |

## The answer in five lines

1. **The squeeze score's "passed" was a volatility result.** Against stocks of the same recent volatility on the same
   dates (registered first, run once, Actions run 49259213019, harness matched the parent to the digit: 89 dates,
   unmatched likely rate 0.074839), the likely group's extra +25% moves shrink from 3.3 points (5.9% vs 2.6%,
   flag-weighted) to **1.2 points, t 2.28 and 1.83 in the halves against a bar of 2.3: NO EDGE**. Its 10-session return
   from the next open after costs is −0.25 points against those peers (t −0.29 / −1.10): **NO EDGE**. 25% of its picks
   sit in the most volatile tenth. By the registered display rule, "likely" on the Short squeeze watch is now a
   description, not a tested call.
2. **Two running forward size records had no volatility bar** (squeeze watch, Explosive board). Companion bars were
   registered while both had 0 graded rows (scorecard read 09:48Z), judged only if the parent passes.
3. **The Kalshi/Polymarket cards said "beat the price after fees in our record"** for single cells out of about a
   hundred read, with no multiple-comparison note on the card (the opportunities list and grid had one). Each card now
   says how many bands were read and about how many would beat by luck alone.
4. **What to buy's big-movers list is graded against the rest of the list**, which a volatility-only list would also
   beat; the page now names the volatility-only check (2026-12-12-explosive-top10-forward) and says what a pass alone means.
5. **Live forward records (G9) read today**: 69 records; no stock-signal record has a graded row yet (squeeze-watch-day
   5 written, explosive-board-day 4, swing2-top20-day 3, swing-setups-day 3, exploder-pick 605, cheap-b 116: all 0
   closed). Nothing to compare with a backtest until about 2027-01. The crowd calibration (4,713 graded, said 37%,
   happened 38%, Brier 0.184 vs 0.235) and BTC 15-minute (760 graded) are in line.

## H1 result table (2026-12-14-m8-squeeze-rebuilt-vol-matched; 4,734 likely stock-dates, none dropped)

| | Earlier half (2,165) | Later half (2,569) | Whole |
|---|---|---|---|
| Matched +25% excess (z) | +1.1 points (2.28) | +1.4 points (1.83) | +1.2 points (2.95) |
| Matched −25% excess (z) | +1.2 (2.26) | +0.4 (0.96) | +0.8 (2.25) |
| Matched 10-session return after cost (z) | −0.15 (−0.29) | −0.33 (−1.10) | −0.25; at 2x cost −0.22 |
| Best month out (2024-07) | | | −0.40 |
| Placebo (200 same-cell draws) | jump beaten by 99.5%, 0.5% of draws clear the bar (not void); return beaten by 13.5% | | |
| Later-half BH (2 cells, q 0.10) | jump p 0.034 (adj 0.068), return p 0.87 | | |
| Verdicts | **JUMP NO EDGE**, **RETURN NO EDGE** (the whole-record z 2.95 is not the bar; each half needed 2.3) | | |

The whole-register correction (models6 F7) counted the parent at p = 1 ("no readable p"); this entry gives the readable
p, and its later-half jump p 0.034 would not survive the register-wide correction either (rank-2 threshold about 0.0002).

## Findings table (a = implemented and verified, b = re-tested by a new registered entry with its outcome, c = blocked with reason and revisit date)

| # | Model / page | Weakness | Severity | Evidence | Fix | Status |
|---|---|---|---|---|---|---|
| H1 | Short squeeze watch, rebuilt score "likely" (shown as "tested, passed") | Passed against ALL stocks; the likely group falls 25% 2.7x as often too; never checked against same-volatility stocks; counted at p = 1 in the register-wide correction | high | squeeze-rebuilt-results.ts: likely 7.5% up / 4.5% down vs 2.6% / 1.7% | New entry 2026-12-14-m8-squeeze-rebuilt-vol-matched, registered 09:50Z (41bffc3f; first pushed as 857e64a5) before the scorer and data export existed; run once in Actions | **b**: JUMP NO EDGE, RETURN NO EDGE. Display **a**: `squeezeCall` takes the kept result; "likely" no longer a tested call; summary and How-to-read lines say why (unit-tested; live check owed after deploy) |
| H2 | Squeeze watch forward, Explosive board forward v2 | Forward size claims judged against stocks at large only (the arm-B shape) | medium | register passRules; scorecard 0 graded rows | Companion bars 2026-12-14-m8-forward-size-vol-companions, registered before any graded row | **c**: judged only when a parent passes (not before 60 counted sessions, about 2027-03); the tally code is owed at that judge step; revisit 2027-03-01 |
| H3 | Register-wide FDR (models6 F7) | Squeeze rebuilt and its placebo counted at p = 1 ("no readable p") though t ≈ 5 | low | m6-register-fdr-results.ts perEntry | H1 supplies a readable matched p (0.034 later half): it does not survive either | **b** (answered by H1; no shown word changes) |
| H4 | Kalshi / Polymarket event cards ("our record at this price") | A single cell's "beat the price after fees" shown without the many-cells caveat | medium | recordSentence in bet-value.tsx; about 100 cells read | `luckyBeats` (bet-value.ts): the card says "N of the M bands read beat the price, where about K would by luck alone" | **a** (unit test; live check owed) |
| H5 | Swing combined list forward v2 (2026-12-12-sw2-ensemble-forward-v2) | Its bar is vs SPY and the other floor-clearing stocks; a high-ATR list beats SPY in a rising market by beta | low | passRule | A beta / volatility-matched companion, registered before its judge date | **c**: 3 sessions written, 0 graded; revisit 2027-02-01 (before 30 graded sessions) |
| H6 | What to buy, big movers (2026-12-08-picks-movers-forward) | Graded against the rest of the scored list; a pure volatility list would pass too | low | register; top-picks.tsx | Page names 2026-12-12-explosive-top10-forward (the volatility-only bar for the same list) and says a pass here alone means bigger swings | **a** (wording; live check owed) |
| H7 | Every forward record (models7 G9) | Not read since models6 | medium | /api/jobs?scorecard=1 read 2026-12-14T09:48Z (HTTP 200) | Read; summarised above | **b** for today's read (no stock record graded yet); next read **c**, revisit 2027-01-05 when 10-session records first grade in numbers |
| H8 | models6 F6 (earnings dates not point-in-time) | Was blocked on the FINRA folders missing from the encrypted export | n/a | models6 F6 row | builder/models8-data now holds explosive/finra + squeeze-shortvol, encrypted, SHA-256 listed | **c**: data unblocked; the ablation needs its own entry and scorer; revisit 2026-12-21 |
| G4, G8, G10, G11 | models7 carried rows | as models7-audit.md | | | unchanged | **c** at models7's dates (2026-12-21, 2026-12-21, 2027-01-05, 2026-12-21 to 2027-01-08) |

## Earlier (a) rows still true live?

- models6 F11 (`/api/jobs?scorecard=1`): **true live** (200, 69 records, 2026-12-14T09:48Z).
- models7's rows (G1-G3, G6, G7 display): models7 merged into builder/integrator during this run (f58825d8 lineage);
  whether the integrator has deployed it could not be read from here. Owed: the integrator's page checks below.
- models6 F1/F15/F16/F4 page wording: behind the site lock; owed by the integrator after deploy.

## Checks (real exit codes)

- `node --experimental-strip-types --test` m8-squeeze-vol-matched, squeeze-rebuilt, test-ledger, bet-value,
  m7-vol-matched, jobs/lanes, best-plays: 62 pass, 0 fail (exit 0). No new collector step, no lane seconds.
- Actions run 49259213019 (models8 backtests on 7ed4c25e): success.
- CI on builder/models8: run 49260343739 failed typecheck (literal types from 'as const' in the kept results file; the test's fake history); fixed in the next commit; run 49264941538 on the final head was still running at hand-back (the integrator reads its result)

## What the integrator must run after deploy

1. Short squeeze watch: rows read "likely ... · passed against all stocks, not against same-volatility stocks:
   description only"; the summary line ends with "Against stocks of the same recent volatility on the same dates ...
   no edge ...".
2. Kalshi or Polymarket card whose record cell reads "beat": the sentence names the bands read and the luck count.
3. What to buy, big movers: the "what" line names 2026-12-12-explosive-top10-forward.
4. Model tab test ledger: 2026-12-14-m8-squeeze-rebuilt-vol-matched reads "did not pass" with both units; the companion
   entry reads "running".
5. Delete builder/models8, builder/models8-run once merged; keep builder/models8-data (F6 needs it).
