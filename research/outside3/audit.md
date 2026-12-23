# outside3: the second outside-view round (2026-12-22 to 12-23)

Value first, one sentence a change:

- The owner can now trust the cross-venue matchers' figure: on a held-out third labelled blind, the crowd matcher pairs the same question 89% of the time it pairs anything (16 of 18) and finds 84% of the same-question pairs; the attempted version 3 did no better, so it was not adopted.
- A bet card now says plainly when another venue (or a stored forecast) and the base rate disagree by more than their own error, and shows both figures without averaging them or picking one.
- "Do we have an edge?" and every rung's fold now show the outside views' live daily record, per view and kind of question, with its dates, and say "too few to tell" until it is big enough.
- The owner now knows that trading the side a base rate points to, wherever its gap beats the fee and the spread, would have lost money after fees on the later half of the stored history (no edge in any of 12 cells), as expected.

Registers (all appended in their own commits before any outcome or held-out third was read): 2026-12-22-outside3-corpus-as-drawn, -combination, -disagreement, -edge-check, -live-record-display (commit 1), -v3-measure (commit 2, after the working thirds and before third 0 was labelled). No scored entry was re-tuned or re-scored, no bar changed.

## 0. The matcher corpus, labelled blind, and the single measurement

Corpus: the drawn corpus of 2026-12-22-outside2-matcher-corpus, read 2026-12-22 23:31Z through /api/jobs?outside2=corpus: 4,470 events, 2,090 crowd markets, 37,724 candidate pairs; population by stratum same 58 / proxy 87 / rest 37,579 (crowd 54/87/21,504; exchange 4/0/16,075); 345 drawn (lowest hash per stratum: same 150 asked, proxy 100, rest 200; strata smaller than asked are drawn whole). Thirds by first hex digit mod 3: 245 / 46 / 54. All 200 rest pairs fell in third 0: a draw artefact (the lowest hashes of a huge stratum share a first digit), recorded in -corpus-as-drawn before labelling.

Labels (research/outside3/corpus-labels.json: pairId, third, kind, label, reason; no matcher verdict), from the blind file only, working thirds first:

| | same | proxy | different |
|---|---|---|---|
| crowd | 55 | 84 | 114 |
| exchange | 4 | 7 | 81 |
| working thirds (100) | 40 | 54 | 6 |
| held-out third 0 (245) | 19 | 37 | 189 |

Labelling rules held to: a complement or a different threshold, date or wording that could settle differently is proxy, never same by guess; an outcome beyond the 12 the blind file shows is proxy (it cannot be seen to be the same).

Measured once on third 0 (scripts/outside3-corpus.mjs, saved as research/outside3/corpus-measure.json; re-running it on the committed labels reproduces it):

| matcher | pairs | true | false | misses | precision | recall | weighted P / R |
|---|---|---|---|---|---|---|---|
| crowd v2 (as stored) | 157 | 16 | 2 | 3 | 0.889 | 0.842 | 0.889 / 0.832 |
| crowd v3 | 157 | 16 | 2 | 3 | 0.889 | 0.842 | 0.889 / 0.832 |
| exchange (as stored) | 88 | 0 | 0 | 0 | none (no same pair in third 0) | none | |

- v3 not adopted: precision 0.889 is below the registered 0.95 bar, and it found no extra true pair. On the working thirds v3 had gone from v2's 30 true / 6 false / 6 misses to 34 / 6 / 2; those four were all third-1/2 wording quirks that do not recur in third 0. The v3 code is committed (src/lib/outside3/crowd-match-v3.ts) and serves nothing.
- False pairs (2): "2028 Democratic presidential nominee" against "Will Gavin Newsom be the Democratic nominee in 2028?" (the matched outcome is beyond the 12 shown, so labelled proxy: the reported-not-judged count is 1 of 2); and a Kalshi Hormuz "transit calls" market against a Polymarket mirror that settles on different criteria.
- Misses (3), all proxy-stratum, all with a year on one side only (the registered report): Clarity Act law before Jan 1 2028 against signed in 2026; the House impeaching Trump before 2029 against "when will the House impeach Trump again"; Hegseth impeached "by...?" against by the House in 2026. Rest-stratum misses on third 0: 0.
- Working thirds: exchange 4 of 4 true. On third 0 the exchange matcher has no same pair to find, so its precision and recall there are undefined, not zero.

The datacheck2 re-key (pair keys re-keyed from 23:32Z, 133 to 299 pairs): the corpus was read at 23:31:49Z, so its exchange verdicts are the keys as stored before the re-key (registered in -corpus-as-drawn). No exchange pair in third 0 is labelled same, so the re-key changes no measured figure; the exchange "same" population is only 4 pairs, and the re-key's own effect is not measured here.

Caveat: the labeller (me) also wrote v3 from the working thirds; third 0 was labelled only after v3 was committed (commit 90b5db0c), and the labels were committed with no matcher verdict beside them.

## 1. Combination (registered, not scored)

-combination: COMBINED = w a + (1 - w) c, w = (1/Ba) / (1/Ba + 1/Bc) fixed on the earlier half of units with both rungs; cells C1 (against the market: match and beat), C2 (against the better single rung: beat), C3 (the gap trade after fees). C1/C2 need 300 units from 50 events, C3 150 trades from 30 events; BH over the whole register. Scored once, with the 12-31 view-history test (2026-12-12-bet-outside-view-history), on or after 2026-12-31; shown on cards only if C2 beats. Expected: too few to tell, or no. Nothing was scored now.

## 2. Disagreement (shown now; its test is forward)

Rule: rungs a/b and c both exist and |a - c| > max(0.10, 2 sqrt(c(1 - c)/n)), n the base rate's settled sides (src/lib/outside3/record.ts disagreeOf). The line (hover of the board cell, and a row in the panel's ladder list; a "views disagree" mark in the summary; the chip unchanged):

"The outside views disagree: another venue or forecast 70%, the base rate 28%, 42 points apart, more than their own error (14 points). Neither is averaged; neither is a pick."

Registered test (-disagreement), on bet_ladder_marks: D1 the excess absolute next-day move of disagreeing units over agreeing units in the same 10-cent band; D2 the signed move toward rung a. 100 disagreeing units from 30 events (D1 also 300 agreeing); BH whole register; judged once on the first database window on or after 2027-03-22 through /api/jobs?outside3=record (printed, then stored by the integrator). Expected: too few to tell, or no.

## 3. The live record

Read at 2026-12-22 23:34:46Z (/api/jobs?outside1=forward): 1,216 version-1 marks on 1,216 events, first and last day 2026-12-22, ungraded ("not judged before 2027-03-22"). Shown now, per view (another venue or forecast, base rate, even split) and kind of question: settled of marked, first and last marked day, and "too few to tell" until 300 settled from 50 questions; at that size a running Brier difference labelled "running, not the verdict: judged on 2027-03-22". Version 2 rows are counted beside, never mixed in. Even splits are counted and never scored.

- "Do we have an edge?": a new fold "Forward: each outside view's daily record, by kind of question" (src/components/pm-edge.tsx LiveRecordFold), read by pm-edge.server.ts through record.server.ts liveRecordCached (ten minutes per server).
- Every rung's fold on the bet boards: one "Live record (Weather): 0 of N events marked on 2026-12-22 have settled: too few to tell (...; judged on 2027-03-22)." sentence after the rung's own record line; the boards wait at most 1.5 s for it and otherwise go without it.

## 4. The edge check (scored once)

Fresh read, one window: bet_mark_events, bet_results, bet_marks through /api/jobs?backup=page (scripts/outside1-read.mjs), 2026-12-23 00:00:10Z to 00:00:29Z, kept outside the repository: 109,855 event rows, 122,913 result rows, 287,434 mark rows. Units built as outside2 built them (122,819 settled bets, 117,916 scored, 133,480 bet-days from 2026-11-30 to 2026-12-21); the later half (after 2026-12-10) has 66,828. The family: 689 p values (m6's cells, one per later register entry, outside1's 18 and outside2's 32 as stored, these 12). It was built from the register on this branch at scoring time (459 entries); sentiment7's five entries, registered on main at 22:26Z, landed only at the rebase afterwards. With them the family is 694, five more cells at p = 1; every adjusted p here is already 1, so no verdict can change, and the stored result is not re-scored.

Result (src/lib/outside3/edge-results.ts): did not pass. No edge in any cell; the adjusted p is 1 in all 12.

| view | kind | trades | questions | mean return a share after fees | halves | verdict |
|---|---|---|---|---|---|---|
| base rate (v1) | all | 35,235 | 9,983 | −2.19¢ | −2.86 / −1.29 | no edge |
| price corrected by its class's lean | all | 15,283 | 4,334 | −1.66¢ | −2.34 / −0.83 | no edge |
| nearly decided bets | all | 2,073 | 894 | −0.01¢ | +0.13 / −0.19 | no edge |
| pooled base rate | all | 356 | 140 | −7.74¢ | −7.85 / −7.60 | no edge |
| base rate | politics | 314 | 72 | +0.23¢ | +5.82 / −5.87 | no edge |
| base rate | economy | 290 | 116 | −1.75¢ | | too few to tell |
| base rate | weather | 1,818 | 731 | −0.50¢ | −2.21 / +1.55 | no edge |
| base rate | sports | 31,503 | 8,773 | −2.29¢ | −2.92 / −1.44 | no edge |
| base rate | AI and tech | 99 | 45 | −5.21¢ | | too few to tell |
| base rate | crypto | 823 | 136 | −3.05¢ | −3.88 / −2.20 | no edge |
| base rate | entertainment | 324 | 95 | −1.95¢ | −4.33 / +1.00 | no edge |
| base rate | other | 64 | 15 | −2.41¢ | | too few to tell |

Marks without a stored bid and ask are left out, as outside2 left them, so no unit lacked a quote ("no quote" 0 in every cell). These are paper trades on settled bets, for the record only: no order, size or advice.

Between the scorer's commit (3ae2479f, before the read) and the scoring run, the register-family construction was moved from the script into src/lib/outside3/family.ts unchanged (the same p values in the same order), so the disagreement grade can reuse it; and classes.ts carries each mark's quote to its unit unread (no outside2 figure changes; its tests pass).

## Dry-run routes (read only, database window only, 409 outside it)

- GET /api/jobs?outside3=record (cron secret): prints ok, registerIds, judgeOn 2027-03-22, live (rows, first, last, later, cells per rung and family with events, settled, first, last, questions, state, running) and disagreement (rows, units, disagreeing, events, disagreeingEvents); before 2027-03-22 grade null and note "the disagreement test is not judged before 2027-03-22". Expected tonight: live.rows about 1,216 (more after the 12-23 noon run), every cell "too few to tell" or "never scored", disagreement units 0 until a second day's rows exist.
- The edge check needs no route: it is scored.

## Owner questions

1. The matcher stays at version 2 (precision 0.889, below the 0.95 bar). Should a third round label a larger proxy stratum to fix the "year on one side" misses, or is 0.89 good enough to keep showing other venues' prices as context?
2. The disagreement line is shown as plain context now; its forward test is judged on 2027-03-22. Fine to show it before then?

## Skipped (low value now)

- A version 3 of the exchange matcher: no same pair in third 0 to measure it on.
- Scoring the combination now: its registered data (the view-history test) does not exist until 12-31.

## Not verified

- The new fold, the disagreement row and the live lines were not seen rendered (the site is not loaded from this Mac); checked by tests on the source and on the pure functions, and the server half against an in-memory Postgres with every migration.
- /api/jobs?outside3=record has not run in production (it ships with this patch).
- No full local typecheck (by rule); types of the new exports were re-read by hand.

## Window log

- 23:31:49Z outside2=corpus (corpus read, before this round)
- 23:34:46Z outside1=forward (forward size only)
- 00:00:10Z to 00:00:29Z backup=page for bet_mark_events, bet_results, bet_marks (edge check)

## Changelog lines (for the integrator)

- feature: Bet cards now say when another venue and the base rate disagree by more than their own error, showing both figures without averaging them.
- feature: "Do we have an edge?" and each outside view's fold now show the view's live daily record, with dates, and "too few to tell" until it is big enough.
- data: The cross-venue matcher was measured on a held-out sample labelled blind: 89% precise, 84% recall; a new version did no better and was not adopted.
- model: A registered check found no edge in trading where a base rate disagrees with the price by more than fees and spread.
