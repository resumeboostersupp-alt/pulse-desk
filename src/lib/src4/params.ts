// src4 (free sources round 4 of 10, 2026-12-25): the frozen parameters of this round's forward record, fixed before
// any row exists (register 2026-12-25-src4-sleeper-props-pre-kickoff-forward). A change to any figure here is a new
// register entry. Nothing here reads the exchange price. Not advice.
export const src4Params = {
  sleeperProps: {
    registerId: "2026-12-25-src4-sleeper-props-pre-kickoff-forward",
    version: "sleeper-props-v1",
    kind: "props-sleeper",
    /** A game's lines are written once, while its kickoff is between these two (the one-hour freeze, a 4-hour window). */
    minAheadMs: 3_600_000,
    maxAheadMs: 4 * 3_600_000,
    /** The kept trending lists must have been read this recently before the write, and never after it. */
    trendingFreshMs: 3 * 3_600_000,
    /** The kept Props board must have been read this recently before the write. */
    boardFreshMs: 12 * 3_600_000,
    /** The lists read: Sleeper's 24-hour add and drop lists, top 25 each (src1's reader, unchanged). */
    lookbackHours: 24,
    listSize: 25,
    /** Judged at the first of: this many graded drop-listed lines from at least `minDays` game days, or after `judgeAfter`. */
    judgeAtDropRows: 40,
    minDays: 4,
    judgeAfter: "2027-02-16",
    bootstrap: { draws: 2000, seed: 20261225, level: 0.9 },
  },
} as const;
