# pipeline10 audit

Owner 2026-12-21: "make sure there are no errors to make sure we're achieving maximum accuracy" and "We must ensure no staleness".

## The question, and the bar, written before the counts

**Claim to test.** Yahoo's batched daily answer (v7 spark) leaves out a session whose close lies on the straight line between the closes beside it.

**Seen before the bar was written** (so not counted as a test of it): 12-17 for TK, NWL, HL, CARR, CUBE, KEYY and NSTR, the other 12-17 rows in part a's dry run, and CUBE 12-08.

**On the line** means: closes rounded to the cent (to a hundredth of a cent under $1), and twice the missing close equals the sum of the closes of the two sessions beside it. For a run of missing sessions, every one lies on the line between the closes either side of the run, counted in sessions, to within half a cent.

**Test 1, are missing sessions on the line?** Missing sessions whose close a second store holds, against all sessions of the same stocks and window in Marketstack's bars. *Decisive*: 30 or more missing sessions, at least 90% on the line, and at most 5% on the line among all sessions. *A cause, not the only one*: 50% to 90%. *Not held*: under 50%.

**Test 2, are sessions on the line always missing?** Sessions on the line by Marketstack's bars that one Yahoo answer could have dropped (inside the history written by the first two-year read, up to 2026-12-07): the share closes_daily lacks. *Complete rule*: at least 90%. Lower than that, a session on the line is not proof of a drop.

Only if both are met is "a dropped day equals the halfway close" put to the owner as a choice. It is not built here either way.
