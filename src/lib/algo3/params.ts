// algo3 (the learning engine, round 3 of 175, 2026-12-27): fixed settings for the engine's third slice: closing line
// value (TR1), the skeptic gate (T1.6) and edge labels (TR2). Every figure that a register entry names is copied here
// from that entry and never changes for it (a change is a new entry). The engine still only proposes: nothing here
// changes a shown chance, pick, page, verdict or register entry. Not advice: no orders, no sizing.
//
// IMPORTS: none, so the node test runs this file.

export const algo3Params = {
  version: "algo3-v1",
  /** The register's entry count at this build (research/register.json, with algo3's four entries). */
  registerCount: 581,
  /** The nightly summary's key for this slice's block (algo_nightly.summary->'algo3'). */
  summaryKey: "algo3",
} as const;

/**
 * TR1 closing line value (register 2026-12-27-algo3-clv-leads-weather-forward and -props-forward). The close per
 * group: the last crowd row of a contract made strictly before its start; the open is its first made row.
 */
export const clvRule = {
  weatherId: "2026-12-27-algo3-clv-leads-weather-forward",
  propsId: "2026-12-27-algo3-clv-leads-props-forward",
  /** Forward rows start here: the entries' cells are first rows made at or after this time. Rows before it are history. */
  forwardFrom: "2026-12-28T00:00:00.000Z",
  /** Game groups: the start is the kickoff (detail.kickoffAt of any crowd row of the same game), else this UTC hour of
   *  the game date in the ticker (before any kickoff of that US date). */
  gameGroups: ["Props", "NFL", "NBA"] as readonly string[],
  fallbackKickoffHourUtc: 14,
  /** Station-day groups: the start is local standard midnight of the ticker's date at the station. */
  stationGroups: ["Weather", "Climate"] as readonly string[],
  /** A unit (station-day for Weather, stat-day for Props) needs at least this many rows carrying a CLV of ours. */
  minUnitRows: { Weather: 3, Props: 5 } as Record<string, number>,
  /** The entries' first checkpoint dates (the agreement on forward rows is never computed before them). */
  firstLook: { Weather: "2027-01-20", Props: "2027-01-27" } as Record<string, string>,
} as const;

/**
 * Kalshi daily temperature series -> the station's standard offset from UTC in hours (src/lib/weather-forward.ts's
 * station table: America/New_York 5, America/Chicago 6, America/Los_Angeles 8). Kalshi settles these on the local
 * standard-time day.
 */
export const SERIES_STD_OFFSET: Readonly<Record<string, number>> = {
  KXHIGHCHI: 6,
  KXHIGHMIA: 5,
  KXHIGHAUS: 6,
  KXHIGHTBOS: 5,
  KXHIGHTDC: 5,
  KXHIGHLAX: 8,
  KXLOWTNYC: 5,
  KXHIGHNY: 5,
  KXHIGHDEN: 7,
  KXHIGHPHIL: 5,
};

/** T1.6 the skeptic gate (register 2026-12-27-algo3-skeptic-gate-read). FROZEN for that entry. */
export const skepticRule = {
  registerId: "2026-12-27-algo3-skeptic-gate-read",
  /** ours's own input stamps (a stamp after the row's write is look-ahead). */
  stamps: ["forecastAt", "correctionAt", "seasonAt"] as readonly string[],
  overlapCorr: 0.8,
  overlapShare: 0.5,
  permutationP: 0.05,
  exactUpToDays: 16,
  draws: 4000,
  seed: 20261227,
  /** The registered learning rule's fixed members (register 2026-12-27-algo2-learning-rule-forward). */
  ruleTemper: 0.8,
  ruleSharpen: 1.25,
} as const;

/** TR2 edge labels (register 2026-12-27-algo3-edge-labels-read). FROZEN for that entry. */
export const edgeRule = {
  registerId: "2026-12-27-algo3-edge-labels-read",
  minRows: 300,
  minDays: 10,
} as const;

/**
 * Register verdicts recorded for judged entries (registerId -> verdict), copied here by the builder round that records
 * an entry's verdict at its judge date. Empty: no forward entry has been judged (earliest judge date 2027-01-12).
 */
export const JUDGED: Readonly<Record<string, "PASSES" | "DID NOT PASS" | "TOO FEW TO TELL">> = {};
