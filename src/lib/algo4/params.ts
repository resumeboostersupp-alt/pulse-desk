// algo4 (the learning engine, round 4 of 175, 2026-12-27): fixed settings for the engine's fourth slice: closing line
// value v2 (every stored exchange price), its censoring read, conformal intervals by due date (Wave A T1.3) and the search
// that skips repeats. Every figure a register entry names is copied from that entry and never changes for it (a change is
// a new entry). The engine still only proposes. Not advice: no orders, no sizing.
//
// IMPORTS: none, so the node test runs this file.

export const algo4Params = {
  version: "algo4-v1",
  /** The register's entry count at this build (research/register.json, with algo4's five entries). */
  registerCount: 590,
  /** The nightly summary's key for this slice's block (algo_nightly.summary->'algo4'). */
  summaryKey: "algo4",
} as const;

/** Closing line value v2, Props (register 2026-12-27-algo4-clv-v2-props-last-price-forward). FROZEN for that entry. */
export const clv2Rule = {
  registerId: "2026-12-27-algo4-clv-v2-props-last-price-forward",
  v1Id: "2026-12-27-algo3-clv-leads-props-forward",
  /** Stored rows whose `quoted` is the exchange's price. props-inj-late(2) rows are left out: theirs is our own chance. */
  kinds: ["crowd", "props-news", "props-offline"] as readonly string[],
  forwardFrom: "2026-12-30T00:00:00.000Z",
  minUnitRows: 5,
  firstLook: "2027-01-30",
} as const;

/** Which contracts have no close (register 2026-12-27-algo4-clv-censoring-read): history rows only. */
export const censorRule = { registerId: "2026-12-27-algo4-clv-censoring-read", before: "2026-12-28T00:00:00.000Z" } as const;

/** Conformal intervals by due date, conf-v1 (register 2026-12-27-algo4-conformal-intervals-read). FROZEN. */
export const conformalRule = {
  registerId: "2026-12-27-algo4-conformal-intervals-read",
  version: "conf-v1",
  groups: ["Weather", "Props"] as readonly string[],
  minUnitRows: { Weather: 3, Props: 5 } as Record<string, number>,
  /** Floor of the scale, in Brier points. */
  floor: 0.005,
  /** Calibration units are due at least this many days before the target due day. */
  gapDays: 2,
  levels: [0.8, 0.9] as readonly number[],
  /** The rival's normal multipliers, for comparison only. */
  rivalZ: [1.2816, 1.6449] as readonly number[],
  /** The history replay judges only units due before this day. */
  replayBefore: "2026-12-28",
} as const;

/** The forward coverage test (register 2026-12-27-algo4-conformal-weather-coverage-forward). FROZEN. */
export const coverageRule = {
  registerId: "2026-12-27-algo4-conformal-weather-coverage-forward",
  group: "Weather",
  level: 0.8,
  dueFrom: "2026-12-30",
  dueTo: "2027-02-28",
  judgeOn: "2027-03-03",
  bar: 0.7,
  ceiling: 0.9,
  minUnits: 200,
  minDays: 30,
} as const;

/** The search that skips repeats (register 2026-12-27-algo4-search-skips-repeats-read). FROZEN. */
export const searchRule = { registerId: "2026-12-27-algo4-search-skips-repeats-read", overlapCorr: 0.8, overlapShare: 0.5 } as const;

/** The store-only rows that keep the price of a contract the Props board no longer shows. */
export const offlineParams = {
  kind: "props-offline",
  version: "props-offline-v1",
  /** The late write's window before kickoff (the same as bp7's write right after inactives). */
  writeFromMs: 85 * 60_000,
  writeToMs: 10 * 60_000,
} as const;
