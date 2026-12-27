// bp9 (beat the price, round 9 of 40, 2026-12-27): the frozen figures of the late-news cell (register
// 2026-12-27-bp9-props-late-news-worth-forward), set before any settlement of a contract with an inactives row was
// read. A change to any figure is a new registered version with its expected answer first. Not advice.
const HOUR = 3600_000;
export const bp9Params = {
  lateNews: {
    registerId: "2026-12-27-bp9-props-late-news-worth-forward",
    /** The late row: bp7's store-only kind and slot. */
    kind: "props-news",
    slot: "inactives",
    /** Inactives rows made before this are left out (the early 12-27 slate, whose price moves were seen first). */
    from: "2026-12-27T19:30:00Z",
    /** Contracts due at or after this are left out (the final look is read on 2027-02-17). */
    dueBefore: "2027-02-16T00:00:00Z",
    /** The scored first crowd row must be at least this much older than the inactives row. */
    minGapMs: 6 * HOUR,
    minUnits: 300,
    minDueDays: 5,
    /** The mean d at which news counts as a binding limit: a quarter of the scoreboard's 0.0085 gap. */
    binding: 0.0021,
  },
} as const;
