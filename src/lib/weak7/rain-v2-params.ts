// weak7 (owner yes 2026-12-24, item A): the monthly rain challenger's second version, set a priori (not fitted) and
// frozen before any forward row exists or any normal is read. Register 2026-12-24-weak7-rain-month-normals-forward: a
// change to any figure here is a new register entry. weak4's rain-month-v1 (challengers-params.ts) is unchanged.
// No challenger reads the exchange price. Not advice.
export const rainV2Params = {
  registerId: "2026-12-24-weak7-rain-month-normals-forward",
  version: "rain-month-v2",
  /** Each part's shape: the grid's week (v1's a-priori figure) and the normal rain for the days past it. */
  gridShape: 0.6,
  normalShape: 0.6,
  /** The floor on the rest of the month's mean, as in v1. */
  minMean: 0.02,
  /** NOAA's 1991-2020 daily normals, the month-to-date rain normal (inches). */
  normalsPeriod: "1991-2020",
  normalsDataType: "MTD-PRCP-NORMAL",
  /** The judged cell: rows with more than this many days of the month left (v1 speaks at this many or fewer). */
  cellMinDaysLeft: 7,
} as const;
