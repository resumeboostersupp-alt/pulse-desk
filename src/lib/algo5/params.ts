// algo5 (the learning engine, round 5 of 175, 2026-12-28): fixed settings for the engine's fifth slice: which input is
// missing where we miss (miss-v1), and the stock BUY forward records in its watch. Every figure a register entry names is
// copied from that entry and never changes for it (a change is a new entry). The engine still only proposes. Not advice.
//
// IMPORTS: none, so the node test runs this file.

export const algo5Params = {
  version: "algo5-v1",
  /** The register's entry count at this build (research/register.json, with algo5's entries). */
  registerCount: 626,
  /** The nightly summary's key for this slice's block (algo_nightly.summary->'algo5'). */
  summaryKey: "algo5",
  /** The history study's entry (research/algo5): not read at run time. */
  censusId: "2026-12-28-algo5-input-census-history",
} as const;

/** miss-v1 (register 2026-12-28-algo5-missing-input-nightly-read). FROZEN. */
export const missRule = {
  registerId: "2026-12-28-algo5-missing-input-nightly-read",
  version: "miss-v1",
  groups: ["Props", "Weather"] as readonly string[],
  /** The weakness list's dimensions that never use the price. */
  dims: ["sub", "lead", "hour"] as readonly string[],
  maxCells: 8,
  dueDays: 60,
  minUnits: 40,
  minDays: 8,
  shuffles: 1999,
  bar: 0.05,
  /** A finished game's box score is known this long after kickoff. */
  gameKnownHours: 18,
  /** A station day is used from this many days after it. */
  readingAgeDays: 2,
} as const;

/**
 * An input that a registered forward challenger reads: units due from its entry's first game day until its judge date are
 * left out for that input, so no forward row is looked at early. agree-v1's matchup rank is the opponent's allowance.
 */
export const heldInputs: ReadonlyArray<{ group: string; input: string; registerId: string; from: string; until: string }> = [
  { group: "Props", input: "opponent allowed by position", registerId: "2026-12-07-props-usage-matchup-forward", from: "2026-12-08", until: "2027-11-15" },
];

/** Kalshi temperature series -> the settlement station whose finished days the store holds, and which reading settles it. */
export const SERIES_READING: Readonly<Record<string, { station: string; kind: "high" | "low" }>> = {
  KXHIGHCHI: { station: "KMDW", kind: "high" },
  KXHIGHMIA: { station: "KMIA", kind: "high" },
  KXHIGHAUS: { station: "KAUS", kind: "high" },
  KXHIGHTBOS: { station: "KBOS", kind: "high" },
  KXHIGHTDC: { station: "KDCA", kind: "high" },
  KXHIGHLAX: { station: "KLAX", kind: "high" },
  KXLOWTNYC: { station: "KNYC", kind: "low" },
};

/** The stock BUY forward records (register 2026-12-28-algo5-stock-records-watch-read). Counts only; `lookBy` is the entry's own last look date. */
export type StockRecord = { kind: string; name: string; registerId: string; every: "session" | "month"; lookBy: string; look: string; waits?: { until: string; why: string } };
const sixty = "once, on 2027-06-30 or at 60 finished sessions if that comes first";
export const stockRecords: readonly StockRecord[] = [
  { kind: "signals1-day", name: "indicator rule", registerId: "2026-12-14-signals1-indicator-rule-forward", every: "session", lookBy: "2027-06-30", look: sixty },
  { kind: "screener2-wide-day", name: "wide indicator screen", registerId: "2026-12-20-screener2-wide-indicator-forward", every: "session", lookBy: "2027-06-30", look: sixty },
  { kind: "screener3-opps-day", name: "opportunities", registerId: "2026-12-20-screener3-opportunities-forward", every: "session", lookBy: "2027-06-30", look: sixty },
  { kind: "screener4-best-day", name: "best buys", registerId: "2026-12-21-screener4-best-buys-forward", every: "session", lookBy: "2027-06-30", look: sixty },
  { kind: "value1-month", name: "value score", registerId: "2026-12-14-value1-value-score-forward", every: "month", lookBy: "2028-06-30", look: "once, on 2028-06-30 or at 18 finished months if that comes first" },
  { kind: "learn1-wl-day", name: "winner and laggard model", registerId: "2026-12-14-learn1-wl-model-forward", every: "session", lookBy: "2027-06-30", look: sixty },
  { kind: "buys1-strict-day", name: "strict buy rule", registerId: "2026-12-27-buys1-strict-buy-forward", every: "session", lookBy: "2028-01-31", look: "first on 2028-01-31, then 2029-01-31 and 2030-01-31", waits: { until: "2027-01-04", why: "its rule needs a likely-laggard list, first due with the 2027-01-04 session" } },
];

export const stockWatch = { registerId: "2026-12-28-algo5-stock-records-watch-read", silentAfterHours: 30, monthGraceDays: 5, jumpTimes: 3, medianOf: 10, minBefore: 5 } as const;

/**
 * The two Weather winners of the input census, in shadow (registers 2026-12-28-algo5-weather-width-forward and
 * -weather-which-model-forward). FROZEN: coefficients fitted once on station readings of 2024-04-01 to 2025-08-31.
 */
export const wxChallengers = {
  minDays: 10,
  width: { registerId: "2026-12-28-algo5-weather-width-forward", version: "wx-width-v1", b: { high: 0.25, low: 0.1 } },
  /** Per F that GFS and ECMWF stand apart from the three's mean, against their usual; in station spreads. */
  models: { registerId: "2026-12-28-algo5-weather-which-model-forward", version: "wx-models-v1", b: { high: [-0.04153, -0.13145], low: [-0.08057, -0.09565] }, hold: 1.5 },
} as const;
