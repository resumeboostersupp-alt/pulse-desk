// models3 (prediction models audit, round 3 of 40, 2026-12-25): the forward versions' parameters, frozen before any
// forward row exists. Register 2026-12-25-models3-weather-voices-ensemble-forward and
// 2026-12-25-models3-props-injury-late-forward: a change to any figure here is a new register entry. Nothing here reads
// the exchange price. Not advice.
export const models3Params = {
  weather: {
    registerId: "2026-12-25-models3-weather-voices-ensemble-forward",
    version: "wx-ens-v1",
    /** The forward log's shifted voices count only when written by this version of the shift (models2/params.ts). */
    shiftVersion: "wx-fwd-shift-v1",
    /** Equal weights, in this order: NBM and HRRR as shifted, the Weather Service's own figure as written. */
    voices: ["nbm", "hrrr", "nws"],
    /** Three voices further apart than this (F) are read as a bad figure and the challenger does not speak. */
    maxApartF: 12,
  },
  propsLate: {
    registerId: "2026-12-25-models3-props-injury-late-forward",
    version: "inj-props-late-v1",
    /** The rule, factors and matching are weak4's frozen version, unchanged (weak4/challengers-params.ts). */
    baseVersion: "inj-props-v1",
    /** A game's line is written only while its kickoff is more than this far ahead (the one-hour freeze). */
    freezeMs: 3_600_000,
    /** The cell: rows where the late chance and ours differ by at least this (weak4's own). */
    minDiff: 0.005,
  },
} as const;
