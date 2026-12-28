// algo6 (the learning engine, round 6 of 175, 2026-12-28): fixed settings for the engine's sixth slice: buys7's record in
// the nightly watch, stock records whose stored company figures cannot be right (inputs-v1), and which kinds of idea have
// passed (kinds-v1). Every figure a register entry names is copied from it. The engine only proposes. Not advice.
//
// IMPORTS: none, so the node test runs this file.

export const algo6Params = {
  version: "algo6-v1",
  /** The register's entry count at this build (research/register.json, with algo6's entries). */
  registerCount: 640,
  /** The nightly summary's key for this slice's block (algo_nightly.summary->'algo6'). */
  summaryKey: "algo6",
} as const;

/** The watch of buys7's record and of impossible inputs (register 2026-12-28-algo6-stock-watch-two-read). FROZEN. */
export const watchTwo = {
  registerId: "2026-12-28-algo6-stock-watch-two-read",
  version: "inputs-v1",
  list: { kind: "buys7-accel-list", name: "ten fastest accelerations", registerIds: ["2026-12-28-buys7-ten-fastest-forward-60", "2026-12-28-buys7-ten-fastest-forward-120"], every: 5, from: "2026-12-28", look: "first on 2029-12-31 (60 sessions) and 2031-06-30 (120 sessions)" },
  /** The records whose newest row names companies picked with revenue, and the part of the row that holds the names. */
  checked: [
    { kind: "buys7-accel-list", name: "ten fastest accelerations", at: "names" },
    { kind: "screener4-best-day", name: "best buys", at: "top" },
    { kind: "screener3-opps-day", name: "opportunities", at: "rows" },
    { kind: "value1-month", name: "value score", at: "top" },
  ],
  quarters: 4,
  /** 'part of revenue': under this share of the quarter before and of the quarter a year earlier. */
  part: 0.1,
  /** Flagged companies named a record, at most. */
  named: 10,
} as const;

// ------------------------------------------------------------------------------------------------- kinds-v1

export const IDEA_KINDS = ["new information", "reshaping our own chance", "more of the same history", "correcting the price"] as const;
export type IdeaKind = (typeof IDEA_KINDS)[number];
/** A judged test of a change to our own bet chance. `parts`: the pieces that had a verdict of their own. */
export type JudgedIdea = { registerId: string; group: string; kind: IdeaKind; on: "history" | "forward"; parts: number; passed: number };
/**
 * kinds-v1 (register 2026-12-28-algo6-idea-kinds-read). Only entries with a recorded verdict; a builder round that records
 * one adds its row. Left out because they test a stand-alone model or a pick against the price, not a change to our
 * chance: nfl-game-model, pm-price-ladder, weather-corrected-pick-hit; and 2026-12-28-algo6-weather-ranges-history, which
 * scores two of the census's changes again. The four shapes of the Props study are variants of one idea, counted one by
 * one as the entry's rule says.
 */
export const judgedIdeas: readonly JudgedIdea[] = [
  { registerId: "2026-12-02-weather-bias-correction", group: "Weather", kind: "new information", on: "history", parts: 1, passed: 1 },
  { registerId: "2026-12-28-algo5-input-census-history", group: "Weather", kind: "new information", on: "history", parts: 10, passed: 4 },
  { registerId: "2026-12-28-algo5-input-census-history", group: "Props", kind: "new information", on: "history", parts: 11, passed: 0 },
  { registerId: "2026-12-28-models11-props-role-change-history", group: "Props", kind: "new information", on: "history", parts: 1, passed: 0 },
  { registerId: "2026-12-28-algo6-weather-joint-history", group: "Weather", kind: "new information", on: "history", parts: 1, passed: 1 },
  { registerId: "2026-12-28-algo6-props-shape-history", group: "Props", kind: "reshaping our own chance", on: "history", parts: 4, passed: 4 },
  { registerId: "2026-12-28-algo7-weather-run-age-history", group: "Weather", kind: "reshaping our own chance", on: "history", parts: 2, passed: 1 },
  { registerId: "2026-12-28-algo7-props-line-refresh-history", group: "Props", kind: "reshaping our own chance", on: "history", parts: 3, passed: 1 },
  { registerId: "2026-12-28-models11-previous-season-2024-read", group: "Props", kind: "more of the same history", on: "history", parts: 1, passed: 0 },
  { registerId: "2026-12-12-m5-calibration-weather-history", group: "Weather", kind: "reshaping our own chance", on: "history", parts: 1, passed: 0 },
  { registerId: "2026-12-23-models8-bet-pick-pooled-held-out", group: "all bets", kind: "reshaping our own chance", on: "history", parts: 1, passed: 0 },
  { registerId: "2026-12-23-models8-bet-pick-recalibrated-held-out", group: "all bets", kind: "reshaping our own chance", on: "history", parts: 1, passed: 0 },
  { registerId: "2026-12-23-models8-btc15-recalibrated-held-out", group: "Bitcoin 15 minutes", kind: "reshaping our own chance", on: "history", parts: 1, passed: 0 },
  { registerId: "2026-12-01-better-than-price", group: "all bets", kind: "correcting the price", on: "history", parts: 1, passed: 0 },
  { registerId: "2026-12-01-polymarket-shrink", group: "all bets", kind: "correcting the price", on: "history", parts: 1, passed: 0 },
  { registerId: "2026-12-01-polymarket-cheap-yes", group: "all bets", kind: "correcting the price", on: "history", parts: 1, passed: 0 },
  { registerId: "2026-12-02-kalshi-longshot-fills", group: "all bets", kind: "correcting the price", on: "history", parts: 1, passed: 0 },
  { registerId: "2026-12-22-outside1-ladder-history", group: "all bets", kind: "correcting the price", on: "history", parts: 1, passed: 0 },
  { registerId: "2026-12-22-outside2-class-history", group: "all bets", kind: "correcting the price", on: "history", parts: 1, passed: 0 },
];

/**
 * wx-joint-v1 (register 2026-12-28-algo6-weather-joint-forward): four forecast inputs fitted together, stations pooled, in
 * shadow. FROZEN: fitted once on station readings of 2024-04-01 to 2025-08-31 (research/algo6/joint.json).
 */
export const wxJoint = {
  registerId: "2026-12-28-algo6-weather-joint-forward",
  version: "wx-joint-v1",
  /** By station, in station spreads per unit: GFS apart (F), ECMWF apart (F), rain (ln mm), wind east, wind north (mph). */
  b: {
    KMDW: [-0.02569, -0.04975, -0.01864, 0.02961, -0.02847],
    KMIA: [-0.07123, -0.06745, -0.00089, -0.01941, -0.00778],
    KAUS: [0.02673, -0.10056, 0.01431, 0.02984, -0.02538],
    KBOS: [-0.03841, -0.04838, -0.00929, 0.05117, -0.03629],
    KDCA: [-0.03708, -0.12247, 0.03303, 0.07065, -0.04875],
    KLAX: [0.02528, -0.20895, 0.11481, 0.02345, 0.01383],
    KNYC: [-0.22054, -0.23639, -0.34455, 0.01115, 0.0401],
  } as Readonly<Record<string, readonly number[]>>,
  width: { high: 0.3, low: 0.1 },
  hold: 1.5,
  minDays: 10,
  pastDays: 21,
  /** A day counts with at least this many readable hours. */
  minHours: 22,
  maxAgeHours: 18,
  /** The kept copy (feed-classes.ts) and its switch: off until the dry read and mode=algo6-air-on. */
  key: "feed:algo6-air",
  modeKey: "algo6-air-mode",
  triedKey: "algo6-air-tried",
  everyHours: 6,
} as const;

/** props-shape-v1 (register 2026-12-28-algo6-props-shape-forward). FROZEN (research/algo6/props-shape.json, S3 and B1). */
export const propsShape = {
  registerId: "2026-12-28-algo6-props-shape-forward",
  version: "props-shape-v1",
  short: { share: 0.24, times: 0.25 },
  line: { a: -0.116758, b: 1.158652 },
  /** The site's own formula with only its line refitted: what the shape has to beat. */
  plain: { a: -0.289993, b: 1.02096 },
} as const;
