// algo6 (the learning engine, round 6 of 175, 2026-12-28): fixed settings for the engine's sixth slice: buys7's record in
// the nightly watch, stock records whose stored company figures cannot be right (inputs-v1), and which kinds of idea have
// passed (kinds-v1). Every figure a register entry names is copied from it. The engine only proposes. Not advice.
//
// IMPORTS: none, so the node test runs this file.

export const algo6Params = {
  version: "algo6-v1",
  /** The register's entry count at this build (research/register.json, with algo6's entries). */
  registerCount: 631,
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
 * chance: nfl-game-model, pm-price-ladder, weather-corrected-pick-hit.
 */
export const judgedIdeas: readonly JudgedIdea[] = [
  { registerId: "2026-12-02-weather-bias-correction", group: "Weather", kind: "new information", on: "history", parts: 1, passed: 1 },
  { registerId: "2026-12-28-algo5-input-census-history", group: "Weather", kind: "new information", on: "history", parts: 10, passed: 4 },
  { registerId: "2026-12-28-algo5-input-census-history", group: "Props", kind: "new information", on: "history", parts: 11, passed: 0 },
  { registerId: "2026-12-28-models11-props-role-change-history", group: "Props", kind: "new information", on: "history", parts: 1, passed: 0 },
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
