# audit27: data, formulas and grading (audit track round 16 of 40, 2026-12-26)

Focus G2 and G4 (briefs/focus-1225.md), with the Weather trace also feeding G1 (the Weather rows are the inputs of the
Weather Brier gap). Base refs/remotes/origin/main 2dd85d96 (sig15-a changelog).

Ranked by value before building:
1. Item 1 (G2): a deploy-check test of the grading queue failed at random. Every red run blocks a ship and e-mails the
   owner; the grading code it guards is what grades the first buy records. Highest value, smallest change.
2. Item 3 (G4, G1): the Weather pipeline had never been traced. Its rows are what the Weather score (ours 0.1228 against
   the price 0.1006) is made of, so a formula or grading slip there would make G1's gap wrong.
3. Item 2 (G2): the full-day reads of audit23's settle cross-check and the caller tallies.
4. Item 4 (G4): the two-missed spell rule's first 24 hours: due about 09:10Z on 12-27, after this round.

LIVE_PLACEHOLDER

## Changelog lines

- fix: A deploy-check test of the bets grading queue no longer fails about one run in seven: two of its test markets could close in the same millisecond. It checks the same rule as before.
- data: Every written Weather chance can now be traced back to one forecast centre and one spread per city and day, its grade to the settled temperature, and the Weather score on the Record page to its rows; the newest write's 42 rows matched their formula exactly.
