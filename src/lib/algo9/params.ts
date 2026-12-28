// algo9 (the learning engine, round 9 of 175, 2026-12-28): fixed settings, set before any row exists. Nothing here changes
// a shown chance or a shown contract. A change to a figure below is a new registered version. Not advice.
//
// IMPORTS: none, so the node test runs this file.

export const algo9Params = {
  version: "algo9-v1",
  /** The register's entry count at this build (research/register.json, with algo9's entries). */
  registerCount: 664,
  /** The nightly summary's key for this slice's block (algo_nightly.summary->'algo9'). */
  summaryKey: "algo9",
} as const;

/** wx-morning-v1: our Weather chance on the morning of the day (register 2026-12-28-algo9-weather-morning-forward). */
export const morningParams = {
  version: "wx-morning-v1",
  /** A record: never graded itself; a look reads the same contract's graded crowd row. */
  kind: "wx-morning",
  accuracyId: "2026-12-28-algo9-weather-morning-forward",
  feesId: "2026-12-28-algo9-weather-morning-after-fees-forward",
  /** The six high-temperature cards: hours behind UTC in standard time, and the one local standard hour that writes. */
  stations: { KMIA: [5, 10], KBOS: [5, 10], KDCA: [5, 10], KMDW: [6, 9], KAUS: [6, 9], KLAX: [8, 8] } as Readonly<Record<string, readonly [stdOffset: number, hour: number]>>,
  /** The station's spread is made for a chance written the day before; the morning is this much surer (not fitted). */
  spreadShare: 0.93,
  spreadFloor: 1,
  maxForecastAgeHours: 6,
  /** The first settlement day a look may count, or the first day all six stations wrote if later. */
  firstDay: "2026-12-29",
  minDays: 45,
  feesMinDays: 60,
} as const;

/** The entries' own designs, copied from the register (their hashes are checked at every call). */
export const designs = {
  accuracy: {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 5700, "checkpoints": [{"date": "2027-03-31", "rows": 2700}, {"date": "2027-06-30"}], "minRows": 1500, "statistic": "mean d per unit (unit = a contract with a wx-morning row and a first crowd row of the day before, graded yes or no), clustered t by station day's date (CR1), to z through the Student tail with G - 1 df", "hash": "9b79d207d26e1fa7"},
  fees: {"version": "seq-v1", "alpha": 0.025, "spending": "obf", "plannedRows": 4300, "checkpoints": [{"date": "2027-03-31", "rows": 800}, {"date": "2027-06-30", "rows": 1800}, {"date": "2027-12-31"}], "minRows": 300, "statistic": "mean result per flagged share after the fee (unit = a wx-morning row with a flag, graded yes or no), clustered t by station day's date (CR1), to z through the Student tail with G - 1 df", "hash": "9abbde3584700895"},
} as const;

/** props-rungs-v1: the rungs the price did not pick (register 2026-12-28-algo9-props-rungs-record). */
export const rungParams = { version: "props-rungs-v1", registerId: "2026-12-28-algo9-props-rungs-record", max: 8, minGames: 3 } as const;
