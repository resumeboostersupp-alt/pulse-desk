// algo2 (the learning engine, round 2 of 175, 2026-12-27): fixed settings for the engine's second slice. The engine
// still only proposes: nothing here changes a shown chance, pick, page, verdict or register entry.
//
// IMPORTS: none, so the node test runs this file.

export const algo2Params = {
  version: "algo2-v1",
  /** The nightly trigger (brief item 1): the collector's house lane asks every half hour; the engine runs on the first
   *  ask of a UTC day at or after this minute of the day (00:30Z), after the 00:08Z ledger write and its grades. */
  runAfterMinuteUtc: 30,
  /** The engine's health copy (source-watch.ts FEED_MAX_AGE_HOURS): written after each night the engine has run. */
  heartbeatKey: "feed:algo-engine",
  /** A challenger's silence is explained (info, not a flag) when its own reason or its registered successor covers at
   *  least this share of its silent rows. */
  explainedShare: 0.8,
  /** The register's entry count at this build (research/register.json, with 2026-12-27-algo2-learning-rule-forward). */
  registerCount: 576,
} as const;

/**
 * Registered successors (newVersionOf in research/register.json): when the older field is silent, the newer one
 * speaking on the same rows says the older version's silence is its frozen rule, not a broken writer.
 *   oursInj -> oursInj2: inj-props-v1 keeps a report only at or after the league-wide throughWeek + 1, so it is silent
 *     from a week's first game to the next week's report (models5's finding); inj-props-v2 reads each team's own week.
 *   oursRain -> oursRain2: rain-month-v2 adds NOAA's normals for the days past the grid (weak7).
 */
export const SUCCESSORS: ReadonlyArray<{ field: string; successor: string; registerId: string }> = [
  { field: "oursInj", successor: "oursInj2", registerId: "2026-12-25-models5-props-injury-team-week-forward" },
  { field: "oursRain", successor: "oursRain2", registerId: "2026-12-24-weak7-rain-month-normals-forward" },
];

/** A challenger field's own stated reason for a silent row, where its writer stores one (detail.<key>). */
export const WHY_KEYS: Readonly<Record<string, string>> = {
  oursEns: "oursEnsWhy",
  oursNbm: "oursNbmWhy",
  oursWidth: "oursWidthWhy",
  oursModels: "oursModelsWhy",
  oursJoint: "oursJointWhy",
  oursShape: "oursShapeWhy",
  oursLine: "oursShapeWhy",
  oursNws: "oursNwsWhy",
  oursInj2: "inj2Why",
  oursInj: "injWhy",
  oursObs: "oursObsWhy",
  oursBook2: "oursBook2Why",
  oursRoleQ: "roleQWhy",
  oursGtemp: "gtempWhy",
  oursGtemp2: "gtemp2Why",
};

/**
 * The registered learning rule (register 2026-12-27-algo2-learning-rule-forward, Wave A T1.1). FROZEN: a change to any
 * figure here is a new register entry. The blend is stored beside our own chance (table algo_rule_blend) and never shown
 * until the entry PASSES at its judge date and the owner is asked.
 */
export const learningRule = {
  registerId: "2026-12-27-algo2-learning-rule-forward",
  version: "algo-rule-v1",
  groups: ["Props", "Weather"] as const,
  members: ["ours", "base", "temper", "sharpen", "recal"] as const,
  start: [0.6, 0.1, 0.1, 0.1, 0.1],
  eta: 0.05,
  floor: 0.02,
  clip: [0.01, 0.99] as const,
  temper: 0.8,
  sharpen: 1.25,
  /** The base rate and the recal fit read the graded first rows due in this many UTC days before the update. */
  windowDays: 28,
  baseMinRows: 50,
  recalMinRows: 150,
  ridge: 0.001,
  /** Blends are written for rows made from this time on (the entry's cell starts here). */
  blendFrom: "2026-12-28T00:00:00.000Z",
  judgeOn: "2027-02-20",
} as const;
