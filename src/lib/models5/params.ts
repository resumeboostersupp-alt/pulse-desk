// models5 (prediction models audit, round 5 of 40, 2026-12-25): the forward version's parameters, frozen before any
// forward row exists. Register 2026-12-25-models5-props-injury-team-week-forward: a change to any figure here is a new
// register entry. Nothing here reads the exchange price. Not advice.
export const models5Params = {
  propsInjTeamWeek: {
    registerId: "2026-12-25-models5-props-injury-team-week-forward",
    /** The daily crowd rows' field (oursInj2) and the late rows' kind carry these versions. */
    version: "inj-props-v2",
    lateVersion: "inj-props-late-v2",
    /** The late rows' own kind, so inj-props-late-v1's rows (kind props-inj-late) are never touched. */
    lateKind: "props-inj-late2",
    /** Everything but the week test is weak4's frozen inj-props-v1 (weak4/challengers-params.ts) and models3's late timing. */
    baseVersion: "inj-props-v1",
    /** The cell: rows where the challenger and ours differ by at least this (weak4's own). */
    minDiff: 0.005,
  },
} as const;
