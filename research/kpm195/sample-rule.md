# kpm195: which BUYs are followed (written before any was followed)

**Said openly:** the builder had already seen the 40 rows of one stored list (30 December, 22:08 UTC) while looking for where BUYs are stored.
So the rule below is fixed by a hash, not by what looked wrong there. Faults seen in passing outside the sample are told apart in the note.

1. **The pool.** Every distinct BUY or lean (exchange, bet, side, reason) in the stored copies this round can read:
   the four stored lists of Best bets of 30 December 2026 (10:40, 13:09, 21:39 and 22:08 UTC), the model leans and kept sets on them,
   the boards' BUYs in the stored copy of the Both board of that day, and the ladder BUYs the site's own code makes from the stored prices of 06:30 UTC joined with the stored questions.
   Where a BUY stands on more than one list, its newest copy is used.
   If a live route shows BUYs on a board today, they join the pool as counts only.
2. **Groups.** Kind of BUY by exchange.
3. **The size.** All of a group with fewer than five. Then one more from each group in turn until there are 60 or none is left.
4. **The order in a group.** By the SHA-256 of `kpm195|` and the BUY's key. Nobody picks.
5. **What is not done.** No ending is looked up, no later price of a BUY is read, no figure of a record is used.
6. **If a kind has no stored BUY**, that is said; its path is followed on made-up rows by the test.
